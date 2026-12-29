import {useState} from 'react';
import {PersistenceChart,DistributionChart,WorkloadChart,type ChartSelection} from './ManagementCharts';
import {QueueList} from './QueueList';
import {processCategory} from '../../shared/management';
import { BANDS, analyst, duration, splitQueue, waitBand, waitHours, type QueueItem, type Snapshot } from '../../shared/domain';

function Legend({ labels, prefix = 'band' }: { labels: string[]; prefix?: string }) {
  return <ul className="legend">{labels.map((label, i) => <li key={label}><i className={`${prefix}-${i}`} aria-hidden="true"/>{label}</li>)}</ul>;
}
function Title({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="panel-title"><div><h2>{title}</h2><p className="muted small">{subtitle}</p></div></div>;
}
export function QueueCharts({ snapshot, now, timezone, select }: { snapshot: Snapshot | null; now: number; timezone: string; select: (protocol: string) => void }) {
  const { mainItems: items } = splitQueue(snapshot?.items || [], now, timezone);
  const names = [...new Set(items.map(analyst))].sort((a, b) => items.filter(i => analyst(i) === b).length - items.filter(i => analyst(i) === a).length || a.localeCompare(b, 'pt-BR'));
  const groups = names.map(name => ({ name, items: items.filter(item => analyst(item) === name) }));
  const maxVolume = Math.max(1, ...groups.map(g => g.items.length));
  const bands = BANDS.map(b => items.filter(item => waitBand(waitHours(item, now, timezone)) === b).length);
  const maxBand = Math.max(1, ...bands);
  const top = items.map(item => ({ item, hours: waitHours(item, now, timezone) })).filter((v): v is { item: QueueItem; hours: number } => v.hours !== null).sort((a, b) => b.hours - a.hours || a.item.protocol.localeCompare(b.item.protocol)).slice(0, 10);
  const [selection,setSelection]=useState<ChartSelection|null>(null);
  const persisted=new Set(snapshot?.persistence?.current.map(record=>record.protocol)||[]);
  const selectedItems=selection?items.filter(item=>selection.kind==='persistence'?persisted.has(item.protocol):analyst(item)===selection.analyst&&(selection.kind==='workload'||(!selection.category||processCategory(item)===selection.category)&&(!selection.band||waitBand(waitHours(item,now,timezone))===selection.band))):[];
  const selectionTitle=selection?.kind==='persistence'?'Processos sem mudança observada':selection?`Processos de ${selection.analyst}${selection.kind==='distribution'&&selection.band?` · ${selection.band}`:''}`:'';
  const empty = <p className="chart-empty">Sem processos para exibir.</p>;
  return <section className="charts" aria-label="Gráficos da fila">
    <article className="panel"><Title title="Processos por analista" subtitle="Volume da fila por faixa de espera"/><Legend labels={BANDS}/>{groups.length ? <ul className="bars stacked-bars">{groups.map(g => <li key={g.name}><div><span>{g.name}</span><strong>{g.items.length}</strong></div><div className="track stacked">{BANDS.map((band, index) => { const n = g.items.filter(i => waitBand(waitHours(i, now, timezone)) === band).length; return <span key={band} className={`band-${index}`} style={{ width: `${n / maxVolume * 100}%` }} title={`${band}: ${n}`}><span className="sr-only">{band}: {n}. </span></span>; })}</div></li>)}</ul> : empty}</article>
    <article className="panel"><Title title="Distribuição do tempo de espera" subtitle="Horas corridas · somente fila principal"/>{snapshot?.run ? <ul className="bars distribution">{BANDS.map((band, i) => <li key={band}><div><span>{band}</span><strong>{bands[i]} <small>({items.length ? Math.round(bands[i] / items.length * 100) : 0}%)</small></strong></div><div className="track" aria-hidden="true"><div className={`band-${i}`} style={{ width: `${bands[i] / maxBand * 100}%` }}/></div></li>)}</ul> : empty}</article>
    <PersistenceChart data={snapshot?.persistence} timezone={timezone} choose={setSelection}/>
    <DistributionChart items={items} now={now} timezone={timezone} choose={setSelection}/>
    <article className="panel"><Title title="10 processos com maior espera" subtitle="Selecione um protocolo para consultar os detalhes"/>{top.length ? <ol className="bars top-waits">{top.map(({ item, hours }) => <li key={item.protocol}><button className="chart-process" onClick={() => select(item.protocol)}><span>{item.protocol}<small>{item.company}</small></span><strong>{duration(hours)}</strong></button><div className="track" aria-hidden="true"><div className={`band-${BANDS.indexOf(waitBand(hours))}`} style={{ width: `${hours / Math.max(1, top[0].hours) * 100}%` }}/></div></li>)}</ol> : <p className="chart-empty">Sem tempos de espera válidos para exibir.</p>}</article>
    <WorkloadChart items={items} now={now} timezone={timezone} choose={setSelection}/>
    {selection&&<div className="management-selection"><button className="close-selection" onClick={()=>setSelection(null)} aria-label="Fechar lista de processos do gráfico">Fechar lista</button><QueueList key={JSON.stringify(selection)} id="processos-grafico" title={selectionTitle} description="Processos da última consulta · selecione um protocolo para abrir os detalhes" items={selectedItems} now={now} timezone={timezone} select={select} pageSize={20} emptyMessage="Nenhum processo atual corresponde à seleção."/></div>}
  </section>;
}
