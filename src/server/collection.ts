import { collect, retryDetail, QUEUE_CHANGED_PREFIX } from '../collector/collector.js';
import { openCollectionSession, SessionError, type CollectionSession, type SessionPhase } from '../collector/session.js';
import type { ConnectionConfig } from '../collector/config.js';
import type { UpdateState, ExtractionProgress } from '../shared/domain.js';
import type { Store } from './store.js';

type SessionFactory = (signal: AbortSignal, phase: (value: SessionPhase) => void) => Promise<CollectionSession>;
const messages = {
  preparing: 'Preparando a atualização em segundo plano…',
  authenticating: 'Autenticando no site com o usuário de consulta…',
  listing: 'Lendo as páginas da fila…',
};
const initialProgress = (): ExtractionProgress => ({ stage: 'listing', percent: null, listed: 0, processed: 0, failed: 0, total: null, pages: 0 });

export class CollectionController {
  state: UpdateState = { phase: 'idle', message: '', startedAt: null, completedAt: null };
  private abort?: AbortController;
  private task?: Promise<void>;
  get active() { return Boolean(this.task); }
  constructor(private store: Store, private config: ConnectionConfig, private session: SessionFactory =
    (signal, onPhase) => openCollectionSession(config, { signal, onPhase })) {}

  start(protocol?: string, pendingOnly = false) {
    if (this.active || this.store.snapshot().collecting || this.store.snapshot().latestAttempt?.status === 'running') throw new Error('Já existe uma atualização em andamento.');
    this.store.acquire();
    this.abort = new AbortController();
    this.state = { phase: 'preparing', message: messages.preparing, startedAt: new Date().toISOString(), completedAt: null, attempt: 1, maxAttempts: protocol || pendingOnly ? 1 : 3, progress: initialProgress() };
    this.task = this.run(this.abort.signal, protocol, pendingOnly).finally(() => { this.task = undefined; this.abort = undefined; });
    return this.state;
  }
  cancel() { this.abort?.abort(); }
  async close() { this.cancel(); await this.task; }
  private async run(signal: AbortSignal, protocol?: string, pendingOnly = false) {
    let session: CollectionSession | undefined;let reserved = true;
    const progress = (value: ExtractionProgress) => {
      this.state = { ...this.state, phase: value.stage, progress: value,
        message: `${this.state.attempt && this.state.attempt > 1 ? `Tentativa ${this.state.attempt} de ${this.state.maxAttempts} · ` : ''}${value.stage === 'reconciling' ? 'Conferindo entradas, saídas e responsáveis antes de publicar a fila…' : value.stage === 'listing' ? `Lendo a fila: ${value.listed} de ${value.total ?? '—'} processos, em ${value.pages} página(s).` : `Lendo detalhes: ${value.processed} de ${value.total ?? '—'} processos${value.failed ? ` · ${value.failed} falha(s)` : ''}.`}` };
    };
    try {
      session = await this.session(signal, phase => { this.state = { ...this.state, phase, message: messages[phase] }; });
      if (signal.aborted) throw new SessionError('Atualização cancelada.');
      this.store.finish();reserved = false;
      if (pendingOnly) {
        const targets = this.store.snapshot().items.filter(item => item.detailStatus === 'pending');
        let processed = 0;let failed = 0;let consecutiveFailures = 0;
        progress({ ...initialProgress(), stage: 'details', percent: 0, total: targets.length, listed: targets.length });
        for (const row of targets) {
          if (signal.aborted) throw new SessionError('Atualização cancelada.');
          let identityMismatch = false;
          const read = await retryDetail(this.store, session.source, row.protocol, new Date(), true, kind => { identityMismatch = kind === 'identity'; });
          processed++;if (read) consecutiveFailures = 0;else { failed++;consecutiveFailures = identityMismatch ? 0 : consecutiveFailures + 1; }
          progress({ ...initialProgress(), stage: 'details', percent: targets.length ? Math.min(99, Math.floor(processed / targets.length * 100)) : 99, total: targets.length, listed: targets.length, processed, failed });
          if (consecutiveFailures >= 3) break;
        }
      } else if (protocol) {
        progress({ ...initialProgress(), stage: 'details', percent: 0, total: 1, listed: 1 });
        const read = await retryDetail(this.store, session.source, protocol);
        progress({ ...initialProgress(), stage: 'details', percent: 99, total: 1, listed: 1, processed: 1, failed: read ? 0 : 1 });
        if (!read) throw new SessionError('Não foi possível ler o detalhe. Tente atualizar novamente.');
      } else {
        for (let attempt = 1; attempt <= 3; attempt++) {
          await collect(this.store, session.source, () => new Date(), signal, progress);
          if (signal.aborted) throw new SessionError('Atualização cancelada.');
          const result = this.store.snapshot().latestAttempt;
          if (result?.status === 'complete') break;
          const changed = result?.error?.startsWith(QUEUE_CHANGED_PREFIX);
          if (!changed || attempt === 3 || !session.source.reset) {
            const reason = result?.error || 'Não foi possível ler toda a listagem.';
            throw new SessionError(`${reason} ${changed && attempt === 3 ? 'A fila continuou mudando após três tentativas. ' : ''}A última lista válida foi preservada. Tente atualizar novamente.`);
          }
          // Keep the lock while restarting the query in the same authenticated session.
          this.store.acquire();reserved = true;
          this.state = { ...this.state, phase: 'listing', attempt: attempt + 1, progress: initialProgress(),
            message: `${result?.error} Refazendo a consulta automaticamente: tentativa ${attempt + 1} de 3.` };
          await session.source.reset();
          if (signal.aborted) throw new SessionError('Atualização cancelada.');
          this.store.finish();reserved = false;
        }
      }
      if (signal.aborted) throw new SessionError('Atualização cancelada.');
      if (protocol || pendingOnly) {
        const after = this.store.snapshot();
        const unread = after.items.filter(item => item.detailStatus !== 'read').length;
        if (after.run) this.store.warnDetails(after.run.id, unread ? `${unread} detalhe(s) permanecem com falha ou pendentes. A listagem completa foi preservada.` : null);
      }
      this.state = { ...this.state, phase: 'finalizing' , message: 'Finalizando a atualização do painel…' };
      await session.close();session = undefined;
      if (signal.aborted) throw new SessionError('Atualização cancelada.');
      const current = this.state.progress!;
      const warning = this.store.snapshot().run?.detailWarning || current.failed > 0;
      const finished = current.total === 0 || current.processed === current.total;
      this.state = { ...this.state, phase: 'complete', progress: { ...current, percent: finished ? 100 : current.percent }, message: warning ? 'Atualização concluída com pendências nos detalhes. Consulte os avisos e os processos com falha.' : 'Dados atualizados com sucesso.', completedAt: new Date().toISOString() };
    } catch (error) {
      this.state = { ...this.state, phase: signal.aborted ? 'cancelled' : 'failed', message: signal.aborted ? 'Atualização cancelada. Os dados válidos foram preservados.' : error instanceof SessionError ? error.message : 'Não foi possível atualizar os dados. Tente novamente.', completedAt: new Date().toISOString() };
    } finally {
      await session?.close().catch(() => {});
      if (reserved) this.store.finish();
    }
  }
}
