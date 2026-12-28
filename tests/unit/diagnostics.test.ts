import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../../src/server/store.js';
import {collect} from '../../src/collector/collector.js';
import {demoSource} from '../../src/collector/demo.js';
import {classifyReadError,ReadFailure} from '../../src/collector/errors.js';

test('classificação conserva etapa e categoria sem guardar URLs, campos ou mensagens brutas',()=>{
 const cases:[Error,string,boolean][]=[
  [Object.assign(new Error('locator.waitFor: Timeout 30000ms exceeded. https://example/?token=segredo'),{name:'TimeoutError'}),'timeout',false],
  [new Error('net::ERR_CONNECTION_RESET https://example/?cookie=segredo'),'network',false],
  [new Error('Sessão expirada'),'session',true],
  [new Error('page.goto: Target page, context or browser has been closed token=segredo'),'access',true],
  [new Error('Formato observado não corresponde ao mapa'),'format',false],
  [new Error('Seção sem confirmação de vazio'),'incomplete',false],
  [new Error('Senha=segredo; conteúdo de página privada'),'read',false],
 ];
 for(const [error,kind,fatal]of cases){
  const failure=classifyReadError(error,'requirements');assert.equal(failure.kind,kind);assert.equal(failure.stage,'requirements');assert.equal(failure.fatal,fatal);
  assert.ok(!failure.message.includes('segredo'));assert.ok(!failure.message.includes('https://'));
 }
});

test('banco antigo recebe migração de observação e conserva diagnósticos após reabrir tentativa incompleta',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'sigfacil-periodic-'));const path=join(folder,'test.sqlite');let store:Store|undefined;
 try{
  store=new Store(path);await collect(store,demoSource('normal',new Date('2026-12-03T15:00:00Z')));
  const original=store.snapshot().items[0];store.db.exec('ALTER TABLE items DROP COLUMN notObservedCount');store.db.exec('ALTER TABLE items DROP COLUMN lastObservedAt');store.close();
  store=new Store(path);assert.equal(store.snapshot().items[0].notObservedCount,0);assert.deepEqual(store.snapshot().items[0].detail,original.detail);
  const source=demoSource();source.page=async()=>{throw new ReadFailure('listing','network');};
  await collect(store,source);const attempt=store.snapshot().latestAttempt!.id;store.close();store=new Store(path);
  assert.equal(store.snapshot().latestAttempt!.id,attempt);assert.equal(store.snapshot().latestAttempt!.status,'incomplete');
  assert.deepEqual(store.snapshot().items[0].detail,original.detail);assert.equal(store.snapshot().diagnostics![0].stage,'listing');assert.equal(store.snapshot().diagnostics![0].kind,'network');
 }finally{store?.close();rmSync(folder,{recursive:true,force:true});}
});

test('diagnósticos pertencem somente à última tentativa, inclusive após falha e recuperação',async()=>{
 const store=new Store(':memory:');const now=new Date('2026-12-03T15:00:00Z');
 try{
  const source=demoSource('detail-error',now);await collect(store,source,now);
  const previous=store.snapshot().run!.id;assert.ok(store.snapshot().diagnostics!.length);
  const failing=demoSource('normal',now);failing.page=async()=>{throw new ReadFailure('listing','network');};
  await collect(store,failing,now);
  const snapshot=store.snapshot();assert.equal(snapshot.run!.id,previous);
  assert.ok(snapshot.diagnostics!.length);assert.ok(snapshot.diagnostics!.every(issue=>issue.runId===snapshot.latestAttempt!.id));
  await collect(store,demoSource('normal',now),now);assert.deepEqual(store.snapshot().diagnostics,[]);
 }finally{store.close();}
});
