import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitBand, BANDS, analyst, UNASSIGNED, parseTimestamp, waitHours, metrics, filterQueue, divergent, QUEUE_STATUS, type QueueItem } from '../../src/shared/domain.js';
import { demoSource } from '../../src/collector/demo.js';
const NOW = new Date('2026-12-03T15:00:00Z');
async function item(n=1): Promise<QueueItem> { const source = demoSource('normal',NOW); const row=(await source.page(1)).rows[n-1]; return {...row,detail:await source.detail(row),detailReadAt:NOW.toISOString(),reused:false,detailStatus:'read',detailError:null}; }
test('timestamps pt-BR usam Fortaleza, rejeitam rollover e respeitam fuso configurado',()=>{
  assert.equal(parseTimestamp('03/12/2026 12:00:00'),'2026-12-03T15:00:00.000Z');
  assert.equal(parseTimestamp('03/12/2026 12:00:00','UTC'),'2026-12-03T12:00:00.000Z');
  for(const date of ['31/02/2026 12:00:00','03/12/2026 25:00:00','x','']) assert.equal(parseTimestamp(date),null);
});
test('espera com relógio fixo; ausente, inválida e futura indisponíveis',async()=>{
  const i=await item(); i.detail!.lastMovement={type:'Conferido em',timestamp:'02/12/2026 12:00:00'};
  assert.equal(waitHours(i,+NOW),24);
  for(const timestamp of ['04/12/2026 12:00:00','31/02/2026 12:00:00']) {i.detail!.lastMovement.timestamp=timestamp;assert.equal(waitHours(i,+NOW),null);}
  i.detail!.lastMovement=null; assert.equal(waitHours(i,+NOW),null);
});
test('analista da listagem prevalece inclusive com atribuição antiga e espaços',async()=>{
 const i=await item(5); assert.equal(analyst(i),UNASSIGNED); assert.equal(i.detail?.lastAssignment?.name,'Analista Antigo Demo');
 i.analyst='   ';assert.equal(analyst(i),UNASSIGNED);assert.equal(divergent(i),false);
 i.analyst='Analista atual';assert.equal(divergent(i),true);
});
test('KPIs excluem indisponíveis e não presumem limite; filtros e ordenação',async()=>{
 const a=await item(1),b=await item(5),c=await item(3);
 a.detail!.lastMovement={type:'Conferido em',timestamp:'02/12/2026 12:00:00'};
 b.detail!.lastMovement={type:'Recebido em',timestamp:'01/12/2026 12:00:00'};
 c.detail!.lastMovement=null;
 const values=metrics([a,b,c],+NOW,'America/Fortaleza',null);
 assert.deepEqual(values,{total:3,unassigned:1,coverage:2,max:48,median:36,above:null});
 assert.equal(metrics([a,b,c],+NOW,'America/Fortaleza',24).above,1);
 const f={search:'',analyst:'',band:'',assignment:''};
 assert.deepEqual(filterQueue([c,a,b],f,+NOW,'America/Fortaleza').map(i=>i.protocol),[b.protocol,a.protocol,c.protocol]);
 assert.equal(filterQueue([a,b,c],{...f,assignment:'unassigned'},+NOW,'America/Fortaleza').length,1);
 assert.equal(filterQueue([a,b,c],{...f,search:'fictícia 001'},+NOW,'America/Fortaleza')[0].protocol,a.protocol);
 assert.equal(filterQueue([a,b,c],{...f,analyst:analyst(a)},+NOW,'America/Fortaleza').length,1);
 assert.equal(filterQueue([a,b,c],{...f,band:'Indisponível'},+NOW,'America/Fortaleza').length,1);
 assert.equal(metrics([], +NOW,'America/Fortaleza',null).median,null);
 assert.equal(a.status,QUEUE_STATUS);
});
test('capitalização e espaços no nome não criam divergência de analista',async()=>{
 const i=await item(1);i.analyst='ANA   DEMO';i.detail!.lastAssignment={name:'Ana Demo'};assert.equal(divergent(i),false);
 i.detail!.lastAssignment.name='Outra Pessoa Demo';assert.equal(divergent(i),true);
});

test('faixas de espera separam 12h e mantêm limites sem sobreposição',()=>{
 assert.deepEqual(BANDS,['Até 12h','12 a 24h','24 a 48h','48 a 72h','72h ou mais','Indisponível']);
 const cases:[number|null,string][]=[[0,'Até 12h'],[11.999,'Até 12h'],[12,'12 a 24h'],[23.999,'12 a 24h'],[24,'24 a 48h'],[47.999,'24 a 48h'],[48,'48 a 72h'],[71.999,'48 a 72h'],[72,'72h ou mais'],[100,'72h ou mais'],[null,'Indisponível']];
 for(const [hours,band] of cases)assert.equal(waitBand(hours),band);
});
