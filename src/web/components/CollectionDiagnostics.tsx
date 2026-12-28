import { READ_STAGES, READ_OPERATIONS, type CollectionIssue } from '../../shared/domain';
import { formatDateTime } from '../lib/format';

export function CollectionDiagnostics({issues,timezone}:{issues:CollectionIssue[];timezone:string}) {
  if(!issues.length)return null;
  return <section className="panel" aria-label="Diagnóstico das coletas"><details><summary>Diagnóstico das coletas · {issues.filter(issue=>!issue.resolved).length} registro(s) pendente(s)</summary><div className="table-wrap"><table><caption>Falhas por processo e etapa, incluindo tentativas recuperadas</caption><thead><tr><th>Coleta</th><th>Protocolo</th><th>Etapa</th><th>Ação</th><th>HTTP</th><th>Motivo</th><th>Tentativa</th><th>Horário</th><th>Resultado</th></tr></thead><tbody>{issues.map((issue,index)=><tr key={issue.id??index}><td>{issue.runId}</td><td>{issue.protocol||'Coleta'}</td><td>{READ_STAGES[issue.stage]}</td><td>{issue.operation?READ_OPERATIONS[issue.operation]:'—'}</td><td>{issue.httpStatus??'—'}</td><td>{issue.message}</td><td>{issue.attempt}</td><td>{formatDateTime(issue.at,timezone)}</td><td>{issue.resolved?'Recuperado':'Pendente'}</td></tr>)}</tbody></table></div></details></section>;
}
