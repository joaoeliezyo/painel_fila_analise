> Registro histórico da validação assistida. A configuração atual é única, em `config/urls.json`, com mapa `config/selectors.sigfacil.json`. Os comandos abaixo descrevem a configuração anterior; use o README para a operação atual.

# Resultado da homologação assistida — 03/12/2026

Foi utilizado Chromium visível na máquina do operador, com login manual em `https://autenticacao.piauidigital.pi.gov.br/?sel=1`. A listagem e os detalhes foram consultados na mesma sessão não persistente. A sessão foi encerrada ao concluir a conferência; não foram exportados cookies, credenciais ou storageState.

A sessão usou a homologação informada pelo operador como contendo dados fictícios. Nenhum conteúdo de processo foi copiado para código, fixtures ou este relatório. Os dados coletados e os relatórios detalhados permanecem somente em `data/`, ignorado pelo Git.

## Resultado confirmado na interface

| Verificação | Resultado |
| --- | --- |
| Perfil / banco | `homologacao` / `data/homologacao.sqlite` |
| Filtro | Aguardando Análise Singular; Protocolado = Sim; demais filtros limpos |
| Total da interface e do banco | **98 processos** |
| Paginação completa | **10 páginas**, 10 linhas por página e 8 na última |
| Protocolos únicos | **98**, sem ausentes ou extras na segunda passagem |
| Analistas atuais | **98/98** coincidiram com o texto visível da coluna Atribuído |
| Detalhes lidos | **98/98**, sem falhas ou pendências ao final |
| REDESIM, última movimentação e última atribuição | **98/98** conferidos com leitura independente do DOM, sem divergências |
| Exigência vazia / preenchida | **34 / 64** |
| Atribuições vazias / preenchidas | **29 / 69** |
| Empresa preenchida | **98** |
| Sem analista na listagem | **29**, preservados como Sem analista atribuído |
| Divergência entre nomes preenchidos da lista e do detalhe | **0**, desconsiderando capitalização e espaços equivalentes |

A conferência da listagem terminou em **03/12/2026 às 21:21:38**, e a dos detalhes em **21:28:40**, no fuso `America/Fortaleza`. Os relatórios locais usam instantes ISO em UTC. A lista completa foi publicada antes da etapa de leitura/retry dos detalhes, que guarda seu próprio horário de leitura.

O total de 70 processos da demonstração não foi usado como expectativa para a homologação. O total observado de 98 permaneceu igual nas passagens de listagem.

## Estruturas observadas e correções

O mapa está em [`config/selectors.homologacao.json`](../config/selectors.homologacao.json). Ele contém somente seletores, padrões e rótulos da interface.

- O formulário usa um select de status e radios de Protocolado, com `name=protocolado` e valor `2` para Sim. Os IDs desses radios se repetem; o mapa usa nome e valor dentro do formulário.
- Após a pesquisa, o select de status pode voltar a Selecione. A validação usa o status de todas as linhas.
- A tabela é `#grid`. O total vem de `#gridTfoot .total-paginas`; a página atual vem do valor do input `#paginacao-grid`. A última página não oferece Próxima.
- Os links de protocolo têm href HTTP real, validado na origem configurada. Não foi necessário inferir destino por JavaScript.
- Dados do Processo e Empresa chegam por AJAX e usam pares `dl/dt/dd`. O coletor aguarda os campos efetivos, não apenas um contêiner visível.
- Exigência usa tabela com Id, Descrição, Observação, Data e Usuário. Cada linha é um registro separado no SQLite. O estado vazio confirmado é `Nenhum registro encontrado`.
- O histórico fica em `#card-andamento-processo`, separado de `#andamento-atribuicoes`. A última linha exibida é lida pela posição, inclusive quando é Conferido em. O sufixo `por:` não faz parte do timestamp.
- A última atribuição traz data/hora e o sufixo `para:`. Um bloco realmente vazio só é aceito quando expandido e após o término do AJAX.

A primeira tentativa publicou a listagem corretamente, mas falhou ao ler detalhes porque os contêineres apareciam antes do conteúdo AJAX. Esse comportamento foi corrigido e os detalhes foram retomados, sem descartar a lista completa. Foi acrescentada uma parada após três falhas consecutivas, com aviso no painel e detalhes restantes pendentes.

Na conferência independente, oito nomes tinham espaços duplicados no HTML que não apareciam assim na tela. A comparação foi corrigida para usar texto visível. Foram repetidos somente esses oito processos, totalizando os 98 conferidos, sem divergências restantes. As diferenças de capitalização entre lista e detalhe também não são classificadas como troca de pessoa.

## Cenários que continuam pendentes na homologação

Não foram encontrados nos 98 processos: Empresa vazia, histórico vazio, analista vazio na lista com atribuição antiga preenchida, nomes preenchidos realmente divergentes, timestamp ausente/inválido/futuro e links de protocolo acionados somente por JavaScript.

A fila completa não estava vazia. Não foi confirmada a estrutura de uma pesquisa concluída sem resultados; o mapa continua recusando zero sem confirmação. Também não foram provocadas expiração de sessão, falha de paginação nem mudança concorrente da fila. Esses comportamentos têm testes sintéticos; isso não equivale à validação autenticada desses cenários. Estados de Empresa/histórico ainda desconhecidos permanecem conservadoramente como falha de leitura.

Não houve confirmação de API, relatório ou exportação oficial que substitua a consulta por navegador. Outro ambiente exige sua própria validação antes de ser considerado equivalente à homologação.

## Verificações locais

- `npm test`: **25 testes passaram**.
- `npm run test:e2e`: **11 testes passaram**; inclui regressões de AJAX, vazio confirmado e espaços nas atribuições.
- `npm run build`: **passou**; TypeScript, Vite e service worker.
- O cache offline continua restrito aos recursos públicos da interface.

Relatórios detalhados locais: `data/homologacao/list-reconciliation.json` e `data/homologacao/detail-reconciliation.json`. Eles registram 98 protocolos conferidos, 98 detalhes comparados e zero divergências finais.

## Repetir a operação nesta máquina

O Node e o Chromium usados nesta sessão foram instalados temporariamente em `/tmp`:

```bash
export PATH=/tmp/node-v24.11.1-linux-x64/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/tmp/sigfacil-playwright
npm run collect -- homologacao
SIGFACIL_PROFILE=homologacao npm start
```

Abra o painel em `http://127.0.0.1:3001`. Para uma nova coleta com conferência independente, use `npm run collect -- homologacao --verify`. O login continua manual, sem reaproveitamento de cookies em disco.

Em uma instalação permanente, instale Node 24.11+ e o Chromium do Playwright conforme o README. `SIGFACIL_LOGIN_URL`, `SIGFACIL_LIST_URL` e `DATABASE_PATH` permitem a configuração, preservando o vínculo do banco ao perfil e à origem.
