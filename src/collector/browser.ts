import { chromium, type Page, type BrowserContext } from '@playwright/test';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { readFileSync } from 'node:fs';
import { QUEUE_STATUS, type Detail, type DetailUpdates, type Fields, type Listing, type Section, type ReadStage, type SectionState, type DetailPart } from '../shared/domain.js';
import { readSection, readPart, verifyCompany, observePage, settlePageAjax, finishPageRequests } from './browser-sections.js';
import { inSession } from './session-queue.js';
import { safeUrl, type Source } from './collector.js';
import { ProtocolMismatchError, atStage, classifyReadError, ReadFailure } from './errors.js';
import { configureCollectionPage } from './browser-network.js';
import { connectionConfig, type ConnectionConfig } from './config.js';
export interface PairMap { root: string; row: string; label: string; value: string; empty: string; expand?: string; headers?: string; emptyTextPattern?: string; container?: string; requiredLabels?: string[] }
export interface Selectors {
  search: { status: string; filed: string; filedKind?: 'radio' | 'select'; submit: string; ready: string; clear: { selector: string; kind: 'select' | 'input'; value?: string }[] };
  list: { rows: string; protocol: string; company: string; filedAt: string; status: string; analyst: string; total: string; page: string; next: string; empty: string; totalPattern?: string };
  detail: { linked?: { root: string; protocols: string; expand: string }; protocol?: string; process: PairMap; company: PairMap; requirements?: PairMap; history: string; movement: string; movementType: string; movementTime: string; assignments: string; assignment: string; assignmentName: string; assignmentTime: string; noAssignments: string; noHistory: string; expandHistory?: string; expandAssignments?: string; movementTimePattern?: string; assignmentNamePattern?: string; assignmentTimePattern?: string; assignmentsEmptyTextPattern?: string; settleAssignmentsAjax?: boolean; movementTypePattern?: string };
}
function extract(text: string, pattern?: string, stage: ReadStage = 'listing') { if (!pattern) return text; const m = new RegExp(pattern).exec(text); if (!m?.[1]) throw new ReadFailure(stage,'format'); return m[1].trim(); }
async function value(page: Page, selector: string) { const l = page.locator(selector); if (await l.count() !== 1) throw new Error('Seletor ambíguo ou ausente'); return (await l.evaluate(e => e instanceof HTMLInputElement ? e.value : (e as HTMLElement).innerText)).trim(); }
async function settleAjax(page:Page){await settlePageAjax(page);}
async function movement(page:Page,selectors:Selectors):Promise<Detail['lastMovement']>{
  const d=selectors.detail,root=page.locator(d.history);
  return atStage('history',async()=>{
    if(d.expandHistory&&!await root.isVisible())await page.locator(d.expandHistory).click();
    if(d.settleAssignmentsAjax)await settleAjax(page);
    await root.waitFor();
    const result=await root.evaluate((element,d)=>{
      const dom={visible(node:Element){return getComputedStyle(node).visibility!=='hidden'&&!!node.getBoundingClientRect().height;}};
      const rows=[...element.querySelectorAll(d.movement)].filter(node=>dom.visible(node));
      const row=rows.filter(node=>{
        if(!d.movementTypePattern)return true;
        const type=(node.querySelector(d.movementType)?.textContent||'').trim();
        const time=(node.querySelector(d.movementTime)?.textContent||'').trim();
        return new RegExp(d.movementTypePattern,'i').test(type)||/\d{2}\/\d{2}\/\d{4}/.test(time);
      }).at(-1);
      const values=row?[d.movementType,d.movementTime].map(selector=>{
        const node=row.querySelector(selector) as HTMLElement|null;if(!node)throw new Error('Campos de movimentação ausentes');return node.innerText.trim();
      }):null;
      const empty=element.querySelector(d.noHistory);return {values,empty:!!empty&&dom.visible(empty)};
    },d);
    if(!result.values){if(!result.empty)throw new ReadFailure('history','incomplete','extract');return null;}
    return {type:result.values[0],timestamp:extract(result.values[1],d.movementTimePattern,'history')};
  });
}
async function assignment(page:Page,selectors:Selectors):Promise<Detail['lastAssignment']>{
 const d=selectors.detail,root=page.locator(d.assignments);
 return atStage('assignments',async()=>{
  await root.waitFor({state:'attached'});
  if(d.expandAssignments&&await root.evaluate(element=>getComputedStyle(element).display==='none'))await page.locator(d.expandAssignments).click();
  if(d.settleAssignmentsAjax)await settleAjax(page);
  if(!d.assignmentsEmptyTextPattern)await root.waitFor();
  else await page.waitForFunction(selector=>{const element=document.querySelector(selector);return element!==null&&getComputedStyle(element).display!=='none';},d.assignments);
  const result=await root.evaluate((element,d)=>{
    const dom={visible(node:Element){return getComputedStyle(node).visibility!=='hidden'&&!!node.getBoundingClientRect().height;}};
    const row=[...element.querySelectorAll(d.assignment)].filter(node=>dom.visible(node)).at(-1);
    const name=row?.querySelector(d.assignmentName) as HTMLElement|null,time=row?.querySelector(d.assignmentTime) as HTMLElement|null;
    if(row&&!name)throw new Error('Nome da atribuição ausente');
    const empty=element.querySelector(d.noAssignments);
    return {values:row?{name:name!.innerText.trim(),timestamp:time?.innerText.trim()}:null,empty:!!empty&&dom.visible(empty),text:element.textContent||''};
  },d);
  if(!result.values){
    if(!result.empty&&!(d.assignmentsEmptyTextPattern&&d.settleAssignmentsAjax&&new RegExp(d.assignmentsEmptyTextPattern).test(result.text)))throw new ReadFailure('assignments','incomplete','extract');
    return null;
  }
  return {name:extract(result.values.name,d.assignmentNamePattern,'assignments'),timestamp:result.values.timestamp!==undefined?extract(result.values.timestamp,d.assignmentTimePattern,'assignments'):undefined};
 });
}
async function readLinkedProtocols(page: Page, selectors: Selectors): Promise<string[] | undefined> {
  const map = selectors.detail.linked;
  if (!map) return undefined;
  const heading = page.locator(map.expand);
  const root = page.locator(map.root);
  if (selectors.detail.settleAssignmentsAjax) await settleAjax(page);
  // SIGFÁCIL keeps the entire optional section hidden when there are no links.
  // Decide only after the initial AJAX has finished.
  if (!await heading.count() && !await root.count()) return [];
  if (await heading.count() !== 1) throw new Error('Seção de vinculados ambígua ou ausente');
  if (!await heading.isVisible() && !await root.isVisible()) return [];
  if (!await root.isVisible()) await heading.click();
  await root.waitFor({ state: 'visible' });
  if (selectors.detail.settleAssignmentsAjax) await settleAjax(page);
  // Protocols are the observed ids of the linked-process headings, not document text.
  const protocols = await root.locator(map.protocols).evaluateAll(nodes => nodes.map(node => node.id.trim()));
  if (protocols.some(protocol => !protocol) || new Set(protocols).size !== protocols.length) throw new Error('Protocolos vinculados ausentes ou ambíguos');
  return protocols;
}
async function checkedLinkedProtocols(page: Page, selectors: Selectors, protocol: string | null, expected?: string) {
  if (expected && protocol !== expected) {
    let linkedProtocols: string[] | undefined;
    try { linkedProtocols = await atStage('linked',()=>readLinkedProtocols(page, selectors)); }
    catch(error) { if(classifyReadError(error,'linked').fatal)throw error; }
    throw new ProtocolMismatchError(expected,protocol,linkedProtocols);
  }
  return atStage('linked',()=>readLinkedProtocols(page, selectors));
}
async function identity(page:Page,selectors:Selectors){
 const d=selectors.detail;
 return atStage('identity',async()=>{
  const field=d.protocol?page.locator(d.protocol):page.locator(d.process.root).locator(d.process.row).filter({has:page.locator(d.process.label).filter({hasText:/^\s*Protocolo REDESIM:?\s*$/i})}).locator(d.process.value);
  await field.waitFor({state:'visible'});if(await field.count()!==1)throw new ReadFailure('identity','incomplete','extract');
  const protocol=(await field.innerText()).trim();if(!protocol)throw new ReadFailure('identity','incomplete','extract');return protocol;
 });
}
async function mutableParts(page:Page,selectors:Selectors,states:Partial<Record<DetailPart,SectionState>>){
 // Exigência is no longer opened or extracted. Keep a neutral value for stored schema compatibility.
 const lastMovement=await readPart('history',()=>movement(page,selectors),states);
 const lastAssignment=await readPart('assignments',()=>assignment(page,selectors),states);
 return {requirements:{state:'unavailable' as const,fields:[]},lastMovement:lastMovement??null,lastAssignment:lastAssignment??null};
}
export async function readUpdates(page:Page,selectors:Selectors,expectedProtocol?:string):Promise<DetailUpdates>{
 const protocol=await identity(page,selectors),sectionStates:Partial<Record<DetailPart,SectionState>>={};
 if(expectedProtocol&&protocol!==expectedProtocol)await checkedLinkedProtocols(page,selectors,protocol,expectedProtocol);
 const linkedProtocols=await readPart('linked',()=>checkedLinkedProtocols(page,selectors,protocol,expectedProtocol),sectionStates);
 return {protocol,...(linkedProtocols!==undefined?{linkedProtocols}:{}),...await mutableParts(page,selectors,sectionStates),sectionStates};
}
export async function readDetail(page:Page,selectors:Selectors,expectedProtocol?:string,expectedCompany?:string):Promise<Detail>{
 const process=Object.assign({},...(await readSection(page,selectors.detail.process,'process',!!selectors.detail.settleAssignmentsAjax)).fields) as Fields;
 const protocol=process['Protocolo REDESIM'];
 if(expectedProtocol&&protocol!==expectedProtocol)await checkedLinkedProtocols(page,selectors,protocol||null,expectedProtocol);
 if(!protocol)throw new ReadFailure('identity','incomplete','verify');
 const sectionStates:Partial<Record<DetailPart,SectionState>>={process:{state:'read'}};
 const linkedProtocols=await readPart('linked',()=>checkedLinkedProtocols(page,selectors,protocol,expectedProtocol),sectionStates);
 let fixedVerified=false;
 const company=await readPart('company',async()=>{
  const section=await readSection(page,selectors.detail.company,'company',!!selectors.detail.settleAssignmentsAjax);
  fixedVerified=verifyCompany(process,section,expectedCompany);return section;
 },sectionStates);
 return {protocol,process,company:company??{state:'unavailable',fields:[]},...(linkedProtocols!==undefined?{linkedProtocols}:{}),...await mutableParts(page,selectors,sectionStates),sectionStates,fixedVerified};
}
export async function browserSource(context: BrowserContext, list: Page, config: ConnectionConfig, selectors: Selectors): Promise<Source> {
  if (config.profile === 'demo') throw new Error('A coleta autenticada não usa o modo de demonstração');
  // Finish authentication/listing requests before starting the session queue.
  await inSession(context,()=>finishPageRequests(list));
  list = await context.newPage();
  const listNetwork = await configureCollectionPage(context,list,config.listingUrl,config.loginUrl);
  const waitForResults = async () => {
    await list.locator(selectors.search.ready).waitFor();
    // On SIGFÁCIL, rows, page number and total may update at different moments.
    // Read them only when the jQuery request that renders the grid has finished.
    await list.waitForFunction(() => {
      const jq = (window as Window & { jQuery?: { active: number } }).jQuery;
      return jq === undefined || jq.active === 0;
    });
    if (new URL(list.url()).origin !== config.origin) throw new Error('Sessão expirada');
  };
  const search = async () => {
    await list.goto(config.listingUrl);
    if (new URL(list.url()).origin !== config.origin) throw new Error('Sessão expirada');
    for (const filter of selectors.search.clear) {
      if (filter.kind === 'select') await list.locator(filter.selector).selectOption(filter.value ?? '');
      else await list.locator(filter.selector).fill(filter.value ?? '');
    }
    await list.locator(selectors.search.status).selectOption({ label: QUEUE_STATUS });
    if (selectors.search.filedKind === 'radio') await list.locator(selectors.search.filed).check();
    else await list.locator(selectors.search.filed).selectOption({ label: 'Sim' });
    await list.locator(selectors.search.submit).click();
    await waitForResults();
  };
  await inSession(context,search);
  const detailPages = [await context.newPage()];
  observePage(detailPages[0]);
  detailPages[0].setDefaultTimeout(30000);
  const detailNetworks = [await configureCollectionPage(context,detailPages[0],config.listingUrl,config.loginUrl)];
  async function withDetailPage<T>(read: (page: Page) => Promise<T>): Promise<T> {
    return inSession(context,async()=>{try{return await read(detailPages[0]);}finally{await finishPageRequests(detailPages[0]);}});
  }
  const openDetail = async (page: Page, row: Listing) => {
    const network=detailNetworks[detailPages.indexOf(page)];
    const previousRedirects=network.sessionRedirects;
    let response;
    try { response=await page.goto(safeUrl(row.url,config.listingUrl),{waitUntil:'domcontentloaded'}); }
    catch(error){if(network.sessionRedirects>previousRedirects)throw new ReadFailure('navigation','session');throw error;}
    if (response?.status()===401 || response?.status()===403 || new URL(page.url()).origin !== config.origin || await page.locator('input[type=password]').isVisible()) throw new ReadFailure('navigation','session');
  };
    const source: Source = { mode:config.profile, listingUrl:config.listingUrl, detailConcurrency:1, requiresVerifiedCache:true,
      diagnostics:() => Object.fromEntries(Object.keys(listNetwork).map(key => [key,[listNetwork,...detailNetworks].reduce((sum,stats) => sum + stats[key as keyof typeof stats],0)])),
      reset:()=>inSession(context,search), async page(number) {
      return inSession(context,async()=>{
      if (new URL(list.url()).origin !== config.origin) throw new Error('Sessão expirada');
      const s = selectors.list;
      if (number > 1) {
        const before = await list.locator(s.rows).allTextContents();
        const beforePage = await value(list,s.page);
        await list.locator(s.next).click();
        await list.waitForFunction(({ row, page, before, beforePage }) => {
          const field = document.querySelector(page);
          const p = field instanceof HTMLInputElement ? field.value : field?.textContent?.trim();
          const rows = Array.from(document.querySelectorAll(row)).map(r => r.textContent?.trim());
          return p !== beforePage && JSON.stringify(rows) !== JSON.stringify(before.map(r => r.trim()));
        }, { row:s.rows, page:s.page, before, beforePage });
        await waitForResults();
      }
      if (new URL(list.url()).origin !== config.origin) throw new Error('Sessão expirada');
      const snapshot = await list.evaluate(s => {
        const dom = {
          field(root: ParentNode,selector: string): HTMLElement {
            const nodes = root.querySelectorAll(selector);
            if (nodes.length !== 1) throw new Error('Seletor ambíguo ou ausente');
            return nodes[0] as HTMLElement;
          },
          text(root: ParentNode,selector: string): string { return this.field(root,selector).innerText.trim(); },
          input(selector: string): string { const node = this.field(document,selector); return node instanceof HTMLInputElement ? node.value : node.innerText.trim(); },
        };
        return {
          rows:[...document.querySelectorAll(s.rows)].map(row => ({
            protocol:dom.text(row,s.protocol),url:dom.field(row,s.protocol).getAttribute('href') || '',
            company:dom.text(row,s.company),filedAt:dom.text(row,s.filedAt),status:dom.text(row,s.status),analyst:dom.text(row,s.analyst),
          })),total:dom.input(s.total),number:dom.input(s.page),
        };
      },s);
      const rows: Listing[] = snapshot.rows.map(row => {
        if (!row.url || row.url.startsWith('javascript:') || row.url === '#') throw new Error('Destino por clique aguarda inspeção');
        return { ...row,url:safeUrl(row.url,list.url()) };
      });
      const total = Number(extract(snapshot.total,s.totalPattern));
      const current = Number(snapshot.number);
      const next = list.locator(s.next);
      const hasNext = await next.isVisible() && await next.isEnabled() && await next.getAttribute('aria-disabled') !== 'true';
      return { number:current, total, rows, hasNext, confirmedEmpty:await list.locator(s.empty).isVisible() };
      });
    }, async detail(row) {
      return withDetailPage(async page => {
        await atStage('navigation',()=>openDetail(page,row));
        return readDetail(page,selectors,row.protocol,row.company);
      });
    }, async updates(row) {
      return withDetailPage(async page => {
        await atStage('navigation',()=>openDetail(page,row));
        return readUpdates(page,selectors,row.protocol);
      });
    } };
  return source;
}
export async function realSource(config = connectionConfig('real')): Promise<{ source: Source; context: BrowserContext; list: Page; close: () => Promise<void> }> {
  const selectorPath = process.env.SIGFACIL_SELECTORS || 'config/selectors.sigfacil.json';
  const selectors = JSON.parse(readFileSync(selectorPath,'utf8')) as Selectors;
  // Login/session state stays in this nonpersistent browser context.
  const browser = await chromium.launch({ headless:false, executablePath:config.executablePath });
  try {
    const context = await browser.newContext();
    const list = await context.newPage();
    await list.goto(config.loginUrl);
    const rl = createInterface({input:stdin,output:stdout});
    try { await rl.question('Digite seu login e sua senha manualmente no navegador. Após concluir a autenticação, pressione Enter aqui. '); } finally { rl.close(); }
    await list.goto(config.listingUrl);
    const source = await browserSource(context,list,config,selectors);
    return { source, context, list, close:() => browser.close() };
  } catch (e) { await browser.close(); throw e; }
}
