import {readPanelConfig} from '../config/panel.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
export type Profile = 'demo' | 'real';
export interface ConnectionConfig {
  profile: Profile;
  loginUrl: string;
  listingUrl: string;
  origin: string;
  databasePath: string;
  executablePath?: string;
}
export const DEFAULT_URLS_FILE = 'config/painel.json';

type ServiceUrls = Pick<ConnectionConfig, 'loginUrl' | 'listingUrl'>;

function readServiceUrls(path: string): ServiceUrls {
  let document: unknown;
  try {
    document = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error(`Não foi possível ler o arquivo de URLs ${path}. Verifique se existe e contém JSON válido.`);
  }
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const selected = document;
  if (!isRecord(selected) || Object.keys(selected).some(key => !['loginUrl', 'listingUrl'].includes(key)) ||
      typeof selected.loginUrl !== 'string' || !selected.loginUrl.trim() ||
      typeof selected.listingUrl !== 'string' || !selected.listingUrl.trim()) {
    throw new Error('O arquivo de URLs deve informar somente loginUrl e listingUrl. Login e senha pertencem ao arquivo local de credenciais.');
  }
  return { loginUrl: selected.loginUrl, listingUrl: selected.listingUrl };
}
export function connectionConfig(profile: Profile = (process.env.SIGFACIL_PROFILE || 'real') as Profile, env: NodeJS.ProcessEnv = process.env, saved?:ServiceUrls): ConnectionConfig {
  if (!['demo','real'].includes(profile)) throw new Error('Perfil SIGFACIL_PROFILE inválido');
  const urls = saved || (env.SIGFACIL_URLS_FILE ? readServiceUrls(env.SIGFACIL_URLS_FILE) : readPanelConfig(env));
  let login: URL;
  let listing: URL;
  try {
    login = new URL(saved?.loginUrl || env.SIGFACIL_LOGIN_URL || urls.loginUrl);
    listing = new URL(saved?.listingUrl || env.SIGFACIL_LIST_URL || urls.listingUrl);
  } catch {
    throw new Error('URLs do SIGFÁCIL inválidas. Revise loginUrl e listingUrl no arquivo de configuração.');
  }
  for (const url of [login,listing]) {
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('URLs do SIGFÁCIL exigem HTTPS sem credenciais ou fragmentos');
  }
  if (!listing.pathname.startsWith('/sigfacil/')) throw new Error('Listagem deve estar no caminho /sigfacil/');
  const databasePath = env.DATABASE_PATH || `data/${profile === 'demo' ? 'demo' : profile}.sqlite`;
  if (profile !== 'demo' && resolve(databasePath) === resolve('data/demo.sqlite')) throw new Error('Banco de demonstração não pode receber coleta autenticada');
  return { profile, loginUrl:login.href, listingUrl:listing.href, origin:listing.origin, databasePath, executablePath:env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined };
}
