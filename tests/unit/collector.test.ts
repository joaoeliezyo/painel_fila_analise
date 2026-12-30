import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../src/server/store.js';
import { collect, retryDetail, safeUrl, type Source } from '../../src/collector/collector.js';
import { demoSource, type Scenario } from '../../src/collector/demo.js';
const NOW=new Date('2026-12-03T15:00:00Z');
async function setup() {const store=new Store(':memory:');await collect(store,demoSource('normal',NOW),NOW);return store;}
test('histórico principal exclui totais e movimentos de final de semana e preserva dados brutos',async()=>{
 const s=new Store(':memory:');
 const source=demoSource('normal',NOW);
 const rows=(await source.page(1)).rows.slice(0,3);
 const details=await Promise.all(rows.map(row=>source.detail(row)));
 const publish=(at:string,indexes:number[])=>{
  const id=s.start('demo',at);s.publish(id,indexes.map(index=>rows[index]),1,at);
  for(const index of indexes) s.saveDetail(rows[index].protocol,{...details[index],lastMovement:{type:'Recebido em',timestamp:['04/12/2026 13:30:00','04/12/2026 19:00:00','05/12/2026 12:00:00'][index],timezone:'America/Fortaleza'}},at);
  s.finish();
 };
 try {
  publish('2026-12-04T22:00:00Z',[0,1]);
  publish('2026-12-05T18:00:00Z',[0,2]);
  publish('2026-12-07T12:00:00Z',[0,2]);
  const history=s.snapshot().history;
  assert.deepEqual(history.map(r=>r.total),[2,2,2]);
  assert.deepEqual(history.map(r=>r.mainTotal),[1,1,2]);
  assert.deepEqual(history[0].mainEvents?.map(e=>e.protocol),[rows[0].protocol]);
  assert.equal(history[1].events.length,2);assert.deepEqual(history[1].mainEvents,[]);
 } finally {s.close();}
});
test('70 protocolos únicos em 7 páginas e links preservados; exigências em registros separados',async()=>{
 const s=await setup();try {const data=s.snapshot();assert.equal(data.run?.pages,7);assert.equal(data.items.length,70);assert.equal(new Set(data.items.map(i=>i.protocol)).size,70);assert.ok(data.items.every(i=>i.url.endsWith(i.protocol)));assert.equal(data.items.filter(i=>i.detailStatus==='read').length,70);assert.ok(Number(s.db.prepare('SELECT count(*) AS n FROM requirements').get()!.n)>0);assert.ok(data.items.some(i=>i.detail?.requirements.state==='empty'));}finally{s.close();}
});
for (const scenario of ['pagination-error','expired','repeated'] as Scenario[]) test(`preserva última lista completa: ${scenario}`,async()=>{
 const s=await setup();try{const id=s.snapshot().run?.id;await collect(s,demoSource(scenario,NOW),NOW);const snap=s.snapshot();assert.equal(snap.run?.id,id);assert.equal(snap.items.length,70);assert.equal(snap.latestAttempt?.status,'incomplete');assert.equal(snap.history.length,1);}finally{s.close();}
});
test('zero requer confirmação explícita e página final',async()=>{
 const s=await setup();try {await collect(s,demoSource('empty',NOW),NOW);assert.equal(s.snapshot().items.length,0);assert.equal(s.snapshot().run?.total,0);
 const source=demoSource('empty',NOW);source.page=async()=>({number:1,total:0,rows:[],hasNext:false});await collect(s,source,NOW);assert.equal(s.snapshot().latestAttempt?.status,'incomplete');assert.equal(s.snapshot().run?.total,0);}finally{s.close();}
});
test('falhas de detalhe preservam processo, valores anteriores datados e retry isolado',async()=>{
 const s=await setup();try {await collect(s,demoSource('detail-error',NOW),new Date(+NOW+60000));let snap=s.snapshot();assert.equal(snap.run?.status,'complete');assert.equal(snap.items.length,70);const fail=snap.items.find(i=>i.detailStatus==='failed')!;assert.ok(fail.reused);assert.equal(fail.detailReadAt,NOW.toISOString());const runId=snap.run?.id;await retryDetail(s,demoSource('normal',NOW),fail.protocol,NOW);snap=s.snapshot();assert.equal(snap.run?.id,runId);assert.equal(snap.items.find(i=>i.protocol===fail.protocol)?.detailStatus,'read');assert.equal(snap.items.find(i=>i.protocol===fail.protocol)?.reused,false);}finally{s.close();}
});
test('REDESIM divergente fica em avaliação sem interromper outros protocolos',async()=>{
 const s=new Store(':memory:');const source=demoSource('normal',NOW);const read=source.detail;source.detail=async row=>({...await read(row),protocol:'OUTRO'});
 try{await collect(s,source,NOW);assert.equal(s.snapshot().items.length,70);assert.equal(s.snapshot().items.filter(i=>i.detailStatus==='review').length,70);assert.equal(s.snapshot().items.filter(i=>i.detailStatus==='pending').length,0);assert.match(s.snapshot().run?.detailWarning||'',/70 processo.*avaliação/);}finally{s.close();}
});
test('saídas e retornos refletem imediatamente a nova consulta',async()=>{
 const s=await setup();try{
  await collect(s,demoSource('changes',NOW),NOW);let events=s.snapshot().history.at(-1)!.events;
  assert.equal(events.filter(e=>e.kind==='entry').length,1);assert.equal(events.filter(e=>e.kind==='exit').length,1);assert.equal(events.filter(e=>e.kind==='analyst').length,1);
  await collect(s,demoSource('repeated',NOW),NOW);assert.equal(s.snapshot().history.length,2);
  await collect(s,demoSource('changes',NOW),NOW);events=s.snapshot().history.at(-1)!.events;assert.equal(events.filter(e=>e.kind==='exit').length,0);
  await collect(s,demoSource('return',NOW),NOW);events=s.snapshot().history.at(-1)!.events;assert.equal(events.filter(e=>e.kind==='return').length,1);assert.equal(events.filter(e=>e.kind==='exit').length,1);
 }finally{s.close();}
});
for (const problem of ['status','empty-middle'] as const) test(`rejeita divergência: ${problem}`,async()=>{
 const s=await setup();const source=demoSource('normal',NOW);const page=source.page;source.page=async n=>{const p=await page(n);if(n===2){if(problem==='status')p.rows[0].status='Outro';if(problem==='empty-middle')p.rows=[];}return p;};try{await collect(s,source,NOW);assert.equal(s.snapshot().latestAttempt?.status,'incomplete');assert.equal(s.snapshot().items.length,70);}finally{s.close();}
});
test('origem e caminho validados; protocolos preservados como texto',()=>{
 assert.equal(safeUrl('../processo/000123'), 'https://interno.piauidigital.pi.gov.br/sigfacil/processo/000123');
 for(const url of ['https://evil.example/processo','javascript:alert(1)','https://interno.piauidigital.pi.gov.br/fora','https://user:pass@interno.piauidigital.pi.gov.br/sigfacil/'])assert.throws(()=>safeUrl(url));
});
test('bancos de demonstração e real são separados; coletor concorrente é rejeitado',async()=>{
 const s=await setup();try{assert.throws(()=>s.start('real',NOW.toISOString()));const id=s.start('demo',NOW.toISOString());assert.throws(()=>s.start('demo',NOW.toISOString()));s.incomplete(id,0,'Interrompido',NOW.toISOString());}finally{s.close();}
});
test('lista anterior e bloqueio permanecem durante detalhes até a conferência final',async()=>{
 const s=await setup();const previous=s.snapshot().run?.id;const source=demoSource('normal',NOW);const detail=source.detail;
 let release!:()=>void;let started!:()=>void;const ready=new Promise<void>(r=>{started=r;});const gate=new Promise<void>(r=>{release=r;});let first=true;
 source.detail=async row=>{if(first){first=false;started();await gate;}return detail(row);};
 const running=collect(s,source,NOW);await ready;
 try{assert.equal(s.snapshot().run?.id,previous);assert.equal(s.snapshot().latestAttempt?.status,'running');assert.equal(s.snapshot().collecting,true);assert.throws(()=>s.start('demo',NOW.toISOString()));}finally{release();await running;assert.equal(s.snapshot().collecting,false);s.close();}
});
test('falhas isoladas não interrompem detalhes e recebem apenas uma repetição',async()=>{
 const s=new Store(':memory:');const source=demoSource('normal',NOW);const calls:string[]=[];
 source.detail=async row=>{calls.push(row.protocol);throw new Error('Falha fictícia');};
 try{await collect(s,source,NOW);const snap=s.snapshot();assert.equal(snap.run?.status,'complete');assert.equal(snap.items.length,70);assert.equal(calls.length,140);assert.equal(new Set(calls).size,70);assert.equal(snap.items.filter(i=>i.detailStatus==='pending').length,0);assert.match(snap.run?.detailWarning||'',/duas tentativas/);assert.equal(snap.collecting,false);}finally{s.close();}
});

test('progresso usa contagem observada da lista e dos detalhes, inclusive falhas',async()=>{
 const store=new Store(':memory:');const progress:import('../../src/shared/domain.js').ExtractionProgress[]=[];
 try{
  await collect(store,demoSource('normal',NOW),NOW,undefined,value=>progress.push(value));
  assert.equal(progress.filter(p=>p.stage==='listing').length,7);
  assert.equal(progress.find(p=>p.stage==='listing')?.listed,10);
  assert.equal(progress.find(p=>p.stage==='details')?.percent,50);
  assert.equal(progress.at(-1)?.processed,70);assert.equal(progress.at(-1)?.total,70);
  assert.ok(progress.every(p=>p.percent!==null && p.percent>=0 && p.percent<=99));
  assert.ok(progress.every((p,i)=>i===0 || p.percent!>=progress[i-1].percent!));
 }finally{store.close();}
});
