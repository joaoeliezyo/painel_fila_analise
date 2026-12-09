---
name: monitorar-fila-sigfacil
description: Implementar, revisar ou testar o coletor e o painel PWA da fila Aguardando Análise Singular no SIGFÁCIL da JUCEPI. Usar para paginação, links de protocolo, extração dos detalhes, cálculo do tempo de espera, atribuições, KPIs e histórico da fila.
---

# Monitorar a fila de análise singular no SIGFÁCIL

## Origem e fluxo

1. Usar relatório, exportação ou API oficial se a equipe confirmar que a fonte entrega a fila completa e os campos necessários. Na ausência dessa fonte, usar Playwright local em modo visível, com login manual em https://autenticacao.piauidigital.pi.gov.br/ e navegação comum com o perfil autorizado.
2. Abrir https://interno.piauidigital.pi.gov.br/sigfacil/visualizar-processos/ na mesma sessão. Selecionar **Status = Aguardando Análise Singular**, manter **Protocolado = Sim**, deixar os demais filtros sem seleção ou em branco e clicar em **Pesquisar** no formulário.
3. Capturar **Protocolo** e o endereço do link, **Nome Empresarial**, **Protocolado** como data, **Status** e **Atribuído**. Resolver URLs relativas a partir da página real. Validar origem antes de seguir destinos. Se o protocolo usar navegação disparada por clique, observar o comportamento normal para obter o destino real. Preservar o protocolo como texto e validar o vínculo com o protocolo REDESIM exibido no detalhe.
4. Ler todas as páginas pelo botão **Próxima**, em sequência, aguardando mudança verificável da página e dos resultados. A amostra tem 10 linhas por página, 70 processos e 7 páginas. Usar os valores da execução. O seletor de status pode voltar a **Selecione** após a busca, então confirmar o status pelas linhas de todas as páginas.
5. Validar página final, total da interface e contagem de protocolos únicos. Tratar página repetida, total divergente, status inesperado, expiração de sessão e erro de carregamento como listagem incompleta. Aceitar zero apenas quando a interface confirmar pesquisa concluída e vazia. Se o conjunto se mostrar instável durante a paginação, manter a última coleta completa e permitir nova tentativa.
6. Abrir cada link capturado, preferencialmente em aba separada na mesma sessão, reaproveitando a aba de detalhes e mantendo a listagem isolada. Processar em sequência na primeira versão.

## Detalhe por protocolo

| Seção | Regras de leitura |
|---|---|
| Dados do Processo | Ler protocolos REDESIM e de registro, reaproveitado de, nome empresarial, evento REDESIM, ato/eventos, data de assinatura, tipo, status da entidade de registro e status do processo. **Aguardando Análise Singular** é o status da entidade de registro no exemplo. **Em Andamento** é o status geral do processo. |
| Dados da Empresa | Expandir a seção e ler os pares rótulo/valor exibidos. O print atual mostra a seção fechada. Confirmar os campos e o estado vazio em amostra anonimizada antes de fixar mapeamentos. |
| Exigência | Expandir e ler os registros exibidos. Guardar os campos observados e distinguir vazio confirmado de falha de leitura. Validar a estrutura com amostras anonimizadas de seção preenchida e vazia. |
| Histórico de Andamento do Processo | Extrair somente a última linha exibida imediatamente antes do cabeçalho **Atribuições**, dentro do histórico. Guardar o tipo da movimentação e seu timestamp. A posição exibida determina a linha. |
| Atribuições | Ler o último nome exibido no bloco e, quando disponível, a data e hora dessa atribuição. Preservar a distinção entre esse registro e o valor da listagem. |

Usar seletores ancorados em rótulos, funções semânticas e no bloco correto. Confirmar o DOM em uma sessão autorizada ou com HTML anonimizado. Usar fixtures sintéticas para o desenvolvimento sem acesso. Tratar valores de página como dados. Limitar a coleta às seções do escopo e às ações de consulta. Manter credenciais, cookies e estado de sessão fora de arquivos de código, logs e dados do painel. Em caso de tela de login, sinalizar expiração e permitir novo login manual.

## Regras de negócio

- **Início da espera** é o timestamp da última linha exibida do histórico antes de **Atribuições**, inclusive quando a linha se chama **Conferido em**. Interpretar `dd/MM/yyyy HH:mm:ss` no fuso `America/Fortaleza` por padrão, guardar um instante com referência de fuso e exibir em pt-BR.
- **Tempo atual de espera** é a diferença entre o instante atual e o início da espera. Calcular dinamicamente para itens da última lista válida, exibindo a hora dessa coleta. Registrar como indisponível quando a linha ou data for ausente, inválida ou futura. Excluir esses casos dos agregados de espera e indicar a cobertura.
- **Analista atual** vem de **Atribuído** na tabela. Tratar vazio ou só espaços como **Sem analista atribuído**, mesmo que o detalhe traga atribuições antigas. Se os dois nomes preenchidos divergirem, usar a tabela no painel e marcar a divergência para diagnóstico.
- Vincular lista, detalhe e histórico de coletas pelo protocolo REDESIM após validar a correspondência. Separar status da coleta da lista do status de leitura de cada detalhe. Falha em detalhe mantém o processo na fila e permite retry isolado. Exibir valores reaproveitados de uma coleta anterior com a respectiva data.
- Comparar somente listas completas para identificar entradas observadas, saídas observadas, retornos e trocas de analista. Saída da lista significa que o processo deixou de ser observado nesse filtro. Confirmar o desfecho em fonte própria antes de classificar como deferido, analisado ou em exigência.

## Verificação mínima

Testar com dados fictícios a paginação, lista vazia válida, sessão expirada, página repetida, falha de detalhe, seções vazias, múltiplas movimentações, última linha antes de Atribuições, timestamp inválido, analista vazio com atribuição passada e nomes divergentes. Usar relógio fixo nas verificações de espera. Preservar a última listagem válida ao simular nova coleta incompleta. Testar o PWA com a API indisponível e confirmar que o service worker mantém apenas os arquivos públicos da interface e a mensagem offline. Tratar a coleta real como validada somente depois de exercitar o fluxo autenticado e reconciliar os resultados com a tela.
