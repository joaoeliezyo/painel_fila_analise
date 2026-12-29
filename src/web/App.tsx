import { useEffect, useRef, useState } from 'react';
import { duration, metrics, splitQueue, waitHours, type Snapshot } from '../shared/domain';
import { QueueList } from './components/QueueList';
import { QueueCharts } from './components/QueueCharts';
import { UpdateProgress, UPDATE_STAGES } from './components/UpdateProgress';
import { Footer } from './components/Footer';
import { CollectionDiagnostics } from './components/CollectionDiagnostics';
import { DetailDialog } from './components/DetailDialog';
import { formatDateTime } from './lib/format';

export function App() {
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [error,setError] = useState(''); const [notice,setNotice] = useState('');
  const [loading,setLoading] = useState(true); const [busy,setBusy] = useState(false);
  const [now,setNow] = useState(Date.now()); const [scenario,setScenario] = useState('normal');
  const serverClock=useRef<{instant:number;receivedAt:number}|null>(null);
  const [selected,setSelected] = useState<string|null>(null);
  async function refresh() {
    try { const res=await fetch('/api/queue',{cache:'no-store'}); if(!res.ok) throw new Error(); const data:Snapshot=await res.json(); const instant=Date.parse(data.serverNow); if(Number.isFinite(instant)){serverClock.current={instant,receivedAt:performance.now()};setNow(instant);} setSnapshot(data); setError(''); }
    catch { setSnapshot(null); setError('API indisponível. Os dados dos processos requerem conexão com o servidor do painel. A interface continua disponível offline.'); }
    finally {setLoading(false);}
  }
  useEffect(()=>{ void refresh(); const poll=setInterval(()=>void refresh(),5000); const tick=setInterval(()=>{const clock=serverClock.current;setNow(clock?clock.instant+performance.now()-clock.receivedAt:Date.now());},1000); const online=()=>void refresh(); window.addEventListener('online',online); return()=>{clearInterval(poll);clearInterval(tick);window.removeEventListener('online',online);}; },[]);
  async function action(url:string,body:object) {
    setBusy(true);setNotice('');
    try { const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'}); const data=await res.json(); if(!res.ok) throw new Error(data.error || 'Operação não concluída'); await refresh(); }
    catch(e){setNotice(e instanceof Error?e.message:'Operação não concluída');} finally {setBusy(false);}
  }
  const items=snapshot?.items||[]; const timezone=snapshot?.timezone||'America/Fortaleza';
  const { mainItems, weekendItems, linkedItems, reviewItems }=splitQueue(items,now,timezone);
  const stats=metrics(mainItems,now,timezone,snapshot?.waitLimitHours??null);
  const oldest=mainItems.filter(item=>waitHours(item,now,timezone)!==null).sort((a,b)=>waitHours(b,now,timezone)!-waitHours(a,now,timezone)!||a.protocol.localeCompare(b.protocol))[0];
  const current=items.find(i=>i.protocol===selected);
  const stale=snapshot?.run?.completedAt && now-Date.parse(snapshot.run.completedAt)>3*3600000;
  const update=snapshot?.update;
  const updating=!!update && ['preparing','authenticating','listing','details','reconciling','finalizing'].includes(update.phase);
  const collecting=busy||updating||snapshot?.collecting||snapshot?.latestAttempt?.status==='running';
  const demo=snapshot?.sourceMode==='demo';
  const latestPublished=snapshot?.latestAttempt?.id===snapshot?.run?.id;
  useEffect(()=>{setNotice('');},[snapshot?.latestAttempt?.id,update?.startedAt]);
  return <><header className="institutional-header"><div className="page-width header-content"><a className="brand" href="#inicio" aria-label="JUCEPI · início"><img src="/logo-independente.svg" alt="JUCEPI"/></a><div className="header-title"><div className="eyebrow">Junta Comercial do Piauí · JUCEPI</div><h1>Fila de análise singular</h1></div><span className="badge">{snapshot?.sourceMode==='real'?'Dados coletados':'Demonstração · dados fictícios'}</span></div></header>
  <main id="inicio" className="page-width"><div className="page-navigation"><nav aria-label="Navegação"><a className="active" href="#inicio">Visão geral</a><a href="#fila">Fila de processos <span>{snapshot?.run?stats.total:'—'}</span></a><a href="#final-de-semana">Final de semana <span>{snapshot?.run?weekendItems.length:'—'}</span></a><a href="#vinculados">Vinculados <span>{linkedItems.length}</span></a><a href="#avaliacao-vinculos">Avaliação de vínculos <span>{reviewItems.length}</span></a><a href="#historico">Persistência da fila</a></nav><span className="muted small">Aguardando Análise Singular · Protocolado: Sim</span></div>
  <section className="collection" aria-label="Estado da coleta"><div><span className={`status ${collecting?'working':error||snapshot?.latestAttempt?.status==='incomplete'?'problem':''}`} aria-hidden="true"/><strong>{updating&&update?UPDATE_STAGES[update.phase]:collecting?'Coleta em andamento':error?'Servidor indisponível':snapshot?.latestAttempt?.status==='incomplete'?'Última tentativa incompleta':snapshot?.run?'Levantamento publicado':'Aguardando primeira coleta'}</strong><p>Última atualização válida: <time>{formatDateTime(snapshot?.run?.completedAt,timezone)}</time>{snapshot?.run && ` · ${snapshot.run.pages} página(s) · ${snapshot.run.total} protocolo(s) observado(s) · ${timezone}`}</p></div><div className="collection-actions"><button className="primary" disabled={collecting || !!error || loading} onClick={()=>void action(demo?'/api/demo':'/api/collection',demo?{scenario:'normal'}:{})}>{updating?'Atualizando…':'Atualizar dados'}</button>{!collecting && !demo && items.some(item=>['pending','partial','failed'].includes(item.detailStatus)) && <button disabled={collecting || !!error} onClick={()=>void action('/api/collection/details',{})}>Ler detalhes pendentes</button>}{updating && <button onClick={()=>void action('/api/collection/cancel',{})}>Cancelar atualização</button>}</div></section>
  {demo && <div className="demo-controls"><label htmlFor="scenario">Simulação</label><select id="scenario" value={scenario} onChange={e=>setScenario(e.target.value)}><option value="normal">70 processos · 7 páginas</option><option value="changes">Entradas, saídas e troca de analista</option><option value="return">Retorno à lista inicial</option><option value="detail-error">Falha em alguns detalhes</option><option value="pagination-error">Falha na página 3</option><option value="expired">Sessão expirada</option><option value="repeated">Página repetida</option><option value="empty">Fila vazia confirmada</option></select><button className="primary" onClick={()=>void action('/api/demo',{scenario})} disabled={collecting || !!error}>Executar simulação</button></div>}
  <p className="coverage">Atualizações manuais durante os testes. Cada levantamento aceita mudanças na fila durante a leitura.</p>
  <UpdateProgress state={update}/>
  {loading && <p role="status" className="notice">Carregando painel…</p>}
  {!collecting && error && <p role="alert" className="notice warning">{error} <button onClick={()=>void refresh()}>Reconectar</button></p>}
  {!collecting && notice && <p role="status" className="notice warning">{notice}</p>}
  {!collecting && snapshot?.latestAttempt?.status==='incomplete' && <p role="status" className="notice warning">{snapshot.latestAttempt.error}. A última atualização válida foi preservada.</p>}
  {!collecting && latestPublished && items.some(item=>['failed','partial','pending','review'].includes(item.detailStatus)) && snapshot?.run?.detailWarning && <p role="status" className="notice warning">{snapshot.run.detailWarning}</p>}
  {!collecting && <CollectionDiagnostics issues={(snapshot?.diagnostics||[]).filter(issue=>issue.runId===snapshot?.latestAttempt?.id && !issue.resolved)} timezone={timezone}/>}
  {!collecting && stale && <p className="notice warning">Lista desatualizada: a última atualização tem mais de 3 horas. Os tempos de espera continuam sendo calculados para essa lista.</p>}
  {snapshot && !snapshot.run && <p className="notice">{demo?'Execute uma simulação para carregar a primeira lista completa.':'Clique em Atualizar dados para autenticar e carregar a fila em segundo plano.'}</p>}
  <section aria-label="Indicadores da fila" className="kpis">{[
    ['Total na fila',items.length,'Protocolos encontrados na última consulta'],['Sem analista',stats.unassigned,'Responsável não atribuído'],['Maior espera',duration(stats.max),'Desde a última movimentação'],['Mediana da espera',duration(stats.median),'Somente timestamps válidos'],...(snapshot?.waitLimitHours!=null?[[`Acima de ${snapshot.waitLimitHours}h`,stats.above,'Limite configurado pelo operador']]:[])
  ].map(([label,value,caption])=><article className="kpi" key={String(label)}><h2>{label}</h2><strong>{snapshot?.run?value:'—'}</strong><small>{caption}{label==='Maior espera'&&oldest&&<><br/><button className="kpi-protocol" onClick={()=>setSelected(oldest.protocol)}>{oldest.protocol}</button></>}</small></article>)}</section>
  <p className="coverage">Cobertura de espera: <strong>{snapshot?.run?`${stats.coverage} de ${stats.total}`:'—'}</strong> processos com timestamp válido · {stats.total-stats.coverage} indisponível(is). Sem limite configurado, nenhum SLA é presumido.</p>
  <p className="coverage">Indicadores de espera e gráficos contam cada principal uma vez. Vinculados, casos em avaliação de vínculos e processos de final de semana ficam fora desses totais.</p>
  <QueueCharts snapshot={snapshot} now={now} timezone={timezone} select={setSelected}/>
  <QueueList id="final-de-semana" title="Processos de final de semana" description="Entradas após sexta às 13h30 e antes de segunda às 8h. Passam para a fila principal às 8h de segunda, quando a espera começa a contar." items={weekendItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum processo de final de semana."/>
  <QueueList id="vinculados" title="Processos vinculados" description="Vínculos conferidos ao fim do levantamento. Cada processo é analisado junto com seu principal e não acrescenta uma unidade aos indicadores de espera." items={linkedItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum processo vinculado confirmado."/>
  <QueueList id="avaliacao-vinculos" title="Avaliação de vínculos" description="Protocolos divergentes sem vínculo confirmado com um principal do levantamento. Aguardam avaliação e ficam fora dos indicadores." items={reviewItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum vínculo pendente de avaliação."/>
  <QueueList pageSize={20} id="fila" title="Fila de processos" description="Maior tempo de espera primeiro" items={mainItems} now={now} timezone={timezone} select={setSelected} emptyMessage={snapshot?.run?items.length?'Nenhum processo na fila principal.':'Fila vazia confirmada pela última coleta completa.':'Nenhuma lista válida disponível.'}/>
  </main><Footer/>
  {current&&<DetailDialog warningsVisible={!collecting && latestPublished} key={current.protocol} item={current} timezone={timezone} select={setSelected} close={()=>setSelected(null)} retry={p=>void action(`/api/retry/${encodeURIComponent(p)}`,{})}/>}</>;
}
