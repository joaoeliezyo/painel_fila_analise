import {dirname,join} from 'node:path';
import {validatePanelConfig,type PanelConfig} from '../config/panel.js';
import {readCredentials,type Credentials} from '../collector/credentials.js';
import type {ConfigView} from '../shared/panel.js';
import type {Store} from './store.js';
import {CredentialVault} from './credential-vault.js';

export class SettingsError extends Error {constructor(message:string,public status=400){super(message);}}
export class SettingsRepository {
  private vault:CredentialVault;
  constructor(private store:Store,keyPath=process.env.PANEL_KEY_FILE||join(dirname(process.env.DATABASE_PATH||'data/real.sqlite'),'keys','painel.key'),private fallback:()=>Credentials=()=>readCredentials()){
    this.vault=new CredentialVault(keyPath);
  }
  credentials():Credentials {
    const row=this.store.db.prepare('SELECT credentials FROM runtime_settings WHERE id=1').get();
    return row?.credentials?this.vault.decrypt(String(row.credentials)):this.fallback();
  }
  private existingCredentials():Credentials|null {
    const row=this.store.db.prepare('SELECT credentials FROM runtime_settings WHERE id=1').get();
    if(row?.credentials)return this.vault.decrypt(String(row.credentials));
    try{return this.fallback();}catch{return null;}
  }
  migrateLegacyCredentials():boolean {
    if(this.store.db.prepare('SELECT credentials FROM runtime_settings WHERE id=1').get()?.credentials||this.store.db.prepare('SELECT 1 FROM collector_lock').get())return false;
    if(!this.existingCredentials())return false;
    this.save(this.store.panelSettings);return true;
  }
  view():ConfigView {
    const credentials=this.existingCredentials();
    return {...this.store.panelSettings,credentials:{username:credentials?.username||'',hasPassword:!!credentials}};
  }
  save(input:unknown,origin?:string):PanelConfig {
    if(!input||typeof input!=='object'||Array.isArray(input))throw new SettingsError('Informe uma configuração válida.');
    const {credentials:incoming,...document}=input as Record<string,unknown>;
    let config:PanelConfig;
    try{config=validatePanelConfig(document,true);}catch(error){throw new SettingsError(error instanceof Error?error.message:'Configuração inválida.');}
    let credentials=this.existingCredentials();
    if(incoming!==undefined){
      if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))throw new SettingsError('Informe usuário e senha válidos.');
      const fields=incoming as Record<string,unknown>;
      if(Object.keys(fields).some(key=>!['username','password'].includes(key))||typeof fields.username!=='string'||typeof fields.password!=='string'||fields.username.length>512||fields.password.length>4096)throw new SettingsError('Informe usuário e senha válidos.');
      const username=fields.username.trim(),password=fields.password||credentials?.password||'';
      if(username||fields.password||credentials){
        if(!username||!password.trim())throw new SettingsError('Preencha o usuário e a senha de acesso.');
        credentials={username,password};
      }
    }
    if(config.autoUpdateMinutes!==null&&!credentials)throw new SettingsError('Cadastre usuário e senha antes de ativar a atualização automática.');
    const encrypted=credentials?this.vault.encrypt(credentials):null;
    this.store.db.exec('BEGIN IMMEDIATE');
    try{
      const lock=this.store.db.prepare('SELECT 1 FROM collector_lock').get();
      if(lock)throw new SettingsError('Aguarde o término da atualização antes de salvar as configurações.',409);
      if(origin){
        const environment=this.store.db.prepare('SELECT origin FROM environment WHERE id=1').get();
        if(environment?.origin&&environment.origin!==origin&&this.store.db.prepare('SELECT 1 FROM runs LIMIT 1').get())throw new SettingsError('A origem da consulta difere dos dados já coletados. Use um banco separado para trocar de fonte.',409);
        this.store.db.prepare('UPDATE environment SET origin=? WHERE id=1').run(origin);
      }
      this.store.db.prepare('INSERT INTO runtime_settings(id,config,credentials) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config,credentials=excluded.credentials').run(JSON.stringify(config),encrypted);
      this.store.db.exec('COMMIT');
    }catch(error){this.store.db.exec('ROLLBACK');throw error;}
    this.store.setPanelSettings(config);
    return config;
  }
}
