import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { CollectionController } from '../../src/server/collection.js';
import { Store } from '../../src/server/store.js';
import { connectionConfig } from '../../src/collector/config.js';
import { demoSource } from '../../src/collector/demo.js';
import { SessionError } from '../../src/collector/session.js';

async function finished(controller: CollectionController) {
 for (let i=0;i<100 && controller.active;i++) await delay(5);
 assert.equal(controller.active,false);
}
test('atualização reserva a coleta durante login, recusa concorrência e publica após autenticação',async()=>{
 const store=new Store(':memory:');let allow!:()=>void;let closed=false;
 const login=new Promise<void>(resolve=>{allow=resolve;});
 const controller=new CollectionController(store,connectionConfig('real',{}),async(_signal,phase)=>{
  phase('authenticating');await login;phase('listing');return {source:{...demoSource(),mode:'real'},close:async()=>{closed=true;}};
 });
 try{
  controller.start();assert.equal(controller.state.phase,'authenticating');assert.equal(store.snapshot().collecting,true);
  assert.throws(()=>controller.start(),/andamento/);assert.throws(()=>store.acquire());
  allow();await finished(controller);
  assert.equal(controller.state.phase,'complete');assert.equal(controller.state.progress?.percent,100);assert.equal(controller.state.progress?.processed,70);assert.equal(closed,true);assert.equal(store.snapshot().items.length,70);assert.equal(store.snapshot().run?.mode,'real');assert.equal(store.snapshot().collecting,false);
 }finally{await controller.close();store.close();}
});
test('cancelamento durante login encerra a sessão, libera a coleta e permite nova tentativa',async()=>{
 const store=new Store(':memory:');
 const controller=new CollectionController(store,connectionConfig('real',{}),async(signal,phase)=>{
  phase('authenticating');await new Promise<void>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new SessionError('Cancelado')),{once:true}));
  throw new Error('Não deve coletar');
 });
 try{
  controller.start();await controller.close();
  assert.equal(controller.state.phase,'cancelled');assert.equal(store.snapshot().collecting,false);assert.equal(store.snapshot().run,null);
  controller.start();assert.equal(controller.state.phase,'authenticating');await controller.close();
 }finally{await controller.close();store.close();}
});
test('falha da listagem preserva a última fila completa e fecha o navegador',async()=>{
 const store=new Store(':memory:');let broken=false;let closes=0;
 const controller=new CollectionController(store,connectionConfig('real',{}),async(_signal,phase)=>{
  phase('listing');return {source:{...demoSource(broken?'pagination-error':'normal'),mode:'real'},close:async()=>{closes++;}};
 });
 try{
  controller.start();await finished(controller);const id=store.snapshot().run?.id;
  broken=true;controller.start();await finished(controller);
  assert.equal(controller.state.phase,'failed');assert.equal(store.snapshot().run?.id,id);assert.equal(store.snapshot().items.length,70);assert.equal(store.snapshot().collecting,false);assert.equal(closes,2);
 }finally{await controller.close();store.close();}
});

test('reinício libera apenas bloqueio de processo encerrado, mantendo a lista válida',()=>{
 const store=new Store(':memory:');
 try{
  const id=store.start('real',new Date().toISOString());
  assert.equal(store.recoverInterrupted(),false);assert.equal(store.snapshot().collecting,true);
  store.db.prepare('UPDATE collector_lock SET ownerPid=?').run(2147483647);
  assert.equal(store.recoverInterrupted(),true);assert.equal(store.snapshot().collecting,false);
  assert.equal(store.snapshot().latestAttempt?.id,id);assert.equal(store.snapshot().latestAttempt?.status,'incomplete');
 }finally{store.close();}
});

test('fila alterada é consultada novamente na mesma sessão antes de publicar',async()=>{
 const store=new Store(':memory:');let round=0;let sessions=0;let closes=0;
 const base=demoSource();const source={...base,mode:'real' as const,
  page:async(n:number)=>{const page=await base.page(n);if(round===0&&n===2)page.total--;return page;},
  reset:async()=>{round++;assert.equal(store.snapshot().collecting,true);}
 };
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>{sessions++;return {source,close:async()=>{closes++;}};});
 try{
  controller.start();await finished(controller);
  assert.equal(controller.state.phase,'complete');assert.equal(controller.state.attempt,2);assert.equal(controller.state.progress?.percent,100);
  assert.equal(sessions,1);assert.equal(closes,1);assert.equal(round,2);assert.equal(store.snapshot().history.length,1);assert.equal(store.snapshot().items.length,70);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM runs WHERE status='incomplete'").get()!.n,1);
 }finally{await controller.close();store.close();}
});
test('mudanças contínuas param após três tentativas e mantêm a fila válida anterior',async()=>{
 const store=new Store(':memory:');let round=0;let broken=false;
 const base=demoSource();const source={...base,mode:'real' as const,
  page:async(n:number)=>{const page=await base.page(n);if(broken&&n===2)page.total--;return page;},reset:async()=>{round++;}
 };
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try{
  controller.start();await finished(controller);const valid=store.snapshot().run?.id;
  broken=true;round=0;controller.start();await finished(controller);
  assert.equal(controller.state.phase,'failed');assert.equal(controller.state.attempt,3);assert.equal(round,2);assert.match(controller.state.message,/total passou de 70 para 69/);assert.match(controller.state.message,/três tentativas/);
  assert.equal(store.snapshot().run?.id,valid);assert.equal(store.snapshot().items.length,70);assert.equal(store.snapshot().collecting,false);
 }finally{await controller.close();store.close();}
});

test('retoma apenas detalhes pendentes sem refazer a fila nem associar protocolos divergentes',async()=>{
 const store=new Store(':memory:');const base=demoSource();let fail=true;
 const source={...base,mode:'real' as const,detail:async(row:Parameters<typeof base.detail>[0])=>{if(fail)throw new Error('Falha sintética');return base.detail(row);}};
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try{
  controller.start();await finished(controller);const id=store.snapshot().run?.id;
  assert.equal(store.snapshot().items.filter(item=>item.detailStatus==='pending').length,67);
  fail=false;controller.start(undefined,true);await finished(controller);
  assert.equal(store.snapshot().run?.id,id);assert.equal(store.snapshot().history.length,1);assert.equal(store.snapshot().items.filter(item=>item.detailStatus==='pending').length,0);
  assert.equal(store.snapshot().items.filter(item=>item.detailStatus==='read').length,67);assert.equal(store.snapshot().items.filter(item=>item.detailStatus==='failed').length,3);
  assert.equal(controller.state.phase,'complete');assert.equal(controller.state.progress?.processed,67);assert.equal(controller.state.progress?.percent,100);
 }finally{await controller.close();store.close();}
});

test('conferência final instável mantém a coleta anterior sem repetir todos os detalhes',async()=>{
 const store=new Store(':memory:');const base=demoSource();
 const rows=(await base.page(1)).rows.slice(0,4);
 let broken=false,pass=0,detailCalls=0;
 const source={...base,mode:'real' as const,
  page:async(number:number)=>({number,total:2,rows:broken&&pass>0?[rows[pass%4],rows[(pass+1)%4]]:rows.slice(0,2),hasNext:false}),
  reset:async()=>{pass++;},detail:async(row:typeof rows[number])=>{detailCalls++;return base.detail(row);},
 };
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try {
  controller.start();await finished(controller);const previous=store.snapshot().run!.id;
  broken=true;pass=0;detailCalls=0;
  controller.start();await finished(controller);
  assert.equal(controller.state.phase,'failed');assert.equal(controller.state.attempt,1);
  assert.equal(pass,3);assert.equal(detailCalls,2);
  assert.match(controller.state.message,/Conferência final não concluída/);
  assert.equal(store.snapshot().run!.id,previous);assert.equal(store.snapshot().collecting,false);
 }finally{await controller.close();store.close();}
});

test('entrada encontrada na conferência fica pendente e pode ser lida sem repetir a coleta',async()=>{
 const store=new Store(':memory:');const base=demoSource();const rows=(await base.page(1)).rows.slice(0,2);
 let pass=0;let queries=0;const reads:string[]=[];
 const source={...base,mode:'real' as const,
  page:async(number:number)=>{queries++;const current=pass===0?rows.slice(0,1):rows;return {number,total:current.length,rows:current,hasNext:false};},
  reset:async()=>{pass++;},detail:async(row:typeof rows[number])=>{reads.push(row.protocol);return base.detail(row);},
 };
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try {
  controller.start();await finished(controller);
  assert.equal(controller.state.phase,'complete');assert.match(controller.state.message,/pendências/);
  assert.deepEqual(reads,[rows[0].protocol]);assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='pending').length,1);
  const previousQueries=queries;const id=store.snapshot().run!.id;
  controller.start(undefined,true);await finished(controller);
  assert.equal(controller.state.phase,'complete');assert.equal(queries,previousQueries);
  assert.deepEqual(reads,rows.map(row=>row.protocol));assert.equal(store.snapshot().run!.id,id);
  assert.equal(store.snapshot().items.every(i=>i.detailStatus==='read'),true);assert.equal(store.snapshot().run!.detailWarning,null);
 }finally{await controller.close();store.close();}
});

test('retomada de pendentes continua após divergências de identificação',async()=>{
 const store=new Store(':memory:');const base=demoSource();const rows=(await base.page(1)).rows.slice(0,6);
 const now=new Date().toISOString();const id=store.start('real',now);store.publish(id,rows,1,now);store.finish();
 const source={...base,mode:'real' as const,detail:async(row:typeof rows[number])=>{
  const detail=await base.detail(row);return rows.findIndex(item=>item.protocol===row.protocol)<3?{...detail,protocol:'OUTRO'}:detail;
 }};
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try {
  controller.start(undefined,true);await finished(controller);
  assert.equal(controller.state.phase,'complete');assert.equal(controller.state.progress?.processed,6);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='failed').length,3);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='read').length,3);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='pending').length,0);
 }finally{await controller.close();store.close();}
});
