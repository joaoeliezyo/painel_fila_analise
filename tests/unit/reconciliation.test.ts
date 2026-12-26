import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collect, type Source } from '../../src/collector/collector.js';
import { demoSource } from '../../src/collector/demo.js';
import { type Listing } from '../../src/shared/domain.js';
import { Store } from '../../src/server/store.js';

const NOW=new Date('2026-12-03T15:00:00Z');
async function fixture() {
 const base=demoSource('normal',NOW);
 const rows=(await base.page(1)).rows.slice(0,5);
 const detail=async(row:Listing)=>({...await base.detail(row),requirements:{state:'read' as const,fields:[{'Descrição':`Exigência de ${row.protocol}`}]}});
 function source(lists:Listing[][]) {
  let pass=0;const calls:string[]=[];
  const source:Source={mode:'demo',reset:async()=>{pass++;},
   page:async number=>{
    const current=lists[Math.min(pass,lists.length-1)];
    return {number,total:current.length,rows:current,hasNext:false,confirmedEmpty:current.length===0};
   },
   detail:async row=>{calls.push(row.protocol);return detail(row);},
  };
  return {source,calls,resets:()=>pass};
 }
 return {rows,source};
}

test('conferência reconcilia saídas, entradas e atribuição com mesmo total, sem repetir detalhes',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b,c,d]=f.rows;
 try {
  await collect(store,f.source([[a,b,c]]).source,NOW);
  const previous=store.snapshot().run!.id;
  const assigned={...b,analyst:'Nova Analista'};
  const current=f.source([[a,b,c],[assigned,c,d]]);
  const reset=current.source.reset!;
  current.source.reset=async()=>{
   assert.equal(store.snapshot().run!.id,previous);assert.equal(store.snapshot().collecting,true);
   assert.throws(()=>store.acquire());await reset();
  };
  const detail=current.source.detail;
  current.source.detail=async row=>{
   assert.equal(store.snapshot().run!.id,previous);
   if(row.protocol===a.protocol){current.calls.push(row.protocol);throw new Error('Saiu durante a coleta');}
   return detail(row);
  };
  const progress:import('../../src/shared/domain.js').ExtractionProgress[]=[];
  await collect(store,current.source,NOW,undefined,value=>progress.push(value));
  const snapshot=store.snapshot();
  assert.notEqual(snapshot.run!.id,previous);assert.equal(snapshot.run!.total,3);
  assert.deepEqual(new Set(snapshot.items.map(i=>i.protocol)),new Set([b.protocol,c.protocol,d.protocol]));
  assert.equal(snapshot.items.find(i=>i.protocol===b.protocol)?.analyst,'Nova Analista');
  assert.equal(snapshot.items.find(i=>i.protocol===b.protocol)?.detailStatus,'read');
  assert.deepEqual(snapshot.items.find(i=>i.protocol===b.protocol)?.detail?.requirements.fields,[{'Descrição':`Exigência de ${b.protocol}`}]);
  assert.equal(snapshot.items.find(i=>i.protocol===d.protocol)?.detailStatus,'pending');
  assert.equal(snapshot.items.find(i=>i.protocol===d.protocol)?.detail,null);
  assert.deepEqual(current.calls,[a.protocol,b.protocol,c.protocol]);assert.equal(current.resets(),2);
  assert.match(snapshot.run!.detailWarning!,/1 detalhe.*pendente/);
  const events=snapshot.history.at(-1)!.events;
  assert.equal(events.filter(e=>e.kind==='exit'&&e.protocol===a.protocol).length,1);
  assert.equal(events.filter(e=>e.kind==='entry'&&e.protocol===d.protocol).length,1);
  assert.equal(events.filter(e=>e.kind==='analyst'&&e.protocol===b.protocol).length,1);
  assert.equal(snapshot.history[0].total,3);
  assert.equal(progress.at(-1)?.stage,'reconciling');assert.equal(progress.at(-1)?.failed,0);
  assert.equal(progress.at(-1)?.processed,2);assert.equal(snapshot.collecting,false);
 }finally{store.close();}
});

test('mudança apenas de responsável mantém o processo e atualiza o histórico',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a]=f.rows;
 try {
  await collect(store,f.source([[a]]).source,NOW);
  const current=f.source([[a],[{...a,analyst:'Analista atual'}]]);
  await collect(store,current.source,NOW);
  const snapshot=store.snapshot();
  assert.equal(snapshot.items.length,1);assert.equal(snapshot.items[0].analyst,'Analista atual');
  assert.equal(snapshot.items[0].detailStatus,'read');assert.equal(current.calls.length,1);
  assert.deepEqual(snapshot.history.at(-1)!.events.map(e=>e.kind),['analyst']);
 }finally{store.close();}
});

test('fila que esvazia durante os detalhes só é publicada após duas confirmações de vazio',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 try {
  await collect(store,f.source([[a,b]]).source,NOW);
  const current=f.source([[a,b],[]]);
  await collect(store,current.source,NOW);
  const snapshot=store.snapshot();
  assert.equal(current.resets(),2);assert.equal(snapshot.run!.total,0);assert.equal(snapshot.items.length,0);
  assert.equal(snapshot.history.at(-1)!.events.filter(e=>e.kind==='exit').length,2);
  assert.equal(snapshot.run!.detailWarning,null);
 }finally{store.close();}
});

test('mudanças contínuas na conferência param em três consultas e preservam lista e detalhes anteriores',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b,c,d]=f.rows;
 try {
  await collect(store,f.source([[a,b]]).source,NOW);
  const previous=store.snapshot();
  const current=f.source([[a,b],[a,c],[a,d],[b,d]]);
  await collect(store,current.source,NOW);
  const snapshot=store.snapshot();
  assert.equal(current.resets(),3);assert.equal(current.calls.length,2);
  assert.equal(snapshot.run!.id,previous.run!.id);assert.deepEqual(snapshot.items,previous.items);
  assert.equal(snapshot.history.length,1);assert.equal(snapshot.latestAttempt!.status,'incomplete');
  assert.match(snapshot.latestAttempt!.error!,/Conferência final não concluída/);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM items WHERE runId=?').get(snapshot.latestAttempt!.id)!.n,0);
  assert.equal(snapshot.collecting,false);
 }finally{store.close();}
});

test('consulta final incompleta não autoriza saídas; duas passagens válidas seguintes confirmam a fila',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 const current=f.source([[a,b]]);const page=current.source.page;
 current.source.page=async number=>{
  if(current.resets()===1) return {number,total:2,rows:[a],hasNext:false};
  return page(number);
 };
 try {
  await collect(store,current.source,NOW);
  assert.equal(current.resets(),3);assert.equal(current.calls.length,2);
  assert.equal(store.snapshot().run!.total,2);assert.equal(store.snapshot().items.length,2);
 }finally{store.close();}
});

test('cancelamento na conferência final conserva a coleta anterior e libera o bloqueio',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 try {
  await collect(store,f.source([[a]]).source,NOW);const previous=store.snapshot();
  const controller=new AbortController();const current=f.source([[a,b]]);
  current.source.reset=async()=>{controller.abort();};
  await collect(store,current.source,NOW,controller.signal);
  assert.equal(store.snapshot().run!.id,previous.run!.id);assert.deepEqual(store.snapshot().items,previous.items);
  assert.equal(store.snapshot().latestAttempt!.status,'incomplete');assert.equal(store.snapshot().collecting,false);
 }finally{store.close();}
});

test('primeira coleta instável não publica uma fila parcial e sanitiza erros da origem',async()=>{
 const store=new Store(':memory:');const f=await fixture();const current=f.source([f.rows]);
 current.source.reset=async()=>{throw new Error('token=segredo na mensagem da origem');};
 try {
  await collect(store,current.source,NOW);
  assert.equal(store.snapshot().run,null);assert.equal(store.snapshot().items.length,0);
  assert.equal(store.snapshot().latestAttempt!.status,'incomplete');
  assert.ok(!store.snapshot().latestAttempt!.error!.includes('segredo'));
  assert.equal(store.snapshot().collecting,false);
 }finally{store.close();}
});

for(const problem of ['total','duplicate','unconfirmed-empty','network'] as const) test(`conferência final inválida preserva lista anterior: ${problem}`,async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 try {
  await collect(store,f.source([[a,b]]).source,NOW);const previous=store.snapshot();
  const current=f.source([[a,b]]);const page=current.source.page;
  current.source.page=async number=>{
   if(current.resets()===0)return page(number);
   if(problem==='network')throw new Error('Falha de rede');
   if(problem==='unconfirmed-empty')return {number,total:0,rows:[],hasNext:false};
   return {number,total:problem==='total'&&number===2?3:2,rows:[number===1||problem==='duplicate'?a:b],hasNext:number===1};
  };
  await collect(store,current.source,NOW);
  assert.equal(current.resets(),3);assert.deepEqual(store.snapshot().items,previous.items);
  assert.equal(store.snapshot().run!.id,previous.run!.id);assert.equal(store.snapshot().latestAttempt!.status,'incomplete');
 }finally{store.close();}
});

test('falha na transação final não publica lista, detalhes ou eventos parciais',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 try {
  await collect(store,f.source([[a]]).source,NOW);const previous=store.snapshot();
  store.db.exec(`CREATE TRIGGER reject_new_item BEFORE INSERT ON items WHEN NEW.protocol='${b.protocol}' BEGIN SELECT RAISE(ABORT,'Falha sintética'); END;`);
  await collect(store,f.source([[a,b]]).source,NOW);
  const snapshot=store.snapshot();
  assert.equal(snapshot.run!.id,previous.run!.id);assert.deepEqual(snapshot.items,previous.items);
  assert.equal(snapshot.history.length,1);assert.equal(snapshot.latestAttempt!.status,'incomplete');
  for(const table of ['items','requirements','events']) assert.equal(store.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE runId=?`).get(snapshot.latestAttempt!.id)!.n,0);
  assert.equal(snapshot.collecting,false);
 }finally{store.close();}
});
