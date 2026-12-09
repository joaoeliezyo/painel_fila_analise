import { chromium, type Browser, type LaunchOptions } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { browserSource, type Selectors } from './browser.js';
import { readCredentials, readLoginSelectors, type Credentials, type LoginSelectors } from './credentials.js';
import type { ConnectionConfig } from './config.js';
import type { Source } from './collector.js';

export type SessionPhase = 'preparing' | 'authenticating' | 'listing';
export interface CollectionSession { source: Source; close: () => Promise<void> }
export class SessionError extends Error {}
interface SessionOptions {
  signal: AbortSignal;
  onPhase: (phase: SessionPhase) => void;
  // Only internal tests inject dependencies; API requests cannot supply credentials or selectors.
  launch?: (options: LaunchOptions) => Promise<Browser>;
  selectors?: Selectors;
  loginSelectors?: LoginSelectors;
  credentials?: Credentials;
  timeoutMs?: number;
}

/** A new nonpersistent headless context for every update; secrets never leave this backend. */
export async function openCollectionSession(config: ConnectionConfig, options: SessionOptions): Promise<CollectionSession> {
  const { signal, onPhase } = options;
  let browser: Browser | undefined;
  let handedOff = false;
  const close = async () => { await browser?.close().catch(() => {}); };
  const abort = () => { void close(); };
  const check = () => { if (signal.aborted) throw new SessionError('Atualização cancelada.'); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    check();onPhase('preparing');
    let credentials: Credentials;
    let loginSelectors: LoginSelectors;
    try { credentials = options.credentials || readCredentials(); loginSelectors = options.loginSelectors || readLoginSelectors(); }
    catch (error) { throw new SessionError(error instanceof Error ? error.message : 'Verifique o arquivo local de credenciais.'); }
    const selectors = options.selectors || JSON.parse(readFileSync(process.env.SIGFACIL_SELECTORS || 'config/selectors.sigfacil.json', 'utf8')) as Selectors;
    const executablePath = config.executablePath || (!existsSync(chromium.executablePath()) && existsSync('/opt/google/chrome/chrome') ? '/opt/google/chrome/chrome' : undefined);
    const launch = options.launch || (settings => chromium.launch(settings));
    try { browser = await launch({ headless: true, executablePath }); }
    catch { throw new SessionError('Não foi possível iniciar o navegador em segundo plano. Verifique a instalação do navegador.'); }
    check();
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(options.timeoutMs ?? 15000);
    onPhase('authenticating');
    await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded' });
    if (new URL(page.url()).origin !== new URL(config.loginUrl).origin) throw new SessionError('A página de login redirecionou para um endereço diferente do configurado. Revise a URL de login.');
    // Do not type secrets into an unexpected destination or cross-origin form.
    const formAction = await page.locator(loginSelectors.password).evaluate(element => (element as HTMLInputElement).form?.action);
    if (!formAction || new URL(formAction).origin !== new URL(config.loginUrl).origin) throw new SessionError('O formulário de autenticação não corresponde à URL de login configurada.');
    await page.locator(loginSelectors.username).fill(credentials.username);
    await page.locator(loginSelectors.password).fill(credentials.password);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.locator(loginSelectors.submit).click(),
    ]);
    check();
    try {
      await page.goto(config.listingUrl, { waitUntil: 'domcontentloaded' });
      await page.locator(selectors.search.status).waitFor({ state: 'visible' });
      if (new URL(page.url()).origin !== config.origin || !await page.locator(selectors.search.submit).isVisible() || !await page.locator(selectors.search.filed).isVisible()) throw new Error('Não autenticado');
    } catch {
      check();throw new SessionError('Autenticação não concluída. Verifique usuário e senha no arquivo local; o site também pode exigir uma validação adicional.');
    }
    onPhase('listing');
    const source = await browserSource(context, page, config, selectors);
    check();handedOff = true;
    return { source, close: async () => { signal.removeEventListener('abort', abort); await close(); } };
  } catch (error) {
    if (signal.aborted) throw new SessionError('Atualização cancelada.');
    if (error instanceof SessionError) throw error;
    // Never expose raw Playwright errors: action logs can contain values passed to fill().
    throw new SessionError('Não foi possível autenticar ou acessar a fila. Verifique a conexão e a configuração do login.');
  } finally {
    if (!handedOff) { signal.removeEventListener('abort', abort); await close(); }
  }
}
