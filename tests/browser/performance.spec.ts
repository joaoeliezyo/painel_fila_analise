import { test, expect } from '@playwright/test';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { configureCollectionPage } from '../../src/collector/browser-network.js';
import { browserSource, type Selectors } from '../../src/collector/browser.js';

async function serve(handler:(req:IncomingMessage,res:ServerResponse)=>void) {
 const server=createServer(handler);
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const address=server.address();if(!address||typeof address==='string')throw new Error('Servidor indisponível');
 return {origin:`http://127.0.0.1:${address.port}`,close:()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}

test('cache reutiliza CSS e scripts, mas documentos e AJAX são consultados novamente',async({context,page})=>{
 let css=0,js=0,documents=0,data=0,outside=0;
 const server=await serve((req,res)=>{
  if(req.url==='/sigfacil/style.css'){css++;res.writeHead(200,{'Content-Type':'text/css','Cache-Control':'public,max-age=3600'});res.end('body{color:#123}');}
  else if(req.url==='/sigfacil/script.js'){js++;res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'public,max-age=3600'});res.end('window.assetReady=true;');}
  else if(req.url==='/sigfacil/data'){data++;res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'public,max-age=3600'});res.end(JSON.stringify({revision:data}));}
  else if(req.url==='/sigfacil/redirect'){res.writeHead(302,{Location:'/outside'});res.end();}
  else if(req.url==='/outside'){outside++;res.end('Destino fora do escopo');}
  else if(req.url==='/sigfacil/processo'){
   documents++;res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'public,max-age=3600'});
   res.end(`<link rel="stylesheet" href="/sigfacil/style.css"><script src="/sigfacil/script.js"></script><p>${documents}</p><script>fetch('/sigfacil/data').then(r=>r.json()).then(d=>window.revision=d.revision);</script>`);
  }else{res.writeHead(404);res.end();}
 });
 try {
  await configureCollectionPage(context,page,`${server.origin}/sigfacil/lista`);
  for(const revision of [1,2]){
   await page.goto(`${server.origin}/sigfacil/processo`);
   await page.waitForFunction(expected=>(window as Window & {revision?:number}).revision===expected,revision);
  }
  expect({documents,data,css,js}).toEqual({documents:2,data:2,css:1,js:1});
  await expect(page.goto(`${server.origin}/sigfacil/redirect`)).rejects.toThrow();
  expect(outside).toBe(0);
 }finally{await page.close();await server.close();}
});

test('duas abas independentes limitam concorrência e não misturam os protocolos',async({context,page})=>{
 context.setDefaultTimeout(3000);
 const selectors=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
 const detail=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
 let active=0,maxActive=0;
 const query='<form onsubmit="event.preventDefault()"><select id="status"><option>Aguardando Análise Singular</option></select><select id="filed"><option>Sim</option></select><button id="search">Pesquisar</button></form><div id="ready">Pronto</div>';
 const server=await serve((req,res)=>{
  const protocol=req.url?.match(/\/sigfacil\/processo\/(DEMO\d+)/)?.[1];
  if(protocol){
   active++;maxActive=Math.max(maxActive,active);
   setTimeout(()=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(detail.replaceAll('DEMO00000001',protocol).replace('Analista Antigo Demo',protocol));active--;},100);
  }else{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(query);}
 });
 try {
  const source=await browserSource(context,page,{profile:'real',loginUrl:server.origin,listingUrl:`${server.origin}/sigfacil/lista`,origin:server.origin,databasePath:':memory:'},selectors);
  const rows=[1,2,3,4].map(n=>({protocol:`DEMO${String(n).padStart(8,'0')}`,url:`${server.origin}/sigfacil/processo/DEMO${String(n).padStart(8,'0')}`,company:'Empresa fictícia',filedAt:'01/12/2026',status:'Aguardando Análise Singular',analyst:''}));
  const results=await Promise.all(rows.map(row=>source.updates!(row)));
  expect(results.map(r=>r.protocol)).toEqual(rows.map(r=>r.protocol));
  expect(results.map(r=>r.lastAssignment?.name)).toEqual(rows.map(r=>r.protocol));
  expect(maxActive).toBe(2);expect(source.detailConcurrency).toBe(2);
 }finally{await Promise.all(context.pages().map(p=>p.close()));await server.close();}
});


test('extração em lote funciona no executor tsx usado pela coleta real',async()=>{
 const {stdout}=await promisify(execFile)(process.execPath,['--import','tsx','tests/fixtures/collector-runtime.ts'],{env:process.env,timeout:15000});
 expect(JSON.parse(stdout.trim())).toEqual({total:1,protocol:'DEMO00000001',requirements:'empty',movement:'Conferido em',assignment:'Analista Antigo Demo'});
});
