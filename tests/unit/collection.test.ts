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

test('reinício em container recupera bloqueio mesmo quando o PID é reutilizado',()=>{
 const store=new Store(':memory:');
 try{
  store.start('real',new Date().toISOString());
  const lock=store.db.prepare('SELECT ownerToken FROM collector_lock').get();
  if(process.platform!=='linux')return;
  assert(lock?.ownerToken);
  assert.equal(store.recoverInterrupted(),false);
  store.db.prepare('UPDATE collector_lock SET ownerToken=?').run('processo-de-um-container-anterior');
  assert.equal(store.recoverInterrupted(),true);
  assert.equal(store.snapshot().collecting,false);
  assert.equal(store.snapshot().latestAttempt?.status,'incomplete');
 }finally{store.close();}
});

test('mudanças no total não reiniciam a consulta nem exigem conferência final',async()=>{
 const store=new Store(':memory:');let sessions=0,resets=0;
 const base=demoSource();const source={...base,mode:'real' as const,page:async(n:number)=>{const page=await base.page(n);page.total+=n%2;return page;},reset:async()=>{resets++;}};
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>{sessions++;return {source,close:async()=>{}};});
 try{controller.start();await finished(controller);assert.equal(controller.state.phase,'complete');assert.equal(controller.state.attempt,1);assert.equal(resets,0);assert.equal(sessions,1);assert.equal(store.snapshot().items.length,70);}
 finally{await controller.close();store.close();}
});

test('retoma somente pendentes observados e permite repetição isolada sem consultar a lista',async()=>{
 const store=new Store(':memory:');const base=demoSource();const rows=(await base.page(1)).rows.slice(0,3);const now=new Date().toISOString();
 const id=store.start('real',now);store.publish(id,rows,1,now);store.finish();
 const calls:string[]=[];let pageCalls=0;
 const source={...base,mode:'real' as const,page:async(n:number)=>{pageCalls++;return base.page(n);},detail:async(row:typeof rows[number])=>{calls.push(row.protocol);if(calls.length===1)throw new Error('Falha temporária');return base.detail(row);}};
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try{
  controller.start(undefined,true);await finished(controller);
  assert.equal(controller.state.phase,'complete');assert.equal(pageCalls,0);assert.equal(calls.length,4);
  assert.equal(store.snapshot().run!.id,id);assert.ok(store.snapshot().items.every(item=>item.detailStatus==='read'));
  assert.equal(store.snapshot().run!.detailWarning,null);assert.equal(store.snapshot().diagnostics![0].resolved,true);
 }finally{await controller.close();store.close();}
});

test('novos protocolos que surgem depois da passagem são lidos somente na próxima atualização manual',async()=>{
 const store=new Store(':memory:');const base=demoSource();const rows=(await base.page(1)).rows.slice(0,2);let includeNew=false,queries=0;const reads:string[]=[];
 const source={...base,mode:'real' as const,page:async(number:number)=>{queries++;const current=includeNew?rows:rows.slice(0,1);return {number,total:current.length,rows:current,hasNext:false};},detail:async(row:typeof rows[number])=>{reads.push(row.protocol);return base.detail(row);}};
 const controller=new CollectionController(store,connectionConfig('real',{}),async()=>({source,close:async()=>{}}));
 try{
  controller.start();await finished(controller);assert.equal(store.snapshot().items.length,1);assert.equal(queries,1);
  includeNew=true;assert.equal(store.snapshot().items.length,1);
  controller.start();await finished(controller);assert.equal(store.snapshot().items.length,2);assert.equal(queries,2);
  assert.ok(reads.includes(rows[1].protocol));assert.equal(controller.state.phase,'complete');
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
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='review').length,3);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='read').length,3);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='pending').length,0);
 }finally{await controller.close();store.close();}
});
