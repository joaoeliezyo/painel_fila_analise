import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';

test('ícones usam versão do conteúdo e continuam disponíveis offline sem reaproveitar o favicon antigo',async({page,context,request})=>{
 await page.goto('/');
 const favicon=await page.locator('link[rel="icon"]').getAttribute('href');
 const touchIcon=await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
 const manifestUrl=await page.locator('link[rel="manifest"]').getAttribute('href');
 expect(favicon).toMatch(/^\/icon\.svg\?v=[a-f0-9]{12}$/);
 expect(touchIcon).toMatch(/^\/icon-192\.png\?v=[a-f0-9]{12}$/);
 expect(manifestUrl).toMatch(/^\/manifest\.webmanifest\?v=[a-f0-9]{12}$/);
 const manifestResponse=await request.get(manifestUrl!);
 expect(manifestResponse.ok()).toBe(true);
 const manifest=await manifestResponse.json();
 const urls=[...new Set<string>([favicon!,touchIcon!,manifestUrl!,...manifest.icons.map((icon:{src:string})=>icon.src)])];
 const expected=new Map<string,string>();
 for(const url of urls){
  const response=await request.get(url);expect(response.ok()).toBe(true);
  const digest=createHash('sha256').update(await response.body()).digest('hex').slice(0,12);
  expect(new URL(url,'https://example.test').searchParams.get('v')).toBe(digest);
  expected.set(url,digest);
 }
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await page.reload();
 await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
 expect(await page.evaluate(async()=>(await navigator.serviceWorker.ready).updateViaCache)).toBe('none');
 await page.evaluate(async()=>{
  const name=(await caches.keys()).find(name=>name.startsWith('sigfacil-shell-'))!;
  const cache=await caches.open(name);
  await cache.put('/icon.svg',new Response('<svg xmlns="http://www.w3.org/2000/svg"><text>Ícone antigo</text></svg>',{headers:{'Content-Type':'image/svg+xml'}}));
 });
 await context.setOffline(true);
 try{
  for(const url of urls){
   const bytes=await page.evaluate(async url=>{const response=await fetch(url);if(!response.ok)throw new Error('Ícone indisponível');return [...new Uint8Array(await response.arrayBuffer())];},url);
   expect(createHash('sha256').update(Buffer.from(bytes)).digest('hex').slice(0,12)).toBe(expected.get(url));
  }
 }finally{await context.setOffline(false);}
});
