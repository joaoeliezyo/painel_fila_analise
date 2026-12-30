import type {WorkCalendar} from '../../shared/calendar';
import {UNASSIGNED,duration,type QueueItem} from '../../shared/domain';
import {workloadGroups} from '../../shared/management';

export function WorkloadChart({items,now,timezone,onAnalystSelect,calendar}:{calendar?:WorkCalendar;items:QueueItem[];now:number;timezone:string;onAnalystSelect:(name:string)=>void}){
 const groups=workloadGroups(items,now,timezone,calendar).filter(group=>group.name!==UNASSIGNED);
 const plotted=groups.filter(group=>group.max!==null);
 const maximum=Math.max(4,Math.ceil(Math.max(0,...plotted.map(group=>group.max!))/4)*4),volume=Math.max(2,Math.ceil(Math.max(0,...groups.map(group=>group.total))/2)*2);
 const hourTicks=Array.from({length:maximum/4+1},(_,index)=>index*4),volumeTicks=Array.from({length:volume/2+1},(_,index)=>index*2);
 const plotHeight=Math.max(160,maximum/4*24),bottom=42+plotHeight;
 const colors=new Map([...groups].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map((group,index)=>[group.name,`hsl(${Math.round(index*137.508)%360} 66% 34%)`]));
 const x=(total:number)=>76+total/volume*472,y=(hours:number)=>bottom-hours/maximum*plotHeight;
 const label=(group:typeof groups[number])=>`${group.name}: ${group.total} processos · maior espera ${duration(group.max)}`;
 return <article className="panel workload-chart" aria-labelledby="workload-title">
  <div className="panel-title"><div><h2 id="workload-title">Carga × espera por analista</h2><p className="muted small">Selecione um analista para filtrar a fila.</p></div></div>
  {plotted.length?<div className="line-chart"><svg viewBox={`0 0 640 ${bottom+68}`} role="group" aria-label="Carga e espera por analista. Os pontos coloridos correspondem aos nomes na legenda.">
   {hourTicks.map(hours=><g key={hours} className="workload-y-tick"><line x1="76" x2="548" y1={y(hours)} y2={y(hours)} className="grid-line"/><text x="66" y={y(hours)+4} textAnchor="end">{String(hours).padStart(2,'0')}h</text></g>)}
   {volumeTicks.map(total=><text className="workload-x-tick" key={total} x={x(total)} y={bottom+26} textAnchor="middle">{total}</text>)}
   <text x="76" y="24">Maior espera</text><text x="312" y={bottom+54} textAnchor="middle">Processos atribuídos</text>
   {plotted.map(group=><g key={group.name} role="button" tabIndex={0} aria-label={label(group)} className="workload-point" onClick={()=>onAnalystSelect(group.name)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onAnalystSelect(group.name);}}}>
    <title>{label(group)}</title><circle cx={x(group.total)} cy={y(group.max!)} r="14" fill="transparent"/><circle cx={x(group.total)} cy={y(group.max!)} r="8" fill={colors.get(group.name)} stroke="white" strokeWidth="2"/>
   </g>)}
  </svg></div>:<p className="chart-empty">Sem analistas com espera válida para posicionar no mapa.</p>}
  {groups.length>0&&<ul className="bars workload-list" aria-label="Analistas do gráfico">{groups.map(group=><li key={group.name}><button className="chart-process" aria-label={label(group)} onClick={()=>onAnalystSelect(group.name)}><span><span className="analyst-swatch" style={{background:colors.get(group.name)}} aria-hidden="true"/>{group.name}{group.coverage<group.total&&<small>{group.coverage} de {group.total} com espera válida</small>}</span><strong>{group.total} processos<small>Maior espera: {duration(group.max)}</small></strong></button></li>)}</ul>}
  <details className="chart-help"><summary>Como interpretar</summary><p className="chart-note">Cada cor corresponde a um analista identificado na legenda. A posição indica carga e maior espera; pontos podem se sobrepor. A legenda permite consultar todos os analistas. Processos sem timestamp válido entram na carga, com cobertura indicada. Carga e antiguidade não medem produtividade individual.</p></details>
 </article>;
}
