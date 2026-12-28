# Comparativo de desempenho da coleta

A versão atual concluiu a coleta em **10min08s**, incluindo a conferência final. A redução observada foi de **27,0%** em relação à parcial anterior, economizando **3min45s**, e de **46,5%** em relação à completa sequencial, economizando **8min48s**.

Os dois primeiros resultados foram reaproveitados dos relatórios existentes, sem executar novamente esses fluxos. Somente a versão otimizada recebeu uma nova medição concluída. Tentativas técnicas incompletas foram excluídas da comparação.

| Medida | Completa sequencial | Parcial anterior | Otimizada atual |
|---|---:|---:|---:|
| Tempo de coleta, incluindo conferência final | 18min56s | 13min54s | 10min08s |
| Autenticação, preparação e primeira pesquisa | 0min14s | 0min14s | 0min17s |
| Tempo total até o resultado | 19min11s | 14min07s | 10min26s |
| Tempo da etapa de detalhes/históricos¹ | 16min05s | 11min03s | 7min15s |
| Processos na fila confirmada | 158 | 158 | 158 |
| Tentativas de detalhe/atualização | 135 | 135 | 136 |
| Leituras completas tentadas | 135 | 8 | 8 |
| Atualizações parciais tentadas | 0 | 127 | 128 |
| Processos atualizados sem falha | 127 | 126 | 129 |
| Falhas de leitura/validação | 8 | 9 | 7 |
| Detalhes não tentados, pendentes | 23 | 23 | 22 |
| Páginas, incluindo conferência | 32 | 32 | 32 |
| Máximo de leituras de detalhes em paralelo | 1 | 1 | 2 |
| Exigência nos processos reaproveitados | Leitura completa | Não | Sim |

¹ As versões anteriores eram sequenciais; sua etapa de detalhes foi aproximada pela soma dos tempos das chamadas. Na atual, o tempo decorrido da etapa foi medido diretamente: a soma dos tempos de tarefas simultâneas se sobrepõe e não deve ser usada como tempo de parede.

## O que foi medido em cada versão

- **Completa sequencial:** releitura dos dados do processo, empresa, exigência, andamento e atribuições em uma aba.
- **Parcial anterior:** reaproveitamento dos dados fixos e da exigência; atualização apenas de andamento e atribuições, em uma aba. Esta versão foi medida antes de corrigir a exigência como seção mutável.
- **Otimizada atual:** dados do processo e empresa reaproveitados; Exigência, Histórico de Andamento do Processo e Atribuições verificados a cada atualização. Usa duas abas de detalhes independentes, extração de campos em lote e cache nativo de arquivos estáticos. O REDESIM é validado antes de abrir as demais seções.

As medições foram realizadas no mesmo computador em 26/12/2026, com Node 24, Chrome em segundo plano e o mesmo banco. Datas dos relatórios, em UTC: `2026-12-26T03:39:48.054Z`, `2026-12-26T03:59:06.263Z` e `2026-12-26T04:41:00.012Z`. Cada execução abriu sua própria sessão temporária e manteve a listagem isolada dos detalhes.

## Cache e paralelismo observados na medição histórica

A nova execução registrou **16053 respostas de arquivos estáticos vindas do cache**, entre 16354 respostas estáticas observadas (98,2%). Foram registradas 1782 consultas de documentos/dados sem reaproveitamento de respostas antigas, e o máximo de detalhes simultâneos observado foi **2**.

O controle de navegação usa o protocolo do Chromium sem ativar o roteamento global do Playwright que desabilita o cache HTTP. Documentos e requisições XHR/fetch recebem `Cache-Control: no-cache, no-store` e `Pragma: no-cache`; arquivos estáticos seguem as regras normais de cache do servidor. A validação de origem e caminho continua ativa, inclusive em redirecionamentos. O contexto e seu cache são encerrados ao fim da sessão; não há exportação de cookies ou perfil persistente.

> Atualização posterior à medição: foi confirmado que os sete protocolos rejeitados constam em “Processos Vinculados”. Pela regra de negócio esclarecida em 28/12/2026, principal e vinculados são analisados como um conjunto. A implementação passa a conferir os vínculos contra a fila final e contar cada principal uma vez, sem copiar seus dados para o vinculado. Divergências não interrompem os demais processos. Os tempos e pendências abaixo continuam sendo o registro da versão medida, anterior a essas alterações; não houve nova medição desse fluxo.

## Limites da comparação

As três execuções confirmaram a listagem de 158 processos, mas **nenhuma representa a atualização bem-sucedida dos 158 detalhes**. A regra de três falhas consecutivas encerrou o agendamento dos detalhes. A versão em pares conclui também as leituras já iniciadas, por isso houve 136 tentativas, contra 135 nas anteriores. Ela terminou com 129 processos atualizados, sete falhas e 22 pendentes, preservando valores anteriores quando disponíveis.

A referência completa teve sete divergências entre o REDESIM exibido e o protocolo da listagem, além de uma falha genérica. A parcial anterior teve as mesmas sete divergências e duas falhas genéricas. A versão nova registrou somente as sete divergências de REDESIM e manteve sua rejeição; as falhas não foram ignoradas para reduzir o tempo.

O escopo da versão nova é maior que o da parcial anterior, pois agora inclui Exigência. Os tempos são observações de execuções em momentos diferentes, com variações de rede, serviço e falhas não isoladas experimentalmente. Não é possível atribuir uma porcentagem do ganho a cada otimização individual, nem garantir a mesma redução em todas as coletas.

## Integridade e validação

A paginação e a conferência final continuam sequenciais. Os resultados dos detalhes são associados e contabilizados na ordem da listagem, mesmo que as abas terminem em ordens diferentes. Lista final, detalhes e eventos são publicados juntos, em uma transação, após confirmação da fila. Falhas de seção não apagam dados válidos nem recebem uma data de atualização bem-sucedida.

Validação: suíte unitária completa, **31 testes de navegador** e build aprovados. Os testes cobrem cache de CSS/scripts com documentos e AJAX sempre atualizados, bloqueio de redirecionamento fora do escopo, limite de duas abas, associação correta de protocolos, cancelamento, limite de falhas, extração em lote pelo executor `tsx`, AJAX tardio e atualização das exigências.

## Relatórios e reprodução

Foram preservados `data/benchmarks/before.json` e `data/benchmarks/after.json`; a nova medição está em `data/benchmarks/optimized.json`. Os arquivos contêm tempos e contagens, sem protocolos, empresas, credenciais ou estado de autenticação.

Para medir somente a versão atual, com Node 24 e credenciais locais configuradas:

```bash
npm run benchmark:collection -- optimized
```

O comando executa uma coleta real e atualiza a lista válida do banco configurado. A opção `--full` força a leitura completa, mas mantém as demais otimizações atuais; portanto, não recria a versão histórica sequencial. Confira sempre status, escopo e contagens antes de comparar tempos.

## Política periódica posterior às medições

Em 28/12/2026 o usuário aprovou uma passagem pela fila com total variável, deduplicação, repetição de detalhes com falha e saídas após duas ausências em atualizações concluídas. Não há mais pesquisa final exigindo duas listas iguais. As medições anteriores incluem essa etapa antiga; não foi feito novo benchmark para a política periódica. Durante a validação, as atualizações são disparadas manualmente e nenhum agendamento foi habilitado.

## Correção posterior: leitura sequencial obrigatória

A partir da auditoria de 28/12/2026, o modo de duas abas foi removido. A sessão real apresentou mistura de Nome Empresarial entre processos, mesmo com REDESIM e CNPJ próprios. Os números acima descrevem a implementação histórica e não validam a correção atual. O fluxo atual usa uma aba de detalhes e bloqueio por sessão, mantendo cache estático e extração em lote. A primeira atualização revalida os dados fixos antigos; as seguintes podem voltar a reutilizar apenas os dados fixos comprovadamente coerentes. Não há nova medição comparável de duração total.
