import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readDetail, readUpdates, browserSource, type Selectors } from '../../src/collector/browser.js';
import { type ConnectionConfig } from '../../src/collector/config.js';
const synthetic=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;

test('leitura parcial atualiza andamento e atribuições sem abrir dados da empresa',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.synthetic.html','utf8'));
 const history=await readUpdates(page,synthetic);
 expect(history).toEqual({protocol:'DEMO00000001',requirements:{state:'empty',fields:[]},lastMovement:{type:'Conferido em',timestamp:'01/12/2026 10:00:00'},lastAssignment:{name:'Analista Antigo Demo',timestamp:'01/12/2026 09:00:00'}});
 await expect(page.locator('#company')).toBeHidden();await expect(page.locator('#requirements')).toBeVisible();
 expect(Object.keys(history).sort()).toEqual(['lastAssignment','lastMovement','protocol','requirements']);
});

test('mapa observado: histórico parcial equivale à leitura completa e dispensa seções fixas',async({page})=>{
 const html=readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8');
 await page.setContent(html);const complete=await readDetail(page,observed);
 await page.setContent(html);
 await page.evaluate(()=>{document.querySelector('#dados-estabelecimento')!.remove();});
 expect(await readUpdates(page,observed)).toEqual({protocol:complete.protocol,requirements:complete.requirements,lastMovement:complete.lastMovement,lastAssignment:complete.lastAssignment});
});

test('leitura parcial confirma histórico e atribuições vazios e rejeita estado indefinido',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.synthetic.html','utf8'));
 await page.locator('#history').evaluate(e=>{e.innerHTML='<p class="empty">Sem movimentos</p>';});
 await page.locator('#assignments').evaluate(e=>{e.innerHTML='<p class="empty">Sem atribuições</p>';});
 expect(await readUpdates(page,synthetic)).toEqual({protocol:'DEMO00000001',requirements:{state:'empty',fields:[]},lastMovement:null,lastAssignment:null});
 await page.locator('#history').evaluate(e=>{e.innerHTML='<p>Carregando</p>';});
 await expect(readUpdates(page,synthetic)).rejects.toThrow('Histórico não confirmado');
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
 await expect(detailPage.locator('#company')).toBeHidden();await expect(detailPage.locator('#requirements')).toBeVisible();
});

test('exigência aguarda AJAX antes de distinguir registros de vazio confirmado',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 await page.locator('#dados-exigencias > h2').click();
 await page.evaluate(()=>{
  const w=window as Window & {jQuery?:{active:number}};w.jQuery!.active=1;
  const root=document.querySelector('#card-dados-exigencias')!;const loaded=root.innerHTML;
  root.innerHTML='<div class="alert-info">Nenhum registro encontrado</div>';
  setTimeout(()=>{root.innerHTML=loaded;w.jQuery!.active=0;},200);
 });
 const result=await readUpdates(page,observed);
 expect(result.requirements.state).toBe('read');
 expect(result.requirements.fields[0]['Descrição']).toBe('Descrição fictícia');
});

test('exigência sem confirmação falha; vazio confirmado limpa registros antigos',async({page})=>{
 const html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 await page.setContent(html.replace('<p class="empty">Sem registros</p>','<p>Carregando</p>'));
 await expect(readUpdates(page,synthetic)).rejects.toThrow('Seção sem confirmação de vazio');
 await page.setContent(html);
 expect((await readUpdates(page,synthetic)).requirements).toEqual({state:'empty',fields:[]});
});

test('REDESIM divergente interrompe a leitura antes de abrir outras seções',async({page})=>{
 const html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 await page.setContent(html);
 await expect(readUpdates(page,synthetic,'OUTRO')).rejects.toThrow('Protocolo REDESIM do detalhe divergente');
 await expect(page.locator('#requirements')).toBeHidden();await expect(page.locator('#company')).toBeHidden();
 await expect(readDetail(page,synthetic,'OUTRO')).rejects.toThrow('Protocolo REDESIM do detalhe divergente');
 await expect(page.locator('#requirements')).toBeHidden();await expect(page.locator('#company')).toBeHidden();
});
