import { partialDetail, type DetailPart, parseTimestamp, QUEUE_STATUS, type Listing, type Detail, type DetailUpdates, type ExtractionProgress, type CollectedDetail } from '../shared/domain.js';
import { ProtocolMismatchError, isProtocolMismatch, classifyReadError, ReadFailure } from './errors.js';
import { fixedCacheValid, mergeRead, failedParts } from './detail-state.js';
import type { Store } from '../server/store.js';
export const ORIGIN = 'https://interno.piauidigital.pi.gov.br';
export function safeUrl(raw: string, base = `${ORIGIN}/sigfacil/visualizar-processos/`) {
  const url = new URL(raw, base);
  if (url.origin !== new URL(base).origin || url.username || url.password || !url.pathname.startsWith('/sigfacil/')) throw new Error('Destino de protocolo fora da origem permitida');
  return url.href;
}
export interface PageResult { number: number; total: number; rows: Listing[]; hasNext: boolean; confirmedEmpty?: boolean }
export interface Source { mode: 'demo' | 'real'; listingUrl?: string; readonly detailConcurrency?: 1; requiresVerifiedCache?: boolean; diagnostics?(): Record<string,number>; page(number: number): Promise<PageResult>; detail(row: Listing): Promise<Detail>; updates?(row: Listing): Promise<DetailUpdates>; reset?(): Promise<void> }
export function validateDetail(detail: Detail, protocol: string, timezone = 'America/Fortaleza') {
  if (detail.protocol !== protocol || detail.process['Protocolo REDESIM'] !== protocol) throw new ProtocolMismatchError(protocol,detail.protocol !== protocol ? detail.protocol : detail.process['Protocolo REDESIM'] || null, detail.linkedProtocols);
  if (detail.lastMovement) detail.lastMovement = { ...detail.lastMovement, instant: parseTimestamp(detail.lastMovement.timestamp, timezone), timezone };
  return detail;
}
function detailError(error: unknown) {
  if (error instanceof ProtocolMismatchError) return `O protocolo da fila ${error.expectedProtocol} não corresponde ao REDESIM ${error.actualProtocol || 'não exibido'} do detalhe. Os dados não foram associados.`;
  return isProtocolMismatch(error) ? 'O protocolo REDESIM retornado no detalhe não corresponde ao da listagem. Os dados divergentes não foram associados.' : classifyReadError(error).message;
}
function failedDetail(error: unknown): Extract<CollectedDetail, { error: string }> {
  const identityMismatch = isProtocolMismatch(error);
  return { error: detailError(error), identityMismatch,
    ...(identityMismatch ? { identityReview: { actualProtocol: error instanceof ProtocolMismatchError ? error.actualProtocol : null,
      linkedProtocols: error instanceof ProtocolMismatchError ? error.linkedProtocols : [] } } : {}),
  };
}
async function readCurrentDetail(store:Store,source:Source,row:Listing,timezone:string,clock:()=>Date){
 const candidate=store.latestDetail(row.protocol);
 const cached=candidate?.detail.protocol===row.protocol&&candidate.detail.process['Protocolo REDESIM']===row.protocol?candidate:null;
 const updates=!!source.updates&&fixedCacheValid(cached,source.requiresVerifiedCache);
 let current:Detail;
 if(updates){
  const changed=await source.updates!(row);if(changed.protocol!==row.protocol)throw new ProtocolMismatchError(row.protocol,changed.protocol||null,changed.linkedProtocols);
  current={...cached!.detail,requirements:changed.requirements,lastMovement:changed.lastMovement,lastAssignment:changed.lastAssignment,linkedProtocols:changed.linkedProtocols,sectionStates:changed.sectionStates};
 }else current=await source.detail(row);
 validateDetail(current,row.protocol,timezone);
 const result=mergeRead(current,cached,clock().toISOString(),updates,!!source.requiresVerifiedCache);
 validateDetail(result.detail,row.protocol,timezone);return result;
}
function recordResult(store:Store,runId:number,protocol:string,result:Extract<CollectedDetail,{detail:Detail}>,attempt:number,now:string){
 store.stageDetail(runId,protocol,result,now);
 const failures=failedParts(result.detail);
 for(const [stage,state]of failures){const error=state.error;if(error)store.recordIssue({runId,protocol,stage,kind:error.kind,message:error.message,operation:error.operation,httpStatus:error.httpStatus,attempt,at:now,resolved:false});}
 if(result.detail.sectionStates){for(const [stage,state]of Object.entries(result.detail.sectionStates))if(state?.state!=='failed')store.resolveIssues(runId,protocol,stage);}
 else store.resolveIssues(runId,protocol);
}
export async function retryDetail(store: Store, source: Source, protocol: string, now = new Date(), isolated = true, onFailure?: (kind: 'identity' | 'read') => void, attempt = 1) {
  if (isolated) store.acquire();
  try {
    const snapshot = store.snapshot();
    const row = snapshot.items.find(i => i.protocol === protocol);
    if (!row || snapshot.run?.mode !== source.mode) throw new Error('Protocolo ou fonte incompatível com a lista válida');
    try {
      const result = await readCurrentDetail(store, source, row, snapshot.timezone, () => now);
      if(snapshot.run)recordResult(store,snapshot.run.id,protocol,result,attempt,now.toISOString());
      store.saveDetail(protocol, result.detail, now.toISOString(), result.readAt);
      if (snapshot.run) { if(!partialDetail(result.detail))store.resolveIssues(snapshot.run.id,protocol);for(const linked of store.snapshot().items.filter(item=>item.detailStatus==='linked'))store.resolveIssues(snapshot.run.id,linked.protocol); }
      if(partialDetail(result.detail)){onFailure?.('read');return false;}
      return true;
    }
    catch (error) {
      const failure=classifyReadError(error);
      if (snapshot.run) store.recordIssue({runId:snapshot.run.id,protocol,stage:failure.stage,kind:failure.kind,message:failure.message,operation:failure.operation,httpStatus:failure.httpStatus,attempt,at:now.toISOString(),resolved:false});
      if (failure.fatal) throw failure;
      store.failDetail(protocol, detailError(error), failedDetail(error).identityReview);
      if (isProtocolMismatch(error) && store.snapshot().items.find(item => item.protocol === protocol)?.detailStatus === 'linked') { if(snapshot.run)store.resolveIssues(snapshot.run.id,protocol);return true; }
      onFailure?.(isProtocolMismatch(error) ? 'identity' : 'read');
      return false;
    }
  } finally { if (isolated) store.finish(); }
}

// A periodic observation tolerates a changing total and boundary duplicates.
// Failed or repeated pagination never publishes a partial queue.
async function readListing(source: Source, signal?: AbortSignal, onPage?: (rows: Listing[], pages: number, total: number) => void) {
  const byProtocol = new Map<string,Listing>(), seenPages = new Set<string>();
  for (let number=1;number<=10000;number++) {
    if (signal?.aborted) throw new Error('Coleta cancelada pelo operador');
    const page=await source.page(number);
    if (!Number.isInteger(page.number) || page.number!==number || !Number.isInteger(page.total) || page.total<0) throw new ReadFailure('listing','pagination');
    if (!page.rows.length && !(number===1 && page.total===0 && page.confirmedEmpty && !page.hasNext)) throw new ReadFailure('listing','incomplete');
    const signature=JSON.stringify(page.rows.map(row=>row.protocol).sort());
    if (page.rows.length && seenPages.has(signature)) throw new ReadFailure('listing','pagination');
    seenPages.add(signature);
    for (const row of page.rows) {
      if (!row.protocol.trim() || row.status.trim()!==QUEUE_STATUS) throw new ReadFailure('listing','incomplete');
      byProtocol.set(row.protocol,{...row,url:safeUrl(row.url,source.listingUrl)});
    }
    const rows=[...byProtocol.values()];
    onPage?.(rows,number,page.total);
    if (!page.hasNext) return {rows,pages:number};
  }
  throw new ReadFailure('listing','pagination');
}

export async function collect(store: Store, source: Source, at: Date | (() => Date) = () => new Date(), signal?: AbortSignal, onProgress?: (progress: ExtractionProgress) => void) {
  const clock=typeof at==='function'?at:()=>at;
  const id=store.start(source.mode,clock().toISOString());
  let rows:Listing[]=[],total:number|null=null,pages=0,processed=0,failed=0,retries=0;
  let currentStage:'listing'|'detail'|'publication'='listing';
  const details=new Map<string,CollectedDetail>();
  const report=(stage:ExtractionProgress['stage'])=>onProgress?.({stage,listed:rows.length,processed,failed,total,pages,retries,
    percent:total===null?null:total===0?99:Math.min(99,Math.floor((rows.length+processed)/(2*Math.max(total,rows.length))*100)),
  });
  const checkCancelled=()=>{if(signal?.aborted)throw new Error('Coleta cancelada pelo operador');};
  try {
    await readListing(source,signal,(listed,count,reported)=>{
      rows=listed;pages=count;total=reported;store.progress(id,pages,reported);report('listing');
    });
    total=rows.length;
    const timezone=store.snapshot().timezone;
    currentStage='detail';
    const readOne=async(row:Listing,attempt:number)=>{
      checkCancelled();let result:CollectedDetail,failure:ReadFailure|undefined;
      try{result=await readCurrentDetail(store,source,row,timezone,clock);}catch(error){result=failedDetail(error);failure=classifyReadError(error);}
      const earlier=details.get(row.protocol);
      const retained=!!failure&&!failure.fatal&&'error' in result&&!result.identityMismatch&&earlier&&'detail' in earlier;
      if(retained)result=earlier as Extract<CollectedDetail,{detail:Detail}>;
      if('detail' in result&&!retained)recordResult(store,id,row.protocol,result,attempt,clock().toISOString());
      checkCancelled();details.set(row.protocol,result);
      if(failure)store.recordIssue({runId:id,protocol:row.protocol,stage:failure.stage,kind:failure.kind,message:failure.message,operation:failure.operation,httpStatus:failure.httpStatus,attempt,at:clock().toISOString(),resolved:false});
      if(attempt===1)processed++;else retries++;
      failed=[...details.values()].filter(value=>'detail' in value?partialDetail(value.detail):!value.identityMismatch).length;
      report('details');if(failure?.fatal)throw failure;
    };
    report('details');
    for(const row of rows)await readOne(row,1);
    const retryRows=rows.filter(row=>{const result=details.get(row.protocol);return result&&('detail' in result?partialDetail(result.detail):!result.identityMismatch);});
    for(const row of retryRows)await readOne(row,2);
    checkCancelled();
    report('reconciling');
    const warning=failed?`${failed} detalhe(s) com falha após duas tentativas. Os dados anteriores disponíveis foram preservados com suas datas.`:null;
    checkCancelled();currentStage='publication';
    store.publish(id,rows,pages,clock().toISOString(),details,warning);
    report('reconciling');return id;
  } catch(error) {
    const cancelled=signal?.aborted || error instanceof Error && error.message==='Coleta cancelada pelo operador';
    const failure=classifyReadError(error,currentStage);
    if(!cancelled && !(error instanceof ReadFailure && error.fatal && currentStage==='detail'))store.recordIssue({runId:id,protocol:null,stage:failure.stage,kind:failure.kind,message:failure.message,operation:failure.operation,httpStatus:failure.httpStatus,attempt:1,at:clock().toISOString(),resolved:false});
    store.incomplete(id,pages,cancelled?'Coleta cancelada pelo operador':failure.message,clock().toISOString());return id;
  } finally {store.finish();}
}
