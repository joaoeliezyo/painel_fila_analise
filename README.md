# Painel da fila de análise singular — JUCEPI

Painel para identificar lentidão na fila **Aguardando Análise Singular** do SIGFÁCIL e apoiar a distribuição dos processos entre analistas. Reúne volume, tempo desde a última movimentação, responsáveis e detalhes dos protocolos encontrados na última consulta.

As atualizações são manuais por padrão. Acesse `/dados-config` diretamente no navegador para informar o intervalo de coleta, URLs, credenciais e calendário. Intervalo vazio mantém apenas o botão **Atualizar dados**; consulte [config/README.md](config/README.md). Carga e espera apoiam a decisão da diretoria; não medem produtividade individual nem estabelecem um SLA.

## Interface

**Todas as capturas abaixo usam dados fictícios.** Foram geradas em um container temporário com 70 protocolos `DEMO`, empresas e analistas de demonstração, sem acessar o SIGFÁCIL ou o banco real. O cenário tem 60 processos na fila principal, 6 vinculados e 4 aguardando expediente. As capturas mostram o menu em uma única linha, com **Outros processos** sem quantitativo. A referência é 29/12/2026 às 07h30 em Fortaleza, com expediente das 08h às 18h, fins de semana ignorados e 25/12 como feriado.

### Indicadores e gráficos

![Visão geral em desktop com indicadores e quatro gráficos preenchidos com dados fictícios](docs/screenshots/visao-geral-desktop.png)

### Fila de processos

Busca, filtros e acesso aos detalhes na mesma tabela. Nesta captura, a busca reduz a fila principal de 60 para nove processos; sem filtro, a paginação exibe até 20 por página. Os outros dez protocolos aparecem nas filas auxiliares.

![Tabela da fila filtrada por empresas fictícias, com analistas e tempos de espera](docs/screenshots/fila-desktop.png)

<details>
<summary>Ver vinculados, entradas fora do expediente, detalhes e versão móvel</summary>

### Processos vinculados

Seis protocolos fictícios vinculados a três principais, com referência navegável para a análise conjunta. Eles não são contados como novas unidades nos indicadores de espera.

![Seis processos fictícios vinculados, com seus respectivos principais](docs/screenshots/processos-vinculados-desktop.png)

### Entradas fora do expediente

Quatro processos recebidos após as 18h ou antes das 08h aguardam a abertura das 08h de 29/12, ainda com espera em zero. A tabela principal também inclui exemplos recebidos em domingo e feriado, cuja contagem começou no expediente válido seguinte.

![Processos fictícios recebidos fora do horário configurado, aguardando expediente com espera em zero](docs/screenshots/aguardando-expediente-desktop.png)

### Detalhes do processo

![Modal de detalhes de um processo fictício, com movimentação, atribuição e dados da empresa](docs/screenshots/detalhes-desktop.png)

O detalhe do principal mostra seus vinculados; o detalhe do vinculado explica a análise conjunta e permite acessar o principal.

![Detalhe do protocolo fictício vinculado DEMO00000061 e sua relação com o principal DEMO00000001](docs/screenshots/vinculado-detalhes-desktop.png)

### Versão móvel

<img src="docs/screenshots/visao-geral-mobile.png" alt="Interface móvel com dados fictícios, indicadores e gráfico por analista" width="390" />

<img src="docs/screenshots/aguardando-expediente-mobile.png" alt="Fila fictícia de processos aguardando expediente em tela móvel, com rolagem horizontal da tabela" width="390" />

</details>

As imagens e o procedimento de captura estão em [docs/screenshots](docs/screenshots/README.md). O script [capture-screenshots.mjs](scripts/capture-screenshots.mjs) cria seu próprio banco temporário e bloqueia navegações externas.

## Executar com Docker

Requer Docker com Docker Compose. A imagem inclui **Node.js 24, Chromium e a interface compilada**; não é necessário instalar Node ou Chrome no computador para executar o painel dessa forma.

Execute os comandos na raiz do projeto.

### 1. Preparar o banco e as credenciais locais

```bash
mkdir -p data .auth
chmod 700 data .auth
# Cria o modelo somente se ainda não existir; preserva credenciais já configuradas.
[ -f .auth/credentials.json ] || install -m 600 config/credentials.example.json .auth/credentials.json
```

O arquivo local acima é apenas uma compatibilidade da stack local e pode permanecer com os campos vazios. Cadastre usuário, senha, URLs e calendário em `/dados-config` depois de iniciar o serviço. Credenciais legadas válidas são migradas automaticamente para o armazenamento criptografado; a senha cadastrada pelo formulário não é devolvida ao navegador.

### 2. Configurar o Compose

Crie um arquivo `.env` com:

```dotenv
COMPOSE_FILE=compose.yaml:compose.local.yaml
COMPOSE_PROJECT_NAME=painel-fila-analise
PANEL_ORIGIN=http://localhost:3001
```

O complemento `compose.local.yaml` monta `./data`, o arquivo inicial `./config/painel.json` e as credenciais legadas de `./.auth/credentials.json`. O banco e as configurações salvas permanecem em `data/real.sqlite`; a chave de criptografia fica no volume separado `painel-keys`. Encerre qualquer servidor Node local que esteja usando esse banco antes de iniciar o container.

O Compose usa os resolvedores DNS `1.1.1.1` e `8.8.8.8`. Em redes que exigem DNS interno, defina `PANEL_DNS_PRIMARY` e `PANEL_DNS_SECONDARY` no `.env` com os endereços da organização.

### 3. Iniciar e acompanhar

```bash
docker compose up -d --build --wait
docker compose ps
docker compose logs --tail=100 painel
```

Abra **http://localhost:3001**. O container deve aparecer como `healthy`; o healthcheck usa `/api/health` e não inicia uma coleta. Acesse `/dados-config` digitando o endereço completo na barra do navegador para conferir as configurações e cadastrar o acesso. Depois, use **Atualizar dados** ou o intervalo automático configurado para consultar a fila.

Para interromper:

```bash
docker compose down
```

Após alterar código ou imagens em `public/`, execute novamente `docker compose up -d --build --wait` e recarregue a página. O build versiona as URLs dos favicons, dos ícones de instalação e do manifesto pelo conteúdo.

Para implantação em outro servidor, Portainer, registry, proxy HTTPS e backup, consulte [Docker e Portainer](docs/DOCKER.md). A stack sem o complemento local utiliza volumes Docker separados para SQLite e para a chave e permite cadastrar as credenciais pelo formulário, sem preparar um arquivo de senha no host.

## Configurar pelo navegador

Digite `http://localhost:3001/dados-config` na barra de endereço. A página não possui links de entrada no painel. Em outra instalação, use a origem correspondente, mantendo o caminho `/dados-config`.

| Campo | Como funciona |
| --- | --- |
| URLs de login e consulta | Devem usar HTTPS. A URL de consulta precisa ter caminho iniciado por `/sigfacil/`. |
| Usuário e senha | Credenciais utilizadas pelo servidor para entrar no SIGFÁCIL. Deixar a senha vazia mantém a senha já cadastrada. |
| Intervalo em minutos | Vazio mantém somente a atualização manual. Um inteiro positivo, como `30`, habilita a coleta automática, mesmo sem navegador aberto. |
| Horário inicial e final | Define o expediente no mesmo dia. O fuso é sempre **America/Fortaleza**, sem opção de alteração. |
| Dias da semana no calendário | Selecionar um dia, como sábado, exclui todas as suas ocorrências da contagem. |
| Datas específicas no calendário | Selecionar uma data exclui somente aquele dia. Use para feriados e outras suspensões; nenhum feriado é presumido automaticamente. |

Clique em **Salvar configurações** para aplicar as alterações imediatamente, sem reiniciar ou reconstruir o container. A configuração fica no SQLite e é preservada após reinícios. O arquivo `config/painel.json` fornece os valores iniciais; depois de persistida a configuração, as alterações devem ser feitas pela página.

A primeira coleta automática acontece após o intervalo contado a partir do salvamento ou da inicialização do servidor. Se já houver uma coleta em andamento, o disparo é ignorado. O calendário restringe o cálculo da espera, não os horários da coleta. O botão **Atualizar dados** continua disponível; durante uma coleta, o salvamento das configurações fica bloqueado. A demonstração não realiza coleta automática no SIGFÁCIL.

Com expediente das 08h às 18h e fins de semana ignorados, uma movimentação na sexta às 16h soma **2h** até as 18h. Na segunda às 10h, a espera chega a **4h**. Se segunda for feriado, a contagem retoma apenas na terça às 8h. Movimentações fora do expediente começam a contar na próxima abertura válida. Indicadores, filtros, ordenação, gráficos e histórico usam esse calendário.

As credenciais são criptografadas com **AES-256-GCM**. A senha não é devolvida ao formulário; a chave fica em `/app/keys/painel.key`, no volume `painel-keys`, com permissão `0600`. Credenciais legadas válidas são migradas na inicialização quando não há coleta em andamento. O arquivo legado é preservado; após validar a migração, o operador pode remover o arquivo e sua montagem.

**Preserve o banco e a chave original nos backups.** Sem a chave, as credenciais criptografadas não podem ser recuperadas. Não use `docker compose down -v` para uma parada normal, pois essa opção remove os volumes. Administradores com acesso ao banco e à chave ainda podem ler as credenciais. Consulte os detalhes de persistência em [config/README.md](config/README.md).

## Testar com dados fictícios

Com a imagem já construída, é possível abrir uma demonstração separada, sem credenciais ou montagem do banco real:

```bash
docker run --rm --init --shm-size=1g --name painel-fila-demo \
  -p 127.0.0.1:3003:3001 \
  -e SIGFACIL_PROFILE=demo \
  -e DATABASE_PATH=/tmp/demo.sqlite \
  -e ALLOWED_ORIGINS=http://localhost:3003,http://127.0.0.1:3003 \
  painel-fila-analise:local
```

Abra **http://localhost:3003** e clique em **Atualizar dados**. A demonstração usa 70 protocolos fictícios, identifica o modo no cabeçalho e oferece outros cenários em **Sobre os dados**. `Ctrl+C` encerra o container; os dados dessa demonstração são temporários.

## Recursos e regras do painel

| Recurso | Comportamento |
| --- | --- |
| Navegação | Itens alinhados em uma única linha. **Fila de processos** e **Outros processos** não exibem quantitativos no menu; o posicionamento se adapta quando **Outros processos** aparece. |
| Indicadores | Total de protocolos, processos sem analista, maior espera e mediana. O KPI de limite só aparece quando `WAIT_LIMIT_HOURS` está configurado. |
| Gráficos | Processos por analista, carga × espera por analista, distribuição da espera e os dez processos com maior espera. |
| Eixos de carga × espera | Eixo vertical de 4 em 4 horas, começando em `00h`, sem minutos; eixo horizontal de 2 em 2 processos. |
| Seleção de analista | Clicar no nome ou ponto do gráfico filtra a tabela principal, limpa os filtros anteriores e retorna à primeira página. |
| Tabela | Ordenação por maior espera, busca por protocolo/empresa e 20 processos por página. Faixa de espera e atribuição ficam em **Mais filtros**. |
| Detalhes | Resumo, última movimentação, última atribuição e dados do processo e da empresa. Cabeçalho e acesso ao SIGFÁCIL permanecem visíveis durante a rolagem. |
| Atualização | Horário da última consulta válida no cabeçalho. Falhas mudam a cor do indicador e exibem motivo e horário ao passar o cursor ou focá-lo. |
| Informações auxiliares | Critérios, diagnósticos e simulações em **Sobre os dados**; filas auxiliares em **Outros processos**, quando houver registros. |

**A fila publicada é substituída integralmente a cada consulta concluída.** Protocolos ausentes saem imediatamente da tabela e dos indicadores. Uma consulta vazia confirmada esvazia a fila. Falha de listagem ou cancelamento preserva a última consulta válida.

O **Total na fila** conta todos os protocolos encontrados. Os demais indicadores de espera e os gráficos consideram somente a fila principal, contando cada conjunto principal/vinculados uma vez. Processos vinculados, vínculos em avaliação e processos aguardando expediente ficam nas respectivas filas auxiliares.

A espera começa na **última linha exibida no Histórico de Andamento do Processo**, inclusive quando a movimentação se chama **Conferido em**. O responsável atual vem de **Atribuído** na listagem. Datas ausentes, inválidas ou futuras ficam como **Indisponível** e não entram nos agregados de espera.

A referência de horário vem do servidor. O fuso é sempre Fortaleza. Os horários de expediente, os dias da semana ignorados e os feriados são definidos em `/dados-config`. A espera soma somente as horas dentro desse calendário, a partir da última movimentação. Processos que ainda não chegaram ao primeiro expediente ficam em **Processos aguardando expediente**. A interface avisa quando a última lista válida tem mais de três horas.

## Coleta e configuração

O filtro da consulta é **Aguardando Análise Singular · Protocolado: Sim**. Configure os destinos e as credenciais em `/dados-config`. Os arquivos técnicos [selectors.login.json](config/selectors.login.json) e [selectors.sigfacil.json](config/selectors.sigfacil.json) definem os campos de autenticação e os seletores usados na leitura das páginas.

A autenticação ocorre em segundo plano. As páginas e os detalhes são lidos em sequência; protocolos repetidos entre páginas são deduplicados, prevalecendo a última ocorrência observada. Falhas individuais recebem uma tentativa adicional ao fim da passagem. Sessão expirada e indisponibilidade geral interrompem a operação.

Processos novos recebem leitura completa. Para processos com dados fixos já validados, as atualizações consultam Histórico e Atribuições. Cada seção registra sua própria data e estado; dados anteriores válidos podem ser preservados e sinalizados quando uma releitura falha. **A seção Exigência não é aberta nem coletada.** Registros históricos existentes são preservados.

**Ler detalhes pendentes** retoma leituras sem refazer a lista. **Cancelar atualização** encerra a operação e mantém a fila publicada. A recuperação após reinício distingue processos encerrados de PIDs reutilizados em containers. A conferência de vínculos exige um principal válido presente na consulta e uma associação explícita, sem copiar o detalhe do principal para o vinculado.

| Configuração | Finalidade |
| --- | --- |
| `SIGFACIL_PROFILE` | `real` por padrão; `demo` utiliza somente dados fictícios. |
| `DATABASE_PATH` | Caminho do SQLite. Coleta real e demonstração exigem bancos separados. |
| `SIGFACIL_CREDENTIALS_FILE` | Arquivo legado de credenciais, usado enquanto não houver credenciais criptografadas no banco. |
| `PANEL_CONFIG_FILE` | Valores iniciais antes do primeiro salvamento pela página; padrão `config/painel.json`. |
| `PANEL_KEY_FILE` | Chave privada de proteção das credenciais; no Docker, `/app/keys/painel.key`. |
| `SIGFACIL_URLS_FILE` | Compatibilidade com arquivo antigo contendo somente URLs. |
| `SIGFACIL_LOGIN_SELECTORS` / `SIGFACIL_SELECTORS` | Mapas alternativos de autenticação e leitura. |
| `TZ` | Fuso dos logs do container. O cálculo da espera usa sempre `America/Fortaleza`. |
| `PANEL_DNS_PRIMARY` / `PANEL_DNS_SECONDARY` | DNS do container no Compose; padrões `1.1.1.1` e `8.8.8.8`. |
| `WAIT_LIMIT_HOURS` | Limite opcional em horas. Sem valor, nenhum SLA é presumido. |
| `HOST` / `PORT` | Escuta do servidor; na execução direta, o padrão é `127.0.0.1:3001`. |
| `ALLOWED_ORIGINS` | Origens adicionais autorizadas a enviar comandos, separadas por vírgulas. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Executável alternativo do Chromium/Chrome. |

O Compose carrega `.env` para configurar a stack. **`npm start` não carrega `.env` automaticamente**; na execução direta, defina as variáveis no shell. Consulte [.env.example](.env.example), [config/README.md](config/README.md) e [validação da coleta real](docs/COLETA_REAL.md) para mais detalhes.

## Desenvolvimento e execução sem Docker

Requer Node.js **24.11 ou superior**, npm e Chromium para a coleta autenticada. [.nvmrc](.nvmrc) indica a versão de Node. SQLite é fornecido pelo módulo `node:sqlite`, sem servidor de banco separado.

```bash
npm ci
npx playwright install --with-deps chromium
npm run build
npm start
```

Abra **http://127.0.0.1:3001** e cadastre o acesso e o calendário digitando `http://127.0.0.1:3001/dados-config` na barra do navegador. Fora do Docker, a chave fica por padrão no subdiretório `keys/` junto ao diretório do banco; `PANEL_KEY_FILE` permite escolher outro local privado. Se houver Chrome em `/opt/google/chrome/chrome`, o coletor pode utilizá-lo quando o navegador gerenciado não estiver disponível. Também é possível indicar outro executável pela variável correspondente.

Para desenvolvimento com recarga automática da interface, execute `npm run dev` e abra **http://127.0.0.1:5173**. API e build de produção usam 3001. Evite iniciar o servidor local e o container com o mesmo banco.

Para demonstração nativa, com banco separado:

```bash
DATABASE_PATH=data/demo.sqlite npm run demo
SIGFACIL_PROFILE=demo DATABASE_PATH=data/demo.sqlite npm start
```

### Comandos administrativos

```bash
npm run collect                       # Abre o navegador para login manual; confirmação no terminal
npm run collect -- --retry PROTOCOLO   # Releitura de um protocolo
npm run collect -- --verify            # Coleta com conferência independente
npm run benchmark:collection -- optimized
```

O benchmark faz uma coleta real e atualiza o banco configurado; seus relatórios são gerados em `data/benchmarks/`. A opção `--full` força a leitura completa. Para encerrar um bloqueio legado, use `npm run collect -- recover` **somente após confirmar que nenhum coletor está ativo**.

## Testes

Após instalar as dependências:

```bash
npm run typecheck
PANEL_CONFIG_FILE=tests/fixtures/painel.settings.json npm test
npm run build
PANEL_CONFIG_FILE=tests/fixtures/painel.settings.json npm run test:e2e
```

O arquivo de configuração sintético mantém os testes independentes do calendário e do intervalo usados na instalação real. Os testes de navegador usam dados sintéticos, banco e chave temporários exclusivos. A API de testes escuta na porta **3002**; `E2E_PORT` permite escolher outra porta. Capturas de testes ficam em `test-results/`, fora do Git. As imagens do README ficam em `docs/screenshots/` e são versionadas.

Para validar uma imagem Docker construída:

```bash
node scripts/smoke-docker.mjs painel-fila-analise:local
```

O teste cria e remove sua própria stack temporária com dados fictícios, verificando healthcheck, origens, Chromium, interface, persistência e recuperação de bloqueios. Não acessa o SIGFÁCIL nem o banco real.

## Diagnosticar falhas de acesso ao SIGFÁCIL

Se o login manual funcionar, mas a atualização do painel falhar antes de carregar a autenticação, verifique a resolução DNS dentro do container:

```bash
docker compose exec -T painel node --input-type=module -e 'import dns from "node:dns/promises"; console.log(await dns.lookup("autenticacao.piauidigital.pi.gov.br"));'
```

Erros como `EAI_AGAIN` indicam falha de resolução de nomes e podem impedir o acesso antes do envio das credenciais. Confira `PANEL_DNS_PRIMARY` e `PANEL_DNS_SECONDARY` no `.env`; após mudar esses valores, aplique com `docker compose up -d --wait`. Consulte [Docker e Portainer](docs/DOCKER.md) para configuração em redes internas.

Se a página de login carregar, confira as URLs e o usuário em `/dados-config`. A senha vazia nesse formulário significa **manter a senha cadastrada**. Para substituí-la, informe a nova senha e salve. Validações adicionais exigidas pelo site também podem impedir a autenticação em segundo plano.

## PWA e acesso

O build de produção registra um service worker para abrir a interface offline. **Dados dos processos, respostas da API, credenciais e sessões não são armazenados nesse cache.** Sem conexão com a API, o painel informa indisponibilidade e não apresenta uma fila antiga a partir do cache offline.

O painel não tem autenticação própria. Restrinja tanto `/dados-config` quanto `/api/config` por rede administrativa, VPN ou gateway com autenticação/autorização e HTTPS; uma rota sem links não controla quem pode acessá-la. A página administrativa e sua API usam `Cache-Control: no-store`, e a página é excluída do cache offline e recebe `noindex, nofollow`.

A instalação do PWA em dispositivos remotos exige um contexto seguro. A senha e os cookies de sessão do SIGFÁCIL não são retornados pela API; o formulário recebe apenas o usuário e a indicação de que existe uma senha cadastrada. A sessão autenticada fica na memória do navegador da coleta.

## Estrutura do projeto

- `src/collector/`: autenticação, consulta, leitura das seções, fonte de demonstração e CLI.
- `src/config/`: leitura e validação dos valores iniciais de configuração.
- `src/server/`: API, agendamento, proteção de credenciais, controle de atualização e persistência SQLite.
- `src/shared/`: tipos, regras de espera, vínculos e agregações.
- `src/web/`: interface React e estilos.
- `public/`: logo, ícones e manifesto; incorporados à imagem durante o build.
- `scripts/`: service worker, capturas, teste Docker, benchmark e inspeção de vínculos.
- `tests/`: testes unitários, navegador e fixtures sintéticas.
- `docs/`: operação, implantação e capturas da interface.

Veja o [mapa de pastas](docs/ESTRUTURA.md) e o [guia Docker/Portainer](docs/DOCKER.md). Bancos, credenciais, arquivos `.env`, dependências e artefatos locais são excluídos pelo `.gitignore`; o contexto Docker também exclui os dados privados.
