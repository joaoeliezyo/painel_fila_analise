import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readDetail, readUpdates, type Selectors } from '../../src/collector/browser.js';
import { ProtocolMismatchError } from '../../src/collector/errors.js';
import { collect, type Source } from '../../src/collector/collector.js';
import { demoSource } from '../../src/collector/demo.js';
import { Store } from '../../src/server/store.js';
const observed = JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;
const html = readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8');
const links = `<section id="dados-processos-vinculados"><h2 onclick="document.getElementById('lista-vinculados').hidden=false">Processos Vinculados</h2><div id="lista-vinculados" hidden><div><h2 id="DEMO00000002"><span>DEMO00000002</span></h2><div hidden><p>Documento de OUTRO00000003</p></div></div></div></section>`;

test('divergência lê somente a lista de vinculados, sem associar histórico ou documentos do principal', async ({page}) => {
  for (const read of [readDetail, readUpdates]) {
    await page.setContent(html.replace('</body>', links + '</body>'));
    let mismatch: unknown;
    try { await read(page, observed, 'DEMO00000002'); } catch (error) { mismatch = error; }
    expect(mismatch).toBeInstanceOf(ProtocolMismatchError);
    expect((mismatch as ProtocolMismatchError).actualProtocol).toBe('DEMO00000001');
    expect((mismatch as ProtocolMismatchError).linkedProtocols).toEqual(['DEMO00000002']);
    await expect(page.locator('#card-dados-exigencias')).toBeHidden();
    await expect(page.locator('#dados-lista-estabelicimento')).toBeHidden();
    await expect(page.locator('#card-andamento-processo')).toBeHidden();
  }
});

test('leitura completa e parcial atualizam vinculados e aguardam sua carga AJAX', async ({page}) => {
  await page.setContent(html.replace('</body>', links + '</body>'));
  const full = await readDetail(page, observed, 'DEMO00000001');
  expect(full.linkedProtocols).toEqual(['DEMO00000002']);
  await page.evaluate(() => {
    const w = window as Window & {jQuery?: {active: number}};
    w.jQuery!.active = 1;
    document.querySelector('#lista-vinculados')!.replaceChildren();
    setTimeout(() => {
      const heading = document.createElement('h2'); heading.id = 'DEMO00000004';
      heading.textContent = heading.id; const wrapper = document.createElement('div'); wrapper.append(heading); document.querySelector('#lista-vinculados')!.append(wrapper);
      w.jQuery!.active = 0;
    }, 150);
  });
  const partial = await readUpdates(page, observed, 'DEMO00000001');
  expect(partial.linkedProtocols).toEqual(['DEMO00000004']);
  expect(partial.lastMovement).toEqual(full.lastMovement);
});

test('vinculados ilegíveis preservam a divergência para avaliação', async ({page}) => {
  await page.setContent(html.replace('</body>', links.replace('id="DEMO00000002"','id=" "') + '</body>'));
  let mismatch: unknown;
  try { await readUpdates(page, observed, 'DEMO00000002'); } catch (error) { mismatch = error; }
  expect(mismatch).toBeInstanceOf(ProtocolMismatchError);
  expect((mismatch as ProtocolMismatchError).linkedProtocols).toEqual([]);
});

test('painel conta o principal uma vez, separa avaliação e permite navegar entre principal e vinculado', async ({page}) => {
  const now = new Date('2026-12-03T15:00:00Z');
  const base = demoSource('normal', now); const rows = (await base.page(1)).rows.slice(0, 3);
  const [child, principal, unresolved] = rows;
  const store = new Store(':memory:');
  let snapshot;
  try {
    const source: Source = {mode:'demo', page: async number => ({number,total:3,rows,hasNext:false}), detail: async row => {
      if (row.protocol === child.protocol) throw new ProtocolMismatchError(row.protocol, principal.protocol, [child.protocol]);
      if (row.protocol === unresolved.protocol) throw new ProtocolMismatchError(row.protocol, 'AUSENTE', []);
      return base.detail(row);
    }};
    await collect(store, source, now); snapshot = {...store.snapshot(),serverNow:now.toISOString()};
  } finally { store.close(); }
  await page.clock.install({time: now});
  await page.route('**/api/queue', route => route.fulfill({json:{...snapshot,sourceMode:'real'}}));
  await page.goto('/');
  await expect(page.locator('.kpi').first().locator('strong')).toHaveText('3');
  await expect(page.locator('#fila tbody tr')).toHaveCount(1);
  await page.locator('#outros-processos > summary').click();
  await expect(page.locator('#vinculados tbody tr')).toHaveCount(1);
  await expect(page.locator('#avaliacao-vinculos tbody tr')).toHaveCount(1);
  await expect(page.locator('.stacked-bars li>div:first-child strong')).toHaveText('1');
  await page.locator('#vinculados').getByRole('button',{name:'Ver vínculo',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('Análise conjunta');
  await expect(page.getByRole('dialog')).not.toContainText('Última movimentação exibida');
  await page.getByRole('dialog').getByRole('button',{name:principal.protocol,exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('heading',{level:2})).toHaveText(principal.protocol);
  await expect(page.getByRole('dialog')).toContainText('Vinculados na fila');
  await page.getByRole('dialog').getByRole('button',{name:child.protocol,exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('heading',{level:2})).toHaveText(child.protocol);
  await page.getByRole('button',{name:'Fechar detalhes'}).click();
  await page.locator('#avaliacao-vinculos').getByRole('button',{name:'Avaliar vínculo'}).click();
  await expect(page.getByRole('dialog')).toContainText('aguarda avaliação');
  await page.getByRole('button',{name:'Fechar detalhes'}).click();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/vinculados-mobile.png',fullPage:true});
});

test('seção inteira oculta após AJAX indica processo sem vinculados e não bloqueia seus detalhes', async ({page}) => {
  page.setDefaultTimeout(1000);
  await page.setContent(html.replace('</body>', '<section id="dados-processos-vinculados" hidden><h2>Processos Vinculados</h2><div id="lista-vinculados"></div></section></body>'));
  const full = await readDetail(page, observed, 'DEMO00000001');
  expect(full.linkedProtocols).toEqual([]);
  expect(full.lastMovement?.timestamp).toBe('01/12/2026 10:00:00');
  const partial = await readUpdates(page, observed, 'DEMO00000001');
  expect(partial.linkedProtocols).toEqual([]);
});

test('a visibilidade da seção de vinculados só é decidida após concluir o AJAX', async ({page}) => {
  await page.setContent(html.replace('</body>', links.replace('id="dados-processos-vinculados"', 'id="dados-processos-vinculados" hidden') + '</body>'));
  await page.evaluate(() => {
    const w = window as Window & {jQuery?: {active:number}}; w.jQuery!.active = 1;
    setTimeout(() => { (document.querySelector('#dados-processos-vinculados') as HTMLElement).hidden = false; w.jQuery!.active = 0; }, 150);
  });
  expect((await readUpdates(page, observed, 'DEMO00000001')).linkedProtocols).toEqual(['DEMO00000002']);
});
