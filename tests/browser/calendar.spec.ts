import {test,expect} from '@playwright/test';
import {demoSource} from '../../src/collector/demo.js';
import {DEFAULT_CALENDAR} from '../../src/shared/calendar.js';
import type {Snapshot} from '../../src/shared/domain.js';

test('calendário da API rege tabela, indicadores, faixas, gráficos e botão no topo do detalhe',async({page})=>{
 const now=new Date('2026-12-08T13:00:00Z');
 const source=demoSource('normal',now),row=(await source.page(1)).rows[0];
 const item={...row,detail:{...await source.detail(row),lastMovement:{type:'Recebido em',timestamp:'04/12/2026 16:00:00'}},detailStatus:'read' as const,detailError:null,detailReadAt:now.toISOString(),reused:false};
 const run={id:1,startedAt:now.toISOString(),completedAt:now.toISOString(),status:'complete' as const,total:1,pages:1,error:null,mode:'demo' as const};
 const snapshot:Snapshot={items:[item],run,latestAttempt:run,collecting:false,sourceMode:'demo',timezone:'America/Fortaleza',calendar:{...DEFAULT_CALENDAR,holidays:['2026-12-07']},waitLimitHours:null,serverNow:now.toISOString(),history:[]};
 await page.clock.install({time:now});await page.clock.pauseAt(now);
 await page.route('**/api/queue',route=>route.fulfill({json:snapshot}));
 await page.goto('/');
 await expect(page.locator('#fila .wait')).toHaveText('4h 0min');
 await expect(page.locator('.kpi').filter({hasText:'Maior espera'}).locator('strong')).toHaveText('4h 0min');
 await expect(page.locator('.top-waits strong')).toHaveText('4h 0min');
 await page.locator('#fila .more-filters summary').click();
 await page.locator('#fila').getByLabel('Faixa de espera',{exact:true}).selectOption('12 a 24h');
 await expect(page.locator('#fila tbody tr')).toHaveCount(0);
 await page.locator('#fila').getByLabel('Faixa de espera',{exact:true}).selectOption('Até 12h');
 await page.locator('#fila').getByRole('button',{name:'Ver detalhes',exact:true}).click();
 const link=page.getByRole('dialog').locator('header').getByRole('link',{name:'Abrir protocolo no SIGFÁCIL'});
 await expect(link).toHaveAttribute('href',item.url);
 await expect(link).toHaveCSS('background-color','rgb(22, 66, 139)');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});
  await expect(link).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});
