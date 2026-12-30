import type {WorkCalendar} from '../../shared/calendar';
import { useEffect, useState } from 'react';
import { BANDS, UNASSIGNED, analyst, duration, filterQueue, waitHours, type QueueItem } from '../../shared/domain';

export interface AnalystSelection {name:string;sequence:number}

export function QueueList({ id, title, description, items, now, timezone, select, emptyMessage, pageSize, analystSelection, calendar }: {
  calendar?:WorkCalendar; id: string; title: string; description: string; items: QueueItem[]; now: number;
  timezone: string; select: (protocol: string) => void; emptyMessage: string; pageSize?: number; analystSelection?:AnalystSelection;
}) {
  const [filters,setFilters] = useState({search:'',analyst:'',band:'',assignment:''});
  const filtered=filterQueue(items,filters,now,timezone,calendar);
  const [page,setPage]=useState(1);
  useEffect(()=>{if(analystSelection){setFilters({search:'',analyst:analystSelection.name,band:'',assignment:''});setPage(1);}},[analystSelection]);
  const pageCount=pageSize?Math.max(1,Math.ceil(filtered.length/pageSize)):1;
  const currentPage=Math.min(page,pageCount);
  const start=pageSize?(currentPage-1)*pageSize:0;
  const visible=pageSize?filtered.slice(start,start+pageSize):filtered;
  useEffect(()=>{setPage(current=>Math.min(current,pageCount));},[pageCount]);
  function changeFilters(next:typeof filters){setFilters(next);setPage(1);}
  const analysts=[...new Set(items.map(analyst))].sort();
  const filteredAdvanced=Number(!!filters.band)+Number(!!filters.assignment);
  const hasFilters=Object.values(filters).some(Boolean);
  return <section id={id} aria-labelledby={`${id}-title`} className="panel queue"><div className="panel-title"><div><h2 id={`${id}-title`}>{title}</h2>{description&&<p className="muted">{description}</p>}</div><span>{filtered.length}{hasFilters?` de ${items.length}`:''} processos</span></div>
  <div className="filters primary-filters"><label>Buscar protocolo ou empresa<input placeholder="Buscar na fila…" value={filters.search} onChange={event=>changeFilters({...filters,search:event.target.value})}/></label><label>Analista<select aria-label="Analista" value={filters.analyst} onChange={event=>changeFilters({...filters,analyst:event.target.value})}><option value="">Todos os analistas</option>{analysts.map(name=><option key={name}>{name}</option>)}</select></label></div>
  <div className="filter-options"><details className="more-filters"><summary>Mais filtros{filteredAdvanced>0&&<span> ({filteredAdvanced})</span>}</summary><div className="filters advanced-filters"><label>Faixa de espera<select aria-label="Faixa de espera" value={filters.band} onChange={event=>changeFilters({...filters,band:event.target.value})}><option value="">Todas as faixas</option>{BANDS.map(band=><option key={band}>{band}</option>)}</select></label><label>Atribuição<select aria-label="Atribuição" value={filters.assignment} onChange={event=>changeFilters({...filters,assignment:event.target.value})}><option value="">Todas</option><option value="assigned">Com analista</option><option value="unassigned">Sem analista</option></select></label></div></details>{hasFilters&&<button className="clear-filters" onClick={()=>changeFilters({search:'',analyst:'',band:'',assignment:''})}>Limpar filtros</button>}</div>
  <div className="table-wrap"><table><caption className="sr-only">Processos da última lista completa, ordenados por maior espera. Valores indisponíveis ao final.</caption><thead><tr><th>Protocolo / empresa</th><th>Última movimentação</th><th>Espera atual</th><th>Analista</th><th>Detalhes</th></tr></thead><tbody>{visible.map(item=><tr key={item.protocol} onClick={()=>select(item.protocol)}><td><a href={item.url} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>{item.protocol}</a><span className="company">{item.company}</span>{item.analysisPrincipalProtocol&&<small>Principal: <button onClick={e=>{e.stopPropagation();select(item.analysisPrincipalProtocol!);}}>{item.analysisPrincipalProtocol}</button></small>}{!!item.linkedQueueProtocols?.length&&<small>{item.linkedQueueProtocols.length} vinculado(s) na fila · análise conjunta</small>}</td><td>{item.detail?.lastMovement?<>{item.detail.lastMovement.type}<small>{item.detail.lastMovement.timestamp}</small></>:'Indisponível'}</td><td className="wait">{duration(waitHours(item,now,timezone,calendar))}</td><td><span className={analyst(item)===UNASSIGNED?'unassigned':''}>{analyst(item)}</span></td><td><button className="detail-button" onClick={e=>{e.stopPropagation();select(item.protocol);}}> {item.detailStatus==='read'?'Ver detalhes':item.detailStatus==='partial'?'Leitura parcial · ver':item.detailStatus==='linked'?'Ver vínculo':item.detailStatus==='review'?'Avaliar vínculo':item.detailStatus==='failed'?'Falha · tentar ler':'Pendente'}</button></td></tr>)}</tbody></table></div>
  {!filtered.length && <p className="empty">{items.length?'Nenhum processo corresponde aos filtros.':emptyMessage}</p>}
  {pageSize && filtered.length>0 && <nav className="queue-pagination" aria-label={`Paginação de ${title.toLocaleLowerCase('pt-BR')}`}>
    <span role="status" aria-live="polite">Mostrando {start+1}–{start+visible.length} de {filtered.length} processos</span>
    <div><button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Anterior</button><span>Página {currentPage} de {pageCount}</span><button disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}>Próxima</button></div>
  </nav>}
  </section>;
}
