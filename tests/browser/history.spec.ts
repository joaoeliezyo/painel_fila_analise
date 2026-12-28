import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readDetail, readUpdates, browserSource, type Selectors } from '../../src/collector/browser.js';
import { type ConnectionConfig } from '../../src/collector/config.js';
const synthetic=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;

test('leitura parcial atualiza andamento e atribuições sem abrir dados da empresa',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.synthetic.html','utf8'));
 const history=await readUpdates(page,synthetic);
 expect(history).toMatchObject({protocol:'DEMO00000001',requirements:{state:'unavailable',fields:[]},lastMovement:{type:'Conferido em',timestamp:'01/12/2026 10:00:00'},lastAssignment:{name:'Analista Antigo Demo',timestamp:'01/12/2026 09:00:00'}});
 await expect(page.locator('#company')).toBeHidden();await expect(page.locator('#requirements')).toBeHidden();
 expect(Object.keys(history).sort()).toEqual(['lastAssignment','lastMovement','protocol','requirements','sectionStates']);
});

test('mapa observado: histórico parcial equivale à leitura completa e dispensa seções fixas',async({page})=>{
 const html=readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8');
 await page.setContent(html);const complete=await readDetail(page,observed);
 await page.setContent(html);
 await page.evaluate(()=>{document.querySelector('#dados-estabelecimento')!.remove();});
 expect(await readUpdates(page,observed)).toMatchObject({protocol:complete.protocol,linkedProtocols:[],requirements:complete.requirements,lastMovement:complete.lastMovement,lastAssignment:complete.lastAssignment});
});

test('leitura parcial confirma histórico e atribuições vazios e rejeita estado indefinido',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.synthetic.html','utf8'));
 await page.locator('#history').evaluate(e=>{e.innerHTML='<p class="empty">Sem movimentos</p>';});
 await page.locator('#assignments').evaluate(e=>{e.innerHTML='<p class="empty">Sem atribuições</p>';});
 expect(await readUpdates(page,synthetic)).toMatchObject({protocol:'DEMO00000001',requirements:{state:'unavailable',fields:[]},lastMovement:null,lastAssignment:null});
 await page.locator('#history').evaluate(e=>{e.innerHTML='<p>Carregando</p>';});
 expect((await readUpdates(page,synthetic)).sectionStates?.history).toMatchObject({state:'failed',error:{kind:'incomplete'}});
});

test('leitura parcial aguarda atribuições AJAX e aceita mapas antigos sem seletor de protocolo',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 const {protocol:_,...detail}=observed.detail;
 await page.evaluate(()=>{
  const w=window as Window & {jQuery?:{active:number}};w.jQuery!.active=1;
  document.querySelector('#andamento-atribuicoes')!.replaceChildren();
  setTimeout(()=>{
   const movement=document.createElement('tr');movement.innerHTML='<td>Conferido em:</td><td>04/12/2026 09:00:00 por: Nova Analista</td>';
   document.querySelector('#card-andamento-processo')!.append(movement);
   const tr=document.createElement('tr');tr.innerHTML='<td>Atribuído em:</td><td>04/12/2026 09:00:00 para: Nova Analista</td>';
   document.querySelector('#andamento-atribuicoes')!.append(tr);w.jQuery!.active=0;
  },200);
 });
 const history=await readUpdates(page,{...observed,detail});
 expect(history.lastAssignment).toEqual({name:'Nova Analista',timestamp:'04/12/2026 09:00:00'});
 expect(history.lastMovement).toEqual({type:'Conferido em:',timestamp:'04/12/2026 09:00:00'});
});

test('fonte de navegador oferece histórico sem depender das seções fixas',async({page,context})=>{
 const config:ConnectionConfig={profile:'real',loginUrl:'https://login.example.test/',listingUrl:'https://internal.example.test/sigfacil/lista/',origin:'https://internal.example.test',databasePath:':memory:'};
 const query='<form onsubmit="event.preventDefault()"><select id="status"><option>Aguardando Análise Singular</option></select><select id="filed"><option>Sim</option></select><button id="search">Pesquisar</button></form><div id="ready">Pronto</div>';
 const html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 await context.route('https://internal.example.test/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:route.request().url().includes('/lista/')?query:html}));
 const source=await browserSource(context,page,config,synthetic);
 const detailPage=context.pages().at(-1)!;
 await detailPage.route('https://internal.example.test/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
 const row={protocol:'DEMO00000001',url:'https://internal.example.test/sigfacil/processo/DEMO00000001',company:'Empresa fictícia',filedAt:'01/12/2026',status:'Aguardando Análise Singular',analyst:''};
 const history=await source.updates!(row);
 expect(history.protocol).toBe(row.protocol);expect(history.lastMovement?.type).toBe('Conferido em');
 await expect(detailPage.locator('#company')).toBeHidden();await expect(detailPage.locator('#requirements')).toBeHidden();
});

test('Exigência não é aberta nem extraída em leituras completas e parciais',async({page})=>{
 for(const read of [readDetail,readUpdates]) {
  for(const content of ['<p>Carregando</p>','<p>Conteúdo antigo</p>']) {
   await page.setContent(readFileSync('tests/fixtures/detail.synthetic.html','utf8').replace('<p class="empty">Sem registros</p>',content));
   const result=await read(page,synthetic,'DEMO00000001');
   expect(result.requirements).toEqual({state:'unavailable',fields:[]});
   expect(result.sectionStates?.requirements).toBeUndefined();
   await expect(page.locator('#requirements')).toBeHidden();
   expect(result.lastMovement).not.toBeNull();
  }
 }
});

test('REDESIM divergente interrompe a leitura antes de abrir outras seções',async({page})=>{
 const html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 await page.setContent(html);
 await expect(readUpdates(page,synthetic,'OUTRO')).rejects.toThrow('Protocolo REDESIM do detalhe divergente');
 await expect(page.locator('#requirements')).toBeHidden();await expect(page.locator('#company')).toBeHidden();
 await expect(readDetail(page,synthetic,'OUTRO')).rejects.toThrow('Protocolo REDESIM do detalhe divergente');
 await expect(page.locator('#requirements')).toBeHidden();await expect(page.locator('#company')).toBeHidden();
});

test('diagnóstico distingue formato do Histórico de Andamento de erro de Atribuições',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 await page.locator('#card-andamento-processo > tr').last().locator('td').nth(1).evaluate(e=>{e.textContent='Data desconhecida por: Pessoa fictícia';});
 const result=await readUpdates(page,observed,'DEMO00000001');
 expect(result.sectionStates?.history).toMatchObject({state:'failed',error:{kind:'format'}});
 expect(result.sectionStates?.history?.error?.message).not.toContain('Pessoa fictícia');
});

test('redirecionamento do detalhe para o login gera sessão expirada e mantém o bloqueio de origem',async({page,context})=>{
 const config:ConnectionConfig={profile:'real',loginUrl:'https://login.example.test/',listingUrl:'https://internal.example.test/sigfacil/lista/',origin:'https://internal.example.test',databasePath:':memory:'};
 const query='<form onsubmit="event.preventDefault()"><select id="status"><option>Aguardando Análise Singular</option></select><select id="filed"><option>Sim</option></select><button id="search">Pesquisar</button></form><div id="ready">Pronto</div>';
 await context.route('https://internal.example.test/**',route=>route.request().url().includes('/lista/')?route.fulfill({contentType:'text/html; charset=utf-8',body:query}):route.fulfill({status:302,headers:{location:config.loginUrl}}));
 const source=await browserSource(context,page,config,synthetic);
 const row={protocol:'DEMO00000001',url:'https://internal.example.test/sigfacil/processo/DEMO00000001',company:'Fictícia',filedAt:'01/12/2026',status:'Aguardando Análise Singular',analyst:''};
 await expect(source.updates!(row)).rejects.toMatchObject({stage:'navigation',kind:'session'});
 expect(source.diagnostics!().blockedNavigations).toBeGreaterThan(0);
});
