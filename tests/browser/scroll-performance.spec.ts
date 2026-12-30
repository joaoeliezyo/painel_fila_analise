import {test,expect} from '@playwright/test';
import {demoSource} from '../../src/collector/demo.js';
import type {QueueItem,Snapshot} from '../../src/shared/domain.js';

test('rolagem dos gráficos permanece estável durante ticks e polling sem recriar milhares de formatadores',async({page})=>{
 const now=new Date('2026-12-28T21:37:06Z'),source=demoSource('normal',now),sample=(await source.page(1)).rows[0],detail=await source.detail(sample);
 const formatter=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Fortaleza',dateStyle:'short',timeStyle:'medium'});
 const items:QueueItem[]=Array.from({length:240},(_,index)=>{
  const protocol=`DEMO${String(index+1).padStart(8,'0')}`,instant=new Date(+now-8*3600000-index*60000);
  return {...sample,protocol,analyst:`Analista ${String(index%30+1).padStart(2,'0')}`,detail:{...detail,protocol,process:{'Protocolo REDESIM':protocol,'Ato/eventos':'Alteração'},lastMovement:{type:'Conferido em:',timestamp:formatter.format(instant).replace(',',''),instant:instant.toISOString(),timezone:'America/Fortaleza'}},detailStatus:'read',detailError:null,detailReadAt:now.toISOString(),reused:false};
 });
 const run={id:1,startedAt:now.toISOString(),completedAt:now.toISOString(),status:'complete' as const,total:240,pages:24,error:null,mode:'real' as const};
 const snapshot:Snapshot={items,run,latestAttempt:run,collecting:false,sourceMode:'real',timezone:'America/Fortaleza',waitLimitHours:null,serverNow:now.toISOString(),history:[]};
 await page.addInitScript(()=>{
  const state=window as unknown as {formatterConstructions:number};state.formatterConstructions=0;
  const Original=Intl.DateTimeFormat;
  Intl.DateTimeFormat=new Proxy(Original,{construct(target,args,newTarget){state.formatterConstructions++;return Reflect.construct(target,args,newTarget);}});
 });
 await page.route('**/api/queue',route=>route.fulfill({json:snapshot}));await page.goto('/');
 const list=page.locator('.workload-list');await expect(list.locator('li')).toHaveCount(30);
 await list.evaluate(element=>{element.scrollTop=170;});
 const before=await page.evaluate(()=>(window as unknown as {formatterConstructions:number}).formatterConstructions);
 // Measure real rendering across six timer ticks and an API polling interval.
 await page.waitForTimeout(6200);
 const created=await page.evaluate(start=>(window as unknown as {formatterConstructions:number}).formatterConstructions-start,before);
 expect(created,'Atualizações de tempo e respostas idênticas da API devem reaproveitar cálculos de fuso').toBeLessThan(250);
 expect(await list.evaluate(element=>element.scrollTop)).toBe(170);
 await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill('DEMO00000001');
 await expect(page.locator('#fila tbody tr .wait')).toHaveText('7h 22min');
});
