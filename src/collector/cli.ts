import { collect, retryDetail } from './collector.js';
import { demoSource, SCENARIOS, type Scenario } from './demo.js';
import { retryAndReconcile, reconcileListing } from './assisted.js';
import { realSource } from './browser.js';
import { connectionConfig, type Profile } from './config.js';
import { Store } from '../server/store.js';
const [first, second, third] = process.argv.slice(2);
const explicitMode = ['demo', 'real', 'recover'].includes(first);
const mode = explicitMode ? first : 'real';
const arg = explicitMode ? second : first;
const protocol = explicitMode ? third : second;
if (mode === 'real' && arg !== undefined && !['--retry', '--verify'].includes(arg) || arg === '--retry' && !protocol) {
  console.error('Uso: npm run collect -- [--retry PROTOCOLO | --verify] | demo [cenário] | recover'); process.exitCode=1;
} else {
  let config = connectionConfig(mode === 'recover' ? 'real' : mode as Profile);
  const store = new Store(config.databasePath);
  config=connectionConfig(config.profile,process.env,store.panelSettings);
  try {
    if (mode === 'recover') {
      const run = store.snapshot().latestAttempt;
      if (run?.status === 'running') store.incomplete(run.id,run.pages,'Execução interrompida pelo operador',new Date().toISOString());
      store.finish();
      console.log('Execução interrompida encerrada. Use somente quando não houver coletor ativo.');
    } else if (mode === 'demo') {
      const scenario = (arg || 'normal') as Scenario;
      if (!SCENARIOS.includes(scenario)) throw new Error(`Cenários: ${SCENARIOS.join(', ')}`);
      await collect(store,demoSource(scenario));
    } else {
      store.bindEnvironment(config.profile,config.origin);
      const { source, context, list, close } = await realSource(config);
      try {
        if (arg === '--retry' && protocol) {if (!await retryDetail(store,source,protocol)) process.exitCode=1;}
        else {
          await collect(store,source);
          if (arg === '--verify' && store.snapshot().latestAttempt?.status === 'complete' && !store.snapshot().run?.detailWarning) {
            const details = await retryAndReconcile(context,config,process.env.SIGFACIL_SELECTORS);
            const listing = await reconcileListing(list,config);
            console.log(JSON.stringify({details,listing},null,2));
            if (details.read + details.linked !== details.total || !listing.matches) process.exitCode=1;
          }
        }
      }
      finally { await close(); }
    }
    const snapshot = store.snapshot();
    console.log(JSON.stringify({ ultimaLista:snapshot.run, ultimaTentativa:snapshot.latestAttempt, processos:snapshot.items.length },null,2));
    if (snapshot.latestAttempt?.status === 'incomplete' || snapshot.run?.detailWarning) process.exitCode=1;
  } catch (error) { console.error(error instanceof Error && error.message.startsWith('Coleta real aguarda') ? error.message : 'Operação não concluída. Verifique a configuração e se há outra coleta ativa.'); process.exitCode=1; }
  finally { store.close(); }
}
