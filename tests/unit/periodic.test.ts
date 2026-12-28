import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collect, type Source } from '../../src/collector/collector.js';
import { demoSource } from '../../src/collector/demo.js';
import { Store } from '../../src/server/store.js';
const NOW = new Date('2026-12-03T15:00:00Z');
async function fixture() {
  const base = demoSource('normal', NOW);
  const rows = (await base.page(1)).rows.slice(0,6);
  const source: Source = {mode:'demo', page:async number=>({number,total:rows.length,rows,hasNext:false}),detail:row=>base.detail(row)};
  return {base,rows,source};
}

test('uma passagem aceita total variável e duplicatas entre páginas sem nova consulta final',async()=>{
  const store=new Store(':memory:');const f=await fixture();const calls:number[]=[];let resets=0;
  f.source.page=async number=>{calls.push(number);return number===1?{number,total:3,rows:f.rows.slice(0,2),hasNext:true}:{number,total:4,rows:f.rows.slice(1,3),hasNext:false};};
  f.source.reset=async()=>{resets++;throw new Error('Não consultar novamente');};
  try {
    await collect(store,f.source,NOW);
    assert.equal(store.snapshot().latestAttempt!.status,'complete');assert.equal(store.snapshot().items.length,3);
    assert.deepEqual(calls,[1,2]);assert.equal(resets,0);
    assert.equal(store.snapshot().items[1].detail!.protocol,f.rows[1].protocol);
  }finally{store.close();}
});

test('cada consulta substitui a fila e registra saída imediata e retorno',async()=>{
 const store=new Store(':memory:');const f=await fixture();let current=f.rows.slice(0,2);
 f.source.page=async number=>({number,total:current.length,rows:current,hasNext:false,confirmedEmpty:!current.length});
 try{
  await collect(store,f.source,NOW);const original=store.snapshot().items[1];
  current=f.rows.slice(0,1);await collect(store,f.source,new Date(+NOW+3600000));
  assert.deepEqual(store.snapshot().items.map(item=>item.protocol),current.map(item=>item.protocol));
  assert.deepEqual(store.snapshot().history.at(-1)!.events.map(e=>[e.kind,e.protocol]),[['exit',original.protocol]]);
  current=f.rows.slice(0,2);await collect(store,f.source,new Date(+NOW+7200000));
  assert.equal(store.snapshot().items.length,2);
  assert.deepEqual(store.snapshot().history.at(-1)!.events.map(e=>[e.kind,e.protocol]),[['return',original.protocol]]);
  current=[];await collect(store,f.source,new Date(+NOW+10800000));
  assert.equal(store.snapshot().items.length,0);assert.equal(store.snapshot().run!.total,0);
  assert.equal(store.snapshot().history.at(-1)!.events.filter(e=>e.kind==='exit').length,2);
 }finally{store.close();}
});

test('falha de paginação preserva a última fila sem publicar dados parciais',async()=>{
  const store=new Store(':memory:');const f=await fixture();let state='both';
  f.source.page=async number=>{
    if(state==='broken'&&number===2)throw new Error('token=segredo cookie=privado');
    const rows=state==='both'?f.rows.slice(0,2):f.rows.slice(0,1);
    return {number,total:rows.length,rows,hasNext:state==='broken'};
  };
  try {
    await collect(store,f.source,NOW);state='missing';await collect(store,f.source,NOW);
    const previous=store.snapshot();state='broken';await collect(store,f.source,NOW);
    assert.equal(store.snapshot().run!.id,previous.run!.id);assert.deepEqual(store.snapshot().items,previous.items);
    const snapshot=store.snapshot() as ReturnType<Store['snapshot']> & {diagnostics?:unknown[]};
    assert.ok(snapshot.diagnostics?.length);assert.ok(!JSON.stringify(snapshot.diagnostics).includes('segredo'));
    state='missing';await collect(store,f.source,NOW);assert.equal(store.snapshot().items.length,1);
  }finally{store.close();}
});

test('falhas individuais não interrompem os demais e recebem uma tentativa adicional ao final',async()=>{
  const store=new Store(':memory:');const f=await fixture();const calls:string[]=[];const counts=new Map<string,number>();
  f.source.detail=async row=>{
    calls.push(row.protocol);const n=(counts.get(row.protocol)||0)+1;counts.set(row.protocol,n);
    if(f.rows.findIndex(item=>item.protocol===row.protocol)<4&&(n===1||row.protocol===f.rows[0].protocol))throw new Error('Falha sintética');
    return f.base.detail(row);
  };
  try {
    await collect(store,f.source,NOW);
    assert.equal(store.snapshot().run!.status,'complete');assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='read').length,5);
    assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='failed').length,1);
    assert.deepEqual(calls.slice(0,6),f.rows.map(r=>r.protocol));assert.equal(calls.length,10);
    const snapshot=store.snapshot() as ReturnType<Store['snapshot']> & {diagnostics?:{protocol:string;resolved:boolean;attempt:number}[]};
    assert.equal(snapshot.diagnostics!.length,5);assert.equal(snapshot.diagnostics!.filter(d=>d.resolved).length,3);
    assert.deepEqual(snapshot.diagnostics!.filter(d=>!d.resolved).map(d=>d.attempt),[1,2]);
  }finally{store.close();}
});

test('sessão expirada interrompe novas leituras e preserva lista anterior com diagnóstico',async()=>{
  const store=new Store(':memory:');const f=await fixture();
  try {
    await collect(store,f.source,NOW);const previous=store.snapshot();let reads=0;
    f.source.detail=async row=>{reads++;if(reads===2)throw new Error('Sessão expirada');return f.base.detail(row);};
    await collect(store,f.source,NOW);
    assert.equal(reads,2);assert.equal(store.snapshot().run!.id,previous.run!.id);
    assert.deepEqual(store.snapshot().items,previous.items);assert.equal(store.snapshot().latestAttempt!.status,'incomplete');
    const snapshot=store.snapshot() as ReturnType<Store['snapshot']> & {diagnostics?:{kind:string}[]};
    assert.ok(snapshot.diagnostics!.some(d=>d.kind==='session'));
  }finally{store.close();}
});

test('página integralmente repetida continua sendo erro de paginação e não confirma ausências',async()=>{
 const store=new Store(':memory:');const f=await fixture();
 f.source.page=async number=>({number,total:6,rows:f.rows.slice(0,2),hasNext:number<3});
 try{await collect(store,f.source,NOW);assert.equal(store.snapshot().run,null);assert.equal(store.snapshot().latestAttempt!.status,'incomplete');}
 finally{store.close();}
});

test('principal ausente sai imediatamente e encaminha o vinculado para avaliação',async()=>{
 const {ProtocolMismatchError}=await import('../../src/collector/errors.js');
 const store=new Store(':memory:');const f=await fixture();const [child,principal]=f.rows;let current=[child,principal];
 f.source.page=async number=>({number,total:current.length,rows:current,hasNext:false});
 f.source.detail=async row=>{if(row.protocol===child.protocol)throw new ProtocolMismatchError(child.protocol,principal.protocol,[child.protocol]);return f.base.detail(row);};
 try{
  await collect(store,f.source,NOW);assert.equal(store.snapshot().run!.detailWarning,null);
  current=[child];await collect(store,f.source,NOW);
  assert.equal(store.snapshot().items.length,1);assert.equal(store.snapshot().items[0].detailStatus,'review');assert.match(store.snapshot().run!.detailWarning!,/1 processo.*avaliação/);
 }finally{store.close();}
});

test('178 protocolos são substituídos por exatamente os 145 encontrados e retenções legadas são ignoradas',async()=>{
 const store=new Store(':memory:');const f=await fixture();
 const all=Array.from({length:178},(_,index)=>({...f.rows[0],protocol:`DEMO${String(index+1).padStart(8,'0')}`}));
 let current=all;
 f.source.page=async number=>({number,total:current.length,rows:current.slice((number-1)*10,number*10),hasNext:number*10<current.length});
 try{
  await collect(store,f.source,NOW);const oldId=store.snapshot().run!.id;assert.equal(store.snapshot().items.length,178);
  current=all.slice(33);await collect(store,f.source,new Date(+NOW+3600000));const latest=store.snapshot();
  assert.equal(latest.run!.total,145);assert.equal(latest.items.length,145);
  assert.deepEqual(new Set(latest.items.map(item=>item.protocol)),new Set(current.map(item=>item.protocol)));
  assert.equal(latest.history.at(-1)!.events.filter(event=>event.kind==='exit').length,33);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM items WHERE runId=?').get(latest.run!.id)!.n,145);
  // Older databases may contain rows kept by the previous two-observation rule.
  store.db.prepare("INSERT INTO items(runId,protocol,listing,detailStatus,notObservedCount) SELECT ?,protocol,listing,'pending',1 FROM items WHERE runId=? AND protocol NOT IN (SELECT protocol FROM items WHERE runId=?)").run(latest.run!.id,oldId,latest.run!.id);
  assert.equal(store.snapshot().items.length,145);
  assert.equal(store.snapshot().run!.total,145);
 }finally{store.close();}
});
