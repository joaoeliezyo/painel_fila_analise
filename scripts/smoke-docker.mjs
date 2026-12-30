import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Usa somente uma stack temporária e dados fictícios; nunca autentica no SIGFÁCIL.
const directory=mkdtempSync(join(tmpdir(),'painel-docker-smoke-'));
const credentials=join(directory,'credentials.json'),override=join(directory,'override.yaml');
writeFileSync(credentials,JSON.stringify({username:'teste-ficticio',password:'teste-ficticio'}),{mode:0o644});
writeFileSync(override,'services:\n  painel:\n    environment:\n      SIGFACIL_PROFILE: demo\n      DATABASE_PATH: /app/data/demo.sqlite\n');
const env={...process.env,PANEL_IMAGE:process.argv[2]||'painel-fila-analise:local',PANEL_ORIGIN:'https://painel.example.test',PANEL_BIND_ADDRESS:'127.0.0.1',PANEL_PORT:'0',SIGFACIL_CREDENTIALS_HOST_PATH:credentials};
const args=['compose','--project-name',`painel-smoke-${process.pid}`,'--file',resolve('compose.yaml'),'--file',override];
const docker=(...args)=>execFileSync('docker',args,{env,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024}).trim();
const compose=(...commands)=>docker(...args,...commands);
let base;
const json=async path=>{const response=await fetch(base+path);assert.equal(response.status,200);return response.json();};
try{
 compose('up','-d','--wait','--wait-timeout','90');
 base=`http://${compose('port','painel','3001')}`;
 assert.deepEqual(await json('/api/health'),{status:'ok'});
 const root=await fetch(base);assert.equal(root.status,200);assert.match(await root.text(),/assets\/index-/);
 const post=(origin,extra={})=>fetch(base+'/api/demo',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...extra},body:JSON.stringify({scenario:'normal'})});
 assert.equal((await post('https://outro.example.test')).status,403);
 assert.equal((await post('https://outro.example.test',{'X-Forwarded-Host':'painel.example.test','X-Forwarded-Proto':'https'})).status,403);
 assert.equal((await post(env.PANEL_ORIGIN,{'Sec-Fetch-Site':'cross-site'})).status,403);
 assert.equal((await post(env.PANEL_ORIGIN)).status,202);
 let snapshot;
 for(let attempt=0;attempt<100;attempt++){
  snapshot=await json('/api/queue');
  if(snapshot.run?.status==='complete'&&!snapshot.collecting)break;
  await delay(100);
 }
 assert.equal(snapshot.items.length,70);assert.equal(snapshot.run.status,'complete');
 const runId=snapshot.run.id;
 let container=compose('ps','-q','painel');
 const mounted=JSON.parse(docker('inspect',container))[0];
 assert.equal(mounted.Config.User,'node');assert.equal(mounted.HostConfig.ReadonlyRootfs,true);
 assert.equal(mounted.Mounts.find(mount=>mount.Destination==='/run/secrets/sigfacil-credentials.json').RW,false);
 docker('exec',container,'node','--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {existsSync,writeFileSync} from 'node:fs';
  import {chromium} from '@playwright/test';
  assert.equal(process.getuid(),1000);
  for(const path of ['/app/.auth','/app/.env','/app/tests','/app/node_modules/vite'])assert.equal(existsSync(path),false,path);
  assert.throws(()=>writeFileSync('/app/nao-deve-gravar','teste'));
  const browser=await chromium.launch({headless:true});
  try{const page=await browser.newPage();await page.goto('http://127.0.0.1:3001/');await page.waitForSelector('#fila tbody tr');assert.equal(await page.locator('#fila tbody tr').count(),20);}finally{await browser.close();}
 `);
 console.log('OK: healthcheck, publicação HTTP, origens, Chromium, interface e execução sem root.');
 // Simula um bloqueio cujo PID continua existindo, mas pertence a outra execução.
 docker('exec',container,'node','--import','tsx','--input-type=module','-e',`
  import {Store} from './src/server/store.ts';
  const store=new Store(process.env.DATABASE_PATH);
  try{store.start('demo',new Date().toISOString());store.db.prepare('UPDATE collector_lock SET ownerPid=1,ownerToken=?').run('container-anterior');}finally{store.close();}
 `);
 compose('up','-d','--force-recreate','--wait','--wait-timeout','90');
 base=`http://${compose('port','painel','3001')}`;
 snapshot=await json('/api/queue');
 assert.equal(snapshot.run.id,runId);assert.equal(snapshot.items.length,70);
 assert.equal(snapshot.collecting,false);assert.equal(snapshot.latestAttempt.status,'incomplete');
 console.log('OK: volume persistente e recuperação de coleta interrompida com PID reutilizado.');
}catch(error){
 try{console.error(compose('logs','--tail','50','painel'));}catch{}
 throw error;
}finally{
 try{compose('down','--volumes','--remove-orphans');}finally{rmSync(directory,{recursive:true,force:true});}
}
