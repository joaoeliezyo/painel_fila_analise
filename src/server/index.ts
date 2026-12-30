import {SettingsRepository,SettingsError} from './settings.js';
import {scheduleCollection} from './scheduler.js';
import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { connectionConfig } from '../collector/config.js';
import { Store } from './store.js';
import { CollectionController } from './collection.js';
import { collect, retryDetail } from '../collector/collector.js';
import { demoSource, SCENARIOS, type Scenario } from '../collector/demo.js';
import { serverConfig } from './config.js';
const httpConfig = serverConfig();
const defaults = connectionConfig();
const store = new Store(defaults.databasePath);
const repository = new SettingsRepository(store);
let settings = store.panelSettings;
let config = connectionConfig(defaults.profile,process.env,settings);
store.bindEnvironment(config.profile,config.profile === 'demo' ? undefined : config.origin);
const app = express();
app.disable('x-powered-by');
app.use('/api', (_req,res,next) => { res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); next(); });
app.use(express.json({ limit: '32kb' }));
let busy = false;
store.recoverInterrupted();
repository.migrateLegacyCredentials();
const controller=()=>new CollectionController(store,config,undefined,()=>repository.credentials());
let updates = controller();
const schedule=()=>scheduleCollection(config.profile === 'real' ? settings.autoUpdateMinutes : null,
  ()=>{updates.start();},()=>updates.active);
let stopSchedule=schedule();
// Mutations require JSON and an explicitly allowed origin (no cross-site forms).
app.use('/api', (req,res,next) => {
  if (req.method !== 'GET') {
    const origin = req.get('origin');
    if ((origin && !httpConfig.allowedOrigins.has(origin)) || !req.is('application/json') || req.get('sec-fetch-site') === 'cross-site') { res.status(403).json({ error: 'Origem não autorizada' }); return; }
  }
  next();
});
app.get('/api/config', (_req,res) => {
  try{res.json(repository.view());}catch{res.status(500).json({error:'Não foi possível carregar as configurações protegidas. Verifique a chave do servidor.'});}
});
app.put('/api/config', (req,res) => {
  if(updates.active||busy){res.status(409).json({error:'Aguarde o término da atualização antes de salvar as configurações.'});return;}
  try{
    const origin=config.profile==='real'&&typeof req.body?.listingUrl==='string'?new URL(req.body.listingUrl).origin:undefined;
    settings=repository.save(req.body,origin);
    config=connectionConfig(defaults.profile,process.env,settings);
    stopSchedule();updates=controller();stopSchedule=schedule();
    res.json(repository.view());
  }catch(error){
    const status=error instanceof SettingsError?error.status:error instanceof TypeError?400:500;
    res.status(status).json({error:error instanceof SettingsError?error.message:status===400?'Informe URLs válidas.':'Não foi possível salvar as configurações. Verifique as permissões e a chave do servidor.'});
  }
});
app.get('/api/health', (_req,res) => { store.db.prepare('SELECT 1').get(); res.json({status:'ok'}); });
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
  app.get('/dados-config', (_req,res) => {res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});res.sendFile(resolve('dist/index.html'));});
  app.get('/', (_req,res) => res.sendFile(resolve('dist/index.html')));
}
app.use((err: {status?:number},_req: express.Request,res: express.Response,_next: express.NextFunction) => res.status(err.status===413?413:err.status===400?400:500).json({ error:err.status===413?'Configuração muito grande.':err.status===400?'Informe um JSON válido.':'Não foi possível concluir a operação' }));
const server = app.listen(httpConfig.port,httpConfig.host, () => console.log(`Painel/API: http://${httpConfig.host}:${httpConfig.port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => {
  stopSchedule();
  await updates.close();
  server.close(() => { store.close(); process.exit(0); });
});
