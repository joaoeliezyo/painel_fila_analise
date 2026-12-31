import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionConfig } from '../../src/collector/config.js';
import { readPanelConfig } from '../../src/config/panel.js';
import { safeUrl } from '../../src/collector/collector.js';
import { Store } from '../../src/server/store.js';

test('coleta usa um único destino e separa somente os dados fictícios',()=>{
 const defaults=readPanelConfig({});
 assert.equal(defaults.autoUpdateMinutes,null);
 assert.deepEqual(defaults.calendar.holidays,[]);
 const c=connectionConfig('real',{});
 assert.equal(c.loginUrl,'https://autenticacao.piauidigital.pi.gov.br/');
 assert.equal(c.databasePath,'data/real.sqlite');
 assert.notEqual(c.databasePath,connectionConfig('demo',{}).databasePath);
 assert.equal(c.listingUrl,connectionConfig('demo',{}).listingUrl);
});
test('URLs são configuráveis; detalhes permanecem na origem da listagem',()=>{
 const c=connectionConfig('real',{SIGFACIL_LOGIN_URL:'https://login.example.test/?sel=1',SIGFACIL_LIST_URL:'https://sigfacil.example.test/sigfacil/lista/'});
 assert.equal(c.origin,'https://sigfacil.example.test');
 assert.equal(c.loginUrl,'https://login.example.test/?sel=1');
 assert.equal(safeUrl('../processo/000123',c.listingUrl),'https://sigfacil.example.test/sigfacil/processo/000123');
 assert.throws(()=>safeUrl('https://outro.example.test/sigfacil/processo/1',c.listingUrl));
});
test('recusa credenciais embutidas, HTTP, caminhos estranhos e uso do banco demo',()=>{
 for(const url of ['http://example.test/sigfacil/','https://user:secret@example.test/sigfacil/','https://example.test/outro/'])assert.throws(()=>connectionConfig('real',{SIGFACIL_LIST_URL:url}));
 assert.throws(()=>connectionConfig('real',{DATABASE_PATH:'data/demo.sqlite'}));
});
test('banco impede misturar demonstração e dados coletados ou origens distintas',()=>{
 const s=new Store(':memory:');
 try{s.bindEnvironment('real','https://sigfacil.example.test');assert.throws(()=>s.bindEnvironment('demo'));assert.throws(()=>s.bindEnvironment('real','https://outro.example.test'));assert.throws(()=>s.start('demo',new Date().toISOString()));s.bindEnvironment('real','https://sigfacil.example.test');}finally{s.close();}
});
test('arquivo único fornece URLs sem perfis e permite substituições pelo ambiente',()=>{
 withUrlsFile({loginUrl:'https://login.example.test/?sel=1',listingUrl:'https://sigfacil.example.test/sigfacil/lista/'},path=>{
  const env={SIGFACIL_URLS_FILE:path};const c=connectionConfig('real',env);
  assert.equal(c.loginUrl,'https://login.example.test/?sel=1');assert.equal(c.origin,'https://sigfacil.example.test');
  assert.equal(connectionConfig('real',{...env,SIGFACIL_LIST_URL:'https://override.example.test/sigfacil/'}).origin,'https://override.example.test');
 });
});
test('arquivo central recusa campos inesperados, formato antigo e URLs inseguras',()=>{
 for(const document of [null,[],{}, {real:{loginUrl:'https://login.example.test/',listingUrl:'https://example.test/sigfacil/'}},
  {loginUrl:'',listingUrl:'https://example.test/sigfacil/'},
  {loginUrl:'https://login.example.test/',listingUrl:'https://example.test/sigfacil/',password:'nao-salvar'},
  {loginUrl:'http://login.example.test/',listingUrl:'https://example.test/sigfacil/'},
  {loginUrl:'https://user:secret@example.test/',listingUrl:'https://example.test/sigfacil/'},
  {loginUrl:'https://login.example.test/',listingUrl:'https://example.test/outro/'}
 ])withUrlsFile(document,path=>assert.throws(()=>connectionConfig('real',{SIGFACIL_URLS_FILE:path})));
 withUrlsFile({},path=>{
  writeFileSync(path,'{invalido');
  assert.throws(()=>connectionConfig('real',{SIGFACIL_URLS_FILE:path}),/JSON válido/);
  assert.throws(()=>connectionConfig('real',{SIGFACIL_URLS_FILE:`${path}.ausente`}),/Não foi possível ler/);
 });
});
function withUrlsFile(document: unknown, check: (path: string) => void) {
 const directory=mkdtempSync(join(tmpdir(),'sigfacil-urls-'));const path=join(directory,'urls.json');
 try {writeFileSync(path,JSON.stringify(document));check(path);}
 finally {rmSync(directory,{recursive:true,force:true});}
}

test('arquivo do painel valida calendário, intervalo e impede campos sensíveis',async()=>{
 const {readPanelConfig}=await import('../../src/config/panel.js');
 const base={loginUrl:'https://login.example.test/',listingUrl:'https://example.test/sigfacil/',timezone:'America/Fortaleza',autoUpdateMinutes:'',calendar:{start:'08:00',end:'18:00',excludedWeekdays:[0,6],holidays:['(24-26)/12/26']}};
 withUrlsFile(base,path=>{
  const config=readPanelConfig({PANEL_CONFIG_FILE:path});assert.equal(config.autoUpdateMinutes,null);assert.equal(config.calendar.holidays.length,3);
 });
 for(const interval of [null,1,30,'30'])withUrlsFile({...base,autoUpdateMinutes:interval},path=>assert.equal(readPanelConfig({PANEL_CONFIG_FILE:path}).autoUpdateMinutes,interval==='30'?30:interval));
 for(const invalid of [0,-1,'-30','x',1.5,40000])withUrlsFile({...base,autoUpdateMinutes:invalid},path=>assert.throws(()=>readPanelConfig({PANEL_CONFIG_FILE:path})));
 for(const calendar of [{...base.calendar,start:'18:00'}, {...base.calendar,end:'25:00'}, {...base.calendar,excludedWeekdays:[0,1,2,3,4,5,6]}, {...base.calendar,excludedWeekdays:[7]}, {...base.calendar,holidays:['31/02/27']}])withUrlsFile({...base,calendar},path=>assert.throws(()=>readPanelConfig({PANEL_CONFIG_FILE:path})));
 for(const change of [{password:'secret'},{timezone:'Inexistente'},{calendar:null}])withUrlsFile({...base,...change},path=>assert.throws(()=>readPanelConfig({PANEL_CONFIG_FILE:path})));
});
