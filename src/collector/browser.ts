import { chromium, type Page, type BrowserContext } from '@playwright/test';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { readFileSync } from 'node:fs';
import { QUEUE_STATUS, type Detail, type Fields, type Listing, type Section } from '../shared/domain.js';
import { safeUrl, type Source } from './collector.js';
import { connectionConfig, type ConnectionConfig } from './config.js';
export interface PairMap { root: string; row: string; label: string; value: string; empty: string; expand?: string; headers?: string; emptyTextPattern?: string }
export interface Selectors {
  search: { status: string; filed: string; filedKind?: 'radio' | 'select'; submit: string; ready: string; clear: { selector: string; kind: 'select' | 'input'; value?: string }[] };
  list: { rows: string; protocol: string; company: string; filedAt: string; status: string; analyst: string; total: string; page: string; next: string; empty: string; totalPattern?: string };
  detail: { process: PairMap; company: PairMap; requirements: PairMap; history: string; movement: string; movementType: string; movementTime: string; assignments: string; assignment: string; assignmentName: string; assignmentTime: string; noAssignments: string; noHistory: string; expandHistory?: string; expandAssignments?: string; movementTimePattern?: string; assignmentNamePattern?: string; assignmentTimePattern?: string; assignmentsEmptyTextPattern?: string; settleAssignmentsAjax?: boolean };
}
function extract(text: string, pattern?: string) { if (!pattern) return text; const m = new RegExp(pattern).exec(text); if (!m?.[1]) throw new Error('Formato observado não corresponde ao mapa'); return m[1].trim(); }
async function value(page: Page, selector: string) { const l = page.locator(selector); if (await l.count() !== 1) throw new Error('Seletor ambíguo ou ausente'); return (await l.evaluate(e => e instanceof HTMLInputElement ? e.value : (e as HTMLElement).innerText)).trim(); }
async function section(page: Page, map: PairMap): Promise<Section> {
  const root = page.locator(map.root);
  if (map.expand && !await root.isVisible() && await page.locator(map.expand).getAttribute('aria-expanded') !== 'true') await page.locator(map.expand).click();
  await root.waitFor({ state: 'visible' });
  const rows = root.locator(map.row);
  const headers = map.headers ? await root.locator(map.headers).allTextContents() : null;
  const fields: Fields[] = [];
  for (const row of await rows.all()) {
    const labels = headers || await row.locator(map.label).allTextContents();
    const values = await row.locator(map.value).allInnerTexts();
    if (!labels.length || labels.length !== values.length || labels.some(l => !l.trim())) throw new Error('Rótulos ausentes ou ambíguos');
    fields.push(Object.fromEntries(labels.map((label,i) => [label.trim().replace(/:$/, '').trim(),values[i].trim()])));
  }
  if (!fields.length) {
    const empty = root.locator(map.empty);
    if (!await empty.isVisible() || map.emptyTextPattern && !new RegExp(map.emptyTextPattern).test(await empty.innerText())) throw new Error('Seção sem confirmação de vazio');
  }
  return { state: fields.length ? 'read' : 'empty', fields };
}
export async function readDetail(page: Page, selectors: Selectors): Promise<Detail> {
  const d = selectors.detail;
  const process = Object.assign({}, ...(await section(page,d.process)).fields) as Fields;
  const company = await section(page,d.company);
  const requirements = await section(page,d.requirements);
  const history = page.locator(d.history);
  if (d.expandHistory && !await history.isVisible()) await page.locator(d.expandHistory).click();
  await history.waitFor();
  const movements = history.locator(d.movement).filter({ visible: true });
  const last = movements.last();
  const lastMovement = await movements.count() ? { type: (await last.locator(d.movementType).innerText()).trim(), timestamp: extract((await last.locator(d.movementTime).innerText()).trim(),d.movementTimePattern) } : null;
  if (!lastMovement && !await history.locator(d.noHistory).isVisible()) throw new Error('Histórico não confirmado');
  const assignments = page.locator(d.assignments);
  await assignments.waitFor({state:'attached'});
  if (d.expandAssignments && await assignments.evaluate(e => getComputedStyle(e).display === 'none')) await page.locator(d.expandAssignments).click();
  if (d.settleAssignmentsAjax) await page.waitForFunction(() => {
    const jq = (window as Window & {jQuery?: {active:number}}).jQuery;
    return jq !== undefined && jq.active === 0;
  });
  if (!d.assignmentsEmptyTextPattern) await assignments.waitFor();
  else await page.waitForFunction(selector => {
    const e = document.querySelector(selector);
    return e !== null && getComputedStyle(e).display !== 'none';
  },d.assignments);
  const records = assignments.locator(d.assignment).filter({ visible: true });
  const assignment = records.last();
  const lastAssignment = await records.count() ? { name: extract((await assignment.locator(d.assignmentName).innerText()).trim(),d.assignmentNamePattern), timestamp: await assignment.locator(d.assignmentTime).count() ? extract((await assignment.locator(d.assignmentTime).innerText()).trim(),d.assignmentTimePattern) : undefined } : null;
  const confirmedEmptyAssignments = d.assignmentsEmptyTextPattern && d.settleAssignmentsAjax && new RegExp(d.assignmentsEmptyTextPattern).test(await assignments.textContent() || '');
  if (!lastAssignment && !confirmedEmptyAssignments && !await assignments.locator(d.noAssignments).isVisible()) throw new Error('Atribuições não confirmadas');
  return { protocol: process['Protocolo REDESIM'], process, company, requirements, lastMovement, lastAssignment };
}
export async function browserSource(context: BrowserContext, list: Page, config: ConnectionConfig, selectors: Selectors): Promise<Source> {
  if (config.profile === 'demo') throw new Error('A coleta autenticada não usa o modo de demonstração');
  // The listing stays isolated from login and details; retries reuse this tab/session.
  list = await context.newPage();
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
    const detail = await context.newPage();
    // Every top-level destination remains within the approved service. Redirects to login are handled as expiration.
    await detail.route('**/*', async route => {
      const request = route.request();
      if (request.isNavigationRequest() && request.frame() === detail.mainFrame()) {
        try { safeUrl(request.url(),config.listingUrl); } catch { await route.abort(); return; }
      }
      await route.continue();
    });
    const source: Source = { mode:config.profile, listingUrl:config.listingUrl, reset:search, async page(number) {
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
      const rows: Listing[] = [];
      for (const row of await list.locator(s.rows).all()) {
        const link = row.locator(s.protocol);
        const href = await link.getAttribute('href');
        // Click-driven destinations require assisted inspection; do not guess routes.
        if (!href || href.startsWith('javascript:') || href === '#') throw new Error('Destino por clique aguarda inspeção');
        const text = async (sel: string) => (await row.locator(sel).innerText()).trim();
        rows.push({ protocol:(await link.innerText()).trim(), url:safeUrl(href,list.url()), company:await text(s.company), filedAt:await text(s.filedAt), status:await text(s.status), analyst:await text(s.analyst) });
      }
      const total = Number(extract(await value(list,s.total),s.totalPattern));
      const current = Number(await value(list,s.page));
      const next = list.locator(s.next);
      const hasNext = await next.isVisible() && await next.isEnabled() && await next.getAttribute('aria-disabled') !== 'true';
      return { number:current, total, rows, hasNext, confirmedEmpty:await list.locator(s.empty).isVisible() };
    }, async detail(row) {
      await detail.goto(safeUrl(row.url,config.listingUrl),{waitUntil:'domcontentloaded'});
      if (new URL(detail.url()).origin !== config.origin) throw new Error('Sessão expirada');
      return readDetail(detail,selectors);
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
