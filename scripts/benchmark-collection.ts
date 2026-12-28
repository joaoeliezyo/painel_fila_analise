import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { collect, type Source } from '../src/collector/collector.js';
import { connectionConfig } from '../src/collector/config.js';
import { openCollectionSession, SessionError } from '../src/collector/session.js';
import { Store } from '../src/server/store.js';

const label=process.argv[2];
if(!label || !/^[a-z0-9-]+$/.test(label)) throw new Error('Informe um identificador simples para a medição.');
if(process.argv[3] && process.argv[3]!=='--full') throw new Error('Use somente o identificador e a opção --full, se desejar leitura completa.');
const config=connectionConfig('real');
const store=new Store(config.databasePath);
let session:Awaited<ReturnType<typeof openCollectionSession>>|undefined;
const abort=new AbortController();
process.once('SIGINT',()=>abort.abort());
const started=performance.now();
const counts={full:0,history:0,pages:0,resets:0};
const timing={fullMs:0,historyMs:0,pagesMs:0,resetsMs:0};
try {
 store.bindEnvironment('real',config.origin);
 if(store.snapshot().collecting)throw new Error('Já existe uma coleta em andamento.');
 session=await openCollectionSession(config,{signal:abort.signal,onPhase:phase=>console.log(JSON.stringify({phase}))});
 const loginMs=performance.now()-started;
 const source:Source={...session.source};
 if(process.argv[3]==='--full')delete source.updates;
 let activeDetails=0,maxActiveDetails=0;
 const track=()=>{activeDetails++;maxActiveDetails=Math.max(maxActiveDetails,activeDetails);return performance.now();};
 const detail=source.detail;
 source.detail=async row=>{const before=track();counts.full++;try{return await detail(row);}finally{activeDetails--;timing.fullMs+=performance.now()-before;}};
 // The legacy metric "history" counts partial history and assignment updates.
 const updates=source.updates;
 if(updates)source.updates=async row=>{const before=track();counts.history++;try{return await updates(row);}finally{activeDetails--;timing.historyMs+=performance.now()-before;}};
 const page=source.page;
 source.page=async number=>{const before=performance.now();counts.pages++;try{return await page(number);}finally{timing.pagesMs+=performance.now()-before;}};
 const reset=source.reset;
 if(reset)source.reset=async()=>{const before=performance.now();counts.resets++;try{await reset();}finally{timing.resetsMs+=performance.now()-before;}};
 let lastStage='';let lastReported=0;let detailsStarted:number|null=null;let detailsWallMs:number|null=null;
 const collectStarted=performance.now();
 await collect(store,source,()=>new Date(),abort.signal,p=>{
  if(p.stage==='details' && detailsStarted===null)detailsStarted=performance.now();
  if(p.stage==='reconciling' && detailsStarted!==null && detailsWallMs===null)detailsWallMs=performance.now()-detailsStarted;
  if(p.stage!==lastStage || p.processed-lastReported>=10){console.log(JSON.stringify({stage:p.stage,listed:p.listed,processed:p.processed,total:p.total,failed:p.failed,elapsedSeconds:Math.round((performance.now()-collectStarted)/1000)}));lastStage=p.stage;lastReported=p.processed;}
 });
 const collectMs=performance.now()-collectStarted;
 const snapshot=store.snapshot();
 const report={label,measuredAt:new Date().toISOString(),loginMs,collectMs,totalMs:performance.now()-started,counts,timing,detailsWallMs,maxActiveDetails,network:source.diagnostics?.(),sections:['Processos Vinculados','Exigência','Histórico de Andamento do Processo','Atribuições'],status:snapshot.latestAttempt?.status,error:snapshot.latestAttempt?.error,items:snapshot.items.length,observed:snapshot.run?.total,retainedMissing:snapshot.items.filter(i=>i.notObservedCount).length,read:snapshot.items.filter(i=>i.detailStatus==='read').length,failed:snapshot.items.filter(i=>i.detailStatus==='failed').length,pending:snapshot.items.filter(i=>i.detailStatus==='pending').length,linked:snapshot.items.filter(i=>i.detailStatus==='linked').length,review:snapshot.items.filter(i=>i.detailStatus==='review').length};
 mkdirSync('data/benchmarks',{recursive:true,mode:0o700});
 writeFileSync(`data/benchmarks/${label}.json`,JSON.stringify(report,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(report));
 if(report.status!=='complete')process.exitCode=1;
} catch(error) {
 console.error(error instanceof SessionError || error instanceof Error && error.message==='Já existe uma coleta em andamento.'?error.message:'Medição não concluída. Verifique o acesso ao serviço e a configuração local.');
 process.exitCode=1;
} finally {await session?.close();store.close();}
