# Validação assistida da coleta real

A demonstração está implementada e o mapa de leitura foi inspecionado em sessão autenticada assistida. Não houve confirmação de API, exportação ou relatório oficial. Confirme se uma fonte oficial fornece a fila completa e os campos do escopo. Se existir, ela deve ser preferida ao navegador.

Durante uma validação assistida, mantenha o intervalo vazio em `/dados-config` para usar apenas **Atualizar dados**. A aplicação também permite coleta automática por intervalo em minutos, com execução no servidor e sem sobreposição; habilite-a conforme a operação desejada. O calendário restringe a contagem da espera, não os horários da coleta.

## O que é necessário confirmar

Forneça somente HTML **anonimizado**, com rótulos e estrutura preservados, dos seguintes blocos:

1. Formulário de pesquisa, resultado com link de protocolo, total e paginação (incluindo página final e pesquisa vazia).
2. Dados do Processo, com os rótulos exatos de REDESIM e dos dois status.
3. Dados da Empresa expandido, preenchido e vazio.
4. Final do Histórico de Andamento do Processo e início de Atribuições, com mais de um registro e estados vazios.

Remova nomes reais, documentos, endereços, números de protocolo, tokens, URLs de sessão, scripts de autenticação, cookies e quaisquer credenciais. Preserve apenas a estrutura necessária. Uma sessão assistida com perfil autorizado é outra opção. Não envie credenciais ou cookies.

`tests/fixtures/selectors.synthetic.json` e `tests/fixtures/detail.synthetic.html` ilustram o contrato do adaptador. **São seletores inventados para testes**, não seletores validados do SIGFÁCIL. O mapa observado padrão está em `config/selectors.sigfacil.json`; ajuste-o somente após inspeção autorizada se o DOM mudar, sem incluir dados reais de processos ou de sessão no arquivo.

## Contrato do mapa de seletores

- `search`: seletores dos filtros de status e protocolado, botão Pesquisar e marcador que confirma a conclusão da pesquisa. `clear` deve listar todos os outros filtros a limpar, com `kind: "select"` (valor vazio) ou `"input"`. Os dois filtros obrigatórios são selecionados pelos rótulos `Aguardando Análise Singular` e `Sim`.
- `list`: raiz das linhas, seletores relativos das colunas e link, total **numérico isolado**, página atual **numérica isolada**, botão Próxima e mensagem de vazio confirmado. Se a interface exibir texto composto, adaptar a leitura após confirmar o formato. O botão final precisa refletir disabled ou aria-disabled. Campos são texto, sem execução do conteúdo.
- `detail.process/company`: raiz, linha/registro, rótulos e valores, marcador explícito de vazio e botão opcional de expansão. Cada registro pode ter vários pares. Para Empresa, confirmar primeiro a estrutura real; não fixar nomes de campos antes disso. Estados vazios precisam de marcador verificável.
- `detail.history`: bloco do histórico que termina **antes de Atribuições**. `movement` deve selecionar somente linhas de movimentos desse bloco. O adaptador lê a **última linha visível na ordem do DOM**, inclusive `Conferido em`, sem ordenar pela data. Confirmar que a ordem do DOM coincide com a exibida.
- `detail.assignments`: bloco separado; lê o último registro visível. Atribuído na tabela sempre define o responsável do painel.

Use seletores ancorados em rótulos, cabeçalhos e blocos. Campos de total/página e `list.rows` precisam ser seletores CSS também, pois a espera de mudança usa o DOM. Conteúdo ausente, vazio sem confirmação e erros de carregamento falham de forma conservadora. Protocolos divergentes seguem para a conferência de vínculos. Falha de detalhe mantém a linha e eventual conteúdo anterior com sua data. O mapa real deve garantir que todas as seções esperadas estejam presentes.

## Atualização pela aplicação

Cadastre o usuário e a senha de leitura em `/dados-config`, acessando o endereço completo diretamente pelo navegador. As credenciais são cifradas no banco e a chave persiste separadamente. As stacks atuais dispensam arquivo de credenciais em texto aberto. `config/credentials.example.json` e `SIGFACIL_CREDENTIALS_FILE` existem apenas para importar instalações legadas; consulte `config/README.md` antes de usar essa opção.

Inicie com `npm start`, abra `http://127.0.0.1:3001` e clique em **Atualizar dados**. O servidor abre um navegador headless com contexto temporário, preenche o formulário observado no site oficial e confirma o acesso ao formulário da fila. O mapa da autenticação fica em `config/selectors.login.json`; `SIGFACIL_LOGIN_SELECTORS` permite substituí-lo.

Processos com uma leitura completa salva passam a verificar Histórico de Andamento do Processo e Atribuições em cada atualização. A seção Exigência não é mais aberta nem coletada. Registros históricos já salvos são preservados. A identificação REDESIM é conferida antes de abrir as demais seções, e o responsável atual continua vindo da última ocorrência da listagem observada. Dados do processo e da empresa são preservados; processos novos ou sem dados válidos recebem leitura completa. Falha em qualquer seção mutável preserva os dados anteriores e sinaliza a leitura como falha. O reaproveitamento também funciona quando um processo retorna à fila. A data da leitura completa é mantida, separada da data de atualização do histórico. Se a atualização falhar, os valores anteriores permanecem disponíveis com indicação de falha e podem ser relidos pelo painel.

Quando uma coleta deixa detalhes pendentes, o botão **Ler detalhes pendentes** retoma somente esses registros, com nova autenticação automática, sem refazer a lista já validada. Divergências entre o protocolo REDESIM do detalhe e o da listagem são encaminhadas à conferência de vínculos, sem associar o detalhe do principal ao protocolo vinculado.

Cada atualização faz uma passagem pelas páginas até o fim da consulta, aguardando o AJAX. Variações no total são aceitas e protocolos repetidos entre páginas são deduplicados; prevalece a última ocorrência observada, inclusive para o analista. Não há nova pesquisa para exigir igualdade exata com o site. Novos processos que surgirem depois da passagem serão lidos na atualização seguinte. Página integralmente repetida, número de página inválido, vazio sem confirmação e falha de acesso impedem a publicação de uma listagem parcial.

Processos principais e vinculados formam uma unidade de análise. Quando o protocolo da fila difere de Dados do Processo, o coletor lê os protocolos da seção Processos Vinculados e deixa a correspondência para ao fim da passagem pela fila. O agrupamento exige um principal presente no levantamento publicado, com REDESIM correspondente e detalhe válido nesta coleta, além de vínculo explícito na seção de vinculados da página divergente ou do principal. A conclusão das abas em ordem diferente não interfere nessa conferência.

O painel mantém os protocolos em **Processos vinculados**, com referência navegável ao principal, e conta o conjunto uma única vez nos indicadores de espera, gráficos e histórico principal. O KPI Total na fila conta todos os protocolos encontrados na última consulta, incluindo vinculados, casos em avaliação e processos aguardando expediente. Os dados, andamentos e responsável considerados são os do principal; o vinculado não recebe uma cópia de seus detalhes. O total bruto da coleta e os eventos de cada protocolo são preservados. Divergências sem vínculo confirmado, principal ausente ou principal sem leitura válida ficam em **Avaliação de vínculos**, fora dos indicadores de espera, até nova conferência. O calendário de expediente se aplica ao principal do conjunto. A seção de vinculados ausente ou inteira oculta após o AJAX indica ausência de vínculos. Os vínculos são verificados novamente a cada atualização; divergências de identidade seguem para avaliação e não são tratadas como falhas de acesso.

A coleta usa uma única aba de detalhes, com leitura estritamente sequencial e bloqueio compartilhado por toda a sessão autenticada. Falhas individuais não impedem as leituras dos demais processos; os detalhes que falharem recebem uma única tentativa adicional ao fim da passagem. Dados anteriores disponíveis e suas datas são preservados quando a falha persiste. Sessão expirada, navegador encerrado ou indisponibilidade geral identificada interrompem novos agendamentos; a atualização anterior é preservada.

As páginas da coleta reaproveitam o cache nativo do Chromium para arquivos estáticos. Documentos e requisições de dados (XHR/fetch) usam cabeçalhos que impedem reaproveitar respostas antigas. A validação de destino continua ativa antes das navegações e nos redirecionamentos, sem interceptar todos os arquivos estáticos. Campos de cada seção e os dados de cada página da fila são extraídos em lote, após o carregamento confirmado.

Após ler os detalhes e repetir as falhas, o coletor confere localmente os vínculos e publica a observação em uma transação, com dados, datas e eventos. Cada atualização concluída substitui integralmente a fila pública pelos protocolos encontrados na nova consulta. Protocolos ausentes saem imediatamente da tabela e dos indicadores, com evento de saída. Uma fila vazia confirmada retira todos os processos. Falhas de listagem e cancelamentos preservam a última atualização válida, sem publicar uma consulta incompleta.

O painel apresenta preparação, autenticação, leitura da lista, leitura dos detalhes, repetição de falhas, conferência local de vínculos e ausências, e publicação. O percentual fica limitado a 99% até publicar. O diagnóstico conserva processo, etapa, categoria, horário, tentativa e recuperação, inclusive para execuções incompletas. Os motivos são mensagens controladas, sem conteúdo bruto, URLs com tokens, cookies ou credenciais. O diagnóstico mostra somente pendências da tentativa mais recente e fica oculto durante uma atualização.

**Cancelar atualização** interrompe os navegadores e mantém a última lista válida. A releitura de detalhe pelo painel também é automática. Falhas na autenticação não são repetidas indefinidamente. CAPTCHA ou validação adicional são relatados, sem tentativa de contorno.

A API administrativa recebe as credenciais no salvamento e nunca devolve a senha. As credenciais são cifradas com AES-256-GCM; preserve o banco e a chave privada em backups separados. O service worker contém somente arquivos públicos da interface e exclui a página administrativa. Cookies e estado de sessão não são exportados para disco pelo coletor. Erros de Playwright são substituídos por mensagens que não incluem valores preenchidos. Restrinja `/dados-config` e `/api/config` por rede administrativa ou gateway autenticado.

A tela pública de login foi inspecionada para identificar os campos. Os testes usam credenciais fictícias e páginas sintéticas; o login com um usuário de consulta depende de seu cadastro em `/dados-config`.

## Alternativa administrativa por terminal

Os comandos de coleta e retry continuam disponíveis para diagnóstico. Eles mantêm a confirmação com Enter no terminal. Não são necessários para a atualização normal pela aplicação.

## Comando após confirmar o DOM

```bash
npx playwright install chromium
DATABASE_PATH=data/real.sqlite \
SIGFACIL_SELECTORS=/caminho/privado/seletores.json \
npm run collect
```

Abre Chromium **visível** no login oficial. O operador autentica manualmente e confirma no terminal. A mesma sessão abre a listagem; uma aba é reaproveitada para ler os detalhes em sequência. Não há perfil persistente nem gravação de cookies/storageState. O painel não compartilha a sessão.

```bash
SIGFACIL_PROFILE=real npm start
```

Retry isolado com novo login manual:

```bash
DATABASE_PATH=data/real.sqlite \
SIGFACIL_SELECTORS=/caminho/privado/seletores.json \
npm run collect -- --retry PROTOCOLO
```

Os links precisam ter destino HTTP real na origem autorizada e caminho `/sigfacil/`. Navegação por `javascript:`/clique aguarda observação assistida para obter o destino real; o adaptador não inventa URLs. O adaptador confirma mudança da página e dos resultados, número válido da página e status em todas as linhas, deduplicando protocolos entre páginas. Login fora da origem é tratado como expiração. Falhas são registradas sem conteúdo bruto de páginas nem erros que possam conter sessão. Após nova autenticação é possível repetir a coleta ou o detalhe.

## Aceite autenticado pendente

Reconciliar os filtros, total, todas as páginas e os protocolos com a tela. Conferir o REDESIM em cada detalhe, a última movimentação exibida, os estados expandidos/vazios, o último nome de atribuição e divergências. Testar sessão expirada, falha de carregamento e eventual mudança da fila durante a paginação. Comparações só usam listas completas; mudanças de conteúdo que não alteram total/protocolos durante a paginação podem exigir uma nova coleta de conferência.

A consulta não altera processos. A qualidade da coleta deve ser conferida comparando o resultado com a sessão autorizada.

## Configuração única das URLs e leitura

Configure URLs, intervalo e calendário em `/dados-config` (consulte `config/README.md`). `config/painel.json` fornece apenas os valores iniciais neutros, antes da configuração persistida. Não há destinos separados para produção e homologação. `PANEL_CONFIG_FILE` permite selecionar outro arquivo com o mesmo formato; `SIGFACIL_LOGIN_URL` e `SIGFACIL_LIST_URL` continuam como substituições pontuais.

O mapa padrão é `config/selectors.sigfacil.json`, com seletores e formatos observados na sessão assistida. `SIGFACIL_SELECTORS` permite usar outro mapa se o DOM mudar. O arquivo contém somente regras de leitura, sem dados dos processos ou credenciais.

Cada atualização pela aplicação cria uma sessão nova e autentica com as credenciais protegidas cadastradas no painel, inclusive em retries. Se a sessão expirar, clique novamente em Atualizar dados. O navegador é encerrado ao concluir ou falhar; cookies e estado de autenticação não são exportados.

```bash
npm run collect
npm run collect -- --retry PROTOCOLO
npm run collect -- --verify
SIGFACIL_PROFILE=real npm start
```

`--verify` relê os detalhes para comparação com uma leitura independente do DOM e percorre novamente a listagem. Os relatórios locais ficam em `data/real/`, sem estado de autenticação. Uma fila pode mudar entre as passagens; diferenças não comprovam desfecho do processo.

A origem permitida para detalhes deriva de `listingUrl`; links relativos são resolvidos a partir da página consultada. O banco continua vinculado à origem para não comparar filas de sistemas diferentes. Somente os dados fictícios da demonstração ficam em banco separado. Bancos históricos não são mesclados ou alterados por essa simplificação.

A estrutura observada exige aguardar conteúdo AJAX: protocolo REDESIM carregado em Dados do Processo, pares `dl/dt/dd` de Empresa e linhas do histórico. Atribuições sem registros só são aceitas quando o bloco está expandido, seu conteúdo é vazio e o AJAX jQuery terminou. Estados desconhecidos não são classificados como vazios.

Falhas isoladas não interrompem os demais detalhes. Cada uma recebe uma repetição ao final; falhas persistentes ficam sinalizadas por etapa e motivo. Expiração de sessão e indisponibilidade geral identificada interrompem a execução, preservando a atualização anterior e os registros de diagnóstico.

## Correção da leitura por sessão e por seção — 28/12/2026

A leitura simultânea foi removida após a auditoria detectar mistura do nome empresarial entre páginas na mesma sessão. Navegação, abertura dos cards e conclusão das requisições são serializadas, inclusive nas releituras. A empresa precisa corresponder ao nome da listagem e aos identificadores comparáveis de Dados do Processo. O cache antigo sem essa validação é revalidado antes de voltar a ser usado como dado fixo.

Cada seção registra sucesso, vazio confirmado ou falha, com sua própria data. Uma falha de Empresa permite atualizar Histórico e Atribuições. O painel mostra leitura parcial, preserva dados anteriores validados com sua data e não apresenta seção desconhecida como vazia. Diagnósticos incluem a ação e o status HTTP quando disponível. Linhas auxiliares de contagem não substituem a última movimentação; uma movimentação real sem data continua pendente.

Detalhes validados são guardados em uma área de retomada, mesmo quando a coleta é cancelada antes da publicação. Essa área não altera a lista pública nem confirma ausências. A publicação exige concluir a passagem pela fila. Atualizações continuam manuais, sem agendamento automático.
