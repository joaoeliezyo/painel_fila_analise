import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitBand, BANDS, analyst, UNASSIGNED, parseTimestamp, waitHours, metrics, filterQueue, splitQueue, isWeekendProcess, divergent, QUEUE_STATUS, type QueueItem } from '../../src/shared/domain.js';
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
test('entradas no intervalo de fim de semana começam a contar na segunda às 8h',async()=>{
 const i=await item();
 const monday=Date.parse('2026-12-07T13:00:00Z'); // Segunda, 10h em Fortaleza.
 const cases:[string,number][]=[
  ['04/12/2026 13:29:59',68.5+1/3600],
  ['04/12/2026 13:30:00',68.5],
  ['04/12/2026 13:30:01',2],
  ['05/12/2026 12:00:00',2],
  ['06/12/2026 23:59:59',2],
  ['07/12/2026 07:59:59',2],
  ['07/12/2026 08:00:00',2],
  ['07/12/2026 08:00:01',2-1/3600],
  ['03/12/2026 12:00:00',94],
 ];
 for(const [timestamp,expected] of cases){
  i.detail!.lastMovement={type:'Recebido em',timestamp};
  assert.ok(Math.abs(waitHours(i,monday)!-expected)<1e-9,timestamp);
 }
 // Fins de semana posteriores não interrompem a contagem iniciada.
 i.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 14:00:00'};
 assert.equal(waitHours(i,Date.parse('2026-12-14T13:00:00Z')),170);
});
test('espera permanece zero até segunda às 8h sem tornar entradas futuras válidas',async()=>{
 const i=await item();
 i.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 14:00:00'};
 for(const now of ['2026-12-04T17:00:00Z','2026-12-05T15:00:00Z','2026-12-07T10:59:59Z','2026-12-07T11:00:00Z']) assert.equal(waitHours(i,Date.parse(now)),0);
 assert.equal(waitHours(i,Date.parse('2026-12-04T16:59:59Z')),null);
});
test('ajuste respeita fuso configurado, instante persistido e virada de ano',async()=>{
 const i=await item();
 i.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 14:00:00'};
 assert.equal(waitHours(i,Date.parse('2026-12-07T10:00:00Z'),'UTC'),2);
 i.detail!.lastMovement={type:'Recebido em',timestamp:'texto original',instant:'2026-12-04T15:00:00Z',timezone:'America/Fortaleza'};
 assert.equal(waitHours(i,Date.parse('2026-12-07T13:00:00Z'),'UTC'),70);
 i.detail!.lastMovement.instant='2026-12-04T18:00:00Z';
 assert.equal(waitHours(i,Date.parse('2026-12-07T13:00:00Z'),'UTC'),2);
 i.detail!.lastMovement={type:'Recebido em',timestamp:'01/01/2027 09:00:00',instant:'2027-01-01T00:00:00Z',timezone:'Asia/Tokyo'};
 assert.equal(waitHours(i,Date.parse('2027-01-04T01:00:00Z')),73);
 i.detail!.lastMovement={type:'Recebido em',timestamp:'31/12/2027 14:00:00'};
 assert.equal(waitHours(i,Date.parse('2028-01-03T13:00:00Z')),2);
});
test('KPIs, faixas e ordenação usam o início ajustado da espera',async()=>{
 const a=await item(1),b=await item(2);
 a.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 14:00:00'};
 b.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 13:00:00'};
 const now=Date.parse('2026-12-07T13:00:00Z');
 const stats=metrics([a,b],now,'America/Fortaleza',24);
 assert.equal(stats.coverage,2);assert.equal(stats.max,69);assert.equal(stats.median,35.5);assert.equal(stats.above,1);
 const f={search:'',analyst:'',band:'',assignment:''};
 assert.deepEqual(filterQueue([a,b],f,now,'America/Fortaleza').map(i=>i.protocol),[b.protocol,a.protocol]);
 assert.deepEqual(filterQueue([a,b],{...f,band:'Até 12h'},now,'America/Fortaleza').map(i=>i.protocol),[a.protocol]);
});
test('categoria de final de semana fica fora da fila principal até segunda às 8h',async()=>{
 const a=await item(1),b=await item(2),c=await item(3);
 const now=Date.parse('2026-12-05T15:00:00Z');
 a.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 13:30:01'};
 b.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 13:30:00'};
 c.detail!.lastMovement=null;
 const {mainItems,weekendItems}=splitQueue([a,b,c],now,'America/Fortaleza');
 assert.deepEqual(weekendItems,[a]);assert.deepEqual(mainItems,[b,c]);
 const stats=metrics(mainItems,now,'America/Fortaleza',12);
 assert.equal(stats.total,2);assert.equal(stats.coverage,1);assert.equal(stats.max,22.5);assert.equal(stats.median,22.5);assert.equal(stats.above,1);
 assert.equal(isWeekendProcess(a,Date.parse('2026-12-07T10:59:59Z')),true);
 assert.equal(isWeekendProcess(a,Date.parse('2026-12-07T11:00:00Z')),false);
 assert.equal(isWeekendProcess(a,Date.parse('2026-12-04T16:00:00Z')),false);
 a.detail!.lastMovement={type:'Recebido em',timestamp:'inválida',instant:null};
 assert.equal(isWeekendProcess(a,now),false);
 a.detail!.lastMovement={type:'Recebido em',timestamp:'04/12/2026 14:00:00',timezone:'UTC'};
 assert.equal(isWeekendProcess(a,Date.parse('2026-12-07T09:00:00Z'),'America/Fortaleza'),false);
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

test('reutilização do calendário mantém fusos distintos, mudanças na movimentação e avanço da espera',async()=>{
 const i=await item();i.detail!.lastMovement={type:'Conferido em',timestamp:'04/12/2026 13:00:00',instant:'2026-12-04T16:00:00Z'};
 const monday=Date.parse('2026-12-07T12:00:00Z');
 for(let repeat=0;repeat<3;repeat++){
  assert.equal(waitHours(i,monday,'America/Fortaleza'),68);
  assert.equal(waitHours(i,monday,'UTC'),4);
 }
 assert.equal(waitHours(i,monday+3600000,'America/Fortaleza'),69);
 i.detail!.lastMovement.instant='2026-12-04T18:00:00Z';
 assert.equal(waitHours(i,monday,'America/Fortaleza'),1);
 i.detail!.lastMovement.instant='2026-12-07T13:00:00Z';
 assert.equal(waitHours(i,monday,'America/Fortaleza'),null);
 assert.equal(waitHours(i,monday+7200000,'America/Fortaleza'),1);
});
