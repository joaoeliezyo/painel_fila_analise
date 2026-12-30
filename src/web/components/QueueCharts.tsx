import {WorkloadChart} from './ManagementCharts';
import {workloadGroups} from '../../shared/management';
import {BANDS,duration,splitQueue,waitBand,waitHours,type Snapshot} from '../../shared/domain';

function Title({title,subtitle}:{title:string;subtitle:string}){
 return <div className="panel-title"><div><h2>{title}</h2><p className="muted small">{subtitle}</p></div></div>;
}
export function QueueCharts({snapshot,now,timezone,select,onAnalystSelect}:{snapshot:Snapshot|null;now:number;timezone:string;select:(protocol:string)=>void;onAnalystSelect:(name:string)=>void}){
 const calendar=snapshot?.calendar;
 const {mainItems:items}=splitQueue(snapshot?.items||[],now,timezone,calendar);
 const groups=workloadGroups(items,now,timezone,calendar),maximum=Math.max(1,...groups.map(group=>group.total));
 const bands=BANDS.map((_,index)=>groups.reduce((sum,group)=>sum+group.bands[index],0)),maxBand=Math.max(1,...bands);
 const top=items.map(item=>({item,hours:waitHours(item,now,timezone,calendar)})).filter((entry):entry is {item:typeof items[number];hours:number}=>entry.hours!==null).sort((a,b)=>b.hours-a.hours||a.item.protocol.localeCompare(b.item.protocol)).slice(0,10);
 return <section id="graficos" className="charts queue-chart-grid" aria-label="Gráficos da fila">
  <article className="panel analyst-volume-chart"><Title title="Processos por analista" subtitle="Selecione um nome para filtrar a fila."/>
   <ul className="legend">{BANDS.map((band,index)=><li key={band}><i className={`band-${index}`} aria-hidden="true"/>{band}</li>)}</ul>
   <ul className="bars stacked-bars analyst-volume-list" tabIndex={0} aria-label="Volume por analista">{groups.map(group=><li key={group.name}><div><button className="analyst-link" aria-label={`Filtrar fila por ${group.name}`} onClick={()=>onAnalystSelect(group.name)}>{group.name}</button><strong>{group.total}</strong></div><div className="track stacked">{group.bands.map((count,index)=><span key={index} className={`band-${index}`} style={{width:`${count/maximum*100}%`}} title={`${BANDS[index]}: ${count}`}><span className="sr-only">{BANDS[index]}: {count}. </span></span>)}</div></li>)}</ul>
  </article>
  <WorkloadChart calendar={calendar} items={items} now={now} timezone={timezone} onAnalystSelect={onAnalystSelect}/>
  <article className="panel wait-distribution-chart"><Title title="Distribuição do tempo de espera" subtitle="Fila principal · horas de expediente"/><ul className="bars distribution">{BANDS.map((band,index)=><li key={band}><div><span>{band}</span><strong>{bands[index]} <small>({items.length?Math.round(bands[index]/items.length*100):0}%)</small></strong></div><div className="track" aria-hidden="true"><div className={`band-${index}`} style={{width:`${bands[index]/maxBand*100}%`}}/></div></li>)}</ul></article>
  <article className="panel longest-waits-chart"><Title title="10 processos com maior espera" subtitle="Selecione um protocolo para abrir os detalhes."/>{top.length?<ol className="bars top-waits" tabIndex={0} aria-label="Processos com maior espera">{top.map(({item,hours})=><li key={item.protocol}><button className="chart-process" onClick={()=>select(item.protocol)}><span>{item.protocol}<small>{item.company}</small></span><strong>{duration(hours)}</strong></button><div className="track" aria-hidden="true"><div className={`band-${BANDS.indexOf(waitBand(hours))}`} style={{width:`${hours/Math.max(1,top[0].hours)*100}%`}}/></div></li>)}</ol>:<p className="chart-empty">Sem tempos de espera válidos para exibir.</p>}</article>
 </section>;
}
