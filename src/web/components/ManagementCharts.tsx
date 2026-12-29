import {useState} from 'react';
import {BANDS,UNASSIGNED,duration,type QueueItem} from '../../shared/domain';
import {processCategory,workloadGroups,type QueuePersistence} from '../../shared/management';
import {formatDateTime} from '../lib/format';

export type ChartSelection={kind:'workload';analyst:string}|{kind:'distribution';analyst:string;band:string;category:string}|{kind:'persistence'};
type Choose=(selection:ChartSelection|null)=>void;
const colors=['#22c55e','#84cc16','#eab308','#f97316','#ef4444'];
function Heading({id,title,subtitle}:{id:string;title:string;subtitle:string}){
 return <div className="panel-title"><div><h2 id={id}>{title}</h2><p className="muted small">{subtitle}</p></div></div>;
}
function BandsLegend(){return <ul className="legend">{BANDS.map((band,index)=><li key={band}><i className={`band-${index}`} aria-hidden="true"/>{band}</li>)}</ul>;}

export function PersistenceChart({data,timezone,choose}:{data:QueuePersistence|undefined;timezone:string;choose:Choose}){
 const points=data?.points.slice(-20)||[],latest=points.at(-1);
 const maximum=Math.max(1,...points.flatMap(point=>point.bands));
 const start=points.length?Date.parse(points[0].at):0,end=latest?Date.parse(latest.at):0;
 const x=(at:string)=>start===end?320:64+(Date.parse(at)-start)/(end-start)*516;
 const y=(count:number)=>164-count/maximum*128;
 return <article className="panel persistence-chart" id="historico" aria-labelledby="persistence-title">
  <Heading id="persistence-title" title="Persistência dos processos sem movimentação" subtitle="Tempo desde a primeira leitura de uma sequência sem mudança · até 20 consultas"/>
  {latest?<>
   <ul className="legend">{BANDS.slice(0,5).map((band,index)=><li key={band}><i className={`band-${index}`} aria-hidden="true"/>{band}</li>)}</ul>
   <div className="line-chart"><svg viewBox="0 0 640 214" role="img" aria-label="Quantidade de processos com a mesma movimentação em consultas consecutivas, por tempo de observação. Valores na tabela abaixo.">
    {[...new Set([0,Math.ceil(maximum/2),maximum])].map(count=><g key={count}><line x1="64" x2="580" y1={y(count)} y2={y(count)} className="grid-line"/><text x="54" y={y(count)+4} textAnchor="end">{count}</text></g>)}
    {colors.map((color,index)=><g key={color}><polyline points={points.map(point=>`${x(point.at)},${y(point.bands[index])}`).join(' ')} fill="none" stroke={color} strokeWidth="3"/>{points.filter(point=>point.bands[index]>0).map(point=><circle key={point.runId} cx={x(point.at)} cy={y(point.bands[index])} r="4" fill={color}><title>{formatDateTime(point.at,timezone)} · {BANDS[index]}: {point.bands[index]}</title></circle>)}</g>)}
    <text x="64" y="194">{new Intl.DateTimeFormat('pt-BR',{timeZone:timezone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(points[0].at))}</text>
    {points.length>1&&<text x="580" y="194" textAnchor="end">{new Intl.DateTimeFormat('pt-BR',{timeZone:timezone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(latest.at))}</text>}
   </svg></div>
   <p className="persistence-summary"><strong>{latest.confirmed} processos sem mudança observada</strong><span>{latest.baseline} primeira(s) leitura(s) · {latest.unavailable} sem leitura válida para comparação</span></p>
   <button disabled={!latest.confirmed} onClick={()=>choose({kind:'persistence'})}>Ver {latest.confirmed} processos sem mudança observada</button>
   <details><summary>Consultar comparações entre consultas</summary><div className="table-wrap persistence-values"><table><caption className="sr-only">Persistência observada em cada consulta concluída</caption><thead><tr><th>Consulta</th>{BANDS.slice(0,5).map(band=><th key={band}>{band}</th>)}<th>Primeira leitura</th><th>Sem leitura válida</th></tr></thead><tbody>{points.map(point=><tr key={point.runId}><td>{formatDateTime(point.at,timezone)}</td>{point.bands.map((count,index)=><td key={index}>{count}</td>)}<td>{point.baseline}</td><td>{point.unavailable}</td></tr>)}</tbody></table></div></details>
  </>:<p className="chart-empty">Disponível com o histórico de leituras dos processos.</p>}
  <p className="chart-note">A confirmação exige duas leituras válidas consecutivas com a mesma última movimentação. A primeira leitura é a referência; falhas no histórico e ausências interrompem a comparação. Consultas manuais mostram o que foi observado, sem comprovar o que ocorreu entre elas.</p>
 </article>;
}

export function DistributionChart({items,now,timezone,choose}:{items:QueueItem[];now:number;timezone:string;choose:Choose}){
 const [category,setCategory]=useState('');
 const categories=[...new Set(items.map(processCategory))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
 const filtered=category?items.filter(item=>processCategory(item)===category):items;
 const groups=workloadGroups(filtered,now,timezone),maximum=Math.max(1,...groups.map(group=>group.total));
 return <article className="panel management-distribution" aria-labelledby="distribution-title">
  <Heading id="distribution-title" title="Processos para distribuição ou redistribuição" subtitle="Fila principal · selecione uma faixa para consultar os protocolos"/>
  <label className="management-filter">Ato/evento<select value={category} onChange={event=>{setCategory(event.target.value);choose(null);}}><option value="">Todos os atos/eventos</option>{categories.map(value=><option key={value}>{value}</option>)}</select></label>
  <BandsLegend/>
  {groups.length?<ul className="bars distribution-groups">{groups.map(group=><li key={group.name}>
   <div><button className="analyst-link" onClick={()=>choose({kind:'distribution',analyst:group.name,band:'',category})}>{group.name}</button><strong>{group.total} processo{group.total===1?'':'s'}</strong></div>
   <div className="track actionable-stack">{group.bands.map((count,index)=>count>0?<button key={index} className={`band-${index}`} style={{width:`${count/maximum*100}%`}} aria-label={`${group.name} · ${BANDS[index]}: ${count} processo${count===1?'':'s'}`} title={`${BANDS[index]}: ${count}`} onClick={()=>choose({kind:'distribution',analyst:group.name,band:BANDS[index],category})}>{count}</button>:null)}</div>
  </li>)}</ul>:<p className="chart-empty">Nenhum processo para este ato/evento.</p>}
  <p className="chart-note">“Sem analista” identifica processos para distribuição. Os demais podem ser avaliados para redistribuição. Ato/evento vem do detalhe; processos sem essa informação continuam disponíveis em “Não informado”. As faixas de tempo não representam SLA.</p>
 </article>;
}

export function WorkloadChart({items,now,timezone,choose}:{items:QueueItem[];now:number;timezone:string;choose:Choose}){
 const groups=workloadGroups(items,now,timezone).filter(group=>group.name!==UNASSIGNED);
 const plotted=groups.filter(group=>group.max!==null),maximum=Math.max(1,...plotted.map(group=>group.max!)),volume=Math.max(1,...groups.map(group=>group.total));
 const x=(total:number)=>76+total/volume*472,y=(hours:number)=>202-hours/maximum*160;
 const label=(group:typeof groups[number])=>`${group.name}: ${group.total} processos · maior espera ${duration(group.max)}`;
 return <article className="panel workload-chart" aria-labelledby="workload-title">
  <Heading id="workload-title" title="Carga × espera por analista" subtitle="Quantidade atribuída × maior espera desde a última movimentação"/>
  {plotted.length?<div className="line-chart"><svg viewBox="0 0 640 270" role="group" aria-label="Mapa de carga e espera. Cada ponto representa um analista; selecione para consultar os processos.">
   {[0,.5,1].map(r=><g key={r}><line x1="76" x2="548" y1={y(maximum*r)} y2={y(maximum*r)} className="grid-line"/><text x="66" y={y(maximum*r)+4} textAnchor="end">{duration(maximum*r)}</text></g>)}
   {[...new Set([0,Math.ceil(volume/2),volume])].map(total=><text key={total} x={x(total)} y="228" textAnchor="middle">{total}</text>)}
   <text x="76" y="24">Maior espera</text><text x="312" y="256" textAnchor="middle">Processos atribuídos</text>
   {plotted.map(group=><g key={group.name} role="button" tabIndex={0} aria-label={label(group)} className="workload-point" onClick={()=>choose({kind:'workload',analyst:group.name})} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();choose({kind:'workload',analyst:group.name});}}}>
    <title>{label(group)}</title><circle cx={x(group.total)} cy={y(group.max!)} r="15" fill="#16428b"/><text x={x(group.total)} y={y(group.max!)+5} textAnchor="middle" className="point-number">{groups.indexOf(group)+1}</text>
   </g>)}
  </svg></div>:<p className="chart-empty">Sem analistas com espera válida para posicionar no mapa.</p>}
  {groups.length>0&&<ul className="bars workload-list">{groups.map((group,index)=><li key={group.name}><button className="chart-process" aria-label={label(group)} onClick={()=>choose({kind:'workload',analyst:group.name})}><span><b>{index+1}</b> {group.name}<small>{group.coverage} de {group.total} com espera válida</small></span><strong>{group.total} processos<small>Maior espera: {duration(group.max)}</small></strong></button></li>)}</ul>}
  <p className="chart-note">No alto à direita estão as maiores combinações de carga e espera. Processos sem timestamp válido entram na carga, com cobertura indicada. Considere o ato/evento na redistribuição; carga e antiguidade não medem produtividade individual.</p>
 </article>;
}
