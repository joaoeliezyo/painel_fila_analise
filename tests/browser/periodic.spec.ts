import { test,expect } from '@playwright/test';
import { collect,type Source } from '../../src/collector/collector.js';
import { ReadFailure } from '../../src/collector/errors.js';
import { demoSource } from '../../src/collector/demo.js';
import { Store } from '../../src/server/store.js';

test('painel remove ausentes na primeira consulta e mostra falhas da consulta atual',async({page})=>{
 const now=new Date('2026-12-03T15:00:00Z');const base=demoSource('normal',now);const rows=(await base.page(1)).rows.slice(0,2);
 const store=new Store(':memory:');let snapshot;
 try{
  let current=rows;
  const source:Source={mode:'demo',page:async number=>({number,total:current.length,rows:current,hasNext:false}),detail:row=>base.detail(row)};
  await collect(store,source,now);current=rows.slice(0,1);
  source.detail=async()=>{throw new ReadFailure('requirements','timeout');};
  await collect(store,source,new Date(+now+3600000));snapshot={...store.snapshot(),serverNow:now.toISOString()};
 }finally{store.close();}
 await page.clock.install({time:new Date(+now+3600000)});
 await page.route('**/api/queue',route=>route.fulfill({json:{...snapshot,sourceMode:'real'}}));
 let starts=0;
 await page.route('**/api/collection',route=>{starts++;return route.fulfill({status:202,json:{}});});
 await page.goto('/');
 await expect(page.getByText('Atualizações manuais durante os testes.',{exact:false})).toHaveCount(0);
 await expect(page.locator('#fila tbody tr')).toHaveCount(1);
 await expect(page.locator('#fila tbody')).not.toContainText(rows[1].protocol);
 await expect(page.locator('.kpi').first().locator('strong')).toHaveText('1');
 await page.locator('#informacoes-painel > summary').click();
 const region=page.getByRole('region',{name:'Diagnóstico das coletas'});
 await region.locator('summary').click();
 await expect(region.locator('tbody tr')).toHaveCount(2);
 await expect(region.locator('tbody tr').first()).toContainText('Exigência: Tempo de espera excedido.');
 await expect(region.locator('tbody tr').first()).toContainText(rows[0].protocol);
 await page.clock.runFor(6000);expect(starts).toBe(0);
 await page.getByRole('button',{name:'Atualizar dados',exact:true}).click();expect(starts).toBe(1);
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/coleta-periodica-mobile.png',fullPage:true});
});

test('detalhe parcial mostra Empresa pendente, andamento disponível e datas por seção',async({page})=>{
 const now=new Date('2026-12-03T15:00:00Z'),base=demoSource('normal',now),rows=(await base.page(1)).rows.slice(0,1);
 const store=new Store(':memory:');let snapshot;
 try{
  const source:Source={mode:'demo',page:async number=>({number,total:1,rows,hasNext:false}),detail:async row=>({...await base.detail(row),company:{state:'unavailable',fields:[]},sectionStates:{company:{state:'failed',error:{kind:'timeout',message:'Dados da Empresa: Tempo de espera excedido.',operation:'wait'}},history:{state:'read'},requirements:{state:'empty'},assignments:{state:'read'}}})};
  await collect(store,source,now);snapshot={...store.snapshot(),serverNow:now.toISOString()};
 }finally{store.close();}
 await page.clock.install({time:now});await page.route('**/api/queue',route=>route.fulfill({json:{...snapshot,sourceMode:'real'}}));await page.goto('/');
 await page.getByRole('button',{name:'Leitura parcial · ver'}).click();
 const dialog=page.getByRole('dialog');await expect(dialog).toContainText('Dados da Empresa pendentes de leitura.');
 await expect(dialog).toContainText('Conferido em');await expect(dialog).toContainText('Dados fixos pendentes de validação.');
 await expect(dialog.getByText('Leitura desta seção:',{exact:false})).toHaveCount(2);
 await expect(dialog.getByRole('button',{name:'Tentar ler este detalhe'})).toBeVisible();
});

test('avisos somem durante a atualização e voltam somente para pendências da última tentativa',async({page})=>{
 const store=new Store(':memory:');const now=new Date('2026-12-03T15:00:00Z');let snapshot;
 try{await collect(store,demoSource('detail-error',now),now);snapshot={...store.snapshot(),serverNow:now.toISOString()};}finally{store.close();}
 let response={...snapshot,sourceMode:'real'};
 await page.clock.install({time:now});
 await page.route('**/api/queue',route=>route.fulfill({json:response}));await page.goto('/');
 await expect(page.locator('main > .notice.warning')).not.toHaveCount(0);
 await page.locator('#informacoes-painel > summary').click();
 await expect(page.getByRole('region',{name:'Diagnóstico das coletas'})).toBeVisible();
 expect(await page.locator('main > section').last().getAttribute('id')).toBe('fila');
 await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill(response.items.find(item=>item.detailStatus==='failed')!.protocol);
 await page.locator('#fila').getByRole('button',{name:'Falha · tentar ler'}).first().click();
 await expect(page.getByRole('dialog').locator('.notice.warning')).not.toHaveCount(0);
 response={...response,collecting:true};await page.clock.runFor(5100);
 await expect(page.locator('main > .notice.warning')).toHaveCount(0);
 await expect(page.getByRole('dialog').locator('.notice.warning')).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Diagnóstico das coletas'})).toHaveCount(0);
 response={...response,collecting:false};await page.clock.runFor(5100);
 await expect(page.locator('main > .notice.warning')).not.toHaveCount(0);
 await expect(page.getByRole('dialog').locator('.notice.warning')).not.toHaveCount(0);
 await page.getByRole('button',{name:'Fechar detalhes'}).click();
 // A failed new attempt must not show warnings or diagnostics from the published run.
 response={...response,latestAttempt:{...response.latestAttempt!,id:response.latestAttempt!.id+1,status:'incomplete',error:'Falha da última tentativa'}};
 await page.clock.runFor(5100);
 await expect(page.locator('main > .notice.warning')).toHaveCount(1);
 await expect(page.locator('main > .notice.warning')).toContainText('Falha da última tentativa');
 await expect(page.getByRole('region',{name:'Diagnóstico das coletas'})).toHaveCount(0);
 response={...response,latestAttempt:response.run,diagnostics:[],run:{...response.run!,detailWarning:null}};
 await page.clock.runFor(5100);await expect(page.locator('main > .notice.warning')).toHaveCount(0);
});

test('KPI e tabela substituem 178 protocolos pelos 145 da consulta mais recente',async({page})=>{
 const now=new Date('2026-12-03T15:00:00Z'),base=demoSource('normal',now),sample=(await base.page(1)).rows[0];
 const all=Array.from({length:178},(_,index)=>({...sample,protocol:`DEMO${String(index+1).padStart(8,'0')}`}));
 const store=new Store(':memory:');let current=all;let response:ReturnType<Store['snapshot']>;
 try{
  const source:Source={mode:'demo',page:async number=>({number,total:current.length,rows:current.slice((number-1)*10,number*10),hasNext:number*10<current.length,confirmedEmpty:!current.length}),detail:row=>base.detail(row)};
  await collect(store,source,now);response={...store.snapshot(),serverNow:now.toISOString()};
  await page.clock.install({time:new Date(+now+7*24*3600000)});
  await page.route('**/api/queue',route=>route.fulfill({json:{...response,sourceMode:'real'}}));await page.goto('/');
  const total=page.locator('.kpi').filter({has:page.getByRole('heading',{name:'Total na fila',exact:true})}).locator('strong');
  await expect(total).toHaveText('178');
  current=all.slice(33);await collect(store,source,new Date(+now+3600000));response={...store.snapshot(),serverNow:now.toISOString()};
  await page.clock.runFor(5100);await expect(total).toHaveText('145');
  await expect(page.locator('#fila').getByRole('navigation')).toContainText('de 145 processos');
  await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill(all[0].protocol);
  await expect(page.locator('#fila tbody tr')).toHaveCount(0);
  current=[];await collect(store,source,new Date(+now+7200000));response={...store.snapshot(),serverNow:now.toISOString()};
  await page.clock.runFor(5100);await expect(total).toHaveText('0');
 }finally{store.close();}
});
