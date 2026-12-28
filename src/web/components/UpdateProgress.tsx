import type { UpdateState } from '../../shared/domain';

export const UPDATE_STAGES = {
  idle: 'Pronto para atualizar',
  preparing: 'Preparando atualização',
  authenticating: 'Autenticando',
  listing: 'Extraindo a lista de processos',
  details: 'Extraindo os detalhes',
  reconciling: 'Conferindo vínculos e ausências',
  finalizing: 'Finalizando',
  complete: 'Atualização concluída',
  failed: 'Atualização não concluída',
  cancelled: 'Atualização cancelada',
};
export function UpdateProgress({ state }: { state: UpdateState | undefined }) {
  if (!state || state.phase === 'idle') return null;
  const active = ['preparing', 'authenticating', 'listing', 'details', 'reconciling', 'finalizing'].includes(state.phase);
  const value = state.progress?.percent ?? (active ? undefined : 0);
  const counts = state.progress;
  return <section className={`update-progress ${state.phase === 'failed' ? 'update-failed' : ''}`} aria-label="Andamento da atualização">
    <div className="update-progress-title" role="status"><strong>{UPDATE_STAGES[state.phase]}</strong><span>{value === undefined ? 'Em andamento' : `${value}%`}</span></div>
    <progress aria-label="Progresso da extração" max={100} value={value}/>
    <p>{state.message}</p>
    {state.attempt !== undefined && state.attempt > 1 && <p className="small">Tentativa {state.attempt} de {state.maxAttempts} · a fila mudou durante a consulta anterior.</p>}
    {counts && counts.total !== null && <small>{counts.pages} página(s) · {counts.listed} de {counts.total} protocolos observados · {counts.processed} de {counts.total} detalhes processados{counts.retries ? ` · ${counts.retries} nova(s) tentativa(s)` : ''}{counts.failed > 0 ? ` · ${counts.failed} falha(s)` : ''}</small>}
  </section>;
}
