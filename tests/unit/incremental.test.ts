import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collect, retryDetail, type Source } from '../../src/collector/collector.js';
import { demoSource } from '../../src/collector/demo.js';
import { Store } from '../../src/server/store.js';
import { type Listing, type Detail } from '../../src/shared/domain.js';

const FIRST=new Date('2026-12-03T15:00:00Z');
const NEXT=new Date('2026-12-04T15:00:00Z');
async function fixture(store:Store) {
 const base=demoSource('normal',FIRST);const rows=(await base.page(1)).rows.slice(0,3);
 let current=rows.slice(0,1);let full=0,history=0;
 const source:Source={mode:'demo',reset:async()=>{},
  page:async number=>({number,total:current.length,rows:current,hasNext:false,confirmedEmpty:current.length===0}),
  detail:async row=>{full++;return {...await base.detail(row),requirements:{state:'read',fields:[{'Descrição':'Exigência inicial preservada'}]}};},
  updates:async row=>{history++;return {protocol:row.protocol,requirements:{state:'read',fields:[{'Descrição':'Exigência atualizada'}]},lastMovement:{type:'Conferido em',timestamp:'04/12/2026 10:00:00'},lastAssignment:{name:'Analista atualizado',timestamp:'04/12/2026 10:00:00'}};},
 };
 await collect(store,source,FIRST);
 return {source,rows,setRows:(rows:Listing[])=>{current=rows;},counts:()=>({full,history})};
}

test('processo já lido atualiza exigência e históricos e preserva dados fixos e suas datas',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);const before=store.snapshot().items[0];
  f.setRows([{...f.rows[0],analyst:'Responsável da listagem'}]);
  f.source.detail=async()=>{throw new Error('Não deve reler os dados fixos');};
  await collect(store,f.source,NEXT);
  const item=store.snapshot().items[0];
  assert.deepEqual(f.counts(),{full:1,history:1});assert.equal(item.detailStatus,'read');assert.equal(item.reused,false);
  assert.deepEqual(item.detail!.process,before.detail!.process);assert.deepEqual(item.detail!.company,before.detail!.company);
  assert.deepEqual(item.detail!.requirements,{state:'read',fields:[{'Descrição':'Exigência atualizada'}]});
  assert.notDeepEqual(item.detail!.requirements,before.detail!.requirements);
  assert.equal(item.detail!.lastMovement!.instant,'2026-12-04T13:00:00.000Z');
  assert.equal(item.detail!.lastAssignment!.name,'Analista atualizado');assert.equal(item.analyst,'Responsável da listagem');
  assert.equal(item.detailReadAt,FIRST.toISOString());assert.equal(item.historyReadAt,NEXT.toISOString());
 }finally{store.close();}
});

test('processos novos recebem leitura completa enquanto conhecidos atualizam apenas seções mutáveis',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);f.setRows(f.rows.slice(0,2));
  await collect(store,f.source,NEXT);
  assert.deepEqual(f.counts(),{full:2,history:1});
  assert.ok(store.snapshot().items.every(i=>i.detailStatus==='read'));
  assert.equal(store.snapshot().items.find(i=>i.protocol===f.rows[1].protocol)!.detailReadAt,NEXT.toISOString());
 }finally{store.close();}
});

test('processo que retorna à fila reaproveita a última leitura completa do histórico do banco',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);f.setRows([]);await collect(store,f.source,NEXT);await collect(store,f.source,NEXT);
  f.setRows(f.rows.slice(0,1));await collect(store,f.source,NEXT);
  assert.deepEqual(f.counts(),{full:1,history:1});assert.equal(store.snapshot().items[0].detailStatus,'read');
  assert.equal(store.snapshot().items[0].detailReadAt,FIRST.toISOString());
  assert.equal(store.snapshot().history.at(-1)!.events[0].kind,'return');
 }finally{store.close();}
});

test('falha ao atualizar histórico mantém valores anteriores e permite retry sem reler dados fixos',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);const before=store.snapshot().items[0];const history=f.source.updates!;
  f.source.updates=async()=>{throw new Error('Falha sintética');};
  await collect(store,f.source,NEXT);
  let item=store.snapshot().items[0];
  assert.equal(item.detailStatus,'failed');assert.equal(item.reused,true);assert.deepEqual(item.detail,before.detail);
  assert.equal(item.historyReadAt,FIRST.toISOString());
  f.source.updates=history;
  assert.equal(await retryDetail(store,f.source,item.protocol,NEXT),true);
  item=store.snapshot().items[0];
  assert.equal(item.detailStatus,'read');assert.equal(item.reused,false);assert.equal(item.detailReadAt,FIRST.toISOString());
  assert.equal(item.historyReadAt,NEXT.toISOString());assert.deepEqual(f.counts(),{full:1,history:1});
 }finally{store.close();}
});

test('protocolo divergente na atualização de histórico não é associado aos dados salvos',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);
  f.source.updates=async()=>({protocol:'OUTRO',requirements:{state:'empty',fields:[]},lastMovement:null,lastAssignment:null});
  await collect(store,f.source,NEXT);
  assert.equal(store.snapshot().items[0].detailStatus,'review');assert.equal(store.snapshot().items[0].detail,null);assert.equal(store.snapshot().items[0].identityReview?.actualProtocol,'OUTRO');
  assert.match(store.snapshot().items[0].detailError!,/REDESIM/);
 }finally{store.close();}
});

test('histórico e atribuições vazios confirmados substituem valores anteriores',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);
  f.source.updates=async row=>({protocol:row.protocol,requirements:{state:'empty',fields:[]},lastMovement:null,lastAssignment:null});
  await collect(store,f.source,NEXT);
  assert.deepEqual(store.snapshot().items[0].detail!.requirements,{state:'empty',fields:[]});
  assert.equal(store.snapshot().items[0].detail!.lastMovement,null);assert.equal(store.snapshot().items[0].detail!.lastAssignment,null);
  assert.equal(store.snapshot().items[0].detailStatus,'read');
 }finally{store.close();}
});

test('fontes sem leitura parcial continuam funcionando com leitura completa',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);delete f.source.updates;await collect(store,f.source,NEXT);
  assert.deepEqual(f.counts(),{full:2,history:0});assert.equal(store.snapshot().items[0].detailReadAt,NEXT.toISOString());
 }finally{store.close();}
});

test('retorno com falha no histórico ainda preserva dados da leitura completa anterior',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);const previous=store.snapshot().items[0];
  f.setRows([]);await collect(store,f.source,NEXT);await collect(store,f.source,NEXT);
  f.setRows(f.rows.slice(0,1));f.source.updates=async()=>{throw new Error('Falha sintética');};
  await collect(store,f.source,NEXT);
  const item=store.snapshot().items[0];
  assert.equal(item.detailStatus,'failed');assert.equal(item.reused,true);assert.deepEqual(item.detail,previous.detail);
  assert.equal(item.detailReadAt,FIRST.toISOString());assert.equal(item.historyReadAt,FIRST.toISOString());
 }finally{store.close();}
});

test('cache com protocolo inconsistente exige nova leitura completa',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);const item=store.snapshot().items[0];
  const corrupt:Detail={...item.detail!,protocol:'OUTRO'};
  store.db.prepare('UPDATE items SET detail=? WHERE protocol=?').run(JSON.stringify(corrupt),item.protocol);
  await collect(store,f.source,NEXT);
  assert.deepEqual(f.counts(),{full:2,history:0});assert.equal(store.snapshot().items[0].detail!.protocol,item.protocol);
 }finally{store.close();}
});


test('banco anterior à atualização mantém os dados e recebe a data de histórico sem perder a leitura original',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'sigfacil-history-migration-'));
 const file=join(folder,'queue.sqlite');let store:Store|undefined;
 try {
  store=new Store(file);const f=await fixture(store);
  const previous=store.snapshot().items[0];
  store.db.exec('ALTER TABLE items DROP COLUMN historyReadAt');store.close();store=undefined;
  store=new Store(file);
  assert.equal(store.snapshot().items[0].historyReadAt,FIRST.toISOString());
  assert.deepEqual(store.snapshot().items[0].detail,previous.detail);
  await collect(store,f.source,NEXT);
  assert.deepEqual(f.counts(),{full:1,history:1});
  assert.equal(store.snapshot().items[0].detailReadAt,FIRST.toISOString());
  assert.equal(store.snapshot().items[0].historyReadAt,NEXT.toISOString());
 }finally{store?.close();rmSync(folder,{recursive:true,force:true});}
});

test('exigência anteriormente vazia recebe novos registros sem reler dados fixos',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);const initial=store.snapshot().items[0];
  store.saveDetail(initial.protocol,{...initial.detail!,requirements:{state:'empty',fields:[]}},FIRST.toISOString());
  await collect(store,f.source,NEXT);
  assert.deepEqual(store.snapshot().items[0].detail!.requirements,{state:'read',fields:[{'Descrição':'Exigência atualizada'}]});
  assert.equal(store.snapshot().items[0].detailReadAt,FIRST.toISOString());
  assert.deepEqual(f.counts(),{full:1,history:1});
 }finally{store.close();}
});

test('exigência sem mudanças mantém conteúdo nas novas coletas',async()=>{
 const store=new Store(':memory:');
 try {
  const f=await fixture(store);await collect(store,f.source,NEXT);
  const previous=store.snapshot().items[0].detail!.requirements;
  await collect(store,f.source,new Date(+NEXT+60000));
  assert.deepEqual(store.snapshot().items[0].detail!.requirements,previous);
  assert.equal(store.snapshot().items[0].detailReadAt,FIRST.toISOString());
  assert.deepEqual(f.counts(),{full:1,history:2});
 }finally{store.close();}
});
