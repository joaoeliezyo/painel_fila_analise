# Auditoria da atualização manual de 28/12/2026

## Conclusão

A leitura simultânea de processos na mesma sessão do SIGFÁCIL não se mostrou confiável na amostra real. Foi confirmada mistura de campos empresariais entre dois processos: o detalhe manteve o REDESIM e o CNPJ próprios, mas seu Nome Empresarial passou a coincidir com o do outro processo lido simultaneamente. Ao reler o primeiro processo em sequência, os dados voltaram à referência original.

A recomendação prioritária é serializar o ciclo completo de navegação e leitura dos detalhes na sessão autenticada. Aumentar o tempo de espera ou aguardar o AJAX terminar não basta para corrigir a mistura observada: ela permaneceu no DOM após a conclusão das requisições.

Essa evidência aponta interferência entre páginas da mesma sessão. O mecanismo interno do SIGFÁCIL (servidor, armazenamento compartilhado do navegador ou outro estado da aplicação) não foi determinado e não deve ser afirmado sem nova evidência.

## Escopo e preservação dos dados

- Auditoria da tentativa **run 22**, já cancelada pelo usuário, iniciada às 14:38:16Z e encerrada às 14:54:12Z.
- O levantamento informou 131 protocolos, em 14 páginas. A execução ficou incompleta e não publicou uma nova fila.
- A auditoria consultou amostras e comparou leituras; não chamou o coletor completo nem publicou detalhes, eventos ou ausências.
- Não foram alterados o leitor, a configuração de concorrência nem o banco de produção durante a auditoria.
- As evidências locais registram estrutura, categorias e comparações em memória. Não contêm números de CNPJ, nomes empresariais, protocolos, credenciais, cookies, tokens ou HTML integral.

## Diagnósticos da tentativa cancelada

| Registro | Quantidade | Observação |
|---|---:|---|
| Dados da Empresa / timeout | 20 | Todos em protocolos sem leitura completa válida no cache |
| Identificação / protocolo divergente | 3 | Separados das falhas técnicas; um caso foi confirmado como vinculado na amostra |

Dos 20 casos de empresa, dez já constavam como pendentes em publicação anterior e dez não tinham registro anterior. Eles passam pelo leitor completo, que acessa Dados da Empresa. Os processos com cache completo válido usam a leitura parcial e não precisam abrir essa seção, explicando a concentração das falhas nos casos sem cache.

Os 23 registros eram da primeira tentativa de cada processo. A execução foi cancelada antes da repetição ao final e da classificação final dos vínculos. Não se deve tratar os três registros de identidade como três falhas de acesso.

## Experimentos reais

1. Três processos que apresentaram timeout foram consultados individualmente. Todos permitiram leitura completa, com 12 ou 13 campos de empresa. Os dados existem e o seletor encontrou a estrutura nessas condições.
2. Foram comparadas leituras sequenciais, reutilização da aba, dois detalhes simultâneos e combinação de detalhe completo com atualização parcial. Houve sucesso em várias combinações; em amostras com limite diagnóstico reduzido de oito segundos, também houve timeout em Empresa, com seção aberta, conteúdo sem campos e AJAX ainda ativo. Esses ensaios reduzidos não reproduzem, por si, o limite de 30 segundos da produção.
3. Uma última comparação usou os mesmos 30 segundos por operação das abas de produção. As referências de dois processos foram estabelecidas em sequência. Os CNPJs das referências eram distintos. Na execução simultânea, um processo conservou o CNPJ próprio e retornou o Nome Empresarial do outro. A comparação de nomes normalizou caixa, espaços e Unicode; portanto, a diferença não era apenas formatação.
4. A leitura sequencial posterior do mesmo processo voltou a coincidir com sua referência original.
5. O conteúdo capturado foi comparado com o DOM após o AJAX concluir. As diferenças do ensaio simultâneo permaneceram; não eram somente um instantâneo obtido antes da última requisição terminar.

As comparações usaram impressões digitais com sal temporário apenas em memória. Os valores empresariais e o sal não foram registrados.

**Limite da conclusão:** a interferência de campos foi reproduzida, mas não existe um rastreamento da requisição específica de cada um dos 20 timeouts originais. Não é possível afirmar que todos tenham exatamente o mesmo mecanismo causal. Eles precisam ser retestados em sequência após a correção prioritária.

## Fragilidades identificadas no código

### Concorrência sem isolamento demonstrado no site real

O pool permite duas páginas simultâneas na mesma sessão autenticada. Separar os objetos Page e associar os resultados pela ordem correta não impede que o próprio SIGFÁCIL devolva ou apresente campos influenciados pela outra página. A conferência do REDESIM do detalhe também não detectou a mistura observada dentro de Dados da Empresa.

Referências: `src/collector/browser.ts`, criação e uso do pool; `src/collector/collector.ts`, agendamento em pares.

### Estado visual e conclusão dos dados são tratados juntos

O leitor genérico usa a visibilidade de um seletor que exige campos já carregados (`:has(dl)`) para decidir se deve abrir a seção. Dados da Empresa não usa a espera de AJAX específica já aplicada a Exigência. O timeout registrado não informa se o problema ocorreu no clique, na espera pela estrutura ou no carregamento dos valores.

Referências: `src/collector/browser.ts`, função `section` e chamada da seção de empresa em `readDetail`.

### Falha em Empresa bloqueia os campos essenciais do painel

Na leitura completa, Empresa é lida antes de Exigência, Histórico e Atribuições. Uma falha em Empresa encerra o detalhe antes de verificar essas outras seções. Assim, uma indisponibilidade de cadastro impede obter a movimentação necessária ao cálculo da espera.

### Cancelamento não preserva os detalhes completos como progresso reutilizável

Os diagnósticos ficam persistidos, mas os resultados dos detalhes permanecem em memória até a publicação conjunta. Cancelar conserva a fila anterior e perde o avanço da leitura dos novos detalhes. Uma nova tentativa precisa voltar a ler os casos sem cache. Isso é uma característica do desenho atual, não uma falha comprovada do SIGFÁCIL.

### Parsing do histórico tem um caso adicional não coberto

Em uma página de referência que já tinha detalhe salvo, foi observada falha de formato no Histórico: a última linha selecionada tinha apenas um valor numérico, sem timestamp. Esse achado é adicional e não explica os 20 timeouts em Empresa do run 22. É necessário distinguir linhas auxiliares das movimentações ou sinalizar a data indisponível da movimentação real sem perder as outras seções. Não se deve escolher silenciosamente uma movimentação mais antiga só porque tem data válida.

## Solução recomendada, por ordem

1. **Serializar toda a leitura na sessão autenticada.** Uma navegação de detalhe por vez, incluindo abertura das seções e conclusão de suas requisições. O bloqueio precisa valer também para releituras e chamadas internas; mudar apenas o número anunciado de concorrência deixa outros caminhos expostos. Manter cache de arquivos estáticos, atualização parcial e extração em lote.
2. **Validar a associação entre as seções.** Conferir a coerência dos identificadores disponíveis no contexto do próprio processo e do evento. Recusar combinações incompatíveis. O teste real de dois protocolos alternados precisa demonstrar que os campos mantêm a referência individual de cada um.
3. **Revisar a sincronização por seção.** Distinguir seção fechada, seção aberta carregando, conteúdo completo e vazio explicitamente confirmado. Esperar a requisição e os campos esperados. Registrar em qual ação ocorreu o timeout, estado do AJAX e status HTTP quando disponível, sem dados de sessão. Empresa ausente não pode ser presumida vazia pelo mesmo critério autorizado para Vinculados.
4. **Permitir progresso por seção.** Uma falha de Empresa deve deixar essa seção pendente e permitir a leitura validada de Exigência, Histórico e Atribuições. Datas e indicadores de completude precisam distinguir leitura parcial de leitura completa válida.
5. **Guardar detalhes validados em área de retomada.** Preservar progresso reutilizável sem publicar uma fila incompleta nem avançar ausências. Antes de reutilizar como dados fixos, exigir identidade e completude comprovadas. Conferir a procedência de leituras completas feitas em paralelo e revalidar as que forem necessárias, preservando o histórico original.
6. **Validar antes de repetir o levantamento completo.** Criar testes com estado compartilhado entre duas páginas, AJAX atrasado e linha de histórico sem timestamp; testar uma pequena amostra dos casos afetados em sequência; só então executar uma atualização manual completa. Manter a automação desativada.

## Evidências locais

- `data/diagnostics/audit-company-2026-12-28.json`: amostra isolada e estrutura anonimizada.
- `data/diagnostics/audit-pool-2026-12-28.json`: comparação inicial do pool.
- `data/diagnostics/audit-pool-integrity-2026-12-28.json`: comparação de campos e recuperação sequencial.
- `data/diagnostics/audit-pool-confirmation-2026-12-28.json`: comparação por identificadores.
- `data/diagnostics/audit-company-stability-2026-12-28.json`: comparação do resultado com o DOM após AJAX.
- `data/diagnostics/audit-company-production-timeout-2026-12-28.json`: reprodução com timeout de produção e comparação individual do nome empresarial.

Os testes automatizados anteriores demonstravam a associação dos objetos e resultados do coletor, mas as páginas sintéticas não reproduziam a interferência observada no SIGFÁCIL real. A correção precisa acrescentar esse cenário à verificação.

## Implementação e validação posterior

O usuário autorizou as correções e proibiu novas leituras simultâneas. A implementação passou a usar uma aba de detalhes e fila compartilhada por sessão para listagem, navegação e releituras. A empresa é conferida com o nome independente da listagem e identificadores comparáveis. Seções são lidas de forma independente, com estados e datas próprios; conteúdo desconhecido fica pendente. Diagnósticos registram ação e status HTTP quando disponível. Dados validados ficam em uma área de retomada sem publicar uma fila incompleta. O cache fixo anterior exige revalidação.

Validação automatizada: 91 testes unitários, 49 testes de navegador e build/typecheck aprovados. O teste de backend sintético com estado compartilhado confirma que chamadas concorrentes à fonte são enfileiradas, inclusive entre duas fontes na mesma sessão, sem leitura simultânea de processos. Esse cenário não foi repetido em paralelo no sistema real após a proibição do usuário.

Piloto real sequencial: quatro dos cinco processos amostrados ainda estavam na fila. As seis leituras (quatro processos e repetição de dois) validaram Empresa, Exigência, Histórico, Atribuições e estado de vínculos, sem falhas; os identificadores da empresa permaneceram iguais nas repetições. A evidência agregada está em `data/diagnostics/sequential-pilot-2026-12-28.json`. A amostra não comprova a leitura de toda a fila. Após o piloto, a coleta manual completa 23 foi iniciada no painel; consultar o contexto de retomada e o banco para seu resultado. Nenhuma automação foi habilitada.
