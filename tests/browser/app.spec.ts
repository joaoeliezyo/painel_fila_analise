import { test, expect, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readDetail, type Selectors } from '../../src/collector/browser.js';
import { inspectSingle } from '../../src/collector/assisted.js';
import { parseTimestamp } from '../../src/shared/domain.js';
const selectors = JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
// These general scenarios inspect the main queue after weekend entries have become eligible.
test.beforeEach(async({page})=>{await page.clock.install({time:new Date(Date.now()+7*24*3600000)});});
async function simulate(request: APIRequestContext, scenario='normal') {
  const before=await (await request.get('/api/queue')).json();
  expect((await request.post('/api/demo',{data:{scenario}})).status()).toBe(202);
  await expect.poll(async()=>{const s=await(await request.get('/api/queue')).json();return s.latestAttempt?.id!==before.latestAttempt?.id&&s.latestAttempt?.status!=='running'&&s.items.every((i:{detailStatus:string})=>i.detailStatus!=='pending');}).toBe(true);
}
test('parser sintético: última linha exibida antes de Atribuições, seções vazias e dois status',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.synthetic.html','utf8'));
 const d=await readDetail(page,selectors);
 expect(d.protocol).toBe('DEMO00000001');expect(d.lastMovement).toEqual({type:'Conferido em',timestamp:'01/12/2026 10:00:00'});
 expect(parseTimestamp(d.lastMovement!.timestamp)).toBe('2026-12-01T13:00:00.000Z');
 expect(d.lastAssignment?.name).toBe('Analista Antigo Demo');expect(d.requirements).toEqual({state:'unavailable',fields:[]});
 expect(d.process['Status da entidade de registro']).toBe('Aguardando Análise Singular');expect(d.process['Status do processo']).toBe('Em Andamento');
 expect(d.company.fields[0]['Nome empresarial']).toBe('Empresa Fictícia Ltda.');
});
test('seção sem estado confirmável falha; seção preenchida preserva rótulos observados',async({page})=>{
 const html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 await page.setContent(html.replace('<p class="empty">Sem registros</p>','<div class="record"><span class="label">Descrição</span><span class="value">Exigência fictícia</span></div>'));
 expect((await readDetail(page,selectors)).requirements.fields).toEqual([]);
 await page.setContent(html.replace('<p class="empty">Sem registros</p>','<p>Conteúdo não reconhecido</p>'));
 expect((await readDetail(page,selectors)).sectionStates?.requirements).toBeUndefined();
});
test('KPIs, ordem das seções, filtros e detalhe acessível',async({page,request})=>{
 await simulate(request);await page.goto('/');
 await expect(page.getByRole('heading',{name:'Fila de análise singular',exact:true})).toBeVisible();
 const kpis=page.getByRole('region',{name:'Indicadores da fila'});await expect(kpis.getByText('70',{exact:true})).toBeVisible();await expect(kpis.getByText('14',{exact:true})).toBeVisible();
 expect(await page.locator('main').evaluate(el=>{const k=el.querySelector('.kpis')!,c=el.querySelector('.charts')!,t=el.querySelector('.queue')!;return !!(k.compareDocumentPosition(c)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(c.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING);})).toBe(true);
 await expect(page.locator('.queue tbody tr')).toHaveCount(20);
 await page.screenshot({path:'test-results/painel-desktop.png'});
 await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill('DEMO00000005');await expect(page.locator('.queue tbody tr')).toHaveCount(1);await expect(page.locator('#fila tbody')).toContainText('Sem analista atribuído');
 await page.getByRole('button',{name:'Ver detalhes',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Analista Antigo Demo');await expect(page.getByRole('dialog')).toContainText('Responsável da listagem: Sem analista atribuído');
 await page.getByRole('button',{name:'Fechar detalhes'}).click();
 await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill('');await page.locator('#fila').getByLabel('Atribuição',{exact:true}).selectOption('unassigned');await expect(page.locator('.queue tbody tr')).toHaveCount(14);
 await page.locator('#fila').getByLabel('Atribuição',{exact:true}).selectOption('');await page.locator('#fila').getByLabel('Faixa de espera',{exact:true}).selectOption('Indisponível');await expect(page.locator('.queue tbody tr')).toHaveCount(7);
});
test('lista incompleta preservada, detalhe com falha e retry, fila vazia confirmada',async({page,request})=>{
 await simulate(request);await simulate(request,'repeated');await page.goto('/');await expect(page.getByText(/A última atualização válida foi preservada/)).toBeVisible();await expect(page.locator('.queue tbody tr')).toHaveCount(20);
 await simulate(request,'detail-error');await page.reload();await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill('DEMO00000009');await page.getByRole('button',{name:'Falha · tentar ler'}).click();await expect(page.getByRole('dialog')).toContainText('Detalhes reaproveitados');await page.getByRole('button',{name:'Tentar ler este detalhe'}).click();await expect(page.getByRole('dialog').getByText('Detalhe lido em',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'Tentar ler este detalhe'})).toHaveCount(0);await page.getByRole('button',{name:'Fechar detalhes'}).click();
 await simulate(request,'empty');await simulate(request,'empty');await page.reload();await expect(page.getByText('Fila vazia confirmada pela última coleta completa.')).toBeVisible();
});
test('layout móvel sem transbordamento da página; rolagem da tabela isolada',async({page,request})=>{
 await simulate(request);await page.setViewportSize({width:390,height:844});await page.goto('/');await expect(page.locator('.queue tbody tr')).toHaveCount(20);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/painel-mobile.png',fullPage:true});
});
test('PWA abre offline com API indisponível e cache somente da interface',async({page,context,request})=>{
 await simulate(request);await page.goto('/');await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await page.reload();await expect(page.locator('.queue tbody tr')).toHaveCount(20);
 const cachesState=await page.evaluate(async()=>{const results=[];for(const name of await caches.keys()){const c=await caches.open(name);for(const req of await c.keys())results.push({url:req.url,body:await(await c.match(req))!.text()});}return results;});
 expect(cachesState.length).toBeGreaterThan(0);expect(cachesState.every(c=>!c.url.includes('/api/')&&!c.body.includes('DEMO00000001'))).toBe(true);
 const headers=await request.get('/api/queue');expect(headers.headers()['cache-control']).toBe('no-store');
 const manifest=await(await request.get('/manifest.webmanifest')).json();expect(manifest.display).toBe('standalone');expect(manifest.icons.map((i:{sizes:string})=>i.sizes)).toEqual(['192x192','512x512']);
 await context.setOffline(true);await page.reload();await expect(page.getByRole('heading',{name:'Fila de análise singular',exact:true})).toBeVisible();await expect(page.getByRole('alert')).toContainText('API indisponível');await expect(page.locator('.queue tbody tr')).toHaveCount(0);await page.screenshot({path:'test-results/painel-offline.png',fullPage:true});await context.setOffline(false);
});
test('API recusa mutações entre origens e cenários desconhecidos',async({request})=>{
 expect((await request.post('/api/demo',{headers:{Origin:'https://example.com'},data:{scenario:'normal'}})).status()).toBe(403);
 expect((await request.post('/api/collection',{headers:{Origin:'https://example.com'},data:{}})).status()).toBe(403);
 expect((await request.post('/api/collection/cancel',{headers:{Origin:'https://example.com'},data:{}})).status()).toBe(403);
 expect((await request.post('/api/collection',{data:{}})).status()).toBe(409);
 expect((await request.get('/.auth/credentials.json')).status()).toBe(404);
 expect((await request.get('/config/credentials.example.json')).status()).toBe(404);
 expect((await request.post('/api/demo',{data:{scenario:'unknown'}})).status()).toBe(400);
});
test('Empresa, histórico e atribuições vazios exigem confirmação explícita',async({page})=>{
 let html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 html=html.replace(/<section id="company" hidden>.*?<\/section>/s,'<section id="company" hidden><p class="empty">Sem dados</p></section>');
 html=html.replace(/<section id="history">.*?<\/section>/s,'<section id="history"><p class="empty">Sem movimentos</p></section>');
 html=html.replace(/<section id="assignments">.*?<\/section>/s,'<section id="assignments"><p class="empty">Sem atribuições</p></section>');
 await page.setContent(html);const detail=await readDetail(page,selectors);expect(detail.company).toEqual({state:'empty',fields:[]});expect(detail.lastMovement).toBeNull();expect(detail.lastAssignment).toBeNull();
});
test('mapa observado: rótulos com dois-pontos, tabela de exigências e sufixos por/para',async({page})=>{
 const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 const detail=await readDetail(page,observed);
 expect(detail.protocol).toBe('DEMO00000001');
 expect(detail.lastMovement).toEqual({type:'Conferido em:',timestamp:'01/12/2026 10:00:00'});
 expect(detail.lastAssignment).toEqual({name:'Analista Antigo Demo',timestamp:'02/12/2026 11:00:00'});
 expect(detail.requirements).toEqual({state:'unavailable',fields:[]});
 await expect(page.locator('#card-dados-exigencias')).toBeHidden();
 expect(detail.company.fields[0]).toEqual({'Nome Empresarial':'Empresa Fictícia Ltda.'});
});
test('mapa observado espera dados AJAX e confirma exigência/atribuições vazias',async({page})=>{
 const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 await page.evaluate(()=>{
   const process=document.querySelector('#card-dados-processo')!;const loaded=process.innerHTML;
   process.textContent='Carregando…';setTimeout(()=>{process.innerHTML=loaded;},150);
   document.querySelector('#card-dados-exigencias')!.innerHTML='<div class="alert-info">Nenhum registro encontrado</div>';
   document.querySelector('#andamento-atribuicoes')!.replaceChildren();
 });
 const detail=await readDetail(page,observed);expect(detail.protocol).toBe('DEMO00000001');expect(detail.requirements).toEqual({state:'unavailable',fields:[]});expect(detail.lastAssignment).toBeNull();
});

test('conferência independente usa o nome visível quando HTML contém espaços duplicados',async({page})=>{
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 await page.evaluate(()=>{document.querySelector('#andamento-atribuicoes td:nth-child(2)')!.textContent='02/12/2026 11:00:00 para: Analista  Antigo Demo        ';});
 const result=await inspectSingle(page);expect(result.matches).toBe(true);expect(result.assignment?.name).toBe('Analista Antigo Demo');
});

test('novo design: logos, seis gráficos e persistência entre coletas completas',async({page,request})=>{
 await simulate(request);await simulate(request,'changes');await page.goto('/');
 await expect(page.locator('.charts article')).toHaveCount(6);
 const headerLogo=page.locator('.institutional-header img');const footerLogo=page.locator('.institutional-footer img');
 await expect(headerLogo).toHaveAttribute('src','/logo-independente.svg');await expect(footerLogo).toHaveAttribute('src','/logo-independente.svg');
 expect(await footerLogo.evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth>0)).toBe(true);
 expect(await page.locator('.footer-content').evaluate(el=>el.querySelector('img')!.getBoundingClientRect().right<el.querySelector('section')!.getBoundingClientRect().left)).toBe(true);
 const snapshot=await(await request.get('/api/queue')).json();
 const volumeSum=await page.locator('.stacked-bars li>div:first-child strong').allTextContents();
 expect(volumeSum.reduce((sum,v)=>sum+Number(v),0)).toBe(snapshot.items.length);
 const latest=snapshot.persistence.points.at(-1);
 await expect(page.locator('.persistence-summary')).toContainText(`${latest.confirmed} processos sem mudança observada`);
 await page.getByText('Consultar comparações entre consultas',{exact:true}).click();
 await expect(page.locator('.persistence-values tbody tr')).toHaveCount(Math.min(20,snapshot.persistence.points.length));
 await page.locator('.chart-process').first().click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('button',{name:'Fechar detalhes'}).click();
 await expect(page.locator('.institutional-footer').getByRole('heading',{name:'Nossos Sites'})).toBeVisible();
 await expect(page.locator('.institutional-footer').getByRole('link',{name:'Instagram'})).toHaveAttribute('href','https://www.instagram.com/jucepidigital/');
 await page.screenshot({path:'test-results/novo-design-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/novo-design-mobile.png',fullPage:true});
});

test('botão Atualizar dados acompanha autenticação automática, progresso, cancelamento e publicação',async({page,request})=>{
 await simulate(request);const initial=await(await request.get('/api/queue')).json();
 let update={phase:'idle',message:'',startedAt:null as string|null,completedAt:null as string|null,progress:{stage:'listing',percent:null as number|null,listed:0,processed:0,failed:0,total:null as number|null,pages:0}};let items=initial.items;let starts=0;
 await page.route('**/api/queue',route=>route.fulfill({json:{...initial,sourceMode:'real',items,update,collecting:['authenticating','listing'].includes(update.phase)}}));
 await page.route('**/api/collection',async route=>{
  expect(route.request().postDataJSON()).toEqual({});starts++;
  update={phase:'authenticating',message:'Autenticando em segundo plano.',startedAt:new Date().toISOString(),completedAt:null,progress:update.progress};
  await route.fulfill({status:202,json:update});
 });
 await page.route('**/api/collection/cancel',route=>{
  update={...update,phase:'cancelled',message:'Atualização cancelada. Os dados válidos foram preservados.'};return route.fulfill({status:202,json:{status:'cancelling'}});
 });
 await page.goto('/');await expect(page.locator('.queue tbody tr')).toHaveCount(Math.min(20,initial.items.length));
 await page.getByRole('button',{name:'Atualizar dados',exact:true}).click();await expect(page.getByText('Autenticando em segundo plano.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Atualizando…'})).toBeDisabled();
 await page.getByRole('button',{name:'Cancelar atualização'}).click();await expect(page.getByText('Atualização cancelada. Os dados válidos foram preservados.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Atualizar dados',exact:true}).click();
 update={...update,phase:'listing',message:'Lendo as páginas da fila.',progress:{stage:'listing',percent:25,listed:35,processed:0,failed:0,total:70,pages:4}};await page.clock.runFor(5100);await expect(page.getByText('Lendo as páginas da fila.',{exact:true})).toBeVisible();await expect(page.getByRole('progressbar',{name:'Progresso da extração'})).toHaveAttribute('value','25');
 update={...update,phase:'details',message:'Lendo detalhes: 35 de 70 processos.',progress:{stage:'details',percent:75,listed:70,processed:35,failed:0,total:70,pages:7}};
 await page.clock.runFor(5100);await expect(page.getByRole('progressbar',{name:'Progresso da extração'})).toHaveAttribute('value','75');
 await page.screenshot({path:'test-results/atualizacao-progresso.png'});
 update={...update,phase:'reconciling',message:'Conferindo entradas, saídas e responsáveis antes de publicar a fila…',progress:{stage:'reconciling',percent:99,listed:70,processed:70,failed:0,total:70,pages:7}};
 await page.clock.runFor(5100);await expect(page.getByRole('region',{name:'Andamento da atualização'}).getByText('Conferindo vínculos e ausências',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Atualizando…'})).toBeDisabled();await expect(page.getByRole('button',{name:'Cancelar atualização'})).toBeVisible();await expect(page.locator('.queue tbody tr')).toHaveCount(Math.min(20,initial.items.length));
 items=initial.items.slice(0,2);update={...update,phase:'complete',message:'Dados atualizados com sucesso.',completedAt:new Date().toISOString(),progress:{stage:'details',percent:100,listed:2,processed:2,failed:0,total:2,pages:1}};
 await page.clock.runFor(5100);await expect(page.locator('.queue tbody tr')).toHaveCount(2);await expect(page.getByText('Dados atualizados com sucesso.',{exact:true})).toBeVisible();expect(starts).toBe(2);await expect(page.getByRole('progressbar',{name:'Progresso da extração'})).toHaveAttribute('value','100');
});

test('retoma detalhes pendentes pela aplicação sem refazer a lista',async({page,request})=>{
 await simulate(request);const snapshot=await(await request.get('/api/queue')).json();
 let items=snapshot.items.map((item:object,index:number)=>({...item,detailStatus:index<2?'pending':'read'}));
 let update={phase:'idle',message:'',progress:{stage:'details',percent:0,listed:2,processed:0,failed:0,total:2,pages:0}};
 await page.route('**/api/queue',route=>route.fulfill({json:{...snapshot,sourceMode:'real',items,update}}));
 let resumes=0;
 await page.route('**/api/collection/details',route=>{
  resumes++;expect(route.request().postDataJSON()).toEqual({});
  update={phase:'details',message:'Lendo detalhes pendentes.',progress:{stage:'details',percent:50,listed:2,processed:1,failed:0,total:2,pages:0}};
  return route.fulfill({status:202,json:update});
 });
 await page.goto('/');await page.getByRole('button',{name:'Ler detalhes pendentes',exact:true}).click();
 await expect(page.getByRole('progressbar',{name:'Progresso da extração'})).toHaveAttribute('value','50');
 items=items.map((item:object)=>({...item,detailStatus:'read'}));update={phase:'complete',message:'Dados atualizados com sucesso.',progress:{stage:'details',percent:100,listed:2,processed:2,failed:0,total:2,pages:0}};
 await expect(page.getByRole('button',{name:'Ler detalhes pendentes',exact:true})).toHaveCount(0);await expect(page.locator('.queue tbody tr')).toHaveCount(20);expect(resumes).toBe(1);
});
