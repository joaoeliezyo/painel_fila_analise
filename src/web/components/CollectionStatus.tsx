import { useEffect, useId, useState } from 'react';
import { formatDateTime } from '../lib/format';

interface Props {
  updatedAt?: string | null;
  timezone: string;
  working: boolean;
  error?: string | null;
  errorAt?: string | null;
  warning?: string | null;
  progress?: string;
}

export function CollectionStatus({updatedAt,timezone,working,error,errorAt,warning,progress}:Props) {
  const id=useId();
  const [hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),[dismissed,setDismissed]=useState(false);
  const variant=working?'working':error?'problem':warning?'warning':updatedAt?'success':'waiting';
  const label=working?'Atualização em andamento':error?'Falha na atualização':warning?'Atenção à atualização':updatedAt?'Atualização concluída':'Aguardando primeira atualização';
  const message=working?(progress||'Consultando os dados da fila.'):error||warning||(updatedAt?'Última consulta concluída com sucesso.':'Ainda não há atualização concluída.');
  useEffect(()=>{setDismissed(false);},[variant,message,errorAt]);
  return <div className="collection-status" onMouseEnter={()=>{setHovered(true);setDismissed(false);}} onMouseLeave={()=>setHovered(false)}>
    <button type="button" className={`collection-indicator ${variant}`} aria-label={label} aria-describedby={id}
      onFocus={()=>{setFocused(true);setDismissed(false);}} onBlur={()=>setFocused(false)}
      onClick={event=>{setDismissed(false);event.currentTarget.focus();}} onKeyDown={event=>{if(event.key==='Escape')setDismissed(true);}}>
      <span className={`status ${working?'working':''}`} aria-hidden="true"/>
    </button>
    {updatedAt?<time className="last-update-time" dateTime={updatedAt} aria-label="Última atualização válida">{formatDateTime(updatedAt,timezone)}</time>:<span aria-label="Sem atualização concluída">—</span>}
    <div className="collection-tooltip" id={id} role="tooltip" hidden={!(hovered||focused)||dismissed}><div>
      <b>{label}</b><span>{message}</span>
      {variant==='problem'&&errorAt&&<time dateTime={errorAt}>Falha em {formatDateTime(errorAt,timezone)}</time>}
    </div></div>
  </div>;
}
