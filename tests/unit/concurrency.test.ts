import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { Store } from '../../src/server/store.js';
import { collect, type Source } from '../../src/collector/collector.js';
import { demoSource } from '../../src/collector/demo.js';
const NOW=new Date('2026-12-03T15:00:00Z');

test('fonte que anuncia duas leituras ainda é processada estritamente em sequência',async()=>{
 const store=new Store(':memory:');const base=demoSource('normal',NOW);
 const rows=(await base.page(1)).rows.slice(0,5);
 let active=0,maxActive=0;const finished:string[]=[];
 const source:Source={mode:'demo',detailConcurrency:1,reset:async()=>{},page:async number=>({number,total:rows.length,rows,hasNext:false}),detail:async row=>{
  active++;maxActive=Math.max(maxActive,active);assert.equal(store.snapshot().run,null);
  await delay(row.protocol===rows[0].protocol?20:1);
  active--;finished.push(row.protocol);return base.detail(row);
 }};
 try {
  Object.assign(source,{detailConcurrency:2}); // Legacy callers cannot re-enable parallel reads.
  await collect(store,source,NOW);
  assert.equal(maxActive,1);assert.equal(finished[0],rows[0].protocol);
  const snapshot=store.snapshot();assert.equal(snapshot.items.length,5);
  for(const item of snapshot.items){assert.equal(item.detail?.protocol,item.protocol);assert.equal(item.detailStatus,'read');}
  assert.equal(snapshot.collecting,false);
 }finally{store.close();}
});

test('falhas individuais permitem concluir todos os pares e uma repetição',async()=>{
 const store=new Store(':memory:');const base=demoSource('normal',NOW);const rows=(await base.page(1)).rows;
 let reads=0;
 const source:Source={mode:'demo',detailConcurrency:1,reset:async()=>{},page:async number=>({number,total:rows.length,rows,hasNext:false}),detail:async()=>{reads++;throw new Error('Falha sintética');}};
 try {
  await collect(store,source,NOW);
  assert.equal(reads,20);assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='failed').length,10);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='pending').length,0);
  assert.match(store.snapshot().run!.detailWarning!,/duas tentativas/);
 }finally{store.close();}
});

test('cancelamento aguarda o par e mantém a coleta anterior sem publicação parcial',async()=>{
 const store=new Store(':memory:');const base=demoSource('normal',NOW);const rows=(await base.page(1)).rows.slice(0,2);
 const abort=new AbortController();let active=0;
 const source:Source={mode:'demo',detailConcurrency:1,reset:async()=>{},page:async number=>({number,total:rows.length,rows,hasNext:false}),detail:async row=>{active++;abort.abort();await delay(5);active--;return base.detail(row);}};
 try {
  await collect(store,source,NOW,abort.signal);
  assert.equal(active,0);assert.equal(store.snapshot().run,null);
  assert.equal(store.snapshot().latestAttempt!.status,'incomplete');assert.equal(store.snapshot().collecting,false);
 }finally{store.close();}
});

test('divergências de identidade não interrompem a leitura de outros processos',async()=>{
 const store=new Store(':memory:');const base=demoSource('normal',NOW);const rows=(await base.page(1)).rows.slice(0,6);
 const source:Source={mode:'demo',detailConcurrency:1,reset:async()=>{},page:async number=>({number,total:rows.length,rows,hasNext:false}),detail:async row=>{
  const detail=await base.detail(row);return rows.findIndex(item=>item.protocol===row.protocol)<3?{...detail,protocol:'OUTRO'}:detail;
 }};
 try {
  await collect(store,source,NOW);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='review').length,3);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='read').length,3);
  assert.equal(store.snapshot().items.filter(i=>i.detailStatus==='pending').length,0);
  assert.match(store.snapshot().run!.detailWarning||'',/3 processo.*avaliação/);
  assert.ok(!store.snapshot().run!.detailWarning!.includes('interrompida'));
  const failed=store.snapshot().items.find(i=>i.detailStatus==='review')!;
  assert.match(failed.detailError!,new RegExp(failed.protocol));assert.match(failed.detailError!,/OUTRO/);
 }finally{store.close();}
});
