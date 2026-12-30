import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../../src/server/store.js';
import {SettingsRepository} from '../../src/server/settings.js';
import {CredentialVault} from '../../src/server/credential-vault.js';
import {readPanelConfig} from '../../src/config/panel.js';
const credentials={username:'usuario-sintetico',password:'senha-sintetica-com-espacos '};
function fixture(check:(directory:string)=>void){const directory=mkdtempSync(join(tmpdir(),'painel-settings-'));try{check(directory);}finally{rmSync(directory,{recursive:true,force:true});}}
function unavailable():never{throw new Error('Sem credenciais legadas');}

test('credenciais protegidas preservam o conteúdo e exigem a chave original restrita',()=>fixture(directory=>{
 const key=join(directory,'keys','painel.key'),vault=new CredentialVault(key);
 const encrypted=vault.encrypt(credentials);
 assert.deepEqual(vault.decrypt(encrypted),credentials);
 assert.equal(readFileSync(key).length,32);assert.equal(statSync(key).mode&0o777,0o600);
 assert.ok(!encrypted.includes(credentials.password));assert.ok(!encrypted.includes(credentials.username));
 assert.notEqual(vault.encrypt(credentials),encrypted);
 const envelope=JSON.parse(encrypted);envelope.tag=Buffer.alloc(16).toString('base64');
 assert.throws(()=>vault.decrypt(JSON.stringify(envelope)),error=>error instanceof Error&&!error.message.includes(credentials.password));
 const other=new CredentialVault(join(directory,'other.key'));other.encrypt(credentials);assert.throws(()=>other.decrypt(encrypted));
 assert.throws(()=>new CredentialVault(join(directory,'missing.key')).decrypt(encrypted));
}));

test('formulário persiste configuração e credenciais sem devolver a senha; reinício mantém os dados',()=>fixture(directory=>{
 const path=join(directory,'data.sqlite'),key=join(directory,'keys','painel.key');
 let store=new Store(path);let repo=new SettingsRepository(store,key,unavailable);
 const config=readPanelConfig();
 assert.equal(repo.view().credentials.hasPassword,false);
 repo.save({...config,autoUpdateMinutes:30,calendar:{...config.calendar,holidays:['2027-01-01']},credentials});
 assert.equal(store.snapshot().calendar!.holidays[0],'2027-01-01');
 assert.deepEqual(repo.credentials(),credentials);
 assert.deepEqual(repo.view().credentials,{username:credentials.username,hasPassword:true});
 assert.ok(!JSON.stringify(repo.view()).includes(credentials.password));
 const row=store.db.prepare('SELECT * FROM runtime_settings').get()!;
 assert.ok(!JSON.stringify(row).includes(credentials.password));assert.ok(!JSON.stringify(row).includes(credentials.username));
 store.close();store=new Store(path);repo=new SettingsRepository(store,key,unavailable);
 assert.equal(store.panelSettings.autoUpdateMinutes,30);assert.deepEqual(repo.credentials(),credentials);
 repo.save({...store.panelSettings,autoUpdateMinutes:'',credentials:{username:credentials.username,password:''}});
 assert.equal(store.panelSettings.autoUpdateMinutes,null);assert.deepEqual(repo.credentials(),credentials);
 store.close();
}));

test('valida calendário, fuso fixo e horários; alterações durante coleta são recusadas',()=>fixture(directory=>{
 const store=new Store(':memory:'),repo=new SettingsRepository(store,join(directory,'painel.key'),unavailable);
 const config=readPanelConfig();
 try{
  for(const change of [{timezone:'UTC'},{calendar:{...config.calendar,excludedWeekdays:[0,1,2,3,4,5,6]}},{calendar:{...config.calendar,start:'19:00'}},{calendar:{...config.calendar,holidays:['2027-02-31']}},{credentials:{username:'teste',password:''}}])assert.throws(()=>repo.save({...config,...change}));
  store.acquire();assert.throws(()=>repo.save(config),/Aguarde/);store.finish();
  repo.save(config);assert.equal(store.panelSettings.timezone,'America/Fortaleza');
 }finally{store.close();}
}));

test('credenciais legadas são migradas ao salvar e fontes diferentes não misturam históricos',()=>fixture(directory=>{
 const store=new Store(':memory:'),key=join(directory,'painel.key'),repo=new SettingsRepository(store,key,()=>credentials);
 const config=readPanelConfig();
 try{
  store.bindEnvironment('real',new URL(config.listingUrl).origin);
  assert.equal(repo.migrateLegacyCredentials(),true);assert.equal(repo.migrateLegacyCredentials(),false);assert.deepEqual(new SettingsRepository(store,key,unavailable).credentials(),credentials);
  const id=store.start('real',new Date().toISOString());store.publish(id,[],0,new Date().toISOString());store.finish();
  assert.throws(()=>repo.save({...config,listingUrl:'https://outro.example.test/sigfacil/'},'https://outro.example.test'),/banco separado/);
  assert.equal(store.panelSettings.listingUrl,config.listingUrl);
 }finally{store.close();}
}));
