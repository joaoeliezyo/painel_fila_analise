import {test,expect} from '@playwright/test';
import {demoSource} from '../../src/collector/demo.js';
import type {Snapshot,QueueItem} from '../../src/shared/domain.js';

test.use({timezoneId:'UTC'});

test('espera usa o horário do servidor mesmo com relógio local atrasado e alterações no relógio do computador',async({page})=>{
 const server=new Date('2026-12-28T20:37:06Z');
 const source=demoSource('normal',server),row=(await source.page(1)).rows[0];
 const item:QueueItem={...row,protocol:'DEMO00000001',detail:{...await source.detail(row),protocol:'DEMO00000001',process:{'Protocolo REDESIM':'DEMO00000001','Status da Entidade de Registro':'Aguardando Análise Singular'},lastMovement:{type:'Conferido em:',timestamp:'28/12/2026 09:37:06',instant:'2026-12-28T12:37:06.000Z',timezone:'America/Fortaleza'}},detailStatus:'read',detailError:null,detailReadAt:server.toISOString(),reused:false};
 const run={id:1,startedAt:server.toISOString(),completedAt:server.toISOString(),status:'complete' as const,total:1,pages:1,error:null,mode:'real' as const};
 const snapshot:Snapshot={items:[item],run,latestAttempt:run,collecting:false,sourceMode:'real',timezone:'America/Fortaleza',waitLimitHours:null,serverNow:server.toISOString(),history:[]};
 await page.clock.install({time:new Date('2026-12-28T10:37:06Z')});
 await page.clock.pauseAt(new Date('2026-12-28T10:37:06Z'));
 await page.route('**/api/queue',route=>route.fulfill({json:snapshot}));
 await page.goto('/');
 const queue=page.locator('#fila');
 await expect(queue.locator('.wait')).toHaveText('8h 0min');
 await expect(page.locator('.kpi').filter({hasText:'Mediana da espera'}).locator('strong')).toHaveText('8h 0min');
 await queue.locator('.more-filters > summary').click();
 await queue.getByLabel('Faixa de espera').selectOption('Indisponível');await expect(queue.locator('tbody tr')).toHaveCount(0);
 await queue.getByLabel('Faixa de espera').selectOption('Até 12h');await expect(queue.locator('tbody tr')).toHaveCount(1);
 // While the API is unreachable, a computer clock adjustment must not change elapsed waiting time.
 await page.unroute('**/api/queue');
 await page.route('**/api/queue',route=>route.abort());
 await page.clock.setSystemTime(new Date('2026-12-20T10:37:06Z'));
 // Keep the current snapshot until the next poll while checking the one-second tick.
 await page.clock.runFor(1000);await expect(queue.locator('.wait')).toHaveText('8h 0min');
 // A new server sample must resynchronize the wait across the overnight pause.
 await page.unroute('**/api/queue');snapshot.serverNow='2026-12-29T14:37:06Z';
 await page.route('**/api/queue',route=>route.fulfill({json:snapshot}));
 await page.clock.runFor(5100);
 await expect(queue.locator('tbody tr')).toHaveCount(0);
 await queue.getByLabel('Faixa de espera').selectOption('12 a 24h');await expect(queue.locator('.wait')).toHaveText('12h 0min');
});
