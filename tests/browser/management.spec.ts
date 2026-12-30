import {test,expect} from '@playwright/test';
import {Store} from '../../src/server/store.js';
import {collect,type Source} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';

test('gráficos reorganizados filtram a única fila, usam nomes e mantêm detalhes legíveis',async({page})=>{
 const first=new Date('2026-12-28T15:00:00Z'),second=new Date('2026-12-29T04:00:00Z');
 const base=demoSource('normal',first),rows=(await base.page(1)).rows.slice(0,5).map((row,index)=>({...row,analyst:index<2?'Ana':index===3?'':'Bruno'}));
 const store=new Store(':memory:');let changed=false;let snapshot;
 const source:Source={mode:'demo',page:async number=>({number,total:5,rows,hasNext:false}),detail:async row=>{
  const index=rows.findIndex(item=>item.protocol===row.protocol),detail=await base.detail(row);
  return {...detail,process:{...detail.process,'Ato/eventos':index<2?'Alteração':'Constituição'},lastMovement:index===4?null:{type:'Conferido em:',timestamp:index===2&&changed?'28/12/2026 17:00:00':index===3?'25/12/2026 13:00:00':'28/12/2026 08:00:00'}};
 }};
 try{await collect(store,source,first);changed=true;await collect(store,source,second);snapshot={...store.snapshot(),serverNow:second.toISOString()};}finally{store.close();}
 await page.clock.install({time:second});await page.route('**/api/queue',route=>route.fulfill({json:{...snapshot,sourceMode:'real'}}));await page.goto('/');
 await expect(page.locator('.charts > article')).toHaveCount(4);
 await expect(page.getByRole('heading',{name:'Processos para distribuição ou redistribuição',exact:true})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Persistência dos processos sem movimentação',exact:true})).toHaveCount(0);
 await expect(page.locator('.institutional-footer').getByRole('heading',{name:'Nossos Sites'})).toBeVisible();
 const workload=page.getByRole('article',{name:'Carga × espera por analista'});
 await expect(workload.locator('.workload-y-tick text')).toHaveText(['00h','04h','08h','12h']);
 await expect(workload.locator('.workload-x-tick')).toHaveText(['0','2']);
 await expect(workload.locator('.point-number')).toHaveCount(0);
 await expect(workload.locator('.workload-list b')).toHaveCount(0);
 await expect(workload.locator('.workload-list')).toContainText('Ana');await expect(workload.locator('.workload-list')).toContainText('Bruno');
 const queue=page.locator('#fila');
 await workload.getByRole('button',{name:'Ana: 2 processos · maior espera 10h 0min',exact:true}).first().click();
 await expect(queue.getByLabel('Analista',{exact:true})).toHaveValue('Ana');await expect(queue.locator('tbody tr')).toHaveCount(2);
 await expect(page.locator('#processos-grafico')).toHaveCount(0);await expect(page.locator('main .queue')).toHaveCount(1);
 await queue.getByRole('button',{name:'Limpar filtros'}).click();await expect(queue.locator('tbody tr')).toHaveCount(5);
 await workload.getByRole('button',{name:'Bruno: 2 processos · maior espera 1h 0min',exact:true}).first().click();
 await expect(queue.getByLabel('Analista',{exact:true})).toHaveValue('Bruno');await expect(queue.locator('tbody tr')).toHaveCount(2);
 await page.getByRole('button',{name:'Filtrar fila por Sem analista atribuído',exact:true}).click();
 await expect(queue.locator('tbody tr')).toHaveCount(1);await expect(queue).toContainText(rows[3].protocol);
 await queue.getByRole('button',{name:'Ver detalhes',exact:true}).click();
 const dialog=page.getByRole('dialog');await expect(dialog).toContainText(rows[3].protocol);
 await expect(dialog.locator('.detail-overview-grid > section')).toHaveCount(2);
 await expect(dialog.locator('.detail-data-grid > section')).toHaveCount(2);
 await expect(dialog.getByRole('link',{name:'Abrir protocolo no SIGFÁCIL'})).toBeVisible();
 await page.screenshot({path:'test-results/modal-legivel-desktop.png'});
 await page.setViewportSize({width:390,height:844});
 expect(await dialog.locator('.detail-body').evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
 await dialog.locator('.detail-body').evaluate(element=>{element.scrollTop=element.scrollHeight;});
 await expect(dialog.getByRole('button',{name:'Fechar detalhes'})).toBeVisible();
 await page.screenshot({path:'test-results/modal-legivel-mobile.png'});
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/graficos-reorganizados-mobile.png',fullPage:true});
});
