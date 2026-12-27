import { chromium, type Page, type BrowserContext } from '@playwright/test';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { readFileSync } from 'node:fs';
import { QUEUE_STATUS, type Detail, type DetailUpdates, type Fields, type Listing, type Section } from '../shared/domain.js';
import { safeUrl, type Source } from './collector.js';
import { ProtocolMismatchError } from './errors.js';
import { configureCollectionPage } from './browser-network.js';
import { connectionConfig, type ConnectionConfig } from './config.js';
export interface PairMap { root: string; row: string; label: string; value: string; empty: string; expand?: string; headers?: string; emptyTextPattern?: string }
export interface Selectors {
  search: { status: string; filed: string; filedKind?: 'radio' | 'select'; submit: string; ready: string; clear: { selector: string; kind: 'select' | 'input'; value?: string }[] };
  list: { rows: string; protocol: string; company: string; filedAt: string; status: string; analyst: string; total: string; page: string; next: string; empty: string; totalPattern?: string };
  detail: { protocol?: string; process: PairMap; company: PairMap; requirements: PairMap; history: string; movement: string; movementType: string; movementTime: string; assignments: string; assignment: string; assignmentName: string; assignmentTime: string; noAssignments: string; noHistory: string; expandHistory?: string; expandAssignments?: string; movementTimePattern?: string; assignmentNamePattern?: string; assignmentTimePattern?: string; assignmentsEmptyTextPattern?: string; settleAssignmentsAjax?: boolean };
}
function extract(text: string, pattern?: string) { if (!pattern) return text; const m = new RegExp(pattern).exec(text); if (!m?.[1]) throw new Error('Formato observado não corresponde ao mapa'); return m[1].trim(); }
async function value(page: Page, selector: string) { const l = page.locator(selector); if (await l.count() !== 1) throw new Error('Seletor ambíguo ou ausente'); return (await l.evaluate(e => e instanceof HTMLInputElement ? e.value : (e as HTMLElement).innerText)).trim(); }
async function settleAjax(page: Page) {
  await page.waitForFunction(() => {
    const jq = (window as Window & {jQuery?: {active:number}}).jQuery;
    return jq !== undefined && jq.active === 0;
  });
}
async function section(page: Page, map: PairMap, waitForAjax = false): Promise<Section> {
  const root = page.locator(map.root);
  if (map.expand && !await root.isVisible() && await page.locator(map.expand).getAttribute('aria-expanded') !== 'true') await page.locator(map.expand).click();
  await root.waitFor({ state: 'visible' });
  if (waitForAjax) await settleAjax(page);
  const result = await root.evaluate((element,map) => {
    const dom = { text(node: Element) { return (node as HTMLElement).innerText.trim(); } };
    const headers = map.headers ? [...element.querySelectorAll(map.headers)].map(e => e.textContent || '') : null;
    const fields = [...element.querySelectorAll(map.row)].map(row => {
      const labels = headers || [...row.querySelectorAll(map.label)].map(e => e.textContent || '');
      const values = [...row.querySelectorAll(map.value)].map(node => dom.text(node));
      if (!labels.length || labels.length !== values.length || labels.some(label => !label.trim())) throw new Error('Rótulos ausentes ou ambíguos');
      return Object.fromEntries(labels.map((label,index) => [label.trim().replace(/:$/, '').trim(),values[index]]));
    });
    const empty = element.querySelector(map.empty) as HTMLElement | null;
    const visible = empty && getComputedStyle(empty).visibility !== 'hidden' && !!(empty.getBoundingClientRect().width && empty.getBoundingClientRect().height);
    return { fields, emptyText: visible ? dom.text(empty!) : null };
  },map);
  if (!result.fields.length && (result.emptyText === null || map.emptyTextPattern && !new RegExp(map.emptyTextPattern).test(result.emptyText))) throw new Error('Seção sem confirmação de vazio');
  return { state: result.fields.length ? 'read' : 'empty', fields: result.fields };
}
async function readHistorySections(page: Page, selectors: Selectors): Promise<Pick<DetailUpdates, 'lastMovement' | 'lastAssignment'>> {
  const d = selectors.detail;
  const history = page.locator(d.history);
  if (d.expandHistory && !await history.isVisible()) await page.locator(d.expandHistory).click();
  await history.waitFor();
  const assignments = page.locator(d.assignments);
  await assignments.waitFor({state:'attached'});
  if (d.expandAssignments && await assignments.evaluate(e => getComputedStyle(e).display === 'none')) await page.locator(d.expandAssignments).click();
  if (d.settleAssignmentsAjax) await settleAjax(page);
  if (!d.assignmentsEmptyTextPattern) await assignments.waitFor();
  else await page.waitForFunction(selector => {
    const e = document.querySelector(selector);
    return e !== null && getComputedStyle(e).display !== 'none';
  },d.assignments);
  const [movement,assignment] = await Promise.all([
    history.evaluate((element,d) => {
      const dom = { visible(node: Element) { return getComputedStyle(node).visibility !== 'hidden' && !!(node.getBoundingClientRect().width && node.getBoundingClientRect().height); } };
      const row = [...element.querySelectorAll(d.movement)].filter(node => dom.visible(node)).at(-1);
      const values = row ? [d.movementType,d.movementTime].map(selector => {
        const node = row.querySelector(selector) as HTMLElement | null;
        if (!node) throw new Error('Campos de movimentação ausentes');
        return node.innerText.trim();
      }) : null;
      const empty = element.querySelector(d.noHistory);
      return { values: values ? { type:values[0],timestamp:values[1] } : null, empty:!!empty && dom.visible(empty) };
    },d),
    assignments.evaluate((element,d) => {
      const dom = { visible(node: Element) { return getComputedStyle(node).visibility !== 'hidden' && !!(node.getBoundingClientRect().width && node.getBoundingClientRect().height); } };
      const row = [...element.querySelectorAll(d.assignment)].filter(node => dom.visible(node)).at(-1);
      const name = row?.querySelector(d.assignmentName) as HTMLElement | null;
      const time = row?.querySelector(d.assignmentTime) as HTMLElement | null;
      if (row && !name) throw new Error('Nome da atribuição ausente');
      const empty = element.querySelector(d.noAssignments);
      return { values:row ? {name:name!.innerText.trim(),timestamp:time?.innerText.trim()} : null, empty:!!empty && dom.visible(empty), text:element.textContent || '' };
    },d),
  ]);
  const lastMovement = movement.values ? { type:movement.values.type,timestamp:extract(movement.values.timestamp,d.movementTimePattern) } : null;
  if (!lastMovement && !movement.empty) throw new Error('Histórico não confirmado');
  const lastAssignment = assignment.values ? { name:extract(assignment.values.name,d.assignmentNamePattern),timestamp:assignment.values.timestamp !== undefined ? extract(assignment.values.timestamp,d.assignmentTimePattern) : undefined } : null;
  const confirmedEmptyAssignments = d.assignmentsEmptyTextPattern && d.settleAssignmentsAjax && new RegExp(d.assignmentsEmptyTextPattern).test(assignment.text);
  if (!lastAssignment && !confirmedEmptyAssignments && !assignment.empty) throw new Error('Atribuições não confirmadas');
  return { lastMovement, lastAssignment };
}
export async function readUpdates(page: Page, selectors: Selectors, expectedProtocol?: string): Promise<DetailUpdates> {
  const d = selectors.detail;
  // Read only the identity field before associating the dynamic data with the cached process.
  const field = d.protocol ? page.locator(d.protocol) : page.locator(d.process.root).locator(d.process.row)
    .filter({ has: page.locator(d.process.label).filter({ hasText: /^\s*Protocolo REDESIM:?\s*$/i }) }).locator(d.process.value);
  await field.waitFor({ state: 'visible' });
  if (await field.count() !== 1) throw new Error('Protocolo REDESIM ausente ou ambíguo');
  const protocol = (await field.innerText()).trim();
  if (!protocol) throw new Error('Protocolo REDESIM ausente ou ambíguo');
  if (expectedProtocol && protocol !== expectedProtocol) throw new ProtocolMismatchError(expectedProtocol,protocol);
  const requirements = await section(page,d.requirements,d.settleAssignmentsAjax);
  return { protocol, requirements, ...await readHistorySections(page, selectors) };
}
export async function readDetail(page: Page, selectors: Selectors, expectedProtocol?: string): Promise<Detail> {
  const d = selectors.detail;
  const process = Object.assign({}, ...(await section(page,d.process)).fields) as Fields;
  if (expectedProtocol && process['Protocolo REDESIM'] !== expectedProtocol) throw new ProtocolMismatchError(expectedProtocol,process['Protocolo REDESIM'] || null);
  const company = await section(page,d.company);
  const requirements = await section(page,d.requirements,d.settleAssignmentsAjax);
  return { protocol: process['Protocolo REDESIM'], process, company, requirements, ...await readHistorySections(page, selectors) };
}
export async function browserSource(context: BrowserContext, list: Page, config: ConnectionConfig, selectors: Selectors): Promise<Source> {
  if (config.profile === 'demo') throw new Error('A coleta autenticada não usa o modo de demonstração');
  // The listing stays isolated from login and details; retries reuse this tab/session.
  list = await context.newPage();
  const listNetwork = await configureCollectionPage(context,list,config.listingUrl);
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
  await search();
  const detailPages = await Promise.all([context.newPage(),context.newPage()]);
  const detailNetworks = await Promise.all(detailPages.map(page => configureCollectionPage(context,page,config.listingUrl)));
  const available = [...detailPages];
  const waiters: ((page: Page) => void)[] = [];
  async function withDetailPage<T>(read: (page: Page) => Promise<T>): Promise<T> {
    const page = available.pop() ?? await new Promise<Page>(resolve => waiters.push(resolve));
    try { return await read(page); }
    finally { const waiter = waiters.shift(); if (waiter) waiter(page); else available.push(page); }
  }
  const openDetail = async (page: Page, row: Listing) => {
    await page.goto(safeUrl(row.url,config.listingUrl),{waitUntil:'domcontentloaded'});
    if (new URL(page.url()).origin !== config.origin) throw new Error('Sessão expirada');
  };
    const source: Source = { mode:config.profile, listingUrl:config.listingUrl, detailConcurrency:2,
      diagnostics:() => Object.fromEntries(Object.keys(listNetwork).map(key => [key,[listNetwork,...detailNetworks].reduce((sum,stats) => sum + stats[key as keyof typeof stats],0)])),
      reset:search, async page(number) {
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
    }, async detail(row) {
      return withDetailPage(async page => {
        await openDetail(page,row);
        return readDetail(page,selectors,row.protocol);
      });
    }, async updates(row) {
      return withDetailPage(async page => {
        await openDetail(page,row);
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
