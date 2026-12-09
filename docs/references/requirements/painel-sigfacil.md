# Prompt para o Codex — Painel da fila de análise singular

Use a skill `$monitorar-fila-sigfacil` e implemente neste repositório um coletor da fila **Aguardando Análise Singular** do SIGFÁCIL da JUCEPI e um painel web responsivo e instalável como PWA. Leia o AGENTS.md e preserve a stack existente se ela atender ao escopo. Em um repositório vazio, use TypeScript, Playwright, SQLite e React com Vite. Separe coletor, persistência e interface. Entregue código executável, testes e instruções de execução. Comece pelo modo demonstração com dados fictícios e avance para a integração real à medida que o DOM for confirmado.

## Coleta de ponta a ponta

1. Confirmar se existe uma fonte oficial que atende ao escopo. Sem uma fonte confirmada, abrir o navegador visível, aguardar o operador fazer login em https://autenticacao.piauidigital.pi.gov.br/ e, na mesma sessão, abrir https://interno.piauidigital.pi.gov.br/sigfacil/visualizar-processos/.
2. Aplicar **Status = Aguardando Análise Singular**, **Protocolado = Sim** e clicar em **Pesquisar**. Percorrer **Próxima** até o fim. Capturar número e link do protocolo, nome empresarial, data de protocolo, status e atribuído. A amostra da interface tem 10 por página. Validar a lista completa pelo total informado, pelos protocolos únicos e pelo status das linhas.
3. Abrir cada link e ler **Dados do Processo**, **Dados da Empresa**, **Exigência**, a última linha do **Histórico de Andamento do Processo** antes de **Atribuições** e o último registro de **Atribuições**. Manter os dois campos de status do detalhe. Modelar exigências como registros separados do processo. Se os campos de Empresa e Exigência ainda forem desconhecidos, preparar leitura dos rótulos/valores observáveis e delimitar o que aguarda inspeção. Pedir apenas o HTML anonimizado dos blocos faltantes ou uma sessão assistida para validar os seletores reais.
4. Usar a data e a hora da última linha do histórico como início da espera. Calcular o tempo pela diferença para o instante atual, exibindo datas em pt-BR. Adotar `America/Fortaleza` como padrão configurável. Usar **Atribuído** da tabela como responsável atual, com **Sem analista atribuído** se estiver em branco. Usar o último nome de **Atribuições** para conferência.
5. Guardar as execuções e as listas completas em SQLite, com horários, totais, links e estado de leitura dos detalhes. Vincular por protocolo REDESIM. Publicar a nova lista em uma transação após validação. Preservar a última lista completa em falhas de paginação. Manter processos com detalhe pendente visíveis, registrar a falha e permitir nova tentativa. Comparar coletas completas para identificar entradas, saídas observadas, retornos e mudanças de responsável.
6. Disponibilizar um comando de execução manual do coletor. Manter o painel separado da sessão do SIGFÁCIL e usar acesso local por padrão. Proteger painel e API caso sejam disponibilizados fora da máquina. Usar apenas operações de consulta no SIGFÁCIL e dados fictícios nos testes, no repositório e na demonstração.

## Painel PWA

Organize a página na ordem **KPIs → gráficos → tabelas**, com a data e a hora da última lista válida e o estado da coleta visíveis no topo.

- **KPIs no topo** — total na fila, quantidade sem analista, maior espera, mediana da espera e quantidade acima de um limite configurável. Mostrar cobertura dos dados de espera e agrupá-los como indisponíveis quando faltar timestamp válido. Exibir o KPI de limite só quando configurado, sem adotar SLA presumido.
- **Gráficos** — volume por analista com categoria **Sem analista atribuído**, distribuição por faixas de espera e evolução do tamanho da fila por coleta. Mostrar entradas e saídas observadas quando houver duas ou mais coletas completas. Usar rótulos legíveis e alternativas textuais aos gráficos.
- **Tabela da fila** — protocolo clicável, empresa, data de protocolo, última movimentação, tempo de espera, analista, status e situação dos detalhes. Ordenar inicialmente por maior espera com valores indisponíveis ao final. Incluir busca por protocolo ou empresa e filtros por analista, faixa de espera e atribuição. Ao selecionar uma linha, apresentar seus detalhes, com acesso ao link original.
- **Estados da interface** — coleta em andamento, fila vazia confirmada, lista desatualizada, detalhe pendente e API indisponível. Na ausência de conexão, abrir a interface instalada e explicar que os dados requerem conexão com o servidor do painel.
- **PWA** — entregar manifesto, ícones apropriados, service worker e instruções para verificar a instalação em localhost ou HTTPS. Guardar no cache somente recursos públicos da interface. Respostas da API, conteúdo dos processos e credenciais do SIGFÁCIL devem permanecer fora do cache offline.

## Entrega e critérios de aceite

- Entregar comandos de instalação, execução da demonstração, coleta manual, abertura do painel, testes e build. Explicar como fornecer uma amostra anonimizada para ajustar os seletores. Usar arquivos de exemplo só com dados fictícios.
- Demonstrar uma coleta simulada de 70 protocolos em 7 páginas, com links preservados. Cobrir fila vazia, falha de paginação, sessão expirada, detalhe ausente, mudanças entre coletas e regra do último registro antes de **Atribuições**.
- Verificar com relógio fixo o cálculo de espera e o caso em que **Atribuído** é vazio embora exista nome no histórico. Validar os KPIs, filtros, ordem das seções, layout móvel e abertura offline da interface instalada.
- Execute os testes e o build. Registre quais comportamentos foram confirmados com fixtures e quais aguardam validação no SIGFÁCIL autenticado. Informe os comandos de execução e os arquivos principais.
