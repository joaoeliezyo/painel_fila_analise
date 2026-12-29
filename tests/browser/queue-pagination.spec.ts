import {test,expect} from '@playwright/test';
import {Store} from '../../src/server/store.js';
import {collect} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';

test('fila pagina 20 registros, filtra o conjunto completo e ajusta a página após atualização',async({page})=>{
 const now=new Date('2026-12-03T15:00:00Z');const store=new Store(':memory:');let snapshot;
 try{await collect(store,demoSource('normal',now),now);snapshot={...store.snapshot(),serverNow:now.toISOString()};}finally{store.close();}
 let response={...snapshot,sourceMode:'real'};
 await page.clock.install({time:new Date(+now+7*24*3600000)});
 await page.route('**/api/queue',route=>route.fulfill({json:response}));await page.goto('/');
 const queue=page.locator('#fila');const rows=queue.locator('tbody tr');
 const nav=queue.getByRole('navigation',{name:'Paginação de fila de processos'});
 const next=nav.getByRole('button',{name:'Próxima'}),previous=nav.getByRole('button',{name:'Anterior'});
 await expect(rows).toHaveCount(20);await expect(previous).toBeDisabled();
 await expect(nav).toContainText('Mostrando 1–20 de 70 processos');
 const seen:string[]=[];
 for(let index=0;index<4;index++){
  await expect(nav).toContainText(`Página ${index+1} de 4`);
  await expect(rows).toHaveCount(index===3?10:20);
  seen.push(...await rows.locator('td:first-child > a').allTextContents());
  if(index<3)await next.click();
 }
 expect(seen.length).toBe(70);expect(new Set(seen).size).toBe(70);await expect(next).toBeDisabled();
 await previous.click();await expect(nav).toContainText('Página 3 de 4');
 await page.clock.runFor(5100);await expect(nav).toContainText('Página 3 de 4');
 await queue.getByLabel('Buscar protocolo ou empresa').fill(seen[0]);
 await expect(rows).toHaveCount(1);await expect(rows).toContainText(seen[0]);
 await expect(nav).toContainText('Página 1 de 1');await expect(previous).toBeDisabled();await expect(next).toBeDisabled();
 await queue.getByLabel('Buscar protocolo ou empresa').fill('');await expect(rows).toHaveCount(20);
 await next.click();await next.click();await next.click();await expect(nav).toContainText('Página 4 de 4');
 await page.getByRole('button',{name:'Filtrar fila por Ana Demo',exact:true}).click();
 await expect(rows).toHaveCount(14);await expect(nav).toContainText('Página 1 de 1');
 await expect(queue.getByLabel('Analista',{exact:true})).toHaveValue('Ana Demo');
 await queue.getByLabel('Buscar protocolo ou empresa').fill('DEMO00000001');await expect(rows).toHaveCount(1);
 await page.getByRole('button',{name:'Filtrar fila por Ana Demo',exact:true}).click();
 await expect(rows).toHaveCount(14);await expect(queue.getByLabel('Buscar protocolo ou empresa')).toHaveValue('');
 await queue.getByRole('button',{name:'Limpar filtros'}).click();await expect(rows).toHaveCount(20);
 await next.click();await next.click();await next.click();await expect(nav).toContainText('Página 4 de 4');
 response={...response,items:response.items.slice(0,2)};await page.clock.runFor(5100);
 await expect(rows).toHaveCount(2);await expect(nav).toContainText('Página 1 de 1');
 await queue.getByLabel('Buscar protocolo ou empresa').fill('sem resultados');
 await expect(rows).toHaveCount(0);await expect(nav).toHaveCount(0);
 await expect(queue.getByText('Nenhum processo corresponde aos filtros.')).toBeVisible();
 await queue.getByLabel('Buscar protocolo ou empresa').fill('');
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
