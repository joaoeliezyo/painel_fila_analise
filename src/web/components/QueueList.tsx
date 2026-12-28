import { useEffect, useState } from 'react';
import { BANDS, UNASSIGNED, analyst, divergent, duration, filterQueue, waitHours, type QueueItem } from '../../shared/domain';
import { formatDateTime } from '../lib/format';

export function QueueList({ id, title, description, items, now, timezone, select, emptyMessage, pageSize }: {
  id: string; title: string; description: string; items: QueueItem[]; now: number;
  timezone: string; select: (protocol: string) => void; emptyMessage: string; pageSize?: number;
}) {
  const [filters,setFilters] = useState({search:'',analyst:'',band:'',assignment:''});
  const filtered=filterQueue(items,filters,now,timezone);
  const [page,setPage]=useState(1);
  const pageCount=pageSize?Math.max(1,Math.ceil(filtered.length/pageSize)):1;
  const currentPage=Math.min(page,pageCount);
  const start=pageSize?(currentPage-1)*pageSize:0;
  const visible=pageSize?filtered.slice(start,start+pageSize):filtered;
  useEffect(()=>{setPage(current=>Math.min(current,pageCount));},[pageCount]);
  function changeFilters(next:typeof filters){setFilters(next);setPage(1);}
  const analysts=[...new Set(items.map(analyst))].sort();
  return <section id={id} aria-labelledby={`${id}-title`} className="panel queue"><div className="panel-title"><div><h2 id={`${id}-title`}>{title}</h2><p className="muted">{description}</p></div><span>{filtered.length} de {items.length} processos</span></div><div className="filters"><label>Buscar protocolo ou empresa<input placeholder="Buscar na fila…" value={filters.search} onChange={e=>changeFilters({...filters,search:e.target.value})}/></label><label>Analista<select aria-label="Analista" value={filters.analyst} onChange={e=>changeFilters({...filters,analyst:e.target.value})}><option value="">Todos os analistas</option>{analysts.map(a=><option key={a}>{a}</option>)}</select></label><label>Faixa de espera<select aria-label="Faixa de espera" value={filters.band} onChange={e=>changeFilters({...filters,band:e.target.value})}><option value="">Todas as faixas</option>{BANDS.map(b=><option key={b}>{b}</option>)}</select></label><label>Atribuição<select aria-label="Atribuição" value={filters.assignment} onChange={e=>changeFilters({...filters,assignment:e.target.value})}><option value="">Todas</option><option value="assigned">Com analista</option><option value="unassigned">Sem analista</option></select></label></div>
  <div className="table-wrap"><table><caption className="sr-only">Processos da última lista completa, ordenados por maior espera. Valores indisponíveis ao final.</caption><thead><tr><th>Protocolo / empresa</th><th>Protocolado</th><th>Última movimentação</th><th>Espera atual</th><th>Analista</th><th>Status</th><th>Detalhes</th></tr></thead><tbody>{visible.map(item=><tr key={item.protocol} onClick={()=>select(item.protocol)}><td><a href={item.url} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>{item.protocol}</a><span className="company">{item.company}</span>{item.analysisPrincipalProtocol&&<small>Principal: <button onClick={e=>{e.stopPropagation();select(item.analysisPrincipalProtocol!);}}>{item.analysisPrincipalProtocol}</button></small>}{!!item.linkedQueueProtocols?.length&&<small>{item.linkedQueueProtocols.length} vinculado(s) na fila · análise conjunta</small>}</td><td>{item.filedAt}</td><td>{item.detail?.lastMovement?<>{item.detail.lastMovement.type}<small>{item.detail.lastMovement.timestamp}</small></>:'Indisponível'}</td><td className="wait">{duration(waitHours(item,now,timezone))}</td><td><span className={analyst(item)===UNASSIGNED?'unassigned':''}>{analyst(item)}</span>{divergent(item)&&<small className="diagnostic">Divergência no detalhe</small>}</td><td><span className="status-label">{item.status}</span></td><td><button className="detail-button" onClick={e=>{e.stopPropagation();select(item.protocol);}}> {item.detailStatus==='read'?'Ver detalhes':item.detailStatus==='partial'?'Leitura parcial · ver':item.detailStatus==='linked'?'Ver vínculo':item.detailStatus==='review'?'Avaliar vínculo':item.detailStatus==='failed'?'Falha · tentar ler':'Pendente'}</button>{item.reused&&<small>Reaproveitado: {formatDateTime(item.historyReadAt || item.detailReadAt,timezone)}</small>}</td></tr>)}</tbody></table></div>
  {!filtered.length && <p className="empty">{items.length?'Nenhum processo corresponde aos filtros.':emptyMessage}</p>}
  {pageSize && filtered.length>0 && <nav className="queue-pagination" aria-label={`Paginação de ${title.toLocaleLowerCase('pt-BR')}`}>
    <span role="status" aria-live="polite">Mostrando {start+1}–{start+visible.length} de {filtered.length} processos</span>
    <div><button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Anterior</button><span>Página {currentPage} de {pageCount}</span><button disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}>Próxima</button></div>
  </nav>}
  </section>;
}
