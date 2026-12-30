import {DEFAULT_CALENDAR,type WorkCalendar} from './calendar.js';
import type {QueuePersistence} from './management.js';
export const QUEUE_STATUS = 'Aguardando Análise Singular';
export const UNASSIGNED = 'Sem analista atribuído';
export type Fields = Record<string, string>;
export type Section = { state: 'read' | 'empty' | 'unavailable'; fields: Fields[] };
export interface Listing {
  protocol: string; url: string; company: string; filedAt: string; status: string; analyst: string;
}
export type DetailPart = 'process' | 'company' | 'requirements' | 'history' | 'assignments' | 'linked';
export type ReadOperation = 'open' | 'wait' | 'extract' | 'verify';
export const READ_OPERATIONS:Record<ReadOperation,string>={open:'Abertura da seção',wait:'Carregamento',extract:'Extração dos campos',verify:'Conferência de identidade'};
export interface SectionFailure { kind: FailureKind; message: string; operation?: ReadOperation; httpStatus?: number }
export interface SectionState { state: 'read' | 'empty' | 'failed'; readAt?: string | null; reused?: boolean; error?: SectionFailure }
export interface Detail {
  protocol: string; process: Fields; company: Section; requirements: Section;
  lastMovement: { type: string; timestamp: string; instant?: string | null; timezone?: string } | null;
  lastAssignment: { name: string; timestamp?: string } | null;
  linkedProtocols?: string[];
  sectionStates?: Partial<Record<DetailPart,SectionState>>; fixedVerified?: boolean;
}
export function partialDetail(detail: Detail) { return detail.company.state === 'unavailable' || Object.values(detail.sectionStates||{}).some(section=>section?.state==='failed'); }
export type DetailUpdates = Pick<Detail, 'protocol' | 'requirements' | 'lastMovement' | 'lastAssignment' | 'linkedProtocols' | 'sectionStates'>;
export interface IdentityReview { actualProtocol: string | null; linkedProtocols: string[] }
export interface QueueItem extends Listing {
  detail: Detail | null; detailStatus: 'read' | 'failed' | 'pending' | 'partial' | 'linked' | 'review'; detailError: string | null;
  identityReview?: IdentityReview | null; analysisPrincipalProtocol?: string | null; linkedQueueProtocols?: string[];
  notObservedCount?: number; lastObservedAt?: string | null;
  detailReadAt: string | null; historyReadAt?: string | null; reused: boolean;
}
export type CollectedDetail = { detail: Detail; readAt: string | null; historyReadAt?: string | null } | { error: string; identityMismatch?: boolean; identityReview?: IdentityReview };
export type ReadStage = 'listing' | 'navigation' | 'identity' | 'linked' | 'process' | 'company' | 'requirements' | 'history' | 'assignments' | 'detail' | 'publication';
export type FailureKind = 'timeout' | 'session' | 'access' | 'network' | 'incomplete' | 'format' | 'identity' | 'pagination' | 'read';
export interface CollectionIssue {
  id?: number; runId: number; protocol: string | null; stage: ReadStage; kind: FailureKind;
  message: string; operation?: ReadOperation; httpStatus?: number; attempt: number; at: string; resolved: boolean;
}
export const READ_STAGES: Record<ReadStage,string> = { listing:'Listagem', navigation:'Acesso à página', identity:'Identificação', linked:'Processos Vinculados', process:'Dados do Processo', company:'Dados da Empresa', requirements:'Exigência', history:'Histórico de Andamento', assignments:'Atribuições', detail:'Detalhe', publication:'Publicação' };
export interface Run {
  id: number; startedAt: string; completedAt: string | null; status: 'running' | 'complete' | 'incomplete';
  total: number | null; pages: number; error: string | null; detailWarning?: string | null; mode: 'demo' | 'real';
}
export interface QueueEvent { protocol: string; kind: 'entry' | 'exit' | 'return' | 'analyst'; before: string | null; after: string | null }
export interface ExtractionProgress {
  stage: 'listing' | 'details' | 'reconciling';
  percent: number | null;
  listed: number;
  processed: number;
  failed: number;
  retries?: number;
  total: number | null;
  pages: number;
}
export interface UpdateState {
  attempt?: number;
  maxAttempts?: number;
  phase: 'idle' | 'preparing' | 'authenticating' | 'listing' | 'details' | 'reconciling' | 'finalizing' | 'complete' | 'failed' | 'cancelled';
  message: string;
  startedAt: string | null;
  completedAt: string | null;
  progress?: ExtractionProgress;
}
export interface Snapshot { calendar?: WorkCalendar; persistence?: QueuePersistence; diagnostics?: CollectionIssue[]; sourceMode?: 'demo' | 'real'; update?: UpdateState; collecting: boolean; run: Run | null; latestAttempt: Run | null; items: QueueItem[]; history: (Run & { events: QueueEvent[]; mainTotal?: number; mainEvents?: QueueEvent[] })[]; timezone: string; waitLimitHours: number | null; serverNow: string }

// Calendar conversion depends on the movement and zone, not on the ticking clock.
// Bounded caches avoid recreating formatters in sorting, filtering and chart renders.
const calendarFormatters=new Map<string,Intl.DateTimeFormat>();
const waitingStarts=new Map<string,number>();
function calendarFormatter(timezone:string){
  let formatter=calendarFormatters.get(timezone);
  if(!formatter){
    formatter=new Intl.DateTimeFormat('en-GB',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    if(calendarFormatters.size>=16)calendarFormatters.delete(calendarFormatters.keys().next().value!);
    calendarFormatters.set(timezone,formatter);
  }
  return formatter;
}
function rememberWaitingStart(key:string,instant:number){
  if(waitingStarts.size>=2048)waitingStarts.delete(waitingStarts.keys().next().value!);
  waitingStarts.set(key,instant);
  return instant;
}

// Resolve wall-clock timestamps in the configured IANA zone, rejecting rollover dates.
export function parseTimestamp(value: string, timezone = 'America/Fortaleza'): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [, d, mo, y, h, mi, s] = m.map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!Number.isFinite(wall)) return null;
  const fmt = calendarFormatter(timezone);
  let instant = wall;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(fmt.formatToParts(instant).map(p => [p.type, p.value]));
    instant += wall - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  }
  const p = Object.fromEntries(fmt.formatToParts(instant).map(p => [p.type, +p.value]));
  return p.year === y && p.month === mo && p.day === d && p.hour === h && p.minute === mi && p.second === s ? new Date(instant).toISOString() : null;
}
export function analyst(item: Listing) { return item.analyst.trim() || UNASSIGNED; }
export function divergent(item: QueueItem) { const other = item.detail?.lastAssignment?.name.trim(); return Boolean(item.analyst.trim() && other && item.analyst.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR') !== other.replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')); }
function localDay(instant:number,timezone:string):number {
  const p=Object.fromEntries(calendarFormatter(timezone).formatToParts(instant).map(part=>[part.type,+part.value]));
  return Date.UTC(p.year,p.month-1,p.day);
}
const workWindows=new Map<string,[number,number]|null>();
function workWindow(day:number,timezone:string,calendar:WorkCalendar):[number,number]|null {
  const key=`${day}|${timezone}|${JSON.stringify(calendar)}`;
  const cached=workWindows.get(key);if(cached!==undefined)return cached;
  if(workWindows.size>=4096)workWindows.delete(workWindows.keys().next().value!);
  const date=new Date(day);
  if(calendar.excludedWeekdays.includes(date.getUTCDay())||calendar.holidays.includes(date.toISOString().slice(0,10))){workWindows.set(key,null);return null;}
  const label=`${String(date.getUTCDate()).padStart(2,'0')}/${String(date.getUTCMonth()+1).padStart(2,'0')}/${date.getUTCFullYear()}`;
  const start=parseTimestamp(`${label} ${calendar.start}:00`,timezone),end=parseTimestamp(`${label} ${calendar.end}:00`,timezone);
  const window:[number,number]|null=start&&end?[Date.parse(start),Date.parse(end)]:null;
  workWindows.set(key,window);return window;
}
function waitStart(instant:number,timezone:string,calendar:WorkCalendar):number {
  const key=`${timezone}|${instant}|${JSON.stringify(calendar)}`;
  const cached=waitingStarts.get(key);if(cached!==undefined)return cached;
  for(let day=localDay(instant,timezone);;day+=86400000){
    const window=workWindow(day,timezone,calendar);
    if(window&&window[1]>instant)return rememberWaitingStart(key,Math.max(instant,window[0]));
  }
}
const elapsedDays=new Map<string,number>();
// Cache complete days; only today's overlap changes as the panel clock advances.
export function workingHoursBetween(start:number,end:number,timezone:string,calendar:WorkCalendar=DEFAULT_CALENDAR):number {
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 0;
  const today=localDay(end,timezone),first=localDay(start,timezone);
  const key=`${timezone}|${start}|${today}|${JSON.stringify(calendar)}`;
  let elapsed=elapsedDays.get(key);
  if(elapsed===undefined){
    elapsed=0;
    for(let day=first;day<today;day+=86400000){
      const window=workWindow(day,timezone,calendar);
      if(window)elapsed+=Math.max(0,window[1]-Math.max(window[0],start));
    }
    if(elapsedDays.size>=2048)elapsedDays.delete(elapsedDays.keys().next().value!);
    elapsedDays.set(key,elapsed);
  }
  const window=workWindow(today,timezone,calendar);
  return (elapsed+(window?Math.max(0,Math.min(end,window[1])-Math.max(start,window[0])):0))/3600000;
}
function movementInstant(item: QueueItem, now: number, timezone: string): number | null {
  const movement = item.detail?.lastMovement;
  const raw = movement?.timestamp;
  const iso = movement?.instant !== undefined ? movement.instant : raw ? parseTimestamp(raw, movement?.timezone || timezone) : null;
  const instant = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(instant) || !Number.isFinite(now) || instant > now) return null;
  return instant;
}
export function waitHours(item: QueueItem, now: number, timezone = 'America/Fortaleza', calendar:WorkCalendar=DEFAULT_CALENDAR): number | null {
  const instant = movementInstant(item, now, timezone);
  if (instant === null) return null;
  return workingHoursBetween(instant,now,timezone,calendar);
}
export function isWeekendProcess(item: QueueItem, now: number, timezone = 'America/Fortaleza', calendar:WorkCalendar=DEFAULT_CALENDAR): boolean {
  const instant = movementInstant(item, now, timezone);
  return instant !== null && waitStart(instant, timezone, calendar) > now;
}
// Resolve against the confirmed queue, independently of detail completion order.
// A linked row keeps its identity; it never receives the principal's detail/cache.
export function resolveQueueLinks(items: QueueItem[]): QueueItem[] {
  const byProtocol = new Map(items.map(item => [item.protocol, item]));
  const principals = new Map<string, string>();
  for (const item of items) {
    const review = item.identityReview;
    if (!review?.actualProtocol || review.actualProtocol === item.protocol) continue;
    const principal = byProtocol.get(review.actualProtocol);
    if (!principal || principal.identityReview || !['read','partial'].includes(principal.detailStatus) ||
        principal.detail?.protocol !== principal.protocol || principal.detail.process['Protocolo REDESIM'] !== principal.protocol) continue;
    // Both readings identify the same principal; either section can confirm the link.
    if (review.linkedProtocols.includes(item.protocol) || principal.detail.linkedProtocols?.includes(item.protocol)) {
      principals.set(item.protocol, principal.protocol);
    }
  }
  return items.map(item => ({ ...item,
    ...(item.identityReview ? { detailStatus: principals.has(item.protocol) ? 'linked' as const : 'review' as const } : {}),
    analysisPrincipalProtocol: principals.get(item.protocol) || null,
    linkedQueueProtocols: [...principals].filter(([, principal]) => principal === item.protocol).map(([protocol]) => protocol),
  }));
}
export function splitQueue(items: QueueItem[], now: number, timezone: string, calendar:WorkCalendar=DEFAULT_CALENDAR) {
  const mainItems: QueueItem[] = [], weekendItems: QueueItem[] = [], linkedItems: QueueItem[] = [], reviewItems: QueueItem[] = [];
  for (const item of items) {
    if (item.detailStatus === 'linked') linkedItems.push(item);
    else if (item.detailStatus === 'review') reviewItems.push(item);
    else (isWeekendProcess(item, now, timezone, calendar) ? weekendItems : mainItems).push(item);
  }
  return { mainItems, weekendItems, linkedItems, reviewItems };
}
export function waitBand(hours: number | null) { return hours === null ? 'Indisponível' : hours < 12 ? 'Até 12h' : hours < 24 ? '12 a 24h' : hours < 48 ? '24 a 48h' : hours < 72 ? '48 a 72h' : '72h ou mais'; }
export const BANDS = ['Até 12h', '12 a 24h', '24 a 48h', '48 a 72h', '72h ou mais', 'Indisponível'];
export function metrics(items: QueueItem[], now: number, timezone: string, limit: number | null, calendar:WorkCalendar=DEFAULT_CALENDAR) {
  const values = items.map(i => waitHours(i, now, timezone, calendar)).filter((v): v is number => v !== null).sort((a,b) => a-b);
  const n = values.length;
  return { total: items.length, unassigned: items.filter(i => analyst(i) === UNASSIGNED).length, coverage: n, max: n ? values[n-1] : null, median: n ? (values[Math.floor((n-1)/2)] + values[Math.floor(n/2)]) / 2 : null, above: limit === null ? null : values.filter(v => v > limit).length };
}
export interface Filters { search: string; analyst: string; band: string; assignment: string }
export function filterQueue(items: QueueItem[], f: Filters, now: number, timezone: string, calendar:WorkCalendar=DEFAULT_CALENDAR) {
  const search = f.search.toLocaleLowerCase('pt-BR');
  return items.filter(i => (!search || `${i.protocol} ${i.company}`.toLocaleLowerCase('pt-BR').includes(search)) && (!f.analyst || analyst(i) === f.analyst) && (!f.band || waitBand(waitHours(i, now, timezone, calendar)) === f.band) && (!f.assignment || (analyst(i) === UNASSIGNED) === (f.assignment === 'unassigned'))).sort((a,b) => (waitHours(b, now, timezone, calendar) ?? -1) - (waitHours(a, now, timezone, calendar) ?? -1) || a.protocol.localeCompare(b.protocol));
}
export function duration(hours: number | null) { if (hours === null) return 'Indisponível'; const minutes = Math.floor(hours * 60); return minutes >= 1440 ? `${Math.floor(minutes / 1440)}d ${Math.floor(minutes % 1440 / 60)}h` : `${Math.floor(minutes / 60)}h ${minutes % 60}min`; }
