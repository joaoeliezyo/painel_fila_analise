import {useEffect,useRef} from 'react';
import {READ_STAGES,analyst,divergent,type DetailPart,type Fields,type QueueItem} from '../../shared/domain';
import {formatDateTime} from '../lib/format';

function FieldsView({fields}:{fields:Fields}){
 return <dl className="fields">{Object.entries(fields).map(([label,value])=><div key={label} className={`field-pair ${value.length>80||/nome empresarial|ato|evento/i.test(label)?'field-wide':''}`}><dt>{label}</dt><dd>{value||'Não informado'}</dd></div>)}</dl>;
}
function SectionNotice({item,part,timezone,warningsVisible}:{item:QueueItem;part:DetailPart;timezone:string;warningsVisible:boolean}){
 const state=item.detail?.sectionStates?.[part];if(!state)return null;
 if(state.state==='failed')return warningsVisible?<p className="notice warning">{READ_STAGES[part]} pendente. {state.error?.message} {state.reused?`Dados anteriores mantidos, lidos em ${formatDateTime(state.readAt,timezone)}.`:'Os dados desta seção ainda não foram validados.'}</p>:null;
 return state.readAt?<p className="detail-read-at">Leitura desta seção: {formatDateTime(state.readAt,timezone)}.</p>:null;
}
export function DetailDialog({item,close,retry,timezone,select,warningsVisible=true}:{warningsVisible?:boolean;item:QueueItem;close:()=>void;retry:(protocol:string)=>void;timezone:string;select?:(protocol:string)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} className="process-dialog" onCancel={close} onClick={event=>{if(event.target===dialog.current)close();}} aria-labelledby="detail-title">
  <header className="dialog-head"><div><span className="eyebrow">Detalhes do processo</span><h2 id="detail-title">{item.protocol}</h2><p className="dialog-company">{item.company}</p></div><button onClick={close} aria-label="Fechar detalhes">Fechar</button></header>
  <div className="detail-body">
   <dl className="detail-summary"><div><dt>Responsável da listagem: </dt><dd>{analyst(item)}</dd></div><div><dt>Status</dt><dd>{item.status}</dd></div><div><dt>Protocolado em</dt><dd>{item.filedAt}</dd></div></dl>
   <div className="detail-alerts">
    {warningsVisible&&divergent(item)&&<p className="notice warning">Divergência: a última atribuição do detalhe tem outro nome. O painel usa o responsável da listagem.</p>}
    {warningsVisible&&item.reused&&<p className="notice warning">Detalhes reaproveitados da leitura de {formatDateTime(item.historyReadAt||item.detailReadAt,timezone)}.</p>}
    {item.detailStatus==='linked'&&<p className="notice">Análise conjunta com o principal <button onClick={()=>select?.(item.analysisPrincipalProtocol!)}>{item.analysisPrincipalProtocol}</button>. Este vinculado não conta como outro processo nos indicadores. Consulte os andamentos no detalhe do principal.</p>}
    {item.identityReview&&<p className="notice">Protocolo em Dados do Processo: <strong>{item.identityReview.actualProtocol||'Não exibido'}</strong>. Protocolos em Processos Vinculados: {item.identityReview.linkedProtocols.join(', ')||'Nenhum identificado'}.</p>}
    {warningsVisible&&item.detailStatus==='review'&&<div className="notice warning"><p>O protocolo da fila diverge de Dados do Processo. O levantamento não confirmou um principal válido na fila para este vínculo. O processo aguarda avaliação e fica fora dos indicadores.</p><button onClick={()=>retry(item.protocol)}>Conferir vínculo novamente</button></div>}
    {warningsVisible&&['failed','pending','partial'].includes(item.detailStatus)&&<div className="notice warning"><p>{item.detailStatus==='partial'?'Leitura parcial: as seções válidas foram preservadas.':`Detalhe ${item.detailStatus==='failed'?'com falha de leitura':'pendente'}.`} O processo permanece na fila.</p>{item.detailError&&<p>{item.detailError}</p>}<button onClick={()=>retry(item.protocol)}>Tentar ler este detalhe</button></div>}
   </div>
   {!!item.linkedQueueProtocols?.length&&<section className="detail-section"><h3>Vinculados na fila · análise conjunta</h3><ul className="linked-protocols">{item.linkedQueueProtocols.map(protocol=><li key={protocol}><button onClick={()=>select?.(protocol)}>{protocol}</button></li>)}</ul></section>}
   {item.detail&&<>
    <div className="detail-overview-grid">
     <section className="detail-section"><h3>Última movimentação exibida</h3>{item.detail.lastMovement?<><p className="detail-event">{item.detail.lastMovement.type}</p><p className="detail-event-date">{item.detail.lastMovement.timestamp}</p></>:<p>Não disponível</p>}<SectionNotice item={item} part="history" timezone={timezone} warningsVisible={warningsVisible}/></section>
     <section className="detail-section"><h3>Última atribuição no detalhe</h3><p className="detail-event">{item.detail.lastAssignment?(item.detail.lastAssignment.name||'Nome não informado'):(item.detail.sectionStates?.assignments?.state==='failed'?'Não disponível':'Nenhuma atribuição exibida')}</p><p className="detail-event-date">{item.detail.lastAssignment?.timestamp||'Data não disponível'}</p><SectionNotice item={item} part="assignments" timezone={timezone} warningsVisible={warningsVisible}/></section>
    </div>
    <div className="detail-data-grid">
     <section className="detail-section"><h3>Dados do Processo</h3><FieldsView fields={item.detail.process}/></section>
     <section className="detail-section"><h3>Dados da Empresa</h3>{item.detail.company.state==='unavailable'?<p>Dados da Empresa pendentes de leitura.</p>:item.detail.company.state==='empty'?<p>Seção vazia confirmada.</p>:item.detail.company.fields.map((fields,index)=><FieldsView key={index} fields={fields}/>)}<SectionNotice item={item} part="company" timezone={timezone} warningsVisible={warningsVisible}/></section>
    </div>
    <details className="detail-read-times"><summary>Datas da leitura</summary><p>{!item.detailReadAt?<>Dados fixos pendentes de validação. Histórico lido em {formatDateTime(item.historyReadAt,timezone)}.</>:item.historyReadAt&&item.historyReadAt!==item.detailReadAt?<>Dados fixos lidos em {formatDateTime(item.detailReadAt,timezone)}.<br/>Histórico atualizado em {formatDateTime(item.historyReadAt,timezone)}.</>:<>Detalhe lido em {formatDateTime(item.detailReadAt,timezone)}.</>}</p></details>
   </>}
  </div>
  <footer className="dialog-actions"><a className="text-link" href={item.url} target="_blank" rel="noopener noreferrer">Abrir protocolo no SIGFÁCIL</a></footer>
 </dialog>;
}
