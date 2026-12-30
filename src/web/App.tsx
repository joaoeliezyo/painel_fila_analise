import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { duration, metrics, splitQueue, waitHours, type Snapshot } from '../shared/domain';
import { QueueList, type AnalystSelection } from './components/QueueList';
import { QueueCharts } from './components/QueueCharts';
import { UpdateProgress } from './components/UpdateProgress';
import { CollectionStatus } from './components/CollectionStatus';
import { Footer } from './components/Footer';
import { CollectionDiagnostics } from './components/CollectionDiagnostics';
import { DetailDialog } from './components/DetailDialog';

export function App() {
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [error,setError] = useState(''); const [notice,setNotice] = useState('');
  const [loading,setLoading] = useState(true); const [busy,setBusy] = useState(false);
  const [now,setNow] = useState(Date.now()); const [scenario,setScenario] = useState('normal');
  const serverClock=useRef<{instant:number;receivedAt:number}|null>(null);
  const headerRef=useRef<HTMLElement>(null);
  const othersRef=useRef<HTMLDetailsElement>(null);
  const [analystSelection,setAnalystSelection]=useState<AnalystSelection>();
  const [activeNav,setActiveNav]=useState('inicio');
  const [selected,setSelected] = useState<string|null>(null);
  useLayoutEffect(()=>{
    const header=headerRef.current;if(!header)return;
    let previousHeight=0;
    const syncHeight=()=>{
      const height=Math.ceil(header.getBoundingClientRect().height);
      if(height!==previousHeight){previousHeight=height;document.documentElement.style.setProperty('--panel-header-height',`${height}px`);}
    };
    syncHeight();const observer=new ResizeObserver(syncHeight);observer.observe(header);
    return()=>{observer.disconnect();document.documentElement.style.removeProperty('--panel-header-height');};
  },[]);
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
  const calendar=snapshot?.calendar;
  const { mainItems, weekendItems, linkedItems, reviewItems }=splitQueue(items,now,timezone,calendar);
  const stats=metrics(mainItems,now,timezone,snapshot?.waitLimitHours??null,calendar);
  const oldest=mainItems.filter(item=>waitHours(item,now,timezone,calendar)!==null).sort((a,b)=>waitHours(b,now,timezone,calendar)!-waitHours(a,now,timezone,calendar)!||a.protocol.localeCompare(b.protocol))[0];
  const current=items.find(i=>i.protocol===selected);
  const stale=snapshot?.run?.completedAt && now-Date.parse(snapshot.run.completedAt)>3*3600000;
  const update=snapshot?.update;
  const updating=!!update && ['preparing','authenticating','listing','details','reconciling','finalizing'].includes(update.phase);
  const collecting=busy||updating||snapshot?.collecting||snapshot?.latestAttempt?.status==='running';
  const demo=snapshot?.sourceMode==='demo';
  const latestPublished=snapshot?.latestAttempt?.id===snapshot?.run?.id;
  const updateEndedAt=Date.parse(update?.completedAt||'');
  const attemptAt=Date.parse(snapshot?.latestAttempt?.completedAt||snapshot?.latestAttempt?.startedAt||'');
  const updateIsCurrent=!Number.isFinite(updateEndedAt)||!Number.isFinite(attemptAt)||updateEndedAt>=attemptAt;
  const currentFailed=update?.phase==='failed'&&updateIsCurrent;
  const currentCancelled=update?.phase==='cancelled'&&updateIsCurrent;
  const incomplete=!currentCancelled&&snapshot?.latestAttempt?.status==='incomplete';
  const headerFailure=collecting?null:error||notice||(currentFailed?update?.message:null)||(incomplete?snapshot?.latestAttempt?.error||'A consulta da fila não foi concluída.':null);
  const headerFailureAt=error||notice?null:currentFailed?update?.completedAt:incomplete?snapshot?.latestAttempt?.completedAt:null;
  const headerWarning=collecting||headerFailure?null:currentCancelled?update?.message:latestPublished&&items.some(item=>['pending','partial','failed','review'].includes(item.detailStatus))?snapshot?.run?.detailWarning:null;
  useEffect(()=>{setNotice('');},[snapshot?.latestAttempt?.id,update?.startedAt]);
  const otherCount=weekendItems.length+linkedItems.length+reviewItems.length;
  const selectAnalyst=(name:string)=>{
    setAnalystSelection(previous=>({name,sequence:(previous?.sequence||0)+1}));
    requestAnimationFrame(()=>document.getElementById('fila')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'}));
  };
  const revealOthers=()=>{if(othersRef.current)othersRef.current.open=true;};
  return <><header className="institutional-header" ref={headerRef}><div className="page-width header-content">
    <div className="header-branding"><a className="brand" href="#inicio" aria-label="JUCEPI · início"><img src="/logo-independente.svg" alt="JUCEPI"/></a>
      <div className="header-title"><div className="eyebrow">JUCEPI</div><h1>Fila de análise singular</h1>{demo&&<span className="badge">Demonstração · dados fictícios</span>}</div>
    </div>
    <div className="page-navigation"><nav aria-label="Navegação">
      <a className={activeNav==='inicio'?'active':undefined} aria-current={activeNav==='inicio'?'location':undefined} href="#inicio" onClick={()=>setActiveNav('inicio')}>Visão geral</a>
      {mainItems.length>0&&<a className={activeNav==='graficos'?'active':undefined} aria-current={activeNav==='graficos'?'location':undefined} href="#graficos" onClick={()=>setActiveNav('graficos')}>Gráficos</a>}
      <a className={activeNav==='fila'?'active':undefined} aria-current={activeNav==='fila'?'location':undefined} href="#fila" onClick={()=>setActiveNav('fila')}>Fila de processos</a>
      {otherCount>0&&<a className={activeNav==='outros-processos'?'active':undefined} aria-current={activeNav==='outros-processos'?'location':undefined} href="#outros-processos" onClick={()=>{setActiveNav('outros-processos');revealOthers();}}>Outros processos <span>{otherCount}</span></a>}
    </nav></div>
    <section className="collection" aria-label="Estado da coleta">
      <CollectionStatus updatedAt={snapshot?.run?.completedAt} timezone={timezone} working={!!collecting} error={headerFailure} errorAt={headerFailureAt} warning={headerWarning} progress={update?.message}/>
      <div className="collection-actions">
        <button className="primary" disabled={!!collecting||!!error||loading} onClick={()=>void action(demo?'/api/demo':'/api/collection',demo?{scenario:'normal'}:{})}>{collecting?'Atualizando…':'Atualizar dados'}</button>
        {!collecting&&!demo&&items.some(item=>['pending','partial','failed'].includes(item.detailStatus))&&<button disabled={!!error} onClick={()=>void action('/api/collection/details',{})}>Ler detalhes pendentes</button>}
        {updating&&<button onClick={()=>void action('/api/collection/cancel',{})}>Cancelar atualização</button>}
      </div>
    </section>
  </div></header>
  <main id="inicio" className="page-width">
    {collecting&&<UpdateProgress state={update}/>}
    {!collecting&&update?.phase==='cancelled'&&<p role="status" className="update-outcome">{update.message}</p>}
    {!collecting&&update?.phase==='failed'&&snapshot?.latestAttempt?.status!=='incomplete'&&<p role="status" className="notice warning">{update.message}</p>}
    {loading&&<p role="status" className="notice">Carregando painel…</p>}
    {!collecting&&error&&<p role="alert" className="notice warning">{error} <button onClick={()=>void refresh()}>Reconectar</button></p>}
    {!collecting&&notice&&<p role="status" className="notice warning">{notice}</p>}
    {!collecting&&snapshot?.latestAttempt?.status==='incomplete'&&<p role="status" className="notice warning">{snapshot.latestAttempt.error}. A última atualização válida foi preservada.</p>}
    {!collecting&&latestPublished&&items.some(item=>['failed','partial','pending','review'].includes(item.detailStatus))&&snapshot?.run?.detailWarning&&<p role="status" className="notice warning">{snapshot.run.detailWarning}</p>}
    {!collecting&&stale&&<p className="notice warning">Lista desatualizada: a última atualização tem mais de 3 horas. Os tempos de espera continuam sendo calculados para essa lista.</p>}
    {snapshot&&!snapshot.run&&<p className="notice">{demo?'Execute uma simulação para carregar a primeira lista completa.':'Clique em Atualizar dados para carregar a fila.'}</p>}
    <section aria-label="Indicadores da fila" className="kpis">{[
      ['Total na fila',items.length,'Protocolos encontrados na última consulta'],['Sem analista',stats.unassigned,'Responsável não atribuído'],['Maior espera',duration(stats.max),'Desde a última movimentação'],['Mediana da espera',duration(stats.median),'Somente timestamps válidos'],...(snapshot?.waitLimitHours!=null?[[`Acima de ${snapshot.waitLimitHours}h`,stats.above,'Limite configurado pelo operador']]:[])
    ].map(([label,value,caption])=><article className="kpi" key={String(label)} title={String(caption)}><h2>{label}</h2><strong>{snapshot?.run?value:'—'}</strong>
      {label==='Maior espera'&&oldest&&<button className="kpi-protocol" onClick={()=>setSelected(oldest.protocol)}>{oldest.protocol}</button>}
      {label==='Total na fila'&&otherCount>0&&<a className="kpi-secondary" href="#outros-processos" onClick={revealOthers}>{otherCount} em outras seções</a>}
    </article>)}</section>
    <details id="informacoes-painel" className="panel-information"><summary>Sobre os dados{stats.total>stats.coverage&&<span> · {stats.total-stats.coverage} sem tempo de espera</span>}</summary><div className="information-content">
      <dl className="collection-metadata"><dt>Fonte</dt><dd>{demo?'Demonstração':'SIGFÁCIL'}</dd><dt>Páginas lidas</dt><dd>{snapshot?.run?.pages??'—'}</dd><dt>Protocolos observados</dt><dd>{snapshot?.run?.total??'—'}</dd><dt>Fuso horário</dt><dd>{timezone}</dd></dl>
      <p>Filtro da consulta: Aguardando Análise Singular · Protocolado: Sim.</p>
      <p>O tempo de espera considera apenas as horas de expediente, os dias da semana e os feriados configurados.</p>
      <p>Cobertura de espera: {stats.coverage} de {stats.total} processos da fila principal. Sem limite configurado, nenhum SLA é presumido.</p>
      <p>Indicadores de espera e gráficos contam cada principal uma vez. Vinculados, casos em avaliação de vínculos e processos aguardando o primeiro expediente ficam fora desses totais.</p>
      {!collecting&&<CollectionDiagnostics issues={(snapshot?.diagnostics||[]).filter(issue=>issue.runId===snapshot?.latestAttempt?.id&&!issue.resolved)} timezone={timezone}/>}
      {!collecting&&<UpdateProgress state={update}/>}
      {demo&&<div className="demo-controls"><label htmlFor="scenario">Simulação</label><select id="scenario" value={scenario} onChange={e=>setScenario(e.target.value)}><option value="normal">70 processos · 7 páginas</option><option value="changes">Entradas, saídas e troca de analista</option><option value="return">Retorno à lista inicial</option><option value="detail-error">Falha em alguns detalhes</option><option value="pagination-error">Falha na página 3</option><option value="expired">Sessão expirada</option><option value="repeated">Página repetida</option><option value="empty">Fila vazia confirmada</option></select><button className="primary" onClick={()=>void action('/api/demo',{scenario})} disabled={!!collecting||!!error}>Executar simulação</button></div>}
    </div></details>
    {mainItems.length>0&&<QueueCharts snapshot={snapshot} now={now} timezone={timezone} select={setSelected} onAnalystSelect={selectAnalyst}/>}
    {otherCount>0&&<details id="outros-processos" className="secondary-queues" ref={othersRef}><summary>Outros processos <span>{otherCount}</span></summary><div className="secondary-queue-content">
      {weekendItems.length>0&&<QueueList calendar={calendar} pageSize={20} id="final-de-semana" title="Processos aguardando expediente" description="A espera começa no próximo expediente do calendário configurado." items={weekendItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum processo aguardando expediente."/>}
      {linkedItems.length>0&&<QueueList calendar={calendar} pageSize={20} id="vinculados" title="Processos vinculados" description="Análise conjunta com o principal." items={linkedItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum processo vinculado confirmado."/>}
      {reviewItems.length>0&&<QueueList calendar={calendar} pageSize={20} id="avaliacao-vinculos" title="Avaliação de vínculos" description="Protocolos que precisam de conferência do vínculo." items={reviewItems} now={now} timezone={timezone} select={setSelected} emptyMessage="Nenhum vínculo pendente de avaliação."/>}
    </div></details>}
    <QueueList calendar={calendar} analystSelection={analystSelection} pageSize={20} id="fila" title="Fila de processos" description="Maior tempo de espera primeiro" items={mainItems} now={now} timezone={timezone} select={setSelected} emptyMessage={snapshot?.run?items.length?'Nenhum processo na fila principal.':'Fila vazia confirmada pela última coleta completa.':'Nenhuma lista válida disponível.'}/>
  </main><Footer/>
  {current&&<DetailDialog warningsVisible={!collecting&&latestPublished} key={current.protocol} item={current} timezone={timezone} select={setSelected} close={()=>setSelected(null)} retry={protocol=>void action(`/api/retry/${encodeURIComponent(protocol)}`,{})}/>}</>;
}
