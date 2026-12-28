import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {readDetail,readUpdates,type Selectors} from '../../src/collector/browser.js';
const selectors=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
const html=readFileSync('tests/fixtures/detail.synthetic.html','utf8');

test('falha de Empresa preserva leitura independente de histórico e atribuições',async({page})=>{
 await page.setContent(html.replace('<dd>Empresa Fictícia Ltda.</dd>','<dd></dd>'));
 const result=await readDetail(page,selectors,'DEMO00000001','Empresa Fictícia Ltda.');
 expect(result.company.state).toBe('unavailable');expect(result.company.fields).toEqual([]);
 expect(result.sectionStates?.company?.state).toBe('failed');expect(result.fixedVerified).not.toBe(true);
 expect(result.requirements.state).toBe('unavailable');expect(result.lastMovement?.timestamp).toBe('01/12/2026 10:00:00');
 expect(result.lastAssignment?.name).toBe('Analista Antigo Demo');
});

test('nome de outra empresa é rejeitado mesmo com REDESIM e CNPJ do próprio processo',async({page})=>{
 await page.setContent(html.replace('</section>','<div class="pair"><dt>CNPJ</dt><dd>00000000000100</dd></div></section>').replace('<dd>Empresa Fictícia Ltda.</dd>','<dd>Empresa de outro processo</dd>').replace('</section>\n<button id="requirements-toggle"','<div class="pair"><dt>CNPJ</dt><dd>00000000000100</dd></div></section>\n<button id="requirements-toggle"'));
 const result=await readDetail(page,selectors,'DEMO00000001','Empresa Fictícia Ltda.');
 expect(result.company.state).toBe('unavailable');expect(result.company.fields).toEqual([]);
 expect(result.sectionStates?.company?.error).toMatchObject({kind:'identity',operation:'verify'});
 expect(result.lastMovement).not.toBeNull();
});

test('falha no histórico preserva a última atribuição',async({page})=>{
 await page.setContent(html);await page.locator('#history').evaluate(element=>{element.innerHTML='<p>Carregando</p>';});
 const result=await readUpdates(page,selectors,'DEMO00000001');
 expect(result.sectionStates?.history?.state).toBe('failed');expect(result.lastMovement).toBeNull();
 expect(result.requirements.state).toBe('unavailable');expect(result.lastAssignment?.name).toBe('Analista Antigo Demo');
});

test('empresa já aberta aguarda o AJAX e não recebe clique que fecharia o card',async({page})=>{
 const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 await page.evaluate(()=>{
  const root=document.querySelector('#dados-lista-estabelicimento') as HTMLElement,container=root.parentElement!;
  const content=root.innerHTML;root.replaceChildren();root.hidden=false;container.hidden=false;
  const loading=document.createElement('p');loading.textContent='Carregando';container.append(loading);
  const w=window as Window&{jQuery?:{active:number};companyClicks?:number};w.companyClicks=0;w.jQuery!.active=1;
  document.querySelector('#dados-estabelecimento > h2')!.setAttribute('onclick',"window.companyClicks++;document.querySelector('#dados-estabelecimento > .card').hidden=true");
  setTimeout(()=>{root.innerHTML=content;loading.remove();w.jQuery!.active=0;},150);
 });
 const result=await readDetail(page,observed,'DEMO00000001','Empresa Fictícia Ltda.');
 expect(result.company.state).toBe('read');expect(result.fixedVerified).toBe(true);
 expect(await page.evaluate(()=>(window as Window&{companyClicks?:number}).companyClicks)).toBe(0);
});

test('linha auxiliar sem data não substitui a última movimentação, e uma movimentação incompleta não é ignorada',async({page})=>{
 const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;
 const html=readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8');await page.setContent(html);
 await page.evaluate(()=>{const row=document.createElement('tr');row.innerHTML='<td>Quantidade de análises:</td><td>1</td>';document.querySelector('#card-andamento-processo')!.append(row);});
 expect((await readUpdates(page,observed)).lastMovement?.timestamp).toBe('01/12/2026 10:00:00');
 await page.evaluate(()=>{const row=document.createElement('tr');row.innerHTML='<td>Conferido em:</td><td>Carregando</td>';document.querySelector('#card-andamento-processo')!.append(row);});
 const result=await readUpdates(page,observed);expect(result.lastMovement).toBeNull();expect(result.sectionStates?.history?.state).toBe('failed');expect(result.lastAssignment).not.toBeNull();
});

test('erro HTTP da empresa informa carregamento e status e mantém as outras seções',async({page})=>{
 page.setDefaultTimeout(1000);
 const observed=JSON.parse(readFileSync('config/selectors.sigfacil.json','utf8')) as Selectors;
 await page.route('https://section.example.test/company',route=>route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},contentType:'text/plain',body:'Falha sem dados reais'}));
 await page.setContent(readFileSync('tests/fixtures/detail.sigfacil.synthetic.html','utf8'));
 await page.evaluate(()=>{
  const root=document.querySelector('#dados-lista-estabelicimento') as HTMLElement;root.replaceChildren();
  const loading=document.createElement('p');loading.textContent='Carregando';root.parentElement!.append(loading);
  document.querySelector('#dados-estabelecimento > h2')!.setAttribute('onclick',"this.nextElementSibling.hidden=false;window.jQuery.active++;fetch('https://section.example.test/company').finally(()=>window.jQuery.active--)");
 });
 const result=await readDetail(page,observed,'DEMO00000001','Empresa Fictícia Ltda.');
 expect(result.sectionStates?.company).toMatchObject({state:'failed',error:{kind:'network',operation:'wait',httpStatus:503}});
 expect(result.lastMovement).not.toBeNull();expect(result.requirements.state).toBe('unavailable');
});
