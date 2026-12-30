import {useEffect,useId,useState,type FormEvent} from 'react';
import type {ConfigView} from '../../shared/panel';
import type {WorkCalendar} from '../../shared/calendar';
import '../styles/config.css';

const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const weekdayNames=['domingos','segundas-feiras','terças-feiras','quartas-feiras','quintas-feiras','sextas-feiras','sábados'];
const dateLabel=(iso:string)=>iso.split('-').reverse().join('/');
function fortalezaMonth(){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
 return `${parts.year}-${parts.month}`;
}
export function ExclusionCalendar({calendar,onChange,disabled}:{calendar:WorkCalendar;onChange:(calendar:WorkCalendar)=>void;disabled:boolean}){
 const [month,setMonth]=useState(fortalezaMonth);
 const [year,number]=month.split('-').map(Number);
 const first=new Date(Date.UTC(year,number-1,1)),days=new Date(Date.UTC(year,number,0)).getUTCDate();
 const title=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(first);
 const instruction=useId();
 function move(offset:number){const date=new Date(Date.UTC(year,number-1+offset,1));setMonth(date.toISOString().slice(0,7));}
 function toggleWeekday(day:number){onChange({...calendar,excludedWeekdays:calendar.excludedWeekdays.includes(day)?calendar.excludedWeekdays.filter(value=>value!==day):[...calendar.excludedWeekdays,day].sort()});}
 function toggleDate(date:string){onChange({...calendar,holidays:calendar.holidays.includes(date)?calendar.holidays.filter(value=>value!==date):[...calendar.holidays,date].sort()});}
 return <div className="exclusion-calendar">
  <p id={instruction} className="config-help">Selecione um dia da semana para ignorá-lo em todos os meses. Selecione datas no calendário para excluir feriados ou outros dias específicos.</p>
  <div className="calendar-toolbar"><button type="button" aria-label="Mês anterior" disabled={disabled||month==='2000-01'} onClick={()=>move(-1)}>‹</button><label>Mês do calendário<input type="month" value={month} min="2000-01" max="2099-12" disabled={disabled} onChange={event=>{if(/^20\d{2}-(0[1-9]|1[0-2])$/.test(event.target.value))setMonth(event.target.value);}}/></label><button type="button" aria-label="Próximo mês" disabled={disabled||month==='2099-12'} onClick={()=>move(1)}>›</button></div>
  <p className="calendar-month" aria-live="polite">{title}</p>
  <div className="calendar-grid" role="group" aria-label="Dias da semana e datas ignoradas" aria-describedby={instruction}>
   {weekdays.map((name,day)=><button type="button" key={name} className="calendar-weekday" disabled={disabled} aria-label={`Ignorar ${day===0||day===6?'todos os':'todas as'} ${weekdayNames[day]}`} aria-pressed={calendar.excludedWeekdays.includes(day)} onClick={()=>toggleWeekday(day)}>{name}</button>)}
   {Array.from({length:first.getUTCDay()},(_,index)=><span key={`empty-${index}`} aria-hidden="true"/>)}
   {Array.from({length:days},(_,index)=>{
    const day=index+1,iso=`${month}-${String(day).padStart(2,'0')}`,weekday=new Date(Date.UTC(year,number-1,day)).getUTCDay();
    const recurring=calendar.excludedWeekdays.includes(weekday),specific=calendar.holidays.includes(iso);
    return <button type="button" className={`calendar-date${recurring?' recurring':''}${specific?' specific':''}`} key={iso} disabled={disabled||recurring} aria-label={`${dateLabel(iso)}${recurring?' · dia da semana ignorado':''}`} aria-pressed={recurring||specific} onClick={()=>toggleDate(iso)}>{day}</button>;
   })}
  </div>
  <div className="calendar-legend"><span><i className="recurring"/>Dia da semana ignorado</span><span><i className="specific"/>Data específica ignorada</span></div>
  <div className="excluded-dates"><h3>Datas específicas ignoradas <span>({calendar.holidays.length})</span></h3>{calendar.holidays.length?<ul>{calendar.holidays.map(date=><li key={date}><button type="button" disabled={disabled} aria-label={`Remover exclusão de ${dateLabel(date)}`} onClick={()=>toggleDate(date)}>{dateLabel(date)} <span aria-hidden="true">×</span></button></li>)}</ul>:<p className="config-help">Nenhuma data específica selecionada.</p>}</div>
 </div>;
}
export function ConfigPage(){
 const [config,setConfig]=useState<ConfigView|null>(null);
 const [password,setPassword]=useState(''),[interval,setIntervalValue]=useState('');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function load(){
  setLoading(true);setError('');
  try{const response=await fetch('/api/config',{cache:'no-store'});const value=await response.json();if(!response.ok)throw new Error(value.error||'Não foi possível carregar as configurações.');setConfig(value);setIntervalValue(value.autoUpdateMinutes===null?'':String(value.autoUpdateMinutes));}
  catch(error){setError(error instanceof Error?error.message:'Não foi possível carregar as configurações.');}finally{setLoading(false);}
 }
 useEffect(()=>{document.title='Configurações · Painel JUCEPI';void load();},[]);
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!config)return;setSaving(true);setError('');setMessage('');
  try{
   const response=await fetch('/api/config',{method:'PUT',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({loginUrl:config.loginUrl,listingUrl:config.listingUrl,autoUpdateMinutes:interval===''?null:Number(interval),calendar:config.calendar,credentials:{username:config.credentials.username,password}})});
   const value=await response.json();if(!response.ok)throw new Error(value.error||'Não foi possível salvar.');
   setConfig(value);setPassword('');setMessage('Configurações salvas e aplicadas.');
  }catch(error){setError(error instanceof Error?error.message:'Não foi possível salvar as configurações.');}finally{setSaving(false);}
 }
 return <div className="config-page"><header className="config-header"><div><img src="/logo-independente.svg" width="60" alt="JUCEPI"/><span>Painel de análise singular</span></div><a href="/">Voltar ao painel</a></header>
  <main className="config-main"><div className="config-heading"><span className="eyebrow">Administração</span><h1>Configurações do painel</h1><p>Defina a coleta dos processos e o calendário usado no cálculo da espera.</p><span className="config-timezone">Horário de Fortaleza · UTC−3</span></div>
   {error&&<p role="alert" className="notice warning">{error}</p>}{message&&<p role="status" className="config-success">{message}</p>}
   {loading?<p role="status">Carregando configurações…</p>:!config?<button onClick={()=>void load()}>Tentar novamente</button>:<form onSubmit={save}>
    <fieldset disabled={saving} className="config-fields"><legend className="sr-only">Configurações do painel</legend>
     <section className="config-card"><div className="config-section-heading"><span>01</span><div><h2>Acesso ao SIGFÁCIL</h2><p>Endereços de autenticação e consulta da fila.</p></div></div>
      <label>URL de login<input type="url" required value={config.loginUrl} onChange={event=>setConfig({...config,loginUrl:event.target.value})} autoComplete="off"/></label>
      <label>URL de consulta da fila<input type="url" required value={config.listingUrl} onChange={event=>setConfig({...config,listingUrl:event.target.value})} autoComplete="off"/></label>
      <div className="config-input-grid"><label>Usuário<input type="text" maxLength={512} value={config.credentials.username} onChange={event=>setConfig({...config,credentials:{...config.credentials,username:event.target.value}})} autoComplete="username" spellCheck={false}/></label>
       <label>Senha<input aria-label="Senha" type="password" maxLength={4096} value={password} placeholder={config.credentials.hasPassword?'Senha cadastrada':'Informe a senha'} onChange={event=>setPassword(event.target.value)} autoComplete="new-password"/><span className="config-help">{config.credentials.hasPassword?'Deixe em branco para manter a senha cadastrada.':'A senha será armazenada de forma protegida.'}</span></label></div>
     </section>
     <section className="config-card"><div className="config-section-heading"><span>02</span><div><h2>Atualização automática</h2><p>O servidor consulta o SIGFÁCIL mesmo com o painel fechado.</p></div></div>
      <label className="config-interval">Intervalo em minutos<input type="number" min="1" max="35791" step="1" inputMode="numeric" placeholder="Somente atualização manual" value={interval} onChange={event=>setIntervalValue(event.target.value)}/></label>
      <p className="config-help">Deixe vazio para atualizar apenas pelo botão do painel. Ao informar um intervalo, a primeira coleta ocorrerá após esse tempo. Coletas em andamento não serão sobrepostas.</p>
     </section>
     <section className="config-card"><div className="config-section-heading"><span>03</span><div><h2>Calendário de espera</h2><p>Apenas o tempo dentro do expediente e dos dias válidos será somado.</p></div></div>
      <div className="config-input-grid"><label>Horário inicial<input type="time" required value={config.calendar.start} onChange={event=>setConfig({...config,calendar:{...config.calendar,start:event.target.value}})}/></label><label>Horário final<input type="time" required value={config.calendar.end} onChange={event=>setConfig({...config,calendar:{...config.calendar,end:event.target.value}})}/></label></div>
      <p className="config-help">Uma movimentação fora do expediente começa a contar na abertura do próximo dia válido. Os horários usam sempre o fuso de Fortaleza.</p>
      <ExclusionCalendar calendar={config.calendar} disabled={saving} onChange={calendar=>setConfig({...config,calendar})}/>
     </section>
    </fieldset>
    <div className="config-save"><span>As alterações entram em vigor ao salvar.</span><button className="primary" type="submit" disabled={saving}>{saving?'Salvando…':'Salvar configurações'}</button></div>
   </form>}
  </main>
 </div>;
}
