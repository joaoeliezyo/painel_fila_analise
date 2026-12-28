import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { browserSource, type Selectors } from '../../src/collector/browser.js';
const selectors=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
const fixture=readFileSync('tests/fixtures/detail.synthetic.html','utf8');
const listing=`<meta charset="utf-8"><form onsubmit="event.preventDefault()"><select id="status"><option>Aguardando Análise Singular</option></select><select id="filed"><option>Sim</option></select><button id="search">Pesquisar</button></form><div id="ready">Pronto</div><table id="results"><tbody><tr><td class="protocol"><a href="/sigfacil/processo/DEMO00000001">DEMO00000001</a></td><td class="company">Empresa Fictícia Ltda.</td><td class="filed">01/12/2026</td><td class="status">Aguardando Análise Singular</td><td class="analyst"></td></tr></tbody></table><span id="total">1</span><input id="page" value="1"><button id="next" disabled>Próxima</button><p id="empty" hidden>Vazio</p>`;
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(req.url?.includes('/processo/')?fixture:listing);});
await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
const address=server.address();if(!address||typeof address==='string')throw new Error('Servidor indisponível');
const origin=`http://127.0.0.1:${address.port}`;
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||'/opt/google/chrome/chrome'});
try {
 const context=await browser.newContext();const page=await context.newPage();
 const source=await browserSource(context,page,{profile:'real',loginUrl:origin,listingUrl:`${origin}/sigfacil/lista`,origin,databasePath:':memory:'},selectors);
 const result=await source.page(1);const full=await source.detail(result.rows[0]);const partial=await source.updates!(result.rows[0]);
 console.log(JSON.stringify({total:result.total,protocol:full.protocol,company:full.company.state,fixedVerified:full.fixedVerified,requirements:partial.requirements.state,movement:partial.lastMovement?.type,assignment:partial.lastAssignment?.name}));
}finally{await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
