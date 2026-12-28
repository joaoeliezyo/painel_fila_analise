import { chromium, type Browser } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { connectionConfig } from '../src/collector/config.js';
import { openCollectionSession, SessionError } from '../src/collector/session.js';
import { configureCollectionPage } from '../src/collector/browser-network.js';
import { safeUrl } from '../src/collector/collector.js';
const config=connectionConfig('real');
const db=new DatabaseSync(config.databasePath,{readOnly:true});
const run=db.prepare("SELECT id FROM runs WHERE status='complete' ORDER BY id DESC LIMIT 1").get();
if(!run)throw new Error('Sem coleta válida');
const rows=db.prepare("SELECT protocol,listing FROM items WHERE runId=? AND detailStatus IN ('failed','review') ORDER BY rowid").all(run.id).map(r=>({protocol:String(r.protocol),url:JSON.parse(String(r.listing)).url as string}));
db.close();
let browser:Browser|undefined;let session:Awaited<ReturnType<typeof openCollectionSession>>|undefined;
try {
 session=await openCollectionSession(config,{signal:new AbortController().signal,onPhase:phase=>console.log(JSON.stringify({phase})),launch:async options=>{browser=await chromium.launch(options);return browser;}});
 const context=browser!.contexts()[0];const page=await context.newPage();page.setDefaultTimeout(12000);
 await configureCollectionPage(context,page,config.listingUrl);
 const reports=[];
 if(process.argv.includes('--search-own')){
  const expected=rows[0].protocol;const query=context.pages()[0];
  await query.goto(config.listingUrl,{waitUntil:'domcontentloaded'});
  const filters=await query.locator('#pesquisarControleContratoSociais').evaluate(form=>[...form.querySelectorAll('input:not([type=hidden]),select')].map(n=>({tag:n.tagName,id:n.id,name:n.getAttribute('name'),type:n.getAttribute('type'),label:form.querySelector(`label[for="${n.id}"]`)?.textContent?.trim(),options:n instanceof HTMLSelectElement?[...n.options].map(o=>o.textContent?.trim()):undefined})));
  await query.locator('#protocolo_redesim').fill(expected);
  await query.locator('#status_option').selectOption({label:'Aguardando Análise Singular'});
  await query.locator('input[name=protocolado][value="2"]').check();
  await query.locator('#pesquisarControleContratoSociais input[type=submit]').click();
  await query.locator('#gridTfoot').waitFor();
  await query.waitForFunction(()=>{const jq=(window as Window & {jQuery?:{active:number}}).jQuery;return jq!==undefined&&jq.active===0;});
  const matches=query.locator('#grid tbody tr td:nth-child(1) a').filter({hasText:expected});
  if(await matches.count()!==1)throw new Error('Consulta específica não retornou um único protocolo esperado');
  const differentHref=safeUrl((await matches.getAttribute('href'))||'',config.listingUrl)!==safeUrl(rows[0].url,config.listingUrl);
  const popup=query.waitForEvent('popup',{timeout:5000}).catch(()=>null);await matches.click();const opened=await popup;const target=opened||query;
  await target.waitForLoadState('domcontentloaded');safeUrl(target.url(),config.listingUrl);
  await target.locator('#card-dados-processo #protocolo_redesim').waitFor({state:'visible'});
  const actual=(await target.locator('#card-dados-processo #protocolo_redesim').innerText()).trim();
  const report={listed:expected,afterSpecificSearch:actual,differentHref,filters};reports.push(report);console.log(JSON.stringify(report));
 }else if(process.argv.includes('--queue-click')){
  const expected=rows[0].protocol;
  for(let number=1;number<=10000;number++){
   const result=await session.source.page(number);
   if(result.rows.some(r=>r.protocol===expected)){
    const candidates=[];
    for(const candidate of context.pages())candidates.push({page:candidate,protocols:await candidate.locator('#grid tbody tr td:nth-child(1) a').allTextContents().catch(()=>[] as string[])});
    const list=candidates.find(c=>c.protocols.some(value=>value.trim()===expected))?.page;
    if(!list)throw new Error('Aba da fila não localizada para o protocolo esperado');
    const anchor=list.locator('#grid tbody tr td:nth-child(1) a').filter({hasText:expected});
    const controls=await anchor.evaluate(node=>({tag:node.tagName,target:node.getAttribute('target'),onclickFunctions:node.getAttribute('onclick')?.match(/[A-Za-z_$][\w$]*(?=\s*\()/g)||[],attributes:[...node.attributes].map(a=>a.name)}));
    const popup=list.waitForEvent('popup',{timeout:5000}).catch(()=>null);
    await anchor.click();const opened=await popup;const target=opened||list;
    await target.waitForLoadState('domcontentloaded');
    safeUrl(target.url(),config.listingUrl);
    await target.locator('#card-dados-processo #protocolo_redesim').waitFor({state:'visible'});
    const actual=await target.locator('#card-dados-processo #protocolo_redesim').innerText();
    console.log(JSON.stringify({listed:expected,afterClick:actual.trim(),popup:!!opened,controls}));break;
   }
   if(!result.hasNext)throw new Error('Protocolo deixou a fila');
  }
 }else for(const row of (process.argv.includes('--actions') || process.argv.includes('--expand-linked') ? rows.slice(0,1) : rows)){
  await page.goto(safeUrl(row.url,config.listingUrl),{waitUntil:'domcontentloaded'});
  await page.locator('#card-dados-processo #protocolo_redesim').waitFor({state:'visible'});
  await page.waitForFunction(()=>{const jq=(window as Window & {jQuery?:{active:number}}).jQuery;return jq!==undefined&&jq.active===0;});
  const initial=await page.evaluate(()=>[...document.querySelectorAll('[id]')].filter(e=>/vinculad/i.test(e.id)).map(e=>({id:e.id,visible:!!e.getBoundingClientRect().height,protocols:e.textContent?.match(/[A-Z]{3}\d{10}/g)||[]})));
  const heading=page.locator('h1,h2,h3,h4,legend').filter({hasText:/^\s*Processos Vinculados\s*$/i});
  if(!initial.some(e=>e.visible&&e.protocols.length) && await heading.count()===1){await heading.click();await page.waitForFunction(()=>{const jq=(window as Window & {jQuery?:{active:number}}).jQuery;return jq!==undefined&&jq.active===0;});}
  if(process.argv.includes('--expand-linked')){
   const linkedHeader=page.locator('#lista-vinculados h2').filter({hasText:row.protocol});
   await linkedHeader.click();
   await page.waitForFunction(()=>{const jq=(window as Window & {jQuery?:{active:number}}).jQuery;return jq!==undefined&&jq.active===0;});
  }
  const data=await page.evaluate(()=>({
   principal:document.querySelector('#card-dados-processo #protocolo_redesim')?.textContent?.trim(),
   headings:[...document.querySelectorAll('h1,h2,h3,h4,legend')].filter(e=>/Processos Vinculados/i.test(e.textContent||'')).map(e=>({tag:e.tagName,id:e.id,text:e.textContent?.trim(),parentId:e.parentElement?.id,parentTag:e.parentElement?.tagName})),
   sections:[...document.querySelectorAll('[id]')].filter(e=>/vinculad/i.test(e.id)).map(e=>({id:e.id,tag:e.tagName,visible:!!e.getBoundingClientRect().height,protocols:e.textContent?.match(/[A-Z]{3}\d{10}/g)||[],
    headers:[...e.querySelectorAll('thead th,thead td')].map(n=>n.textContent?.trim()),
    identities:[...e.querySelectorAll('*')].filter(n=>n.children.length===0).map(n=>({tag:n.tagName,id:n.id,className:n.className,protocols:(n.textContent||'').match(/[A-Z]{3}\d{10}/g)||[],value:n instanceof HTMLInputElement||n instanceof HTMLSelectElement?n.value.match(/[A-Z]{3}\d{10}/g)||[]:[],hasLink:!!n.closest('a')})).filter(n=>n.protocols.length||n.value.length),
    rows:[...e.querySelectorAll('tbody tr')].map(tr=>[...tr.querySelectorAll('td')].map((td,index)=>({index,protocols:td.textContent?.match(/[A-Z]{3}\d{10}/g)||[],linked:!!td.querySelector('a')}))).filter(r=>r.some(c=>c.protocols.length)),
   })),
  }));
  const actions=process.argv.includes('--actions') || process.argv.includes('--expand-linked') ? await page.locator('#lista-vinculados').evaluate(element=>({
   controls:[...element.querySelectorAll('a,button,input[type=button],[onclick]')].map(n=>({tag:n.tagName,id:n.id,className:n.className,text:(n as HTMLElement).innerText?.trim().slice(0,120),hrefPresent:n.hasAttribute('href'),onClickFunctions:n.getAttribute('onclick')?.match(/[A-Za-z_$][\w$]*(?=\s*\()/g)||[],target:n.getAttribute('data-target')})),
   protocolAncestors:[...element.querySelectorAll('span')].filter(n=>/[A-Z]{3}\d{10}/.test(n.textContent||'')).map(n=>({protocol:n.textContent?.match(/[A-Z]{3}\d{10}/g),ancestors:[n,n.parentElement,n.parentElement?.parentElement,n.parentElement?.parentElement?.parentElement].filter(Boolean).map(e=>({tag:e!.tagName,id:e!.id,className:e!.className,onClickFunctions:e!.getAttribute('onclick')?.match(/[A-Za-z_$][\w$]*(?=\s*\()/g)||[],childTags:[...e!.children].map(c=>({tag:c.tagName,id:c.id,className:c.className}))}))})),
  })) : undefined;
  const report={listed:row.protocol,...data,...(actions?{actions}:{})};reports.push(report);console.log(JSON.stringify(report));
 }
 mkdirSync('data/diagnostics',{recursive:true,mode:0o700});writeFileSync(process.argv.includes('--search-own')?'data/diagnostics/linked-specific-search.json':process.argv.includes('--queue-click')?'data/diagnostics/linked-queue-click.json':process.argv.includes('--expand-linked')?'data/diagnostics/linked-expanded.json':process.argv.includes('--actions')?'data/diagnostics/linked-actions.json':'data/diagnostics/linked-processes.json',JSON.stringify(reports,null,2)+'\n',{mode:0o600});
}catch(error){console.error(error instanceof SessionError?error.message:error instanceof Error?error.message.split('\n')[0].replace(/https?:\/\/[^\s]+/g,'<endereço>'):'Conferência de vínculos não concluída. Nenhum dado do painel foi alterado.');process.exitCode=1;}
finally{await session?.close();}
