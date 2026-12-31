---
name: monitorar-fila-sigfacil
description: Implementar, revisar ou testar o coletor e o painel PWA da fila Aguardando Análise Singular no SIGFÁCIL da JUCEPI. Usar para autenticação, paginação, vínculos, detalhes, calendário de expediente, atribuições, indicadores e histórico da fila.
---

# Monitorar a fila de análise singular no SIGFÁCIL

## Configuração e autenticação

- A administração é feita por `/dados-config`, digitando o endereço completo no navegador. Não adicionar links de entrada para essa página no painel.
- URLs, usuário, senha, intervalo automático e calendário são salvos no SQLite e aplicados sem reinício. `config/painel.json` fornece apenas valores iniciais neutros: atualização manual e nenhum feriado específico. Preservar configurações já salvas no banco.
- O fuso do cálculo é sempre `America/Fortaleza`. Não oferecer seleção de outro fuso.
- A coleta pelo painel usa Playwright headless, sessão não persistente e credenciais recuperadas no servidor. A CLI administrativa mantém login manual em navegador visível; não impor esse fluxo à atualização pela interface.
- Credenciais são cifradas com AES-256-GCM. A chave fica fora do banco, em arquivo privado com permissão `0600`; no Docker, persiste em volume separado. Nunca colocar senha, chave, cookies, sessão ou dados reais em código, logs, fixtures, capturas ou repositório. A API de configuração pode retornar o usuário e a existência da senha, mas nunca seu valor; senha vazia no formulário preserva a cadastrada.
- Validar HTTPS, origem do formulário e destino da consulta antes de enviar credenciais. Não expor erros brutos do Playwright que possam incluir valores de campos. Se o login manual funcionar e o container falhar antes de abrir o site, verificar DNS e conectividade antes de atribuir a falha à senha.
- A página administrativa e sua API não possuem autenticação própria. Preservar a orientação para restringir `/dados-config` e `/api/config` por gateway autenticado ou rede administrativa.

## Consulta da fila

1. Usar a URL de listagem configurada na mesma sessão autenticada. Aplicar **Status = Aguardando Análise Singular** e **Protocolado = Sim**, deixando os demais filtros vazios.
2. Ler protocolo e endereço do link, nome empresarial, data de protocolo, status e responsável em **Atribuído**. Preservar protocolos como texto. Resolver URLs relativas e validar a origem antes de navegar.
3. Percorrer as páginas em sequência pelo botão **Próxima**, aguardando mudança verificável dos resultados. Não fixar o total ou a quantidade de páginas: o cenário de demonstração contém 70 registros, mas a fila real pode variar durante a leitura.
4. Aceitar mudanças no total e protocolos repetidos entre páginas; deduplicar pelo protocolo, prevalecendo a última ocorrência observada. Página integralmente repetida, status inesperado, erro de acesso ou paginação inválida tornam a consulta incompleta. Aceitar zero somente com confirmação explícita de pesquisa vazia concluída.
5. Manter a listagem isolada da aba de detalhes. Processar detalhes em sequência na mesma sessão, respeitando o cancelamento e os limites do coletor. Falhas individuais recebem uma tentativa adicional ao fim da passagem; sessão expirada ou indisponibilidade geral interrompem a operação.
6. Publicar apenas listagens completas, substituindo integralmente a fila anterior. Protocolos ausentes saem imediatamente. Consulta vazia confirmada esvazia a fila; falha de listagem ou cancelamento preserva a última publicação válida.

## Detalhes e vínculos

| Seção | Regras de leitura |
| --- | --- |
| Dados do Processo | Conferir identidade pelo protocolo REDESIM e ler os campos observados. Distinguir status da entidade de registro de status geral do processo. |
| Dados da Empresa | Expandir quando necessário. Distinguir campos lidos, seção vazia confirmada e falha de leitura. |
| Exigência | **Não abrir nem coletar.** Preservar registros históricos já existentes; não reativar essa leitura ao ajustar o coletor. |
| Histórico de Andamento do Processo | Usar a última linha exibida antes de Atribuições, preservando o tipo de movimentação e o timestamp. A posição exibida determina a linha, inclusive para Conferido em. |
| Atribuições | Ler a última atribuição exibida e sua data, quando disponível. O responsável atual do painel continua vindo da listagem. |
| Processos Vinculados | Confirmar a relação explícita e a identidade do principal presente na fila. Um vinculado mantém seu próprio protocolo e não recebe cópia do detalhe do principal. |

Dados fixos validados podem ser reaproveitados; atualizações seguintes consultam Histórico e Atribuições. Preservar estados e datas de leitura de cada seção. Falha parcial mantém seções válidas, indica o reaproveitamento e permite releitura isolada. Divergência de protocolo sem principal válido fica em avaliação de vínculos, não como outro principal confirmado.

## Espera e indicadores

- Interpretar timestamps `dd/MM/yyyy HH:mm:ss` em Fortaleza e preservar o instante e o fuso. Usar o horário do servidor e o avanço monotônico do navegador; alterações no relógio local não devem distorcer a espera.
- Somar somente a interseção da espera com o expediente configurado. Pausar fora do horário, nos dias da semana ignorados e nas datas excluídas. Movimentações fora do expediente começam a contar na próxima abertura válida.
- Com expediente 08h–18h e fins de semana ignorados, sexta às 16h acumula 2h até as 18h e chega a 4h na segunda às 10h. Se segunda for feriado, retoma na terça às 8h.
- Processos que ainda não chegaram ao primeiro expediente ficam em **Processos aguardando expediente**. Processos que já acumularam espera permanecem na fila principal durante pausas do calendário.
- Datas ausentes, inválidas ou futuras são indisponíveis e não entram nos agregados de espera. Informar cobertura. O analista atual vem da listagem; vazio ou espaços significam **Sem analista atribuído**. Sinalizar divergência de atribuição sem trocar a referência do responsável.
- O total bruto conta todos os protocolos. Os demais indicadores e gráficos contam a fila principal, uma vez por conjunto principal/vinculados. Excluir vinculados, avaliações e quem ainda aguarda o primeiro expediente desses agregados.
- Aplicar o mesmo calendário a indicadores, filtros, ordenação, gráficos e histórico. Comparar apenas publicações completas para eventos de entrada, saída, retorno e troca de analista. Saída do filtro não prova deferimento ou análise concluída. Não presumir SLA nem produtividade individual.

## Atualização e interface

- Intervalo vazio mantém atualização manual. Inteiro positivo em minutos agenda a coleta no servidor, mesmo sem navegador aberto. O primeiro disparo ocorre após o intervalo; disparos com coleta ativa são ignorados. A demonstração não consulta o SIGFÁCIL automaticamente.
- Não salvar configurações durante uma coleta ativa. Cancelar deve encerrar a sessão e preservar a fila publicada. Manter recuperação segura de bloqueios após reinício.
- A navegação mantém os itens na mesma linha, com e sem **Outros processos**, sem quantitativos nos itens Fila de processos e Outros processos. Validar telas de 320 a 1440px.
- No gráfico de carga × espera, manter eixo vertical em passos de 4h desde `00h`, sem minutos, e horizontal em passos de 2 processos.
- O service worker guarda apenas os recursos públicos da interface. Não cachear API, dados dos processos, credenciais ou página administrativa. Offline, informar indisponibilidade da API sem apresentar uma fila antiga do cache.

## Verificação

Usar apenas empresas, pessoas e protocolos inequivocamente fictícios, com prefixo `DEMO`. Configurações, bancos, chaves e caminhos de credenciais de testes e capturas devem ser temporários e independentes da instalação real. Para testes unitários, usar `PANEL_CONFIG_FILE=tests/fixtures/painel.settings.json`; a configuração de navegador também isola banco e chave.

Cobrir paginação variável, deduplicação, vazio confirmado, sessão expirada, página repetida, falhas parciais, cancelamento, retomada, múltiplas movimentações, identidade, vínculos, atribuições divergentes, calendário, feriados, início fora do expediente, relógio do servidor e PWA offline. Comparar a interface antes e depois de refatorar CSS. Validar autenticação real somente em sessão autorizada, sem expor segredos nem coletar fora do escopo.
