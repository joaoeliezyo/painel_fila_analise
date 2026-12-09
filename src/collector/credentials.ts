import { readFileSync } from 'node:fs';

export interface Credentials { username: string; password: string }
export interface LoginSelectors { username: string; password: string; submit: string }
export const DEFAULT_CREDENTIALS_FILE = '.auth/credentials.json';

export function readCredentials(path = process.env.SIGFACIL_CREDENTIALS_FILE || DEFAULT_CREDENTIALS_FILE): Credentials {
  let value: unknown;
  try { value = JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw new Error('Configure o arquivo local de credenciais (.auth/credentials.json) com usuário e senha válidos.'); }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('O arquivo de credenciais deve informar username e password.');
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).some(key => !['username', 'password'].includes(key)) ||
      typeof fields.username !== 'string' || !fields.username.trim() ||
      typeof fields.password !== 'string' || !fields.password.trim()) {
    throw new Error('Preencha username e password no arquivo local .auth/credentials.json.');
  }
  return { username: fields.username.trim(), password: fields.password };
}

export function readLoginSelectors(path = process.env.SIGFACIL_LOGIN_SELECTORS || 'config/selectors.login.json'): LoginSelectors {
  let value: LoginSelectors;
  try { value = JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw new Error('Não foi possível ler o mapa de campos do login. Revise config/selectors.login.json.'); }
  if (!value || ['username', 'password', 'submit'].some(key => typeof value[key as keyof LoginSelectors] !== 'string' || !value[key as keyof LoginSelectors].trim())) {
    throw new Error('O mapa de login deve informar username, password e submit.');
  }
  return value;
}
