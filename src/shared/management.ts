import {BANDS,UNASSIGNED,analyst,metrics,parseTimestamp,waitBand,waitHours,type QueueItem,type Run} from './domain.js';

export interface PersistenceRecord {protocol:string;unchangedSince:string;observations:number}
export interface PersistencePoint {runId:number;at:string;bands:number[];confirmed:number;baseline:number;unavailable:number}
export interface QueuePersistence {points:PersistencePoint[];current:PersistenceRecord[]}
interface MovementObservation {signature:string;since:string;observations:number}
export type PersistenceState=Map<string,MovementObservation>;

// Only a fresh history read within this completed collection can confirm continuity.
export function advancePersistence(previous:PersistenceState,run:Run,items:QueueItem[],timezone:string){
 const state:PersistenceState=new Map();const records:PersistenceRecord[]=[];
 const point:PersistencePoint={runId:run.id,at:run.completedAt!,bands:[0,0,0,0,0],confirmed:0,baseline:0,unavailable:0};
 const end=Date.parse(run.completedAt!),start=Date.parse(run.startedAt);
 for(const item of items){
  const history=item.detail?.sectionStates?.history;
  const readAt=history?.readAt??item.historyReadAt??(!history?item.detailReadAt:null);
  const read=readAt?Date.parse(readAt):NaN;
  const movement=item.detail?.lastMovement;
  if(!movement||item.reused||!['read','partial'].includes(item.detailStatus)||history?.state==='failed'||history?.reused||!Number.isFinite(read)||read<start||read>end||waitHours(item,end,timezone)===null){point.unavailable++;continue;}
  const instant=movement.instant!==undefined?movement.instant:parseTimestamp(movement.timestamp,movement.timezone||timezone);
  const type=movement.type.normalize('NFKC').replace(/:\s*$/,'').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
  const signature=JSON.stringify([type,new Date(instant!).toISOString()]);
  const old=previous.get(item.protocol);
  const unchanged=old?.signature===signature;
  const observation={signature,since:unchanged?old.since:new Date(read).toISOString(),observations:unchanged?old.observations+1:1};
  state.set(item.protocol,observation);
  if(observation.observations<2){point.baseline++;continue;}
  point.confirmed++;
  const band=BANDS.indexOf(waitBand(Math.max(0,(end-Date.parse(observation.since))/3600000)));
  point.bands[band]++;
  records.push({protocol:item.protocol,unchangedSince:observation.since,observations:observation.observations});
 }
 return {state,point,records};
}

export function processCategory(item:QueueItem){
 const fields=Object.entries(item.detail?.process||{});
 for(const pattern of [/^ato\s*\/\s*eventos?$/i,/^evento\s+redesim$/i,/^tipo$/i]){
  const field=fields.find(([key,value])=>pattern.test(key.replace(/:\s*$/,'').trim())&&value.trim());
  if(field)return field[1].replace(/\s+/g,' ').trim();
 }
 return 'Não informado';
}

export function workloadGroups(items:QueueItem[],now:number,timezone:string){
 const groups=new Map<string,QueueItem[]>();
 for(const item of items){const name=analyst(item);const group=groups.get(name)||[];group.push(item);groups.set(name,group);}
 return [...groups].map(([name,rows])=>({name,items:rows,...metrics(rows,now,timezone,null),bands:BANDS.map(band=>rows.filter(item=>waitBand(waitHours(item,now,timezone))===band).length)}))
  .sort((a,b)=>a.name===UNASSIGNED?-1:b.name===UNASSIGNED?1:b.total-a.total||a.name.localeCompare(b.name,'pt-BR'));
}
