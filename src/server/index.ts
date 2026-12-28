import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { connectionConfig } from '../collector/config.js';
import { Store } from './store.js';
import { CollectionController } from './collection.js';
import { collect, retryDetail } from '../collector/collector.js';
import { demoSource, SCENARIOS, type Scenario } from '../collector/demo.js';
const config = connectionConfig();
const store = new Store(config.databasePath);
store.bindEnvironment(config.profile,config.profile === 'demo' ? undefined : config.origin);
const app = express();
app.disable('x-powered-by');
app.use('/api', (_req,res,next) => { res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); next(); });
app.use(express.json({ limit: '2kb' }));
let busy = false;
store.recoverInterrupted();
const updates = new CollectionController(store, config);
// Bind only to loopback. Mutations require same-origin JSON requests (no cross-site forms).
app.use('/api', (req,res,next) => {
  if (req.method !== 'GET') {
    const origin = req.get('origin');
    const allowed = [`http://127.0.0.1:${process.env.PORT || 3001}`, 'http://127.0.0.1:5173', `http://localhost:${process.env.PORT || 3001}`, 'http://localhost:5173'];
    if ((origin && !allowed.includes(origin)) || !req.is('application/json') || req.get('sec-fetch-site') === 'cross-site') { res.status(403).json({ error: 'Origem não autorizada' }); return; }
  }
  next();
});
app.get('/api/queue', (_req,res) => res.json({ ...store.snapshot(), sourceMode: config.profile, update: updates.state }));
app.post('/api/collection', (_req,res) => {
  if (config.profile === 'demo') { res.status(409).json({ error: 'O modo de demonstração usa apenas simulações.' }); return; }
  try { updates.start(); res.status(202).json(updates.state); }
  catch { res.status(409).json({ error: 'Já existe uma atualização em andamento.' }); }
});
app.post('/api/collection/details', (_req,res) => {
  if (config.profile !== 'real' || !store.snapshot().items.some(item => ['pending','partial','failed'].includes(item.detailStatus))) { res.status(409).json({ error: 'Não há detalhes pendentes para ler.' }); return; }
  try { updates.start(undefined, true); res.status(202).json(updates.state); }
  catch { res.status(409).json({ error: 'Já existe uma atualização em andamento.' }); }
});
app.post('/api/collection/cancel', (_req,res) => { updates.cancel(); res.status(202).json({ status: 'cancelling' }); });
app.post('/api/demo', (req,res) => {
  const scenario = req.body.scenario as Scenario;
  if (!SCENARIOS.includes(scenario)) { res.status(400).json({error:'Cenário inválido'}); return; }
  if (busy || store.snapshot().collecting || store.snapshot().latestAttempt?.status === 'running') { res.status(409).json({error:'Já existe uma coleta em andamento'}); return; }
  if (config.profile !== 'demo' || store.snapshot().run && store.snapshot().run?.mode !== 'demo') { res.status(409).json({error:'Demonstração requer banco separado'}); return; }
  busy = true;
  res.status(202).json({ status:'running' });
  setTimeout(() => { collect(store,demoSource(scenario)).catch(() => {}).finally(() => { busy = false; }); }, 300);
});
app.post('/api/retry/:protocol', async (req,res) => {
  if (busy || store.snapshot().collecting || store.snapshot().latestAttempt?.status === 'running') { res.status(409).json({error:'Coleta em andamento'}); return; }
  if (config.profile === 'real') {
    if (!store.snapshot().items.some(item => item.protocol === String(req.params.protocol))) { res.status(404).json({ error: 'Protocolo não encontrado' }); return; }
    try { updates.start(String(req.params.protocol)); res.status(202).json(updates.state); }
    catch { res.status(409).json({ error: 'Já existe uma atualização em andamento.' }); }
    return;
  }
  busy = true;
  try { await retryDetail(store,demoSource(),String(req.params.protocol)); res.json({status:'done'}); }
  catch { res.status(404).json({error:'Protocolo não encontrado'}); }
  finally { busy = false; }
});
if (existsSync('dist/index.html')) {
  app.use(express.static(resolve('dist')));
  app.get('/', (_req,res) => res.sendFile(resolve('dist/index.html')));
}
app.use((_err: unknown,_req: express.Request,res: express.Response,_next: express.NextFunction) => res.status(500).json({ error:'Não foi possível concluir a operação' }));
const server = app.listen(Number(process.env.PORT || 3001),'127.0.0.1', () => console.log(`Painel/API local: http://127.0.0.1:${process.env.PORT || 3001}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => {
  await updates.close();
  server.close(() => { store.close(); process.exit(0); });
});
