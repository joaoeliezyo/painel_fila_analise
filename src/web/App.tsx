import { useEffect, useState } from 'react';
import { duration, metrics, splitQueue, type Snapshot } from '../shared/domain';
import { QueueList } from './components/QueueList';
import { QueueCharts } from './components/QueueCharts';
import { UpdateProgress, UPDATE_STAGES } from './components/UpdateProgress';
import { Footer } from './components/Footer';
import { DetailDialog } from './components/DetailDialog';
import { formatDateTime } from './lib/format';

export function App() {
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [error,setError] = useState(''); const [notice,setNotice] = useState('');
  const [loading,setLoading] = useState(true); const [busy,setBusy] = useState(false);
  const [now,setNow] = useState(Date.now()); const [scenario,setScenario] = useState('normal');
  const [selected,setSelected] = useState<string|null>(null);
  async function refresh() {
    try { const res=await fetch('/api/queue',{cache:'no-store'}); if(!res.ok) throw new Error(); const data:Snapshot=await res.json(); setSnapshot(data); setError(''); }
    catch { setSnapshot(null); setError('API indisponível. Os dados dos processos requerem conexão com o servidor do painel. A interface continua disponível offline.'); }
    finally {setLoading(false);}
  }
  useEffect(()=>{ void refresh(); const poll=setInterval(()=>void refresh(),5000); const tick=setInterval(()=>setNow(Date.now()),1000); const online=()=>void refresh(); window.addEventListener('online',online); return()=>{clearInterval(poll);clearInterval(tick);window.removeEventListener('online',online);}; },[]);
  async function action(url:string,body:object) {
    setBusy(true);setNotice('');
    try { const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'}); const data=await res.json(); if(!res.ok) throw new Error(data.error || 'Operação não concluída'); await refresh(); }
    catch(e){setNotice(e instanceof Error?e.message:'Operação não concluída');} finally {setBusy(false);}
  }
  const items=snapshot?.items||[]; const timezone=snapshot?.timezone||'America/Fortaleza';
  const { mainItems, weekendItems }=splitQueue(items,now,timezone);
  const stats=metrics(mainItems,now,timezone,snapshot?.waitLimitHours??null);
  const current=items.find(i=>i.protocol===selected);
  const stale=snapshot?.run?.completedAt && now-Date.parse(snapshot.run.completedAt)>15*60000;
  const update=snapshot?.update;
  const updating=!!update && ['preparing','authenticating','listing','details','reconciling','finalizing'].includes(update.phase);
  const collecting=busy||updating||snapshot?.collecting||snapshot?.latestAttempt?.status==='running';
  const demo=snapshot?.sourceMode==='demo';
  return <><header className="institutional-header"><div className="page-width header-content"><a className="brand" href="#inicio" aria-label="JUCEPI · início"><img src="/logo-independente.svg" alt="JUCEPI"/></a><div className="header-title"><div className="eyebrow">Junta Comercial do Piauí · JUCEPI</div><h1>Fila de análise singular</h1></div><span className="badge">{snapshot?.sourceMode==='real'?'Dados coletados':'Demonstração · dados fictícios'}</span></div></header>
  <main id="inicio" className="page-width"><div className="page-navigation"><nav aria-label="Navegação"><a className="active" href="#inicio">Visão geral</a><a href="#fila">Fila de processos <span>{snapshot?.run?stats.total:'—'}</span></a><a href="#final-de-semana">Final de semana <span>{snapshot?.run?weekendItems.length:'—'}</span></a><a href="#historico">Histórico de coletas</a></nav><span className="muted small">Aguardando Análise Singular · Protocolado: Sim</span></div>
  <section className="collection" aria-label="Estado da coleta"><div><span className={`status ${collecting?'working':error||snapshot?.latestAttempt?.status==='incomplete'?'problem':''}`} aria-hidden="true"/><strong>{updating&&update?UPDATE_STAGES[update.phase]:collecting?'Coleta em andamento':error?'Servidor indisponível':snapshot?.latestAttempt?.status==='incomplete'?'Última tentativa incompleta':snapshot?.run?'Lista completa validada':'Aguardando primeira coleta'}</strong><p>Última lista válida: <time>{formatDateTime(snapshot?.run?.completedAt,timezone)}</time>{snapshot?.run && ` · ${snapshot.run.pages} página(s) · ${timezone}`}</p></div><div className="collection-actions"><button className="primary" disabled={collecting || !!error || loading} onClick={()=>void action(demo?'/api/demo':'/api/collection',demo?{scenario:'normal'}:{})}>{updating?'Atualizando…':'Atualizar dados'}</button>{!collecting && !demo && items.some(item=>item.detailStatus==='pending') && <button disabled={collecting || !!error} onClick={()=>void action('/api/collection/details',{})}>Ler detalhes pendentes</button>}{updating && <button onClick={()=>void action('/api/collection/cancel',{})}>Cancelar atualização</button>}</div></section>
  {demo && <div className="demo-controls"><label htmlFor="scenario">Simulação</label><select id="scenario" value={scenario} onChange={e=>setScenario(e.target.value)}><option value="normal">70 processos · 7 páginas</option><option value="changes">Entradas, saídas e troca de analista</option><option value="return">Retorno à lista inicial</option><option value="detail-error">Falha em alguns detalhes</option><option value="pagination-error">Falha na página 3</option><option value="expired">Sessão expirada</option><option value="repeated">Página repetida</option><option value="empty">Fila vazia confirmada</option></select><button className="primary" onClick={()=>void action('/api/demo',{scenario})} disabled={collecting || !!error}>Executar simulação</button></div>}
  <UpdateProgress state={update}/>
  {loading && <p role="status" className="notice">Carregando painel…</p>}
  {error && <p role="alert" className="notice warning">{error} <button onClick={()=>void refresh()}>Reconectar</button></p>}
  {notice && <p role="status" className="notice warning">{notice}</p>}
  {snapshot?.latestAttempt?.status==='incomplete' && <p role="status" className="notice warning">{snapshot.latestAttempt.error}. A última lista completa foi preservada.</p>}
  {snapshot?.run?.detailWarning && <p role="status" className="notice warning">{snapshot.run.detailWarning}</p>}
  {stale && <p className="notice warning">Lista desatualizada: a última coleta tem mais de 15 minutos. Os tempos de espera continuam sendo calculados para essa lista.</p>}
  {snapshot && !snapshot.run && <p className="notice">{demo?'Execute uma simulação para carregar a primeira lista completa.':'Clique em Atualizar dados para autenticar e carregar a fila em segundo plano.'}</p>}
  <section aria-label="Indicadores da fila" className="kpis">{[
    ['Total na fila',stats.total,'Processos da fila principal'],['Sem analista',stats.unassigned,'Responsável não atribuído'],['Maior espera',duration(stats.max),'Desde a última movimentação'],['Mediana da espera',duration(stats.median),'Somente timestamps válidos'],...(snapshot?.waitLimitHours!=null?[[`Acima de ${snapshot.waitLimitHours}h`,stats.above,'Limite configurado pelo operador']]:[])
  ].map(([label,value,caption])=><article className="kpi" key={String(label)}><h2>{label}</h2><strong>{snapshot?.run?value:'—'}</strong><small>{caption}</small></article>)}</section>
  <p className="coverage">Cobertura de espera: <strong>{snapshot?.run?`${stats.coverage} de ${stats.total}`:'—'}</strong> processos com timestamp válido · {stats.total-stats.coverage} indisponível(is). Sem limite configurado, nenhum SLA é presumido.</p>
  <p className="coverage">Indicadores e gráficos principais excluem os processos da categoria de final de semana.</p>
  <QueueCharts snapshot={snapshot} now={now} timezone={timezone} select={setSelected}/>
  <QueueList id="fila" title="Fila de processos" description="Maior tempo de espera primeiro" items={mainItems} now={now} timezone={timezone} select={setSelected} emptyMessage={snapshot?.run?items.length?'Nenhum processo na fila principal.':'Fila vazia confirmada pela última coleta completa.':'Nenhuma lista válida disponível.'}/>
  <QueueList id="final-de-semana" title="Processos de final de semana" description="Entradas após sexta às 13h30 e antes de segunda às 8h. Passam para a fila principal às 8h de segunda, quando a espera começa a contar." items={weekendItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum processo de final de semana."/></main><Footer/>
  {current&&<DetailDialog key={current.protocol} item={current} timezone={timezone} close={()=>setSelected(null)} retry={p=>void action(`/api/retry/${encodeURIComponent(p)}`,{})}/>}</>;
}
