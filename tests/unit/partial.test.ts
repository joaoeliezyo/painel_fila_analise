import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../../src/server/store.js';
import {collect,type Source} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';
import type {Detail} from '../../src/shared/domain.js';
const FIRST=new Date('2026-12-03T15:00:00Z'),NEXT=new Date('2026-12-03T18:00:00Z');
async function fixture(){const base=demoSource('normal',FIRST),rows=(await base.page(1)).rows.slice(0,2);return{base,rows};}

test('empresa pendente publica andamento válido sem marcar a leitura completa e repete a falha',async()=>{
 const store=new Store(':memory:'),f=await fixture();let reads=0;
 const source:Source={mode:'demo',page:async number=>({number,total:1,rows:f.rows.slice(0,1),hasNext:false}),detail:async row=>{reads++;return {...await f.base.detail(row),company:{state:'unavailable',fields:[]},sectionStates:{company:{state:'failed',error:{kind:'timeout',message:'Dados da Empresa: Tempo de espera excedido.',operation:'wait'}},history:{state:'read'},requirements:{state:'empty'},assignments:{state:'read'}}};}};
 try{
  await collect(store,source,FIRST);const item=store.snapshot().items[0];
  assert.equal(item.detailStatus,'partial');assert.equal(item.detailReadAt,null);assert.equal(reads,2);
  assert.equal(item.historyReadAt,FIRST.toISOString());assert.ok(item.detail!.lastMovement);
  assert.equal(item.detail!.sectionStates?.company?.state,'failed');assert.equal(store.snapshot().diagnostics!.length,2);
 }finally{store.close();}
});

test('falha de exigência conserva conteúdo anterior com sua data e atualiza histórico independentemente',async()=>{
 const store=new Store(':memory:'),f=await fixture();
 const source:Source={mode:'demo',page:async number=>({number,total:1,rows:f.rows.slice(0,1),hasNext:false}),detail:row=>f.base.detail(row)};
 try{
  await collect(store,source,FIRST);const original=store.snapshot().items[0];
  source.updates=async row=>({protocol:row.protocol,requirements:{state:'unavailable',fields:[]},lastMovement:{type:'Conferido em',timestamp:'03/12/2026 14:00:00'},lastAssignment:null,sectionStates:{requirements:{state:'failed',error:{kind:'incomplete',message:'Exigência: Conteúdo incompleto ou vazio sem confirmação.'}},history:{state:'read'},assignments:{state:'empty'}}});
  await collect(store,source,NEXT);const item=store.snapshot().items[0];
  assert.equal(item.detailStatus,'partial');assert.deepEqual(item.detail!.requirements,original.detail!.requirements);
  assert.equal(item.detail!.sectionStates?.requirements?.readAt,FIRST.toISOString());assert.equal(item.detail!.sectionStates?.requirements?.reused,true);
  assert.equal(item.detail!.sectionStates?.history?.readAt,NEXT.toISOString());assert.equal(item.historyReadAt,NEXT.toISOString());
 }finally{store.close();}
});

test('cache antigo exige revalidação da empresa para a fonte autenticada verificada',async()=>{
 const store=new Store(':memory:'),f=await fixture();let full=0,updates=0;
 const source:Source={mode:'demo',page:async number=>({number,total:1,rows:f.rows.slice(0,1),hasNext:false}),detail:row=>f.base.detail(row)};
 try{
  await collect(store,source,FIRST);source.requiresVerifiedCache=true;
  source.detail=async row=>{full++;return {...await f.base.detail(row),fixedVerified:true};};
  source.updates=async row=>{updates++;const detail=await f.base.detail(row);return {protocol:row.protocol,requirements:detail.requirements,lastMovement:detail.lastMovement,lastAssignment:detail.lastAssignment};};
  await collect(store,source,NEXT);assert.equal(full,1);assert.equal(updates,0);
  await collect(store,source,NEXT);assert.equal(full,1);assert.equal(updates,1);
 }finally{store.close();}
});

test('detalhe validado antes do cancelamento fica disponível para retomada sem publicar fila parcial',async()=>{
 const store=new Store(':memory:'),f=await fixture(),abort=new AbortController();
 const source:Source={mode:'demo',requiresVerifiedCache:true,page:async number=>({number,total:2,rows:f.rows,hasNext:false}),detail:async row=>{if(row.protocol===f.rows[1].protocol)abort.abort();return {...await f.base.detail(row),fixedVerified:true};}};
 try{
  await collect(store,source,FIRST,abort.signal);assert.equal(store.snapshot().run,null);
  assert.equal(store.snapshot().items.length,0);assert.equal(store.latestDetail(f.rows[0].protocol)?.detail.protocol,f.rows[0].protocol);
 }finally{store.close();}
});

test('histórico desconhecido fica sem data de leitura mesmo quando os dados fixos foram validados',async()=>{
 const store=new Store(':memory:'),f=await fixture();
 const source:Source={mode:'demo',page:async number=>({number,total:1,rows:f.rows.slice(0,1),hasNext:false}),detail:async row=>({...await f.base.detail(row),lastMovement:null,sectionStates:{history:{state:'failed',error:{kind:'format',message:'Histórico de Andamento: Formato dos campos diferente do esperado.'}}}})};
 try{
  await collect(store,source,FIRST);assert.equal(store.snapshot().items[0].historyReadAt,null);assert.equal(store.snapshot().items[0].detailReadAt,FIRST.toISOString());
  source.page=async number=>({number,total:0,rows:[],hasNext:false,confirmedEmpty:true});
  await collect(store,source,NEXT);assert.equal(store.snapshot().items.length,0);
 }
 finally{store.close();}
});

test('falha de acesso na repetição não apaga seções válidas obtidas na primeira tentativa',async()=>{
 const store=new Store(':memory:'),f=await fixture();let reads=0;
 const source:Source={mode:'demo',page:async number=>({number,total:1,rows:f.rows.slice(0,1),hasNext:false}),detail:row=>f.base.detail(row)};
 try{
  await collect(store,source,FIRST);
  source.detail=async row=>{if(++reads===2)throw new Error('net::ERR_CONNECTION_RESET');return {...await f.base.detail(row),company:{state:'unavailable',fields:[]},lastMovement:{type:'Conferido em',timestamp:'03/12/2026 14:00:00'},sectionStates:{company:{state:'failed',error:{kind:'timeout',message:'Dados da Empresa: Tempo de espera excedido.'}},history:{state:'read'}}};};
  await collect(store,source,NEXT);const item=store.snapshot().items[0];assert.equal(item.detailStatus,'partial');assert.equal(item.detail!.lastMovement!.timestamp,'03/12/2026 14:00:00');assert.equal(item.historyReadAt,NEXT.toISOString());
 }finally{store.close();}
});

test('Exigência desativada não mantém falhas antigas nem deixa o detalhe parcial',async()=>{
 const store=new Store(':memory:'),f=await fixture();
 const source:Source={mode:'demo',page:async number=>({number,total:1,rows:f.rows.slice(0,1),hasNext:false}),detail:async row=>({...await f.base.detail(row),requirements:{state:'unavailable',fields:[]},sectionStates:{requirements:{state:'failed',error:{kind:'timeout',message:'Falha antiga de Exigência'}}}})};
 try{
  await collect(store,source,FIRST);assert.equal(store.snapshot().items[0].detailStatus,'partial');
  source.updates=async row=>({protocol:row.protocol,requirements:{state:'unavailable',fields:[]},lastMovement:null,lastAssignment:null,sectionStates:{history:{state:'empty'},assignments:{state:'empty'}}});
  await collect(store,source,NEXT);const snapshot=store.snapshot();
  assert.equal(snapshot.items[0].detailStatus,'read');assert.equal(snapshot.items[0].detail!.sectionStates?.requirements,undefined);
  assert.equal(snapshot.run!.detailWarning,null);assert.deepEqual(snapshot.diagnostics,[]);
 }finally{store.close();}
});
