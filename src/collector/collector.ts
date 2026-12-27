import { parseTimestamp, QUEUE_STATUS, type Listing, type Detail, type DetailUpdates, type ExtractionProgress, type CollectedDetail } from '../shared/domain.js';
import { ProtocolMismatchError, isProtocolMismatch } from './errors.js';
import type { Store } from '../server/store.js';
export const ORIGIN = 'https://interno.piauidigital.pi.gov.br';
export function safeUrl(raw: string, base = `${ORIGIN}/sigfacil/visualizar-processos/`) {
  const url = new URL(raw, base);
  if (url.origin !== new URL(base).origin || url.username || url.password || !url.pathname.startsWith('/sigfacil/')) throw new Error('Destino de protocolo fora da origem permitida');
  return url.href;
}
export interface PageResult { number: number; total: number; rows: Listing[]; hasNext: boolean; confirmedEmpty?: boolean }
export interface Source { mode: 'demo' | 'real'; listingUrl?: string; detailConcurrency?: 1 | 2; diagnostics?(): Record<string,number>; page(number: number): Promise<PageResult>; detail(row: Listing): Promise<Detail>; updates?(row: Listing): Promise<DetailUpdates>; reset?(): Promise<void> }
export const QUEUE_CHANGED_PREFIX = 'A fila mudou durante a leitura:';
class QueueChangedError extends Error {
  constructor(kind: 'total' | 'page' | 'duplicate' | 'count', expected = 0, received = 0) {
    const reasons = {
      total: `o total passou de ${expected} para ${received} processos.`,
      page: `a paginação retornou ${received} em vez da página ${expected}.`,
      duplicate: 'um protocolo reapareceu entre as páginas.',
      count: `a página final informou ${expected} processos, mas foram encontrados ${received}.`,
    };
    super(`${QUEUE_CHANGED_PREFIX} ${reasons[kind]}`);
  }
}
export function validateDetail(detail: Detail, protocol: string, timezone = 'America/Fortaleza') {
  if (detail.protocol !== protocol || detail.process['Protocolo REDESIM'] !== protocol) throw new ProtocolMismatchError(protocol,detail.protocol !== protocol ? detail.protocol : detail.process['Protocolo REDESIM'] || null);
  if (detail.lastMovement) detail.lastMovement = { ...detail.lastMovement, instant: parseTimestamp(detail.lastMovement.timestamp, timezone), timezone };
  return detail;
}
function detailError(error: unknown) {
  if (error instanceof ProtocolMismatchError) return `O protocolo da fila ${error.expectedProtocol} não corresponde ao REDESIM ${error.actualProtocol || 'não exibido'} do detalhe. Os dados não foram associados.`;
  return isProtocolMismatch(error) ? 'O protocolo REDESIM retornado no detalhe não corresponde ao da listagem. Os dados divergentes não foram associados.' : 'Não foi possível ler ou validar o detalhe';
}
async function readCurrentDetail(store: Store, source: Source, row: Listing, timezone: string, clock: () => Date) {
  const cached = source.updates ? store.latestDetail(row.protocol) : null;
  if (cached && cached.detail.protocol === row.protocol && cached.detail.process['Protocolo REDESIM'] === row.protocol) {
    const updates = await source.updates!(row);
    if (updates.protocol !== row.protocol) throw new ProtocolMismatchError(row.protocol,updates.protocol || null);
    const detail = validateDetail({ ...cached.detail, requirements: updates.requirements, lastMovement: updates.lastMovement, lastAssignment: updates.lastAssignment }, row.protocol, timezone);
    return { detail, readAt: cached.readAt, historyReadAt: clock().toISOString() };
  }
  const detail = validateDetail(await source.detail(row), row.protocol, timezone);
  const readAt = clock().toISOString();
  return { detail, readAt, historyReadAt: readAt };
}
export async function retryDetail(store: Store, source: Source, protocol: string, now = new Date(), isolated = true, onFailure?: (kind: 'identity' | 'read') => void) {
  if (isolated) store.acquire();
  try {
    const snapshot = store.snapshot();
    const row = snapshot.items.find(i => i.protocol === protocol);
    if (!row || snapshot.run?.mode !== source.mode) throw new Error('Protocolo ou fonte incompatível com a lista válida');
    try {
      const result = await readCurrentDetail(store, source, row, snapshot.timezone, () => now);
      store.saveDetail(protocol, result.detail, result.historyReadAt, result.readAt);
      return true;
    }
    catch (error) {
      store.failDetail(protocol, detailError(error));
      onFailure?.(isProtocolMismatch(error) ? 'identity' : 'read');
      return false;
    }
  } finally { if (isolated) store.finish(); }
}

// Validate each pass independently: a failed pass must never authorize removals.
async function readListing(source: Source, signal?: AbortSignal, onPage?: (rows: Listing[], pages: number, total: number) => void) {
  const rows: Listing[] = [], seen = new Set<string>();
  let total: number | undefined;
  for (let number = 1; number <= 10000; number++) {
    if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
    const page = await source.page(number);
    if (!Number.isInteger(page.number) || page.number < 1 || !Number.isInteger(page.total) || page.total < 0) throw new Error('Página ou total inválido');
    if (page.number !== number) throw new QueueChangedError('page', number, page.number);
    if (total !== undefined && total !== page.total) throw new QueueChangedError('total', total, page.total);
    total = page.total;
    if (!page.rows.length && !(number === 1 && total === 0 && page.confirmedEmpty && !page.hasNext)) throw new Error('Página vazia sem confirmação de fila vazia');
    for (const row of page.rows) {
      if (seen.has(row.protocol)) throw new QueueChangedError('duplicate');
      if (!row.protocol.trim() || row.status.trim() !== QUEUE_STATUS) throw new Error('Protocolo ausente ou status inesperado');
      seen.add(row.protocol); rows.push({ ...row, url: safeUrl(row.url, source.listingUrl) });
    }
    onPage?.(rows, number, total);
    if (rows.length > total || (page.hasNext && rows.length >= total)) throw new QueueChangedError('count', total, rows.length);
    if (!page.hasNext) {
      if (rows.length !== total) throw new QueueChangedError('count', total, rows.length);
      return { rows, pages: number };
    }
  }
  throw new Error('Limite de segurança da paginação atingido');
}
function listingSignature(rows: Listing[]) {
  // Link tokens may change on a fresh search; compare the business fields instead.
  return JSON.stringify(rows.map(({ protocol, analyst, status, company, filedAt }) => [protocol, analyst, status, company, filedAt]).sort((a,b) => a[0].localeCompare(b[0])));
}
class FinalListingError extends Error {}

export async function collect(store: Store, source: Source, at: Date | (() => Date) = () => new Date(), signal?: AbortSignal, onProgress?: (progress: ExtractionProgress) => void) {
  const clock = typeof at === 'function' ? at : () => at;
  const id = store.start(source.mode, clock().toISOString());
  let rows: Listing[] = [], total: number | null = null, pages = 0;
  let processed = 0, failed = 0;
  const details = new Map<string, CollectedDetail>();
  const report = (stage: ExtractionProgress['stage']) => onProgress?.({
    stage, listed: rows.length, processed, failed, total, pages,
    percent: total === null ? null : total === 0 ? 99 : Math.min(99, Math.floor((rows.length + processed) / (2 * total) * 100)),
  });
  try {
    await readListing(source, signal, (listed, count, expected) => {
      rows = listed; pages = count; total = expected;
      store.progress(id, pages, total);
      report('listing');
    });
    const initialProtocols = new Set(rows.map(row => row.protocol));
    const timezone = store.snapshot().timezone;
    let consecutiveFailures = 0, stoppedDetails = false;
    report('details');
    const concurrency = source.detailConcurrency === 2 ? 2 : 1;
    for (let offset = 0; offset < rows.length; offset += concurrency) {
      if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
      const batch = rows.slice(offset,offset + concurrency);
      const results = await Promise.all(batch.map(async row => {
        try { return await readCurrentDetail(store, source, row, timezone, clock); }
        catch (error) { return { error: detailError(error), identityMismatch:isProtocolMismatch(error) }; }
      }));
      if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
      // Apply results in listing order, regardless of which tab finishes first.
      for (let index = 0; index < batch.length; index++) {
        const result = results[index];
        details.set(batch[index].protocol,result);
        if ('error' in result) { failed++; consecutiveFailures = result.identityMismatch ? 0 : consecutiveFailures + 1; }
        else consecutiveFailures = 0;
        processed++;
        report('details');
        if (consecutiveFailures >= 3) stoppedDetails = true;
      }
      // Finish the already-started pair, but do not schedule more after the failure limit.
      if (stoppedDetails) break;
    }
    // Confirm a matching pair of complete listings, without repeating detail reads.
    // The initial list can serve as the first member of the pair if nothing changed.
    let previous: string | null = listingSignature(rows), confirmed = false;
    report('reconciling');
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
      try {
        if (source.reset) await source.reset();
        else if (source.mode === 'real') throw new Error('Fonte sem reinício de consulta');
        const final = await readListing(source, signal);
        const signature = listingSignature(final.rows);
        if (signature === previous) {
          rows = final.rows; pages = final.pages; total = rows.length;
          confirmed = true; break;
        }
        previous = signature;
      } catch {
        // An interrupted pass cannot be compared with the following one.
        previous = null;
      }
    }
    if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
    if (!confirmed) throw new FinalListingError('Conferência final não concluída: não foi possível confirmar a fila em até três consultas. A última lista válida foi preservada. Tente atualizar novamente.');
    processed = rows.filter(row => details.has(row.protocol)).length;
    failed = rows.filter(row => { const result = details.get(row.protocol); return result && 'error' in result; }).length;
    const pending = rows.length - processed;
    const arrivals = rows.filter(row => !initialProtocols.has(row.protocol)).length;
    const warnings = [
      ...(stoppedDetails && pending ? ['Leitura de detalhes interrompida após três falhas consecutivas de leitura ou acesso.'] : []),
      ...(failed ? [`${failed} detalhe(s) com falha de leitura ou identificação. Os dados não validados não foram associados.`] : []),
      ...(arrivals ? [`${arrivals} processo(s) encontrado(s) na conferência final foram incluídos com detalhes pendentes.`] : []),
      ...(pending ? [`${pending} detalhe(s) permanecem pendentes. Use Ler detalhes pendentes para continuar.`] : []),
    ];
    if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
    store.publish(id, rows, pages, clock().toISOString(), details, warnings.join(' ') || null);
    report('reconciling');
    return id;
  } catch (error) {
    // Do not persist page content, URLs with query tokens, or raw browser errors.
    const message = error instanceof QueueChangedError || error instanceof FinalListingError ? error.message : error instanceof Error && ['Coleta cancelada pelo operador', 'Sessão expirada', 'Página ou total inválido', 'Página vazia sem confirmação de fila vazia', 'Protocolo ausente ou status inesperado', 'Paginação divergente', 'Contagem final divergente', 'Destino de protocolo fora da origem permitida'].includes(error.message) ? error.message : 'Listagem incompleta: falha de leitura';
    store.incomplete(id, pages, message, clock().toISOString());
    return id;
  } finally { store.finish(); }
}
