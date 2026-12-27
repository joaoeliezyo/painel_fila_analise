# Validação assistida da coleta real

A demonstração está implementada e o mapa de leitura foi inspecionado em sessão autenticada assistida. Os resultados e os cenários pendentes constam em `HOMOLOGACAO.md`. Não houve confirmação de API, exportação ou relatório oficial. Confirme se uma fonte oficial fornece a fila completa e os campos do escopo. Se existir, ela deve ser preferida ao navegador.

## O que é necessário confirmar

Forneça somente HTML **anonimizado**, com rótulos e estrutura preservados, dos seguintes blocos:

1. Formulário de pesquisa, resultado com link de protocolo, total e paginação (incluindo página final e pesquisa vazia).
2. Dados do Processo, com os rótulos exatos de REDESIM e dos dois status.
3. Dados da Empresa expandido, preenchido e vazio.
4. Exigência expandida, preenchida com múltiplos campos/registros e vazia.
5. Final do Histórico de Andamento do Processo e início de Atribuições, com mais de um registro e estados vazios.

Remova nomes reais, documentos, endereços, números de protocolo, tokens, URLs de sessão, scripts de autenticação, cookies e quaisquer credenciais. Preserve apenas a estrutura necessária. Uma sessão assistida com perfil autorizado é outra opção. Não envie credenciais ou cookies.

`tests/fixtures/selectors.synthetic.json` e `tests/fixtures/detail.synthetic.html` ilustram o contrato do adaptador. **São seletores inventados para testes**, não seletores validados do SIGFÁCIL. Crie o mapa real fora do repositório após inspeção assistida.

## Contrato do mapa de seletores

- `search`: seletores dos filtros de status e protocolado, botão Pesquisar e marcador que confirma a conclusão da pesquisa. `clear` deve listar todos os outros filtros a limpar, com `kind: "select"` (valor vazio) ou `"input"`. Os dois filtros obrigatórios são selecionados pelos rótulos `Aguardando Análise Singular` e `Sim`.
- `list`: raiz das linhas, seletores relativos das colunas e link, total **numérico isolado**, página atual **numérica isolada**, botão Próxima e mensagem de vazio confirmado. Se a interface exibir texto composto, adaptar a leitura após confirmar o formato. O botão final precisa refletir disabled ou aria-disabled. Campos são texto, sem execução do conteúdo.
- `detail.process/company/requirements`: raiz, linha/registro, rótulos e valores, marcador explícito de vazio e botão opcional de expansão. Cada registro pode ter vários pares. Para Empresa e Exigência, confirmar primeiro a estrutura real; não fixar nomes de campos antes disso. Estados vazios precisam de marcador verificável.
- `detail.history`: bloco do histórico que termina **antes de Atribuições**. `movement` deve selecionar somente linhas de movimentos desse bloco. O adaptador lê a **última linha visível na ordem do DOM**, inclusive `Conferido em`, sem ordenar pela data. Confirmar que a ordem do DOM coincide com a exibida.
- `detail.assignments`: bloco separado; lê o último registro visível. Atribuído na tabela sempre define o responsável do painel.

Use seletores ancorados em rótulos, cabeçalhos e blocos. Campos de total/página e `list.rows` precisam ser seletores CSS também, pois a espera de mudança usa o DOM. Conteúdo ausente, vazio sem confirmação, protocolo divergente e erros de carregamento falham de forma conservadora. Falha de detalhe mantém a linha e eventual conteúdo anterior com sua data. O mapa real deve garantir que todas as seções esperadas estejam presentes.

## Atualização pela aplicação

Preencha `.auth/credentials.json` com `username` e `password` do usuário de leitura. O arquivo local é ignorado pelo Git, não é publicado e é lido a cada nova atualização. Seu modelo sem valores está em `config/credentials.example.json`; o caminho pode ser alterado por `SIGFACIL_CREDENTIALS_FILE`.

Inicie com `npm start`, abra `http://127.0.0.1:3001` e clique em **Atualizar dados**. O servidor abre um navegador headless com contexto temporário, preenche o formulário observado no site oficial e confirma o acesso ao formulário da fila. O mapa da autenticação fica em `config/selectors.login.json`; `SIGFACIL_LOGIN_SELECTORS` permite substituí-lo.

Processos com uma leitura completa salva passam a verificar Exigência, Histórico de Andamento do Processo e Atribuições em cada atualização. A exigência pode ser alterada ou ficar vazia; seus registros são atualizados somente após confirmar a leitura da seção. A identificação REDESIM é conferida antes de abrir as demais seções, e o responsável atual continua vindo da listagem final. Dados do processo e da empresa são preservados; processos novos ou sem dados válidos recebem leitura completa. Falha em qualquer seção mutável preserva os dados anteriores e sinaliza a leitura como falha. O reaproveitamento também funciona quando um processo retorna à fila. A data da leitura completa é mantida, separada da data de atualização do histórico. Se a atualização falhar, os valores anteriores permanecem disponíveis com indicação de falha e podem ser relidos pelo painel.

Quando uma coleta deixa detalhes pendentes, o botão **Ler detalhes pendentes** retoma somente esses registros, com nova autenticação automática, sem refazer a lista já validada. Divergências entre o protocolo REDESIM do detalhe e o da listagem são mantidas como falha, sem associar os dados ao processo errado. O motivo aparece no diálogo de detalhes.

Se o total ou a paginação mudar enquanto o coletor percorre a fila, a aplicação refaz a pesquisa automaticamente até três vezes na mesma sessão autenticada, sem repetir o login. O painel informa a tentativa atual e o motivo. Cada leitura aguarda o término do AJAX da tabela. Somente uma lista completa e consistente é publicada; se a fila continuar mudando, a última lista válida é mantida e a mensagem explica a divergência observada.

Processos vinculados têm dados e andamentos próprios. A presença do protocolo em “Processos Vinculados” confirma a relação, mas não autoriza associar os dados da matriz ao processo da filial. A leitura só é aceita quando o REDESIM do detalhe próprio coincide com o protocolo da fila. Divergências de identificação ficam restritas ao processo afetado e não contam para o limite de falhas de acesso; o erro registra o protocolo esperado e o encontrado.

A coleta normal usa duas abas independentes para os detalhes, mantendo a paginação e a conferência final em sequência. Resultados são associados e contabilizados na ordem da listagem; se o limite de três falhas consecutivas de leitura ou acesso for atingido, o par já iniciado termina e novos pares não são agendados. A publicação continua sendo feita somente após a conferência final.

As páginas da coleta reaproveitam o cache nativo do Chromium para arquivos estáticos. Documentos e requisições de dados (XHR/fetch) usam cabeçalhos que impedem reaproveitar respostas antigas. A validação de destino continua ativa antes das navegações e nos redirecionamentos, sem interceptar todos os arquivos estáticos. Campos de cada seção e os dados de cada página da fila são extraídos em lote, após o carregamento confirmado.

Após ler os detalhes, o coletor refaz somente a listagem para conferir entradas, saídas e responsáveis. A publicação exige duas listagens completas consecutivas com os mesmos protocolos e dados da tabela; se nada mudou, a listagem inicial e a primeira conferência bastam. São permitidas até três consultas finais, sem repetir os detalhes nem o login. Mudanças de protocolo ou responsável são detectadas mesmo quando o total permanece igual. Processos cuja saída foi confirmada deixam a fila exibida, atribuições atualizam o responsável e entradas novas ficam com detalhes pendentes para releitura. A lista final, os detalhes disponíveis e os eventos são publicados juntos, em uma transação. Enquanto isso, o painel mantém a última coleta válida. Se a conferência falhar, não são publicadas remoções ou alterações parciais. A conferência reduz a defasagem, mas não bloqueia alterações no sistema de origem após a última leitura.

O painel apresenta preparação, autenticação, leitura da lista, leitura dos detalhes, conferência final e finalização. A barra permanece indeterminada até conhecer o total. Depois, calcula o progresso pela soma dos protocolos listados e detalhes processados, dividida por duas vezes o total de processos. A finalização libera 100% somente quando todos os registros foram processados; interrupção com detalhes pendentes mantém o percentual parcial. Tentativas de detalhe com falha são contadas e identificadas separadamente.

**Cancelar atualização** interrompe os navegadores e mantém a última lista válida. A releitura de detalhe pelo painel também é automática. Falhas na autenticação não são repetidas indefinidamente. CAPTCHA ou validação adicional são relatados, sem tentativa de contorno.

A API não recebe nem devolve as credenciais e não oferece rota para baixá-las. O service worker contém somente arquivos públicos da interface. A senha fica no arquivo local solicitado; cookies e estado de sessão não são exportados para disco pelo coletor. Erros de Playwright são substituídos por mensagens que não incluem valores preenchidos.

A tela pública de login foi inspecionada para identificar os campos. Os testes usam credenciais fictícias e páginas sintéticas; o login com o novo usuário de consulta depende do preenchimento do arquivo local pelo operador.

## Alternativa administrativa por terminal

Os comandos de coleta e retry continuam disponíveis para diagnóstico. Eles mantêm a confirmação com Enter no terminal. Não são necessários para a atualização normal pela aplicação.

## Comando após confirmar o DOM

```bash
npx playwright install chromium
DATABASE_PATH=data/real.sqlite \
SIGFACIL_SELECTORS=/caminho/privado/seletores.json \
npm run collect
```

Abre Chromium **visível** no login oficial. O operador autentica manualmente e confirma no terminal. A mesma sessão abre a listagem; duas abas são reaproveitadas para os detalhes em paralelo. Não há perfil persistente nem gravação de cookies/storageState. O painel não compartilha a sessão.

```bash
SIGFACIL_PROFILE=real npm start
```

Retry isolado com novo login manual:

```bash
DATABASE_PATH=data/real.sqlite \
SIGFACIL_SELECTORS=/caminho/privado/seletores.json \
npm run collect -- --retry PROTOCOLO
```

Os links precisam ter destino HTTP real na origem autorizada e caminho `/sigfacil/`. Navegação por `javascript:`/clique aguarda observação assistida para obter o destino real; o adaptador não inventa URLs. O adaptador confirma mudança da página e dos resultados, total estável, protocolos únicos e status em todas as linhas. Login fora da origem é tratado como expiração. Falhas são registradas sem conteúdo bruto de páginas nem erros que possam conter sessão. Após nova autenticação é possível repetir a coleta ou o detalhe.

## Aceite autenticado pendente

Reconciliar os filtros, total, todas as páginas e os protocolos com a tela. Conferir o REDESIM em cada detalhe, a última movimentação exibida, os estados expandidos/vazios, o último nome de atribuição e divergências. Testar sessão expirada, falha de carregamento e eventual mudança da fila durante a paginação. Comparações só usam listas completas; mudanças de conteúdo que não alteram total/protocolos durante a paginação podem exigir uma nova coleta de conferência.

A consulta não altera processos. A qualidade da coleta deve ser conferida comparando o resultado com a sessão autorizada.

## Configuração única das URLs e leitura

Edite `config/urls.json`, com apenas `loginUrl` e `listingUrl`. Não há destinos separados para produção e homologação. `SIGFACIL_URLS_FILE` permite selecionar outro arquivo com o mesmo formato; `SIGFACIL_LOGIN_URL` e `SIGFACIL_LIST_URL` continuam como substituições pontuais.

O mapa padrão é `config/selectors.sigfacil.json`, com seletores e formatos observados na sessão assistida. `SIGFACIL_SELECTORS` permite usar outro mapa se o DOM mudar. O arquivo contém somente regras de leitura, sem dados dos processos ou credenciais.

Cada atualização pela aplicação cria uma sessão nova e autentica com o arquivo local, inclusive em retries. Se a sessão expirar, clique novamente em Atualizar dados. O navegador é encerrado ao concluir ou falhar; cookies e estado de autenticação não são exportados.

```bash
npm run collect
npm run collect -- --retry PROTOCOLO
npm run collect -- --verify
SIGFACIL_PROFILE=real npm start
```

`--verify` relê os detalhes para comparação com uma leitura independente do DOM e percorre novamente a listagem. Os relatórios locais ficam em `data/real/`, sem estado de autenticação. Uma fila pode mudar entre as passagens; diferenças não comprovam desfecho do processo.

A origem permitida para detalhes deriva de `listingUrl`; links relativos são resolvidos a partir da página consultada. O banco continua vinculado à origem para não comparar filas de sistemas diferentes. Somente os dados fictícios da demonstração ficam em banco separado. Bancos históricos não são mesclados ou alterados por essa simplificação.

A estrutura observada exige aguardar conteúdo AJAX: protocolo REDESIM carregado em Dados do Processo, pares `dl/dt/dd` de Empresa, linhas de Exigência ou a mensagem `Nenhum registro encontrado`, e linhas do histórico. Atribuições sem registros só são aceitas quando o bloco está expandido, seu conteúdo é vazio e o AJAX jQuery terminou. Estados desconhecidos não são classificados como vazios.

A leitura dos detalhes para após três falhas consecutivas de leitura ou acesso, preservando a lista completa e deixando o restante pendente. O painel mostra o motivo da interrupção. A listagem e os detalhes continuam com estados separados; uma aba fechada ou seção ainda desconhecida não deve provocar navegação por toda a fila com falhas repetidas.
