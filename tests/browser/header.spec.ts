import {test,expect} from '@playwright/test';
import {Store} from '../../src/server/store.js';
import {collect,type Source} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';
import type {Snapshot} from '../../src/shared/domain.js';

test('header fixo mantém logo de 60px, navegação central e ações à direita sem cobrir o conteúdo',async({page})=>{
 const now=new Date('2026-12-28T15:00:00Z'),base=demoSource('normal',now),rows=(await base.page(1)).rows.slice(0,5);
 const store=new Store(':memory:');let response:Snapshot;
 try{const source:Source={mode:'demo',page:async number=>({number,total:5,rows,hasNext:false}),detail:row=>base.detail(row)};await collect(store,source,now);const snapshot=store.snapshot();response={...snapshot,items:snapshot.items.map((item,index)=>index===4?{...item,detail:null,detailStatus:'review' as const}:item),serverNow:now.toISOString(),sourceMode:'real'};}finally{store.close();}
 await page.setViewportSize({width:1440,height:900});
 await page.route('**/api/queue',route=>route.fulfill({json:response}));
 let starts=0;
 await page.route('**/api/collection',route=>{starts++;response={...response,collecting:true,update:{phase:'preparing',message:'Preparando atualização.',startedAt:now.toISOString(),completedAt:null}};return route.fulfill({status:202,json:{}});});
 await page.route('**/api/collection/cancel',route=>{response={...response,collecting:false,update:{phase:'cancelled',message:'Atualização cancelada.',startedAt:now.toISOString(),completedAt:now.toISOString()}};return route.fulfill({status:202,json:{}});});
 await page.goto('/');
 const header=page.locator('.institutional-header'),logo=header.locator('.brand img'),nav=header.getByRole('navigation',{name:'Navegação'}),collection=header.getByRole('region',{name:'Estado da coleta'});
 await expect(page.locator('#fila tbody tr')).toHaveCount(4);
 expect(await header.evaluate(element=>getComputedStyle(element).position)).toBe('fixed');
 expect((await logo.boundingBox())!.width).toBeCloseTo(60,0);
 await expect(nav.locator('a[href="#fila"]')).toHaveText('Fila de processos');
 await expect(nav.locator('a[href="#outros-processos"]')).toHaveText('Outros processos');
 for(const width of [1440,1280,1024,768,620,390,360,320]){
  await page.setViewportSize({width,height:900});
  const positions=await nav.locator('a').evaluateAll(links=>links.map(link=>link.getBoundingClientRect().y));
  expect(Math.max(...positions)-Math.min(...positions),`Menu deve permanecer em uma linha a ${width}px`).toBeLessThan(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.setViewportSize({width:1440,height:900});
 const navigation=await nav.boundingBox(),actions=await collection.boundingBox();
 expect(Math.abs(navigation!.x+navigation!.width/2-720)).toBeLessThan(8);
 expect(actions!.x).toBeGreaterThan(navigation!.x+navigation!.width);
 expect(1440-actions!.x-actions!.width).toBeLessThan(45);
 const withOthers=response;
 response={...response,items:response.items.filter(item=>item.detailStatus!=='review')};
 await page.reload();await expect(nav.locator('a')).toHaveCount(3);
 const withoutOthers=await nav.boundingBox();
 expect(Math.abs(withoutOthers!.x+withoutOthers!.width/2-720)).toBeLessThan(8);
 response=withOthers;
 await page.reload();await expect(nav.locator('a')).toHaveCount(4);
 for(const href of ['#graficos','#outros-processos','#inicio','#fila']){
  const link=nav.locator(`a[href="${href}"]`);await link.click();
  await expect(link).toHaveClass('active');await expect(link).toHaveAttribute('aria-current','location');
  await expect(link).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(nav.locator('a.active')).toHaveCount(1);
 }
 await expect(page.locator('#outros-processos')).toHaveAttribute('open','');
 await expect.poll(async()=>{const h=await header.boundingBox(),q=await page.locator('#fila').boundingBox();return q!.y>=h!.y+h!.height-1&&q!.y<h!.height+50;}).toBe(true);
 expect((await header.boundingBox())!.y).toBeCloseTo(0,0);
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>window.scrollTo(0,0));
 expect((await logo.boundingBox())!.width).toBeCloseTo(60,0);
 await expect.poll(async()=>{const h=await header.boundingBox(),main=await page.locator('main').boundingBox();return main!.y>=h!.height-1;}).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await collection.getByRole('button',{name:'Atualizar dados',exact:true}).click();expect(starts).toBe(1);
 await expect(collection.getByRole('button',{name:'Atualizando…'})).toBeDisabled();
 await collection.getByRole('button',{name:'Cancelar atualização'}).click();
 await expect(collection.getByRole('button',{name:'Atualizar dados',exact:true})).toBeEnabled();
 await page.screenshot({path:'test-results/header-fixo-mobile.png'});
 await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:'test-results/header-fixo-desktop.png'});
});
