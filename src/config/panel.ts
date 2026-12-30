import {readFileSync} from 'node:fs';
import {expandHolidays} from '../shared/calendar.js';
import {PANEL_TIMEZONE,type PanelConfig} from '../shared/panel.js';
export type {PanelConfig} from '../shared/panel.js';
export const DEFAULT_PANEL_FILE='config/painel.json';
export function readPanelConfig(env:NodeJS.ProcessEnv=process.env):PanelConfig {
  const path=env.PANEL_CONFIG_FILE||DEFAULT_PANEL_FILE;
  let doc:any;
  try{doc=JSON.parse(readFileSync(path,'utf8'));}catch{throw new Error(`Não foi possível ler ${path}. Verifique se existe e contém JSON válido.`);}
  // Import existing hand-edited files without changing them on disk.
  if(doc&&typeof doc==='object'&&!Array.isArray(doc)){
    if(typeof doc.autoUpdateMinutes==='string'&&/^\d+$/.test(doc.autoUpdateMinutes.trim()))doc.autoUpdateMinutes=Number(doc.autoUpdateMinutes.trim());
    if(Array.isArray(doc.calendar?.holidays))doc.calendar.holidays=doc.calendar.holidays.map((date:unknown)=>typeof date==='string'?date.replace(/\/20(\d{2})$/,'/$1'):date);
  }
  return validatePanelConfig(doc);
}
export function validatePanelConfig(doc:any, isoHolidays=false):PanelConfig {
  const record=(value:any)=>value&&typeof value==='object'&&!Array.isArray(value);
  if(!record(doc)||Object.keys(doc).some(key=>!['loginUrl','listingUrl','timezone','autoUpdateMinutes','calendar'].includes(key)))throw new Error('Configuração do painel inválida ou com campos desconhecidos. Credenciais pertencem ao arquivo privado.');
  for(const key of ['loginUrl','listingUrl']){
    let url:URL;try{url=new URL(doc[key]);}catch{throw new Error(`${key} deve ser uma URL válida.`);}
    if(url.protocol!=='https:'||url.username||url.password||url.hash)throw new Error(`${key} exige HTTPS sem credenciais ou fragmentos.`);
    if(key==='listingUrl'&&!url.pathname.startsWith('/sigfacil/'))throw new Error('listingUrl deve estar em /sigfacil/.');
  }
  if(doc.timezone!==undefined&&doc.timezone!==PANEL_TIMEZONE)throw new Error('O fuso horário deve ser America/Fortaleza.');
  const interval=doc.autoUpdateMinutes;
  if(interval!==''&&interval!==null&&(!Number.isInteger(interval)||interval<=0||interval>35791))throw new Error('autoUpdateMinutes deve ser vazio, null ou um inteiro positivo de até 35791 minutos.');
  const calendar=doc.calendar;
  if(!record(calendar)||Object.keys(calendar).some(key=>!['start','end','excludedWeekdays','holidays'].includes(key))||
    typeof calendar.start!=='string'||typeof calendar.end!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(calendar.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(calendar.end)||calendar.start>=calendar.end)throw new Error('calendar deve informar start e end em HH:mm, com início anterior ao fim no mesmo dia.');
  if(!Array.isArray(calendar.excludedWeekdays)||calendar.excludedWeekdays.some((day:unknown)=>!Number.isInteger(day)||Number(day)<0||Number(day)>6)||new Set(calendar.excludedWeekdays).size===7)throw new Error('excludedWeekdays deve conter dias de 0 (domingo) a 6 (sábado), preservando pelo menos um dia de expediente.');
  let holidays=calendar.holidays;
  if(isoHolidays){
    if(!Array.isArray(holidays)||holidays.length>2000||holidays.some((date:unknown)=>typeof date!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(date)))throw new Error('Selecione datas válidas entre 2000 e 2099.');
    holidays=holidays.map((date:string)=>`${date.slice(8,10)}/${date.slice(5,7)}/${date.slice(2,4)}`);
  }
  return {loginUrl:new URL(doc.loginUrl).href,listingUrl:new URL(doc.listingUrl).href,timezone:PANEL_TIMEZONE,autoUpdateMinutes:interval===''?null:interval,
    calendar:{start:calendar.start,end:calendar.end,excludedWeekdays:[...new Set<number>(calendar.excludedWeekdays)],holidays:expandHolidays(holidays)}};
}
