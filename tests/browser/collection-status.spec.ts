import {test,expect} from '@playwright/test';
import {Store} from '../../src/server/store.js';
import {collect,type Source} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';
import type {Snapshot,Run} from '../../src/shared/domain.js';

test('header mostra horário e indicador com falha no hover ou foco, sem manter erros antigos',async({page})=>{
 const now=new Date('2026-12-28T15:00:00Z'),base=demoSource('normal',now),rows=(await base.page(1)).rows.slice(0,1);
 const store=new Store(':memory:');let response:Snapshot;
 try{const source:Source={mode:'demo',page:async number=>({number,total:1,rows,hasNext:false}),detail:row=>base.detail(row)};await collect(store,source,now);response={...store.snapshot(),serverNow:now.toISOString(),sourceMode:'real'};}finally{store.close();}
 await page.clock.install({time:now});await page.clock.pauseAt(now);
 await page.route('**/api/queue',route=>route.fulfill({json:response}));await page.goto('/');
 const header=page.getByRole('region',{name:'Estado da coleta'}),timestamp=header.locator('.collection-status > time');
 await expect(header.getByText('Atualizado',{exact:true})).toHaveCount(0);
 await expect(timestamp).toHaveAttribute('datetime',now.toISOString());await expect(timestamp).toContainText('12:00:00');
 await expect(header.getByRole('button',{name:'Atualização concluída',exact:true}).locator('.status')).toHaveCSS('background-color','rgb(74, 222, 128)');
 const failure='Sessão expirada ao consultar a fila.';
 response={...response,serverNow:'2026-12-28T16:00:00Z',latestAttempt:{...response.run!,id:2,status:'incomplete',startedAt:'2026-12-28T15:59:00Z',completedAt:'2026-12-28T16:00:00Z',error:failure},update:{phase:'failed',message:failure,startedAt:'2026-12-28T15:59:00Z',completedAt:'2026-12-28T16:00:00Z'}};
 await page.clock.runFor(5100);
 let indicator=header.getByRole('button',{name:'Falha na atualização',exact:true});
 await expect(indicator.locator('.status')).toHaveCSS('background-color','rgb(248, 113, 113)');
 await indicator.hover();const tooltip=header.getByRole('tooltip');await expect(tooltip).toBeVisible();await expect(tooltip).toContainText(failure);
 await expect(tooltip.locator('time')).toHaveAttribute('datetime','2026-12-28T16:00:00Z');
 await expect(timestamp).toHaveAttribute('datetime',now.toISOString());
 response={...response,collecting:true,update:{phase:'preparing',message:'Preparando uma nova atualização.',startedAt:'2026-12-28T16:01:00Z',completedAt:null}};
 await page.clock.runFor(5100);await expect(header.getByRole('button',{name:'Atualização em andamento',exact:true})).toBeVisible();
 await header.getByRole('button',{name:'Atualização em andamento',exact:true}).hover();await expect(tooltip).not.toContainText(failure);
 const success:Run={...response.run!,id:3,startedAt:'2026-12-28T16:58:00Z',completedAt:'2026-12-28T17:00:00Z'};
 response={...response,collecting:false,run:success,latestAttempt:success,serverNow:success.completedAt!,update:{phase:'complete',message:'Dados atualizados com sucesso.',startedAt:success.startedAt,completedAt:success.completedAt}};
 await page.clock.runFor(5100);await expect(header.getByRole('button',{name:'Atualização concluída',exact:true})).toBeVisible();
 await expect(timestamp).toHaveAttribute('datetime',success.completedAt!);
 // Authentication can fail before the collector creates a new run.
 response={...response,serverNow:'2026-12-28T18:01:00Z',update:{phase:'failed',message:'Autenticação não concluída.',startedAt:'2026-12-28T18:00:00Z',completedAt:'2026-12-28T18:01:00Z'}};
 await page.clock.runFor(5100);await page.mouse.move(0,0);
 indicator=header.getByRole('button',{name:'Falha na atualização',exact:true});await indicator.focus();
 await expect(tooltip).toBeVisible();await expect(tooltip).toContainText('Autenticação não concluída.');
 await indicator.press('Escape');await expect(tooltip).toBeHidden();
 // A newer collection can be completed by the CLI while the controller still holds its old failure.
 const newer:Run={...success,id:4,startedAt:'2026-12-28T18:58:00Z',completedAt:'2026-12-28T19:00:00Z'};
 response={...response,run:newer,latestAttempt:newer,serverNow:newer.completedAt!};
 await page.clock.runFor(5100);await expect(header.getByRole('button',{name:'Atualização concluída',exact:true})).toBeVisible();
 await expect(timestamp).toHaveAttribute('datetime',newer.completedAt!);
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
