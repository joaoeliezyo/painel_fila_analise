import type {Credentials} from '../collector/credentials.js';
import { collect, retryDetail } from '../collector/collector.js';
import { openCollectionSession, SessionError, type CollectionSession, type SessionPhase } from '../collector/session.js';
import type { ConnectionConfig } from '../collector/config.js';
import type { UpdateState, ExtractionProgress } from '../shared/domain.js';
import { ReadFailure } from '../collector/errors.js';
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
    (signal, onPhase) => openCollectionSession(config, { signal, onPhase, credentials:credentials?.() }), credentials?:()=>Credentials) {}

  start(protocol?: string, pendingOnly = false) {
    if (this.active || this.store.snapshot().collecting || this.store.snapshot().latestAttempt?.status === 'running') throw new Error('Já existe uma atualização em andamento.');
    this.store.acquire();
    this.abort = new AbortController();
    this.state = { phase: 'preparing', message: messages.preparing, startedAt: new Date().toISOString(), completedAt: null, attempt: 1, maxAttempts: 1, progress: initialProgress() };
    this.task = this.run(this.abort.signal, protocol, pendingOnly).finally(() => { this.task = undefined; this.abort = undefined; });
    return this.state;
  }
  cancel() { this.abort?.abort(); }
  async close() { this.cancel(); await this.task; }
  private async run(signal: AbortSignal, protocol?: string, pendingOnly = false) {
    let session: CollectionSession | undefined;let reserved = true;
    const progress = (value: ExtractionProgress) => {
      this.state = { ...this.state, phase: value.stage, progress: value,
        message: `${this.state.attempt && this.state.attempt > 1 ? `Tentativa ${this.state.attempt} de ${this.state.maxAttempts} · ` : ''}${value.stage === 'reconciling' ? 'Conferindo vínculos e ausências antes de publicar a atualização…' : value.stage === 'listing' ? `Lendo a fila: ${value.listed} de ${value.total ?? '—'} processos, em ${value.pages} página(s).` : `Lendo detalhes${value.retries ? ` · ${value.retries} nova(s) tentativa(s)` : ''}: ${value.processed} de ${value.total ?? '—'} processos${value.failed ? ` · ${value.failed} falha(s)` : ''}.`}` };
    };
    try {
      session = await this.session(signal, phase => { this.state = { ...this.state, phase, message: messages[phase] }; });
      if (signal.aborted) throw new SessionError('Atualização cancelada.');
      this.store.finish();reserved = false;
      if (pendingOnly) {
        const targets = this.store.snapshot().items.filter(item => ['pending','partial','failed'].includes(item.detailStatus));
        let processed = 0;let failed = 0;const retryProtocols: string[] = [];
        progress({ ...initialProgress(), stage: 'details', percent: 0, total: targets.length, listed: targets.length });
        for (const row of targets) {
          if (signal.aborted) throw new SessionError('Atualização cancelada.');
          let identityMismatch = false;
          const read = await retryDetail(this.store, session.source, row.protocol, new Date(), true, kind => { identityMismatch = kind === 'identity'; });
          processed++;if (!read && !identityMismatch) { failed++;retryProtocols.push(row.protocol); }
          progress({ ...initialProgress(), stage: 'details', percent: targets.length ? Math.min(99, Math.floor(processed / targets.length * 100)) : 99, total: targets.length, listed: targets.length, processed, failed });
        }
        for (const target of retryProtocols) {
          if (signal.aborted) throw new SessionError('Atualização cancelada.');
          await retryDetail(this.store,session.source,target,new Date(),true,undefined,2);
        }
        // A deferred child may be resolved when its principal is read later in this pass.
        failed = this.store.snapshot().items.filter(item => targets.some(row => row.protocol === item.protocol) && ['failed','partial'].includes(item.detailStatus)).length;
        progress({ ...initialProgress(), stage: 'details', percent: targets.length ? Math.min(99, Math.floor(processed / targets.length * 100)) : 99, total: targets.length, listed: targets.length, processed, failed });
      } else if (protocol) {
        progress({ ...initialProgress(), stage: 'details', percent: 0, total: 1, listed: 1 });
        const read = await retryDetail(this.store, session.source, protocol);
        progress({ ...initialProgress(), stage: 'details', percent: 99, total: 1, listed: 1, processed: 1, failed: read ? 0 : 1 });
        if (!read && this.store.snapshot().items.find(item=>item.protocol===protocol)?.detailStatus!=='partial') throw new SessionError('Não foi possível ler o detalhe. Tente atualizar novamente.');
      } else {
        await collect(this.store,session.source,()=>new Date(),signal,progress);
        if (signal.aborted) throw new SessionError('Atualização cancelada.');
        const result=this.store.snapshot().latestAttempt;
        if (result?.status!=='complete') throw new SessionError(`${result?.error || 'Não foi possível percorrer a fila.'} A última atualização válida foi preservada.`);
      }
      if (signal.aborted) throw new SessionError('Atualização cancelada.');
      if (protocol || pendingOnly) {
        const after = this.store.snapshot();
        const unread = after.items.filter(item => !['read','linked'].includes(item.detailStatus)).length;
        if (after.run) this.store.warnDetails(after.run.id, unread ? `${unread} processo(s) com detalhes pendentes, falha de leitura ou vínculo em avaliação. A listagem completa foi preservada.` : null);
      }
      this.state = { ...this.state, phase: 'finalizing' , message: 'Finalizando a atualização do painel…' };
      await session.close();session = undefined;
      if (signal.aborted) throw new SessionError('Atualização cancelada.');
      const current = this.state.progress!;
      const warning = this.store.snapshot().run?.detailWarning || current.failed > 0;
      const finished = current.total === 0 || current.processed === current.total;
      this.state = { ...this.state, phase: 'complete', progress: { ...current, percent: finished ? 100 : current.percent }, message: warning ? 'Atualização concluída com pendências nos detalhes. Consulte os avisos e os processos com falha.' : 'Dados atualizados com sucesso.', completedAt: new Date().toISOString() };
    } catch (error) {
      this.state = { ...this.state, phase: signal.aborted ? 'cancelled' : 'failed', message: signal.aborted ? 'Atualização cancelada. Os dados válidos foram preservados.' : error instanceof SessionError || error instanceof ReadFailure ? error.message : 'Não foi possível atualizar os dados. Tente novamente.', completedAt: new Date().toISOString() };
    } finally {
      await session?.close().catch(() => {});
      if (reserved) this.store.finish();
    }
  }
}
