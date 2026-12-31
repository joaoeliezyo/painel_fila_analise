import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,expect} from '@playwright/test';
import {Store} from '../src/server/store.ts';
import {collect} from '../src/collector/collector.ts';
import {demoSource} from '../src/collector/demo.ts';
import {ProtocolMismatchError} from '../src/collector/errors.ts';
import {parseTimestamp,splitQueue,waitHours} from '../src/shared/domain.ts';

// Toda a configuração, banco e caminhos de credenciais são exclusivos da captura.
const directory=mkdtempSync(join(tmpdir(),'painel-screenshots-'));
const database=join(directory,'demo.sqlite');
const output=resolve(process.argv[2]||'docs/screenshots');
const instant=new Date('2026-12-29T10:30:00.000Z'); // Terça, 07h30 em Fortaleza.
const port=process.env.SCREENSHOT_PORT||'3003',base=`http://127.0.0.1:${port}`;
const configuration={loginUrl:'https://login.example.test/',listingUrl:'https://internal.example.test/sigfacil/lista/',timezone:'America/Fortaleza',autoUpdateMinutes:'',calendar:{start:'08:00',end:'18:00',excludedWeekdays:[0,6],holidays:['25/12/26']}};
const environment={...process.env,HOST:'127.0.0.1',PORT:port,SIGFACIL_PROFILE:'demo',DATABASE_PATH:database,PANEL_CONFIG_FILE:join(directory,'painel.json'),PANEL_KEY_FILE:join(directory,'keys','painel.key'),SIGFACIL_CREDENTIALS_FILE:join(directory,'no-credentials.json')};
// demoSource e Store também devem ler somente a configuração sintética, inclusive na execução nativa.
const previousConfig=process.env.PANEL_CONFIG_FILE;
process.env.PANEL_CONFIG_FILE=environment.PANEL_CONFIG_FILE;
let server,browser;
try{
 mkdirSync(output,{recursive:true});
 writeFileSync(environment.PANEL_CONFIG_FILE,JSON.stringify(configuration));
 const source=demoSource('normal',instant),rows=[];
 for(let number=1;number<=7;number++)rows.push(...(await source.page(number)).rows);
 const protocol=number=>`DEMO${String(number).padStart(8,'0')}`;
 const principals=new Map([[61,1],[62,1],[63,2],[64,2],[65,3],[66,3]]);
 const pending=new Map([[67,'28/12/2026 18:25:00'],[68,'28/12/2026 23:10:00'],[69,'29/12/2026 06:40:00'],[70,'29/12/2026 07:20:00']]);
 const movements=['28/12/2026 17:15:00','28/12/2026 15:00:00','28/12/2026 11:30:00','24/12/2026 16:00:00','24/12/2026 09:00:00','23/12/2026 14:00:00','22/12/2026 16:00:00','22/12/2026 09:00:00','21/12/2026 14:00:00','21/12/2026 08:00:00'];
 const oldestByAnalyst={'Bruno Demo':'22/12/2026 12:00:00','Carla Demo':'24/12/2026 10:00:00','Daniel Demo':'23/12/2026 12:00:00'};
 function movement(number){
  const timestamp=pending.get(number)||(number===7?'27/12/2026 12:00:00':number===8?'25/12/2026 15:00:00':movements[(number-1)%movements.length]);
  const oldest=number<=60?oldestByAnalyst[rows[number-1].analyst]:null;
  return oldest&&Date.parse(parseTimestamp(timestamp))<Date.parse(parseTimestamp(oldest))?oldest:timestamp;
 }
 for(const row of rows){
  const number=Number(row.protocol.slice(4));
  if(number>9&&number<=60){const slot=(number-1)%12;row.analyst=slot<4?'Ana Demo':slot<7?'Bruno Demo':slot<9?'Carla Demo':slot<11?'Daniel Demo':'';}
  row.url=`https://internal.example.test/sigfacil/processo/${row.protocol}`;
  row.filedAt=movement(principals.get(number)||number).slice(0,10);
 }
 const fixture={mode:'demo',listingUrl:configuration.listingUrl,page:async number=>({number,total:rows.length,rows:rows.slice((number-1)*10,number*10),hasNext:number<7}),detail:async row=>{
  const number=Number(row.protocol.slice(4)),principal=principals.get(number);
  if(principal)throw new ProtocolMismatchError(row.protocol,protocol(principal),[row.protocol]);
  const detail=await source.detail(row),timestamp=movement(number);
  return {...detail,process:{...detail.process,'Data/hora de entrada':timestamp,'Data de assinatura':row.filedAt},lastMovement:[18,40,59].includes(number)?null:{type:'Recebido em',timestamp},lastAssignment:row.analyst?{name:row.analyst,timestamp}:null,linkedProtocols:[...principals].filter(([,parent])=>parent===number).map(([child])=>protocol(child))};
 }};
 const store=new Store(database);
 try{
  await collect(store,fixture,instant);
  const snapshot=store.snapshot(),queues=splitQueue(snapshot.items,+instant,snapshot.timezone,snapshot.calendar);
  assert.equal(snapshot.run.status,'complete');assert.equal(snapshot.run.detailWarning,null);
  assert.equal(queues.mainItems.length,60);assert.equal(queues.linkedItems.length,6);assert.equal(queues.weekendItems.length,4);assert.equal(queues.reviewItems.length,0);
  assert(queues.linkedItems.every(item=>item.analysisPrincipalProtocol));
  assert(queues.weekendItems.every(item=>waitHours(item,+instant,snapshot.timezone,snapshot.calendar)===0));
  assert.equal(waitHours(snapshot.items.find(item=>item.protocol===protocol(7)),+instant,snapshot.timezone,snapshot.calendar),10);
 }finally{store.close();}
 server=spawn(process.execPath,['--import','tsx','src/server/index.ts'],{env:environment,stdio:['ignore','ignore','pipe']});
 let serverError='';server.stderr.on('data',chunk=>{serverError+=chunk;});
 let ready=false;
 for(let attempt=0;attempt<100;attempt++){
  if(server.exitCode!==null)throw new Error(`Servidor de demonstração encerrado: ${serverError}`);
  try{const response=await fetch(base+'/api/health');if(response.ok){ready=true;break;}}catch{}
  await delay(100);
 }
 assert(ready,'Servidor de demonstração indisponível');
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
 const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Fortaleza'});
 const outsideRequests=[];
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==base){outsideRequests.push(url.origin);await route.abort();return;}
  if(url.pathname==='/api/queue'){
   const response=await route.fetch(),snapshot=await response.json();
   assert.equal(snapshot.sourceMode,'demo');assert.equal(snapshot.items.length,70);
   assert(snapshot.items.every(item=>/^DEMO\d{8}$/.test(item.protocol)&&item.company.startsWith('Empresa Fictícia ')&&new URL(item.url).hostname==='internal.example.test'));
   await route.fulfill({response,json:{...snapshot,serverNow:instant.toISOString()}});return;
  }
  // Capturas não alteram configurações nem disparam novas coletas.
  if(route.request().method()!=='GET'){await route.abort();return;}
  await route.continue();
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.clock.install({time:instant});await page.clock.pauseAt(instant);
 await page.goto(base);await page.locator('#fila tbody tr').first().waitFor();await page.evaluate(()=>document.fonts.ready);
 assert.equal(await page.locator('.badge').textContent(),'Demonstração · dados fictícios');
 async function assertMenuRow(){
  const nav=page.getByRole('navigation',{name:'Navegação'});
  await expect(nav.locator('a[href="#outros-processos"]')).toHaveText('Outros processos');
  const positions=await nav.locator('a').evaluateAll(links=>links.map(link=>link.getBoundingClientRect().y));
  assert(Math.max(...positions)-Math.min(...positions)<1,'Itens do menu devem estar na mesma linha');
 }
 await assertMenuRow();
 await expect(page.locator('#fila tbody tr')).toHaveCount(20);
 await expect(page.locator('.kpi').first().locator('strong')).toHaveText('70');
 const queueTop=(await page.locator('#fila').boundingBox()).y;
 await page.setViewportSize({width:1440,height:Math.ceil(queueTop)-16});
 await page.screenshot({path:join(output,'visao-geral-desktop.png'),animations:'disabled'});

 async function scrollSection(selector){
  await page.locator(selector).evaluate(element=>{
   const header=document.querySelector('.institutional-header').getBoundingClientRect().height;
   window.scrollTo({top:window.scrollY+element.getBoundingClientRect().top-header-16,behavior:'instant'});
  });
 }
 async function sectionScreenshot(selector,filename){
  const section=page.locator(selector);
  const headerHeight=(await page.locator('.institutional-header').boundingBox()).height;
  await page.setViewportSize({width:1440,height:Math.ceil((await section.boundingBox()).height+headerHeight+48)});
  await scrollSection(selector);
  await page.screenshot({path:join(output,filename),animations:'disabled'});
 }
 await page.locator('#fila').getByLabel('Buscar protocolo ou empresa').fill('Empresa Fictícia 00');
 await expect(page.locator('#fila tbody tr')).toHaveCount(9);
 await sectionScreenshot('#fila','fila-desktop.png');

 await page.setViewportSize({width:1440,height:1100});
 await page.locator('#fila tbody tr').filter({has:page.getByRole('link',{name:protocol(1),exact:true})}).getByRole('button',{name:'Ver detalhes',exact:true}).click();
 await expect(page.getByRole('dialog').locator('.linked-protocols button')).toHaveText([protocol(61),protocol(62)]);
 await expect(page.getByRole('dialog').locator('header a')).toHaveText('Abrir protocolo no SIGFÁCIL');
 await page.screenshot({path:join(output,'detalhes-desktop.png'),animations:'disabled'});
 await page.getByRole('button',{name:'Fechar detalhes'}).click();

 await page.locator('#outros-processos > summary').click();
 await expect(page.locator('#vinculados tbody tr')).toHaveCount(6);
 await expect(page.locator('#final-de-semana tbody tr')).toHaveCount(4);
 await expect(page.locator('#final-de-semana .wait')).toHaveText(Array(4).fill('0h 0min'));
 await sectionScreenshot('#vinculados','processos-vinculados-desktop.png');
 await sectionScreenshot('#final-de-semana','aguardando-expediente-desktop.png');
 await page.locator('#vinculados tbody tr').first().getByRole('button',{name:'Ver vínculo',exact:true}).click();
 await expect(page.getByRole('dialog')).toContainText('Análise conjunta com o principal');
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:join(output,'vinculado-detalhes-desktop.png'),animations:'disabled'});
 await page.getByRole('button',{name:'Fechar detalhes'}).click();

 await page.setViewportSize({width:390,height:844});await page.goto(base);
 await page.locator('#fila tbody tr').first().waitFor();await page.evaluate(()=>document.fonts.ready);
 await assertMenuRow();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:join(output,'visao-geral-mobile.png'),animations:'disabled'});
 await page.locator('#outros-processos > summary').click();
 await scrollSection('#final-de-semana');
 await assertMenuRow();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:join(output,'aguardando-expediente-mobile.png'),animations:'disabled'});
 assert.deepEqual(errors,[]);assert.deepEqual(outsideRequests,[]);
 console.log(`Oito capturas salvas em ${output}: 60 principais, 6 vinculados e 4 aguardando expediente, todos fictícios. Nenhum acesso externo ou a credenciais reais.`);
}finally{
 await browser?.close();
 if(server&&server.exitCode===null){server.kill('SIGTERM');await new Promise(resolve=>server.once('exit',resolve));}
 rmSync(directory,{recursive:true,force:true});
 if(previousConfig===undefined)delete process.env.PANEL_CONFIG_FILE;else process.env.PANEL_CONFIG_FILE=previousConfig;
}
