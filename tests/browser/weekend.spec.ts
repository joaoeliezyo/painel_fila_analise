import { test, expect } from '@playwright/test';
import { demoSource } from '../../src/collector/demo.js';
import { type QueueItem, type Snapshot } from '../../src/shared/domain.js';

test('final de semana: lista separada, indicadores, filtros, detalhes e passagem às 8h',async({page})=>{
 const now=new Date('2026-12-05T15:00:00Z');
 const source=demoSource('normal',now);
 const rows=(await source.page(1)).rows.slice(0,3);
 const items:QueueItem[]=await Promise.all(rows.map(async(row,index)=>({
  ...row,analyst:index===1?'Analista exclusivo do fim de semana':'Analista principal',
  detail:{...await source.detail(row),lastMovement:index===2?null:{type:'Recebido em',timestamp:index===0?'04/12/2026 13:30:00':'04/12/2026 14:00:00'}},
  detailStatus:'read',detailError:null,detailReadAt:now.toISOString(),reused:false,
 })));
 const run={id:1,startedAt:now.toISOString(),completedAt:now.toISOString(),status:'complete' as const,total:3,pages:1,error:null,mode:'demo' as const};
 const snapshot:Snapshot={items,run,latestAttempt:run,collecting:false,sourceMode:'demo',timezone:'America/Fortaleza',waitLimitHours:12,serverNow:now.toISOString(),history:[{...run,events:[],mainTotal:2,mainEvents:[]}]};
 await page.clock.install({time:now});await page.clock.pauseAt(now);
 await page.route('**/api/queue',route=>route.fulfill({json:snapshot}));
 await page.goto('/');
 const main=page.locator('#fila'),weekend=page.getByRole('region',{name:'Processos de final de semana',exact:true});
 await expect(main.locator('tbody tr')).toHaveCount(2);
 await expect(weekend.locator('tbody tr')).toHaveCount(1);
 await expect(weekend).toContainText(items[1].protocol);
 await expect(weekend.locator('.wait')).toHaveText('0h 0min');
 const kpis=page.getByRole('region',{name:'Indicadores da fila'});
 await expect(kpis.locator('.kpi').first().locator('strong')).toHaveText('3');
 await expect(kpis.locator('.kpi').filter({hasText:'Mediana da espera'}).locator('strong')).toHaveText('22h 30min');
 await expect(page.locator('.stacked-bars')).not.toContainText('Analista exclusivo do fim de semana');
 await expect(page.locator('.top-waits')).not.toContainText(items[1].protocol);
 await expect(page.getByRole('article',{name:'Persistência dos processos sem movimentação'})).toContainText('Disponível com o histórico de leituras dos processos.');
 await main.getByLabel('Buscar protocolo ou empresa').fill('inexistente');
 await expect(main.locator('tbody tr')).toHaveCount(0);
 await expect(weekend.locator('tbody tr')).toHaveCount(1);
 await weekend.getByRole('button',{name:'Ver detalhes',exact:true}).click();
 await expect(page.getByRole('dialog')).toContainText(items[1].protocol);
 await page.getByRole('button',{name:'Fechar detalhes'}).click();
 await main.getByLabel('Buscar protocolo ou empresa').fill('');
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 snapshot.serverNow='2026-12-07T11:00:00Z';
 await page.clock.runFor(5100);
 await expect(weekend.locator('tbody tr')).toHaveCount(0);
 await expect(main.locator('tbody tr')).toHaveCount(3);
 await expect(kpis.locator('.kpi').first().locator('strong')).toHaveText('3');
});
