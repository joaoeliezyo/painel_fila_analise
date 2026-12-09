import { parseTimestamp, QUEUE_STATUS, type Listing, type Detail, type ExtractionProgress } from '../shared/domain.js';
import type { Store } from '../server/store.js';
export const ORIGIN = 'https://interno.piauidigital.pi.gov.br';
export function safeUrl(raw: string, base = `${ORIGIN}/sigfacil/visualizar-processos/`) {
  const url = new URL(raw, base);
  if (url.origin !== new URL(base).origin || url.username || url.password || !url.pathname.startsWith('/sigfacil/')) throw new Error('Destino de protocolo fora da origem permitida');
  return url.href;
}
export interface PageResult { number: number; total: number; rows: Listing[]; hasNext: boolean; confirmedEmpty?: boolean }
export interface Source { mode: 'demo' | 'real'; listingUrl?: string; page(number: number): Promise<PageResult>; detail(row: Listing): Promise<Detail>; reset?(): Promise<void> }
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
  if (detail.protocol !== protocol || detail.process['Protocolo REDESIM'] !== protocol) throw new Error('Protocolo REDESIM do detalhe divergente');
  if (detail.lastMovement) detail.lastMovement = { ...detail.lastMovement, instant: parseTimestamp(detail.lastMovement.timestamp, timezone), timezone };
  return detail;
}
export async function retryDetail(store: Store, source: Source, protocol: string, now = new Date(), isolated = true) {
  if (isolated) store.acquire();
  try {
    const snapshot = store.snapshot();
    const row = snapshot.items.find(i => i.protocol === protocol);
    if (!row || snapshot.run?.mode !== source.mode) throw new Error('Protocolo ou fonte incompatível com a lista válida');
    try { store.saveDetail(protocol, validateDetail(await source.detail(row), protocol, snapshot.timezone), now.toISOString()); return true; }
    catch (error) {
      store.failDetail(protocol, error instanceof Error && error.message === 'Protocolo REDESIM do detalhe divergente' ? 'O protocolo REDESIM retornado no detalhe não corresponde ao da listagem. Os dados divergentes não foram associados.' : 'Não foi possível ler ou validar o detalhe');
      return false;
    }
  } finally { if (isolated) store.finish(); }
}

export async function collect(store: Store, source: Source, at: Date | (() => Date) = () => new Date(), signal?: AbortSignal, onProgress?: (progress: ExtractionProgress) => void) {
  const clock = typeof at === 'function' ? at : () => at;
  const id = store.start(source.mode, clock().toISOString());
  const rows: Listing[] = []; const seen = new Set<string>(); let total: number | undefined; let pages = 0;
  let processed = 0; let failed = 0;
  const report = (stage: ExtractionProgress['stage']) => onProgress?.({
    stage, listed: rows.length, processed, failed, total: total ?? null, pages,
    percent: total === undefined ? null : total === 0 ? 99 : Math.min(99, Math.floor((rows.length + processed) / (2 * total) * 100)),
  });
  try {
    for (let number = 1; number <= 10000; number++) {
      if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
      const page = await source.page(number); pages++;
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
      store.progress(id, pages, total);
      report('listing');
      if (rows.length > total || (page.hasNext && rows.length >= total)) throw new Error('Paginação divergente');
      if (!page.hasNext) {
        if (rows.length !== total) throw new QueueChangedError('count', total, rows.length);
        store.publish(id, rows, pages, clock().toISOString());
        let consecutiveFailures = 0;
        report('details');
        for (const row of rows) {
          if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
          const read = await retryDetail(store, source, row.protocol, clock(), false);
          processed++;
          if (read) consecutiveFailures = 0;
          else { failed++; consecutiveFailures++; }
          report('details');
          if (consecutiveFailures >= 3) {
            store.warnDetails(id,'Leitura de detalhes interrompida após três falhas consecutivas. Os demais detalhes continuam pendentes para nova tentativa.');
            break;
          }
        }
        return id;
      }
    }
    throw new Error('Limite de segurança da paginação atingido');
  } catch (error) {
    // Do not persist page content, URLs with query tokens, or raw browser errors.
    const message = error instanceof QueueChangedError ? error.message : error instanceof Error && ['Coleta cancelada pelo operador', 'Sessão expirada', 'Página ou total inválido', 'Página vazia sem confirmação de fila vazia', 'Protocolo ausente ou status inesperado', 'Paginação divergente', 'Contagem final divergente', 'Destino de protocolo fora da origem permitida'].includes(error.message) ? error.message : 'Listagem incompleta: falha de leitura';
    if (store.snapshot().run?.id === id) store.warnDetails(id,'Leitura de detalhes interrompida. A listagem completa foi preservada.');
    else store.incomplete(id, pages, message, clock().toISOString());
    return id;
  } finally { store.finish(); }
}
