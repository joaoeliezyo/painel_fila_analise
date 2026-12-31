# Configurações do painel

A administração é feita pela página **`/dados-config`**. Digite o endereço completo no navegador, por exemplo `http://localhost:3001/dados-config`. Não há links de navegação para essa página no painel.

## Formulário

- **URL de login** e **URL de consulta da fila**: HTTPS sem credenciais ou fragmentos. A consulta deve estar em `/sigfacil/`. Links dos detalhes continuam sendo extraídos da listagem e validados na mesma origem.
- **Usuário** e **senha**: usados pelo servidor para autenticar no SIGFÁCIL. A senha não é devolvida ao navegador. Deixar o campo de senha vazio preserva a senha cadastrada.
- **Intervalo em minutos**: vazio desativa a coleta automática; um inteiro positivo (por exemplo, 30) agenda a coleta mesmo sem navegador aberto. O primeiro disparo ocorre após o intervalo contado a partir do salvamento ou da inicialização do servidor. Disparos com outra coleta em andamento são ignorados. No modo de demonstração não há coleta automática.
- **Horário inicial** e **horário final**: expediente dentro do mesmo dia, sem pausa para almoço. O fuso é sempre **America/Fortaleza**, sem opção de alteração.
- **Calendário**: os botões dos dias da semana ignoram esse dia em todas as semanas. Clicar em uma data exclui somente aquela data. As datas específicas aparecem em uma lista e podem ser removidas individualmente. Nenhum feriado é presumido automaticamente.

Ao salvar, as configurações entram em vigor imediatamente, incluindo o reagendamento da coleta e o cálculo da espera. O botão manual continua disponível. Enquanto uma coleta estiver em andamento, o salvamento é recusado para manter a consistência dos dados.

Uma movimentação na sexta às 16h, com expediente 08h–18h e fins de semana ignorados, acumula 2h até as 18h. A contagem fica em 2h até segunda às 8h e chega a 4h na segunda às 10h. Se segunda for feriado, só retoma terça às 8h. Uma movimentação fora do expediente começa a contar apenas na abertura do próximo dia válido. A base continua sendo a **última movimentação** do processo.

Indicadores, faixas, filtros, ordenação, gráficos e histórico usam o mesmo calendário. Alterá-lo recalcula os tempos históricos apresentados, preservando os registros originais. Processos que ainda não atingiram seu primeiro expediente ficam em **Processos aguardando expediente**. Quem já acumulou espera permanece na fila principal, com a contagem pausada fora do expediente.

## Persistência e proteção das credenciais

As configurações e as credenciais cifradas ficam na tabela `runtime_settings` do banco SQLite. O banco e a chave precisam persistir após reinícios e recriações de containers.

As credenciais são protegidas com **AES-256-GCM**, usando um nonce aleatório em cada gravação. A chave é gerada pelo servidor, não é enviada ao navegador e fica em arquivo com permissão `0600`. No Docker, o caminho é `/app/keys/painel.key`, em volume **separado** do banco (`painel-keys`). Fora do Docker, o padrão é `keys/painel.key` junto ao diretório do banco; `PANEL_KEY_FILE` pode selecionar outro caminho privado.

Proteja e faça backup da chave separadamente. Sem a chave original não é possível recuperar as credenciais cifradas. Administradores com acesso ao servidor, à chave e ao banco podem ler as credenciais; criptografia em repouso não protege contra acesso administrativo ao processo em execução.

O arquivo legado `.auth/credentials.json` (ou `SIGFACIL_CREDENTIALS_FILE`) é usado somente enquanto não houver credenciais cifradas. Na inicialização do servidor, credenciais legadas válidas são migradas para o armazenamento protegido se não houver coleta em andamento. O salvamento do formulário também realiza essa migração, se necessária. As stacks principal e local iniciam sem arquivo de credenciais em texto aberto; preencha o formulário. Para importar uma instalação legada, monte temporariamente o arquivo somente para leitura no caminho indicado por `SIGFACIL_CREDENTIALS_FILE`, reinicie o servidor e confirme o cadastro protegido. Em seguida, remova essa montagem, recrie o container e remova o arquivo legado. O servidor não exclui arquivos de importação automaticamente.

A página e a API usam `Cache-Control: no-store`. A página recebe `noindex, nofollow` e não é armazenada pelo service worker. A senha não vai para a API da fila, localStorage ou logs de requisição.

**A aplicação continua sem autenticação administrativa própria.** Uma rota sem links não é um controle de acesso. Restrinja **a página `/dados-config` e a API `/api/config`** com autenticação no gateway, VPN ou rede administrativa, e use HTTPS ao acessar remotamente. Não publique esses caminhos de administração abertamente.

## Arquivo de inicialização e seletores

`config/painel.json` fornece somente valores iniciais neutros, quando ainda não há configurações salvas no banco: atualização manual, expediente 08h–18h, sábado e domingo ignorados e nenhum feriado específico. `PANEL_CONFIG_FILE` seleciona outro arquivo inicial. Depois do primeiro salvamento pela página, os valores persistidos têm precedência e dispensam editar o arquivo ou reiniciar o container.

O formato inicial continua aceitando `autoUpdateMinutes: ""`, dias da semana em `excludedWeekdays` (0 domingo a 6 sábado) e feriados em `dd/mm/aa`, `(dd-dd)/mm/aa` ou `(dd,dd,dd)/mm/aa`, com anos 2000–2099. O fuso precisa ser Fortaleza. A página apresenta as datas em calendário, sem exigir a digitação desses formatos.

`selectors.login.json` e `selectors.sigfacil.json` continuam responsáveis pelos seletores técnicos. Se a origem da URL da consulta mudar e já houver coletas no banco, o sistema recusa a troca para evitar misturar fontes distintas. Nesse caso, configure um banco separado para a nova origem.
