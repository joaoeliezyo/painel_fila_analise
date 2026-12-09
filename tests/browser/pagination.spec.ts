import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { browserSource, type Selectors } from '../../src/collector/browser.js';
import type { ConnectionConfig } from '../../src/collector/config.js';
const selectors=JSON.parse(readFileSync('tests/fixtures/selectors.synthetic.json','utf8')) as Selectors;
const config:ConnectionConfig={profile:'real',loginUrl:'https://login.example.test/',listingUrl:'https://internal.example.test/sigfacil/lista/',origin:'https://internal.example.test',databasePath:':memory:'};
const html=`<meta charset="utf-8"><form id="query"><select id="status"><option>Aguardando Análise Singular</option></select><select id="filed"><option>Sim</option></select><button id="search">Pesquisar</button></form><div id="ready">Pesquisa concluída</div><table id="results"><tbody></tbody></table><span id="total">999</span><input id="page" value="1"><button id="next" disabled>Próxima</button><p id="empty" hidden>Vazio</p>
<script>
window.jQuery={active:0};
function row(n){return '<tr><td class="protocol"><a href="/sigfacil/processo/DEMO'+n+'">DEMO'+n+'</a></td><td class="company">Empresa fictícia</td><td class="filed">01/12/2026</td><td class="status">Aguardando Análise Singular</td><td class="analyst">Analista fictício</td></tr>';}
document.querySelector('#query').onsubmit=e=>{
 e.preventDefault();window.jQuery.active=1;
 setTimeout(()=>{document.querySelector('tbody').innerHTML=row(1);document.querySelector('#page').value='1';document.querySelector('#total').textContent='2';document.querySelector('#next').disabled=false;window.jQuery.active=0;},100);
};
document.querySelector('#next').onclick=()=>{
 window.jQuery.active=1;
 document.querySelector('#page').value='2';document.querySelector('tbody').innerHTML=row(2);document.querySelector('#total').textContent='999';
 setTimeout(()=>{document.querySelector('#total').textContent='2';document.querySelector('#next').disabled=true;window.jQuery.active=0;},200);
};
</script>`;
test('aguarda o AJAX concluir antes de ler linhas, paginação e total; reset reinicia a pesquisa',async({context,page})=>{
 await context.route('https://internal.example.test/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
 const source=await browserSource(context,page,config,selectors);
 expect(await source.page(1)).toMatchObject({number:1,total:2,hasNext:true});
 expect(await source.page(2)).toMatchObject({number:2,total:2,hasNext:false});
 await source.reset!();expect(await source.page(1)).toMatchObject({number:1,total:2,hasNext:true});
});
