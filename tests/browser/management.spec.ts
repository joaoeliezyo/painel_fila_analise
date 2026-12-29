import {test,expect} from '@playwright/test';
import {Store} from '../../src/server/store.js';
import {collect,type Source} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';

test('gráficos da diretoria mostram persistência confirmada e abrem protocolos para distribuição',async({page})=>{
 const first=new Date('2026-12-28T15:00:00Z'),second=new Date('2026-12-29T04:00:00Z');
 const base=demoSource('normal',first),rows=(await base.page(1)).rows.slice(0,5).map((row,index)=>({...row,analyst:index<2?'Ana':index===3?'':'Bruno'}));
 const store=new Store(':memory:');let changed=false;let snapshot;
 const source:Source={mode:'demo',page:async number=>({number,total:5,rows,hasNext:false}),detail:async row=>{
  const index=rows.findIndex(item=>item.protocol===row.protocol);const detail=await base.detail(row);
  return {...detail,process:{...detail.process,'Ato/eventos':index<2?'Alteração':'Constituição'},lastMovement:index===4?null:{type:'Conferido em:',timestamp:index===2&&changed?'28/12/2026 19:00:00':index===3?'25/12/2026 13:00:00':'28/12/2026 08:00:00'}};
 }};
 try{await collect(store,source,first);changed=true;await collect(store,source,second);snapshot={...store.snapshot(),serverNow:second.toISOString()};}finally{store.close();}
 await page.clock.install({time:second});
 await page.route('**/api/queue',route=>route.fulfill({json:{...snapshot,sourceMode:'real'}}));await page.goto('/');
 const persistence=page.getByRole('article',{name:'Persistência dos processos sem movimentação'});
 const distribution=page.getByRole('article',{name:'Processos para distribuição ou redistribuição'});
 const workload=page.getByRole('article',{name:'Carga × espera por analista'});
 await expect(page.locator('.charts > article')).toHaveCount(6);
 await expect(page.getByRole('heading',{name:'Evolução do tamanho da fila',exact:true})).toHaveCount(0);
 await expect(persistence).toContainText('3 processos sem mudança observada');
 await expect(persistence).toContainText('1 primeira(s) leitura(s)');
 await expect(persistence).toContainText('1 sem leitura válida');
 await persistence.getByRole('button',{name:'Ver 3 processos sem mudança observada'}).click();
 const selection=page.locator('#processos-grafico');await expect(selection.locator('tbody tr')).toHaveCount(3);
 await expect(selection).not.toContainText(rows[2].protocol);
 await distribution.getByRole('button',{name:'Ana · 12 a 24h: 2 processos',exact:true}).click();
 await expect(selection.locator('tbody tr')).toHaveCount(2);await expect(selection).toContainText(rows[0].protocol);
 await selection.locator('tbody tr').first().getByRole('button',{name:'Ver detalhes',exact:true}).click();
 await expect(page.getByRole('dialog')).toContainText(rows[0].protocol);await page.getByRole('button',{name:'Fechar detalhes'}).click();
 await distribution.getByLabel('Ato/evento').selectOption('Constituição');
 await expect(distribution.getByRole('button',{name:'Ana · 12 a 24h: 2 processos',exact:true})).toHaveCount(0);
 await distribution.getByRole('button',{name:'Sem analista atribuído · 72h ou mais: 1 processo',exact:true}).click();
 await expect(selection.locator('tbody tr')).toHaveCount(1);await expect(selection).toContainText(rows[3].protocol);
 await workload.getByRole('button',{name:'Ana: 2 processos · maior espera 17h 0min',exact:true}).first().click();
 await expect(selection.locator('tbody tr')).toHaveCount(2);
 await expect(workload).toContainText('Bruno');await expect(workload).toContainText('1 de 2 com espera válida');
 await expect(page.locator('.kpi').filter({hasText:'Maior espera'})).toContainText(rows[3].protocol);
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/diretoria-mobile.png',fullPage:true});
});
