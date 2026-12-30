import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from '@playwright/test';
import {Store} from '../src/server/store.ts';
import {collect} from '../src/collector/collector.ts';
import {demoSource} from '../src/collector/demo.ts';

// Banco temporário exclusivo: este comando nunca abre data/real.sqlite nem lê credenciais.
const directory=mkdtempSync(join(tmpdir(),'painel-screenshots-'));
const database=join(directory,'demo.sqlite');
const output=resolve(process.argv[2]||'docs/screenshots');
const instant=new Date('2026-12-29T15:00:00.000Z');
const port=process.env.SCREENSHOT_PORT||'3003',base=`http://127.0.0.1:${port}`;
let server,browser;
try{
 mkdirSync(output,{recursive:true});
 const store=new Store(database);
 try{await collect(store,demoSource('normal',instant),instant);}finally{store.close();}
 server=spawn(process.execPath,['--import','tsx','src/server/index.ts'],{env:{...process.env,HOST:'127.0.0.1',PORT:port,SIGFACIL_PROFILE:'demo',DATABASE_PATH:database},stdio:['ignore','ignore','pipe']});
 let serverError='';server.stderr.on('data',chunk=>{serverError+=chunk;});
 let ready=false;
 for(let attempt=0;attempt<100;attempt++){
  if(server.exitCode!==null)throw new Error(`Servidor de demonstração encerrado: ${serverError}`);
  try{const response=await fetch(base+'/api/health');if(response.ok){ready=true;break;}}catch{}
  await delay(100);
 }
 assert(ready,'Servidor de demonstração indisponível');
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
 const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==base){await route.abort();return;}
  if(url.pathname==='/api/queue'){
   const response=await route.fetch(),snapshot=await response.json();
   assert.equal(snapshot.sourceMode,'demo');assert.equal(snapshot.items.length,70);
   assert(snapshot.items.every(item=>/^DEMO\d{8}$/.test(item.protocol)&&item.company.startsWith('Empresa Fictícia ')));
   await route.fulfill({response,json:{...snapshot,serverNow:instant.toISOString()}});return;
  }
  await route.continue();
 });
 const page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base);await page.locator('#fila tbody tr').first().waitFor();await page.evaluate(()=>document.fonts.ready);
 assert.equal(await page.locator('.badge').textContent(),'Demonstração · dados fictícios');
 const queueTop=(await page.locator('#fila').boundingBox()).y;
 await page.setViewportSize({width:1440,height:Math.ceil(queueTop)-16});
 await page.screenshot({path:join(output,'visao-geral-desktop.png'),animations:'disabled'});

 await page.locator('nav[aria-label="Navegação"] a[href="#fila"]').click();
 await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill('Empresa Fictícia 00');
 await page.waitForFunction(()=>document.querySelectorAll('#fila tbody tr').length===9);
 const height=(await page.locator('#fila').boundingBox()).height+(await page.locator('.institutional-header').boundingBox()).height+48;
 await page.setViewportSize({width:1440,height:Math.ceil(height)});
 await page.locator('nav[aria-label="Navegação"] a[href="#fila"]').click();
 await page.screenshot({path:join(output,'fila-desktop.png'),animations:'disabled'});

 await page.setViewportSize({width:1440,height:1100});
 await page.locator('#fila tbody tr').filter({has:page.getByRole('link',{name:'DEMO00000001',exact:true})}).getByRole('button',{name:'Ver detalhes',exact:true}).click();
 await page.getByRole('dialog').waitFor();
 await page.screenshot({path:join(output,'detalhes-desktop.png'),animations:'disabled'});
 await page.getByRole('button',{name:'Fechar detalhes'}).click();

 await page.setViewportSize({width:390,height:844});await page.goto(base);
 await page.locator('#fila tbody tr').first().waitFor();await page.evaluate(()=>document.fonts.ready);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:join(output,'visao-geral-mobile.png'),animations:'disabled'});
 assert.deepEqual(errors,[]);
 console.log(`Quatro capturas salvas em ${output}. Todos os 70 protocolos e empresas são fictícios.`);
}finally{
 await browser?.close();
 if(server&&server.exitCode===null){server.kill('SIGTERM');await new Promise(resolve=>server.once('exit',resolve));}
 rmSync(directory,{recursive:true,force:true});
}
