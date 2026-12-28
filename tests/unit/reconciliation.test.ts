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

test('responsável vem da última ocorrência observada do protocolo durante a passagem',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b,c]=f.rows;
 const current=f.source([[a,b,c]]);const calls:number[]=[];
 current.source.page=async number=>{calls.push(number);return {number,total:3,rows:number===1?[a,b]:[{...b,analyst:'Nova Analista'},c],hasNext:number===1};};
 try{await collect(store,current.source,NOW);assert.equal(store.snapshot().items[1].analyst,'Nova Analista');assert.deepEqual(calls,[1,2]);assert.equal(current.resets(),0);}
 finally{store.close();}
});

test('cancelamento durante os detalhes mantém a coleta anterior e não conta ausência',async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 try{
  await collect(store,f.source([[a,b]]).source,NOW);const previous=store.snapshot();
  const abort=new AbortController();const current=f.source([[a]]);const detail=current.source.detail;
  current.source.detail=async row=>{abort.abort();return detail(row);};
  await collect(store,current.source,NOW,abort.signal);
  assert.equal(store.snapshot().run!.id,previous.run!.id);assert.deepEqual(store.snapshot().items,previous.items);
  assert.equal(store.snapshot().collecting,false);
 }finally{store.close();}
});

for(const problem of ['wrong-page','repeated','unconfirmed-empty','network'] as const)test(`paginação inválida preserva atualização anterior e registra motivo: ${problem}`,async()=>{
 const store=new Store(':memory:');const f=await fixture();const [a,b]=f.rows;
 try{
  await collect(store,f.source([[a,b]]).source,NOW);const previous=store.snapshot();
  const current=f.source([[a,b]]);
  current.source.page=async number=>{
   if(problem==='network'&&number===2)throw new Error('net::ERR_CONNECTION_RESET https://exemplo/?token=segredo');
   if(problem==='unconfirmed-empty')return {number,total:0,rows:[],hasNext:false};
   return {number:problem==='wrong-page'?2:number,total:2,rows:problem==='repeated'?[a]:[number===1?a:b],hasNext:number===1};
  };
  await collect(store,current.source,NOW);
  assert.equal(store.snapshot().run!.id,previous.run!.id);assert.deepEqual(store.snapshot().items,previous.items);
  assert.equal(store.snapshot().latestAttempt!.status,'incomplete');assert.ok(store.snapshot().diagnostics!.length);
  assert.ok(!JSON.stringify(store.snapshot().diagnostics).includes('segredo'));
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
