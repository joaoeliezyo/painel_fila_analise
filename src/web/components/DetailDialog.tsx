import React, { useEffect, useRef } from 'react';
import { analyst, divergent, type Fields, type QueueItem } from '../../shared/domain';
import { formatDateTime } from '../lib/format';

function FieldsView({fields}:{fields:Fields}) { return <dl className="fields">{Object.entries(fields).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{value || 'Não informado'}</dd></React.Fragment>)}</dl>; }
export function DetailDialog({item,close,retry,timezone}:{item:QueueItem;close:()=>void;retry:(p:string)=>void;timezone:string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{ dialog.current?.showModal(); },[]);
  return <dialog ref={dialog} onCancel={close} onClick={e=>{if(e.target===dialog.current) close();}} aria-labelledby="detail-title"><div className="dialog-head"><div><span className="eyebrow">Detalhes do processo</span><h2 id="detail-title">{item.protocol}</h2></div><button onClick={close} aria-label="Fechar detalhes">Fechar</button></div><p>{item.company}</p><a className="text-link" href={item.url} target="_blank" rel="noopener noreferrer">Abrir protocolo no SIGFÁCIL</a>
    <p className="notice">Responsável da listagem: <strong>{analyst(item)}</strong></p>
    {divergent(item) && <p className="notice warning">Divergência: a última atribuição do detalhe tem outro nome. O painel usa o responsável da listagem.</p>}
    {item.reused && <p className="notice warning">Detalhes reaproveitados da leitura de {formatDateTime(item.historyReadAt || item.detailReadAt,timezone)}.</p>}
    {item.detailStatus !== 'read' && <div className="notice warning"><p>Detalhe {item.detailStatus==='failed'?'com falha de leitura':'pendente'}. O processo permanece na fila.</p>{item.detailError && <p>{item.detailError}</p>}<button onClick={()=>retry(item.protocol)}>Tentar ler este detalhe</button></div>}
    {item.detail && <><h3>Dados do Processo</h3><FieldsView fields={item.detail.process}/><h3>Dados da Empresa</h3>{item.detail.company.state==='empty'?<p>Seção vazia confirmada.</p>:item.detail.company.fields.map((f,i)=><FieldsView key={i} fields={f}/>)}<h3>Exigência</h3>{item.detail.requirements.state==='empty'?<p>Nenhum registro exibido na seção.</p>:item.detail.requirements.fields.map((f,i)=><FieldsView key={i} fields={f}/>)}<h3>Última movimentação exibida</h3><p>{item.detail.lastMovement ? `${item.detail.lastMovement.type} · ${item.detail.lastMovement.timestamp}`:'Não disponível'}<br/><small>Última linha do histórico antes de Atribuições.</small></p><h3>Última atribuição no detalhe</h3><p>{item.detail.lastAssignment?.name || 'Nenhuma atribuição exibida'} · {item.detail.lastAssignment?.timestamp || 'Data não disponível'}</p><p className="muted">{item.historyReadAt && item.historyReadAt !== item.detailReadAt ? <>Dados fixos lidos em {formatDateTime(item.detailReadAt,timezone)}.<br/>Histórico atualizado em {formatDateTime(item.historyReadAt,timezone)}.</> : <>Detalhe lido em {formatDateTime(item.detailReadAt,timezone)}.</>}</p></>}
  </dialog>;
}
