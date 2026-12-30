import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../src/server/store.js';
import { collect, retryDetail, type Source } from '../../src/collector/collector.js';
import { demoSource } from '../../src/collector/demo.js';
import { ProtocolMismatchError } from '../../src/collector/errors.js';
import { splitQueue, metrics } from '../../src/shared/domain.js';
const NOW = new Date('2026-12-03T15:00:00Z');
async function fixture() {
  const base = demoSource('normal', NOW);
  // A linked row deliberately precedes its principal, also across concurrent pairs.
  const rows = (await base.page(1)).rows.slice(0, 4);
  const [child, principal, other, unresolved] = rows;
  const source: Source = { mode: 'demo', detailConcurrency: 1, reset: async () => {},
    page: async number => ({ number, total: rows.length, rows, hasNext: false }),
    detail: async row => {
      if (row.protocol === child.protocol) throw new ProtocolMismatchError(child.protocol, principal.protocol, [child.protocol]);
      if (row.protocol === unresolved.protocol) throw new ProtocolMismatchError(unresolved.protocol, 'AUSENTE', [unresolved.protocol]);
      return { ...await base.detail(row), linkedProtocols: row.protocol === principal.protocol ? [child.protocol] : [] };
    },
  };
  return { base, rows, child, principal, other, unresolved, source };
}

test('vinculados são conferidos após todos os detalhes, contam uma vez e preservam identidades e eventos brutos', async () => {
  const store = new Store(':memory:'); const f = await fixture();
  try {
    await collect(store, f.source, NOW);
    const snapshot = store.snapshot();
    const child = snapshot.items.find(item => item.protocol === f.child.protocol)!;
    const principal = snapshot.items.find(item => item.protocol === f.principal.protocol)!;
    assert.equal(snapshot.run!.total, 4);
    assert.equal(child.detailStatus, 'linked');
    assert.equal(child.analysisPrincipalProtocol, principal.protocol);
    assert.equal(child.detail, null); assert.equal(child.detailReadAt, null);
    assert.equal(store.latestDetail(child.protocol), null);
    assert.deepEqual(principal.linkedQueueProtocols, [child.protocol]);
    assert.equal(principal.detail!.protocol, principal.protocol);
    assert.equal(child.analyst, f.child.analyst);
    const queues = splitQueue(snapshot.items, +NOW, snapshot.timezone);
    assert.equal(metrics(queues.mainItems, +NOW, snapshot.timezone, null).total, 2);
    assert.equal(queues.linkedItems.length, 1); assert.equal(queues.reviewItems.length, 1);
    assert.equal(snapshot.history[0].events.length, 4);
    assert.equal(snapshot.history[0].mainTotal, 2);
    assert.deepEqual(snapshot.history[0].mainEvents!.map(event => event.protocol), [f.principal.protocol, f.other.protocol]);
    assert.match(snapshot.run!.detailWarning!, /1 processo.*avaliação/);
    assert.ok(!snapshot.run!.detailWarning!.includes('falha de leitura'));
  } finally { store.close(); }
});

test('vínculo exige correspondência explícita; nomes e endereços não autorizam agrupamento', async () => {
  const store = new Store(':memory:'); const f = await fixture();
  f.source.detail = async row => {
    if (row.protocol === f.child.protocol) throw new ProtocolMismatchError(row.protocol, f.principal.protocol, ['OUTRO']);
    return { ...await f.base.detail(row), linkedProtocols: [] };
  };
  try {
    await collect(store, f.source, NOW);
    assert.equal(store.snapshot().items[0].detailStatus, 'review');
    assert.equal(store.snapshot().items[0].analysisPrincipalProtocol, null);
  } finally { store.close(); }
});

test('a seção de vinculados do principal também confirma a correspondência', async () => {
  const store = new Store(':memory:'); const f = await fixture(); const read = f.source.detail;
  f.source.detail = async row => {
    if (row.protocol === f.child.protocol) throw new ProtocolMismatchError(row.protocol, f.principal.protocol);
    return read(row);
  };
  try {
    await collect(store, f.source, NOW);
    assert.equal(store.snapshot().items[0].detailStatus, 'linked');
    assert.equal(await retryDetail(store, f.source, f.child.protocol, NOW), true);
    assert.equal(store.snapshot().items[0].detailStatus, 'linked');
  } finally { store.close(); }
});

test('vinculado sem principal observado na primeira coleta permanece em avaliação',async()=>{
 const store=new Store(':memory:');const f=await fixture();
 f.source.page=async number=>{const rows=f.rows.filter(row=>row.protocol!==f.principal.protocol);return {number,total:rows.length,rows,hasNext:false};};
 try{await collect(store,f.source,NOW);assert.equal(store.snapshot().items[0].detailStatus,'review');assert.equal(store.snapshot().history[0].mainTotal,1);}
 finally{store.close();}
});

test('vínculos são reavaliados a cada coleta e voltam a processos independentes quando a identidade coincide', async () => {
  const store = new Store(':memory:'); const f = await fixture();
  try {
    await collect(store, f.source, NOW);
    f.source.detail = row => f.base.detail(row);
    await collect(store, f.source, new Date(+NOW + 60000));
    const snapshot = store.snapshot();
    assert.ok(snapshot.items.every(item => item.detailStatus === 'read'));
    assert.ok(snapshot.items.every(item => !item.analysisPrincipalProtocol));
    assert.equal(snapshot.history[0].mainTotal, 2); assert.equal(snapshot.history[1].mainTotal, 4);
  } finally { store.close(); }
});

test('múltiplos vinculados não recebem detalhes antigos e retry confirmado não cria cópia do principal', async () => {
  const store = new Store(':memory:'); const f = await fixture();
  const read = f.source.detail;
  try {
    f.source.detail = row => f.base.detail(row);
    await collect(store, f.source, NOW);
    f.source.detail = async row => {
      if (row.protocol === f.other.protocol) throw new ProtocolMismatchError(row.protocol, f.principal.protocol, [row.protocol]);
      return read(row);
    };
    await collect(store, f.source, new Date(+NOW + 60000));
    const snapshot = store.snapshot();
    for (const protocol of [f.child.protocol, f.other.protocol]) {
      const item = snapshot.items.find(item => item.protocol === protocol)!;
      assert.equal(item.detailStatus, 'linked'); assert.equal(item.detail, null);
      assert.equal(item.historyReadAt, null); assert.equal(item.reused, false);
    }
    assert.equal(snapshot.history.at(-1)!.mainTotal, 1);
    assert.equal(await retryDetail(store, f.source, f.other.protocol, NOW), true);
    assert.equal(store.snapshot().items.find(item => item.protocol === f.other.protocol)!.detail, null);
  } finally { store.close(); }
});

test('falha no principal mantém os divergentes em avaliação até uma leitura válida do principal', async () => {
  const store = new Store(':memory:'); const f = await fixture(); const read = f.source.detail;
  f.source.detail = async row => {
    if (row.protocol === f.principal.protocol) throw new Error('Falha sintética');
    return read(row);
  };
  try {
    await collect(store, f.source, NOW);
    assert.equal(store.snapshot().items[0].detailStatus, 'review');
    f.source.detail = read;
    assert.equal(await retryDetail(store, f.source, f.principal.protocol, NOW), true);
    assert.equal(store.snapshot().items[0].detailStatus, 'linked');
  } finally { store.close(); }
});

test('final de semana segue a movimentação do principal e só ele passa para a fila principal na segunda', async () => {
  const store = new Store(':memory:'); const f = await fixture(); const read = f.source.detail;
  const friday = new Date('2026-12-04T22:00:00Z');
  f.source.detail = async row => ({...await read(row), lastMovement:{type:'Recebido em',timestamp:'04/12/2026 19:00:00'}});
  try {
    await collect(store, f.source, friday);
    const snapshot = store.snapshot();
    const weekend = splitQueue(snapshot.items, +friday, snapshot.timezone);
    assert.equal(weekend.mainItems.length, 0); assert.equal(weekend.weekendItems.length, 2);
    assert.equal(weekend.linkedItems.length, 1); assert.equal(weekend.reviewItems.length, 1);
    const monday = splitQueue(snapshot.items, Date.parse('2026-12-07T11:00:00Z'), snapshot.timezone);
    assert.equal(monday.mainItems.length, 2); assert.equal(monday.linkedItems.length, 1);
    assert.equal(snapshot.history[0].mainTotal, 0);
  } finally { store.close(); }
});

test('saída de um vinculado preserva o evento bruto sem registrar saída de outra unidade de análise', async () => {
  const store = new Store(':memory:'); const f = await fixture();
  try {
    await collect(store, f.source, NOW);
    f.source.page = async number => {
      const rows = f.rows.filter(row => row.protocol !== f.child.protocol);
      return {number,total:rows.length,rows,hasNext:false};
    };
    await collect(store, f.source, new Date(+NOW + 60000));
    const last = store.snapshot().history.at(-1)!;
    assert.equal(last.events.filter(event => event.kind === 'exit').length, 1);
    assert.equal(last.mainEvents!.filter(event => event.kind === 'exit').length, 0);
    assert.equal(last.mainTotal, 2);
  } finally { store.close(); }
});

test('retomada de pendentes resolve um vinculado anterior ao principal sem aviso falso de falha', async () => {
  const { CollectionController } = await import('../../src/server/collection.js');
  const { connectionConfig } = await import('../../src/collector/config.js');
  const store = new Store(':memory:'); const f = await fixture();
  const rows = f.rows.slice(0, 3);
  const id = store.start('real', NOW.toISOString()); store.publish(id, rows, 1, NOW.toISOString()); store.finish();
  const controller = new CollectionController(store, connectionConfig('real', {}), async () => ({source:{...f.source,mode:'real'},close:async()=>{}}));
  try {
    controller.start(undefined, true);
    const { setTimeout: delay } = await import('node:timers/promises');
    for (let attempt = 0; attempt < 100 && controller.active; attempt++) await delay(5);
    assert.equal(controller.active, false);
    assert.equal(controller.state.phase, 'complete');
    assert.equal(controller.state.progress!.failed, 0);
    assert.equal(controller.state.message, 'Dados atualizados com sucesso.');
    assert.equal(store.snapshot().run!.detailWarning, null);
    assert.equal(store.snapshot().items[0].detailStatus, 'linked');
  } finally { await controller.close(); store.close(); }
});
