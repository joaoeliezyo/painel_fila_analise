import { test, expect, chromium, type Browser, type LaunchOptions } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openCollectionSession, type SessionPhase } from '../../src/collector/session.js';
import type { Selectors } from '../../src/collector/browser.js';
import type { ConnectionConfig } from '../../src/collector/config.js';

const selectors=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
const config:ConnectionConfig={profile:'real',loginUrl:'https://login.example.test/',listingUrl:'https://internal.example.test/sigfacil/lista/',origin:'https://internal.example.test',databasePath:':memory:',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH};
const credentials={username:'usuario-ficticio',password:'senha-ficticia'};
const loginSelectors={username:'input[name="login"]',password:'input[name="password"]',submit:'button[type="submit"]'};
const listing=`<meta charset="utf-8"><form onsubmit="event.preventDefault()"><select id="status"><option>Aguardando Análise Singular</option></select><select id="filed"><option>Sim</option></select><button id="search">Pesquisar</button></form><div id="ready">Pesquisa concluída</div><table id="results"><tbody></tbody></table><span id="total">0</span><input id="page" value="1"><button id="next" disabled>Próxima</button><p id="empty">Fila vazia</p>`;
function syntheticBrowsers(rejectLogin=false,crossOriginForm=false) {
 const browsers:Browser[]=[];const optionsSeen:LaunchOptions[]=[];let submissions=0;
 const launch=async(options:LaunchOptions)=>{
  optionsSeen.push(options);const browser=await chromium.launch(options);browsers.push(browser);
  const create=browser.newContext.bind(browser);
  browser.newContext=async options=>{
   const context=await create(options);
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='login.example.test' && url.pathname==='/authorize'){
     submissions++;const body=new URLSearchParams(route.request().postData()||'');
     expect(body.get('login')).toBe(credentials.username);expect(body.get('password')).toBe(credentials.password);
     if(!rejectLogin)await context.addCookies([{name:'session',value:'synthetic-only',domain:'internal.example.test',path:'/',secure:true,sameSite:'Lax'}]);
     await route.fulfill({contentType:'text/html; charset=utf-8',body:rejectLogin?'<p>Credenciais rejeitadas</p>':'<p>Autenticado</p>'});
    }else if(url.hostname==='login.example.test'){
     await route.fulfill({contentType:'text/html; charset=utf-8',body:`<form method="post" action="${crossOriginForm?'https://unexpected.example.test/authorize':'/authorize'}"><input name="login"><input type="password" name="password"><button type="submit">Entrar</button></form>`});
    }else if(url.hostname==='internal.example.test'){
     if((await context.cookies(config.listingUrl)).some(c=>c.name==='session'))await route.fulfill({contentType:'text/html; charset=utf-8',body:listing});
     else await route.fulfill({contentType:'text/html; charset=utf-8',body:'<p>Autenticação necessária</p>'});
    }else await route.abort();
   });return context;
  };return browser;
 };return {browsers,launch,optionsSeen,get submissions(){return submissions;}};
}
test('autentica e coleta inteiramente em segundo plano, com sessão temporária',async()=>{
 const fake=syntheticBrowsers();const phases:SessionPhase[]=[];const abort=new AbortController();
 try{
  const session=await openCollectionSession(config,{signal:abort.signal,onPhase:phase=>phases.push(phase),launch:fake.launch,selectors,credentials,loginSelectors,timeoutMs:1500});
  expect(phases).toEqual(['preparing','authenticating','listing']);expect(fake.optionsSeen).toHaveLength(1);expect(fake.optionsSeen.every(o=>o.headless)).toBe(true);expect(fake.submissions).toBe(1);
  expect(await session.source.page(1)).toMatchObject({total:0,confirmedEmpty:true,hasNext:false});
  await session.close();expect(fake.browsers.every(b=>!b.isConnected())).toBe(true);
 }finally{abort.abort();await Promise.allSettled(fake.browsers.map(b=>b.close()));}
});
test('credenciais rejeitadas não são repetidas nem expostas no erro e fecham o navegador',async()=>{
 const fake=syntheticBrowsers(true);const abort=new AbortController();
 try{
  const error=await openCollectionSession(config,{signal:abort.signal,onPhase:()=>{},launch:fake.launch,selectors,credentials,loginSelectors,timeoutMs:500}).then(()=>'',error=>String(error.message));
  expect(error).toContain('Autenticação não concluída');expect(error).not.toContain(credentials.password);expect(error).not.toContain(credentials.username);expect(fake.submissions).toBe(1);expect(fake.browsers.every(b=>!b.isConnected())).toBe(true);
 }finally{abort.abort();await Promise.allSettled(fake.browsers.map(b=>b.close()));}
});
test('não preenche credenciais quando o formulário envia para outra origem',async()=>{
 const fake=syntheticBrowsers(false,true);const abort=new AbortController();
 try{
  await expect(openCollectionSession(config,{signal:abort.signal,onPhase:()=>{},launch:fake.launch,selectors,credentials,loginSelectors,timeoutMs:500})).rejects.toThrow('formulário de autenticação');
  expect(fake.submissions).toBe(0);expect(fake.browsers.every(b=>!b.isConnected())).toBe(true);
 }finally{abort.abort();await Promise.allSettled(fake.browsers.map(b=>b.close()));}
});

test('cancelar durante autenticação encerra o navegador sem submeter credenciais',async()=>{
 const fake=syntheticBrowsers();const abort=new AbortController();
 try{
  await expect(openCollectionSession(config,{signal:abort.signal,onPhase:phase=>{if(phase==='authenticating')abort.abort();},launch:fake.launch,selectors,credentials,loginSelectors,timeoutMs:500})).rejects.toThrow('cancelada');
  expect(fake.submissions).toBe(0);expect(fake.browsers.every(b=>!b.isConnected())).toBe(true);
 }finally{await Promise.allSettled(fake.browsers.map(b=>b.close()));}
});
