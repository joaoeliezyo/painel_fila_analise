import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advancePersistence,workloadGroups,processCategory} from '../../src/shared/management.js';
import {QUEUE_STATUS,type QueueItem,type Run} from '../../src/shared/domain.js';
import {Store} from '../../src/server/store.js';
import {collect,type Source} from '../../src/collector/collector.js';
const first='2026-12-28T15:00:00.000Z',second='2026-12-29T04:00:00.000Z';
function run(id:number,at:string):Run{return {id,startedAt:at,completedAt:at,status:'complete',total:1,pages:1,error:null,mode:'demo'};}
function item(at=first):QueueItem{return {protocol:'DEMO00000001',url:'https://interno.piauidigital.pi.gov.br/sigfacil/processo/DEMO00000001',company:'Empresa fictícia',filedAt:'28/12/2026',status:QUEUE_STATUS,analyst:'Ana',detailStatus:'read',detailError:null,detailReadAt:at,historyReadAt:at,reused:false,detail:{protocol:'DEMO00000001',process:{'Protocolo REDESIM':'DEMO00000001','Ato/eventos':'002 — Alteração'},company:{state:'empty',fields:[]},requirements:{state:'unavailable',fields:[]},lastMovement:{type:'Conferido em:',timestamp:'28/12/2026 08:00:00'},lastAssignment:null}};}

test('persistência começa na comparação entre leituras, e não na idade da movimentação',()=>{
 const initial=advancePersistence(new Map(),run(1,first),[item()], 'America/Fortaleza');
 assert.equal(initial.point.confirmed,0);assert.equal(initial.point.baseline,1);assert.deepEqual(initial.point.bands,[0,0,0,0,0]);
 const next=advancePersistence(initial.state,run(2,second),[{...item(second),analyst:'Bruno'}],'America/Fortaleza');
 assert.equal(next.point.confirmed,1);assert.deepEqual(next.point.bands,[0,1,0,0,0]);
 assert.deepEqual(next.records,[{protocol:'DEMO00000001',unchangedSince:first,observations:2}]);
 const changed=item(second);changed.detail!.lastMovement={type:'Recebido em',timestamp:'28/12/2026 20:00:00'};
 const after=advancePersistence(next.state,run(3,second),[changed],'America/Fortaleza');
 assert.equal(after.point.confirmed,0);assert.equal(after.point.baseline,1);
});

test('ausência, leitura reaproveitada, falha e leitura posterior à coleta interrompem a confirmação',()=>{
 const initial=advancePersistence(new Map(),run(1,first),[item()],'America/Fortaleza');
 for(const current of [[],[{...item(second),reused:true}],[{...item(second),detailStatus:'failed' as const}],[{...item(second),historyReadAt:'2026-12-29T05:00:00.000Z'}]]){
  const missing=advancePersistence(initial.state,run(2,second),current,'America/Fortaleza');
  assert.equal(missing.point.confirmed,0);assert.equal(missing.state.size,0);
  const returned=advancePersistence(missing.state,run(3,second),[item(second)],'America/Fortaleza');
  assert.equal(returned.point.baseline,1);assert.equal(returned.point.confirmed,0);
 }
 const failed=item(second);failed.detail!.sectionStates={history:{state:'failed',reused:true,readAt:first}};
 assert.equal(advancePersistence(initial.state,run(2,second),[failed],'America/Fortaleza').point.unavailable,1);
});

test('carga preserva processos sem tempo válido e distingue os não atribuídos',()=>{
 const a=item(),b={...item(),protocol:'DEMO00000002',analyst:''},c={...item(),protocol:'DEMO00000003'};
 c.detail={...c.detail!,lastMovement:null};
 const groups=workloadGroups([a,b,c],Date.parse(first),'America/Fortaleza');
 assert.equal(groups[0].name,'Sem analista atribuído');assert.equal(groups[0].total,1);
 const ana=groups.find(group=>group.name==='Ana')!;
 assert.equal(ana.total,2);assert.equal(ana.coverage,1);assert.equal(ana.max,4);assert.deepEqual(ana.bands,[1,0,0,0,0,1]);
 assert.equal(processCategory(a),'002 — Alteração');
 assert.equal(processCategory({...a,detail:{...a.detail!,process:{'Evento REDESIM:':'Constituição'}}}),'Constituição');
 assert.equal(processCategory({...a,detail:null}),'Não informado');
});

test('API monta persistência a partir das leituras históricas e retira protocolos ausentes',async()=>{
 const store=new Store(':memory:');let at=first;let rows=[item()];
 const source:Source={mode:'demo',page:async number=>({number,total:rows.length,rows,hasNext:false,confirmedEmpty:!rows.length}),detail:async()=>item(at).detail!};
 try{
  await collect(store,source,new Date(at));assert.equal(store.snapshot().persistence!.points[0].baseline,1);
  at=second;await collect(store,source,new Date(at));
  const snapshot=store.snapshot();assert.equal(snapshot.persistence!.points.at(-1)!.confirmed,1);
  assert.deepEqual(snapshot.persistence!.current,[{protocol:'DEMO00000001',unchangedSince:first,observations:2}]);
  rows=[];await collect(store,source,new Date(at));assert.deepEqual(store.snapshot().persistence!.current,[]);
  assert.equal(store.snapshot().persistence!.points.at(-1)!.confirmed,0);
 }finally{store.close();}
});
