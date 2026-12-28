import type {Page,Request} from '@playwright/test';
import type {PairMap} from './browser.js';
import type {DetailPart,Fields,ReadStage,Section,SectionState} from '../shared/domain.js';
import {ReadFailure,atOperation,classifyReadError} from './errors.js';

interface Requests {
  serial:number; active:Map<Request,number>; ignored:Set<Request>;
  errors:{serial:number;status:number}[]; listeners:Set<()=>void>;
}
const pages=new WeakMap<Page,Requests>();
export function observePage(page:Page){
  let state=pages.get(page);if(state)return state;
  state={serial:0,active:new Map(),ignored:new Set(),errors:[],listeners:new Set()};pages.set(page,state);
  const ledger=state;
  page.on('request',request=>{if(['xhr','fetch'].includes(request.resourceType()))ledger.active.set(request,++ledger.serial);});
  page.on('response',response=>{const serial=ledger.active.get(response.request());if(serial&&response.status()>=400)ledger.errors.push({serial,status:response.status()});});
  const finished=(request:Request)=>{ledger.active.delete(request);ledger.ignored.delete(request);for(const listener of ledger.listeners)listener();};
  page.on('requestfinished',finished);page.on('requestfailed',finished);
  page.on('close',()=>{for(const listener of ledger.listeners)listener();});
  page.on('framenavigated',frame=>{if(frame===page.mainFrame()){ledger.serial=0;ledger.active.clear();ledger.ignored.clear();ledger.errors=[];}});
  return state;
}
async function waitRequests(page:Page,since:number,includeIgnored=false){
  const state=observePage(page);
  const pending=()=>[...state.active].some(([request,serial])=>serial>since&&(includeIgnored||!state.ignored.has(request)));
  if(!pending())return;
  await new Promise<void>((resolve,reject)=>{
    const finish=()=>{if(page.isClosed()){cleanup();reject(new ReadFailure('navigation','access','wait'));}else if(!pending()){cleanup();resolve();}};
    const timer=setTimeout(()=>{cleanup();reject(new ReadFailure('detail','timeout','wait'));},30000);
    const cleanup=()=>{clearTimeout(timer);state.listeners.delete(finish);};
    state.listeners.add(finish);finish();
  });
}
export async function settlePageAjax(page:Page,since=0,includeIgnored=false){
  const state=observePage(page);
  await waitRequests(page,since,includeIgnored);
  if(includeIgnored||state.ignored.size===0)await page.waitForFunction(()=>{
    const jq=(window as Window&{jQuery?:{active:number}}).jQuery;return jq===undefined||jq.active===0;
  });
}
export async function finishPageRequests(page:Page){
  if(page.isClosed())return;
  try{await settlePageAjax(page,0,true);}catch{throw new ReadFailure('navigation','access','wait');}
}
export async function readSection(page:Page,map:PairMap,stage:ReadStage,waitForAjax=false):Promise<Section>{
  const state=observePage(page),start=state.serial;
  try{
    const root=page.locator(map.root),container=page.locator(map.container||map.root);
    await atOperation(stage,'open',async()=>{
      // The container describes the accordion; the root describes loaded data.
      if(map.expand&&!await container.isVisible())await page.locator(map.expand).click();
      if(map.container)await container.waitFor({state:'visible'});
    });
    await atOperation(stage,'wait',async()=>{
      if(waitForAjax)await settlePageAjax(page,start);
      const responseError=state.errors.find(error=>error.serial>start);
      if(responseError)throw new ReadFailure(stage,[401,403].includes(responseError.status)?'session':'network','wait',responseError.status);
      await root.waitFor({state:'visible'});
    });
    return await atOperation(stage,'extract',async()=>{
      const result=await root.evaluate((element,map)=>{
        const dom={text(node:Element){return(node as HTMLElement).innerText.trim();}};
        const headers=map.headers?[...element.querySelectorAll(map.headers)].map(node=>node.textContent||''):null;
        const fields=[...element.querySelectorAll(map.row)].map(row=>{
          const labels=headers||[...row.querySelectorAll(map.label)].map(node=>node.textContent||'');
          const values=[...row.querySelectorAll(map.value)].map(node=>dom.text(node));
          if(!labels.length||labels.length!==values.length||labels.some(label=>!label.trim()))throw new Error('Rótulos ausentes ou ambíguos');
          return Object.fromEntries(labels.map((label,index)=>[label.trim().replace(/:$/,'').trim(),values[index]]));
        });
        const empty=element.querySelector(map.empty) as HTMLElement|null;
        return {fields,emptyText:empty&&getComputedStyle(empty).visibility!=='hidden'&&!!empty.getBoundingClientRect().height?dom.text(empty):null};
      },map);
      if(!result.fields.length){
        if(result.emptyText===null||map.emptyTextPattern&&!new RegExp(map.emptyTextPattern).test(result.emptyText))throw new ReadFailure(stage,'incomplete','extract');
        return {state:'empty',fields:[]};
      }
      const fields=Object.assign({},...result.fields) as Fields;
      for(const label of map.requiredLabels||[])if(!Object.entries(fields).some(([key,value])=>key.toLocaleLowerCase('pt-BR')===label.toLocaleLowerCase('pt-BR')&&value.trim()))throw new ReadFailure(stage,'incomplete','extract');
      return {state:'read',fields:result.fields};
    });
  }catch(error){
    for(const [request,serial]of state.active)if(serial>start)state.ignored.add(request);
    const failure=classifyReadError(error,stage),responseError=state.errors.find(item=>item.serial>start);
    if(responseError)throw new ReadFailure(stage,[401,403].includes(responseError.status)?'session':'network',failure.operation||'wait',responseError.status);
    throw failure;
  }
}
export async function readPart<T>(stage:DetailPart,read:()=>Promise<T>,states:Partial<Record<DetailPart,SectionState>>):Promise<T|undefined>{
  try{
    const value=await read();
    const empty=value===null||Array.isArray(value)&&value.length===0||typeof value==='object'&&value!==null&&'state' in value&&value.state==='empty';
    states[stage]={state:empty?'empty':'read'};return value;
  }catch(error){
    const failure=classifyReadError(error,stage);
    if(failure.fatal)throw failure;
    states[stage]={state:'failed',error:{kind:failure.kind,message:failure.message,operation:failure.operation??(failure.kind==='timeout'?'wait':'extract'),httpStatus:failure.httpStatus}};
    return undefined;
  }
}
const canonical=(text:string)=>text.normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
export function verifyCompany(process:Fields,company:Section,expectedName?:string){
  if(company.state==='empty')return true;
  const fields=Object.assign({},...company.fields) as Fields;
  const names=Object.entries(fields).filter(([key])=>/^(nome empresarial|raz[aã]o social)$/i.test(key)).map(([,value])=>canonical(value));
  const references=Object.entries(process).filter(([key])=>/nome empresarial|raz[aã]o social/i.test(key)).map(([,value])=>canonical(value));
  if(expectedName?.trim())references.splice(0,references.length,canonical(expectedName));
  if(names.some(name=>!name)||names.length===0)throw new ReadFailure('company','incomplete','verify');
  if(references.length&&!names.some(name=>references.includes(name)))throw new ReadFailure('company','identity','verify');
  for(const [label,value]of Object.entries(fields))if(/CNPJ|NIRE|N[uú]mero de Registro/i.test(label)){
    const own=Object.entries(process).find(([key])=>canonical(key)===canonical(label));
    if(own?.[1]&&value&&own[1].replace(/\D/g,'')!==value.replace(/\D/g,''))throw new ReadFailure('company','identity','verify');
  }
  return references.length>0;
}
