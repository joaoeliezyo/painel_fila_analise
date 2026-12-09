import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import type { ConnectionConfig } from './config.js';
import { readDetail, type Selectors } from './browser.js';
import { safeUrl, validateDetail } from './collector.js';
import { Store } from '../server/store.js';
import { QUEUE_STATUS } from '../shared/domain.js';

// Independent DOM reading for reconciliation; never inspect authentication state.
async function observedDetail(page: Page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('#card-andamento-processo > tr')].filter(e => !!e.getBoundingClientRect().height);
    const row = rows.at(-1);
    const values = row ? [...row.querySelectorAll<HTMLElement>('td')].map(e => e.innerText.trim()) : [];
    const assignments = [...document.querySelectorAll('#andamento-atribuicoes > tr')].filter(e => !!e.getBoundingClientRect().height);
    const assignment = assignments.at(-1)?.querySelector<HTMLElement>('td:nth-child(2)')?.innerText?.trim() || '';
    return {
      protocol:document.querySelector('#card-dados-processo #protocolo_redesim')?.textContent?.trim(),
      movement:values.length ? {type:values[0],timestamp:values[1].match(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/)?.[0]} : null,
      assignment:assignment ? {name:assignment.split('para:').slice(1).join('para:').trim(),timestamp:assignment.match(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/)?.[0]} : null,
      companyFields:document.querySelectorAll('#dados-lista-estabelicimento dl').length,
      requirementRecords:document.querySelectorAll('#dados-exigencia-table > tr:has(td:nth-child(5))').length,
      requirementsEmpty:document.querySelector('#card-dados-exigencias .alert-info')?.textContent?.trim() === 'Nenhum registro encontrado',
    };
  });
}
export async function inspectSingle(page: Page, selectorPath = 'config/selectors.sigfacil.json') {
  const selectors = JSON.parse(readFileSync(selectorPath,'utf8')) as Selectors;
  const detail = await readDetail(page,selectors);
  const ui = await observedDetail(page);
  const matches = detail.protocol === ui.protocol && JSON.stringify(detail.lastMovement) === JSON.stringify(ui.movement) && JSON.stringify(detail.lastAssignment) === JSON.stringify(ui.assignment);
  return { matches, protocol:detail.protocol, movement:detail.lastMovement, assignment:detail.lastAssignment, company:detail.company.state, requirements:detail.requirements.state, requirementRecords:detail.requirements.fields.length, ui };
}
export async function retryAndReconcile(context: BrowserContext, config: ConnectionConfig, selectorPath = 'config/selectors.sigfacil.json', onlyUnread = false) {
  const selectors = JSON.parse(readFileSync(selectorPath,'utf8')) as Selectors;
  const store = new Store(config.databasePath);
  store.bindEnvironment(config.profile,config.origin);
  const before = store.snapshot();
  if (!before.run || before.run.mode !== config.profile) {store.close();throw new Error('Não há lista válida deste ambiente');}
  const selected = onlyUnread ? before.items.filter(i => i.detailStatus !== 'read') : before.items;
  let prior: {runId:number;compared:number;mismatches:string[];states:Record<string,number>} | null = null;
  if (onlyUnread) {
    try { const r=JSON.parse(readFileSync(`data/${config.profile}/detail-reconciliation.json`,'utf8')); if(r.runId===before.run.id && r.compared===before.items.length-selected.length)prior=r; } catch {}
  }
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  store.acquire();
  let read=0,failed=0,consecutive=0,compared=0;const mismatches:string[]=[];
  const states={companyEmpty:0,requirementsEmpty:0,requirementsFilled:0,historyEmpty:0,assignmentsEmpty:0};
  try {
    for (const row of selected) {
      try {
        await page.goto(safeUrl(row.url,config.listingUrl),{waitUntil:'domcontentloaded'});
        const detail = await readDetail(page,selectors);
        const ui = await observedDetail(page);
        if (ui.protocol !== row.protocol || JSON.stringify(detail.lastMovement) !== JSON.stringify(ui.movement) || JSON.stringify(detail.lastAssignment) !== JSON.stringify(ui.assignment)) {mismatches.push(row.protocol);throw new Error('Reconciliation mismatch');}
        store.saveDetail(row.protocol,validateDetail(detail,row.protocol,before.timezone),new Date().toISOString());
        compared++;read++;consecutive=0;
        states.companyEmpty+=Number(detail.company.state==='empty');
        states.requirementsEmpty+=Number(detail.requirements.state==='empty');
        states.requirementsFilled+=Number(detail.requirements.state==='read');
        states.historyEmpty+=Number(!detail.lastMovement);states.assignmentsEmpty+=Number(!detail.lastAssignment);
      } catch {
        store.failDetail(row.protocol,'Leitura ou reconciliação do detalhe não concluída');failed++;consecutive++;
        if(consecutive>=3){store.warnDetails(before.run.id,'Leitura interrompida após três falhas consecutivas. Verifique as seções pendentes antes de repetir.');break;}
      }
      if((read+failed)%10===0)console.log(JSON.stringify({stage:'details',read,failed,total:before.items.length}));
    }
    if(store.snapshot().items.every(i=>i.detailStatus==='read'))store.db.prepare('UPDATE runs SET detailWarning=NULL WHERE id=?').run(before.run.id);
    const current=store.snapshot();
    const cumulativeMismatches=prior ? [...prior.mismatches.filter(p=>!selected.some(i=>i.protocol===p)),...mismatches] : mismatches;
    const cumulativeStates=Object.fromEntries(Object.entries(states).map(([key,n])=>[key,n+(prior?.states[key]||0)]));
    const report={checkedAt:new Date().toISOString(),runId:before.run.id,total:before.items.length,attempted:selected.length,read:current.items.filter(i=>i.detailStatus==='read').length,failed:current.items.filter(i=>i.detailStatus==='failed').length,compared:compared+(prior?.compared||0),mismatches:cumulativeMismatches,states:cumulativeStates};
    mkdirSync(`data/${config.profile}`,{recursive:true,mode:0o700});writeFileSync(`data/${config.profile}/detail-reconciliation.json`,JSON.stringify(report,null,2),{mode:0o600});
    return report;
  } finally {store.finish();store.close();await page.close();}
}

export async function reconcileListing(page: Page, config: ConnectionConfig) {
  const store=new Store(config.databasePath);const saved=store.snapshot();store.close();
  if(!saved.run)throw new Error('Sem lista válida');
  await page.goto(config.listingUrl);
  for(const id of ['protocolo_redesim','protocolo_siarco','cnpj','nire','razao_social']) await page.locator(`#${id}`).fill('');
  await page.locator('#evento_option').selectOption('0');
  await page.locator('#status_option').selectOption({label:QUEUE_STATUS});
  await page.locator("input[name='protocolado'][value='2']").check();
  await page.locator('#pesquisarControleContratoSociais input[type=submit]').click();
  await page.locator('#gridTfoot').waitFor();
  const observed:{protocol:string;analyst:string}[]=[];let pages=0;let total:number|undefined;
  for(let i=1;i<=10000;i++){
    const ui=await page.evaluate(()=>({
      total:Number(document.querySelector('#gridTfoot .total-paginas')?.textContent?.match(/Total:\s*(\d+)/)?.[1]),
      page:Number((document.querySelector('#paginacao-grid') as HTMLInputElement)?.value),
      rows:[...document.querySelectorAll('#grid tbody tr')].map(tr=>{const c=tr.querySelectorAll('td');return {protocol:c[0]?.querySelector('a')?.textContent?.trim()||'',analyst:(c[4] as HTMLElement)?.innerText?.trim()||'',status:c[3]?.textContent?.trim()};}),
      next:[...document.querySelectorAll('#gridTfoot a')].find(a=>a.textContent?.includes('Próxima'))?.getAttribute('href'),
    }));
    if(ui.page!==i||!Number.isInteger(ui.total)||ui.total<0||total!==undefined&&total!==ui.total||ui.rows.some(r=>r.status!==QUEUE_STATUS))throw new Error('Listagem instável durante conferência');
    total=ui.total;pages++;observed.push(...ui.rows.map(({protocol,analyst})=>({protocol,analyst})));
    if(!ui.next)break;
    safeUrl(ui.next,page.url());
    await page.locator('#gridTfoot a').filter({hasText:'Próxima'}).click();
    await page.waitForFunction(n=>Number((document.querySelector('#paginacao-grid') as HTMLInputElement)?.value)===n,i+1);
    await page.locator('#gridTfoot').waitFor();
  }
  const byProtocol=new Map(observed.map(r=>[r.protocol,r]));
  const absent=saved.items.filter(r=>!byProtocol.has(r.protocol)).map(r=>r.protocol);
  const extra=observed.filter(r=>!saved.items.some(i=>i.protocol===r.protocol)).map(r=>r.protocol);
  const analysts=saved.items.filter(r=>byProtocol.has(r.protocol)&&r.analyst!==byProtocol.get(r.protocol)!.analyst).map(r=>r.protocol);
  const report={checkedAt:new Date().toISOString(),runId:saved.run.id,savedTotal:saved.items.length,interfaceTotal:total,pages,unique:byProtocol.size,observed:observed.length,absent,extra,analystMismatches:analysts,matches:total===saved.items.length&&observed.length===byProtocol.size&&!absent.length&&!extra.length&&!analysts.length};
  mkdirSync(`data/${config.profile}`,{recursive:true,mode:0o700});writeFileSync(`data/${config.profile}/list-reconciliation.json`,JSON.stringify(report,null,2),{mode:0o600});
  return report;
}
