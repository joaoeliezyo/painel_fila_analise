# Docker e Portainer

A imagem inclui Node.js 24, o build da interface e o Chromium com suas bibliotecas. A coleta pode ser manual ou automática, conforme `/dados-config`. O container executa como usuário `node` (UID/GID 1000) e mantém o banco SQLite e a chave das credenciais em volumes separados. Não precisa de Node ou Chrome instalados no host.

O arquivo [compose.yaml](../compose.yaml) destina-se a **Docker Standalone**, com ou sem Portainer. Execute uma única instância por banco; SQLite e o bloqueio de coleta não devem ser compartilhados entre réplicas em containers diferentes. O Dockerfile pode ser construído para Linux amd64 ou arm64.

## Testar neste computador, somente com Docker

O complemento [compose.local.yaml](../compose.local.yaml) constrói a imagem e monta `./data` e `./config/painel.json`, reutilizando o banco com a fila, as configurações e as credenciais criptografadas. A chave persiste no volume separado `painel-keys`. Encerre o servidor Node local antes de iniciar o container com o mesmo banco. Esses arquivos continuam fora da imagem.

Na raiz do projeto, crie um `.env` com as configurações locais abaixo (sem usuário ou senha):

```dotenv
COMPOSE_FILE=compose.yaml:compose.local.yaml
COMPOSE_PROJECT_NAME=painel-fila-analise
PANEL_ORIGIN=http://localhost:3001
```

Com `data/` já preparado:

```bash
docker compose up -d --build --wait
docker compose ps
docker compose logs --tail=100 painel
```

Abra **http://localhost:3001**. Para interromper, execute `docker compose down`. O banco permanece em `data/real.sqlite`, inclusive após recriar o container. Configure coleta, calendário e credenciais em `/dados-config`, digitando o endereço completo no navegador.

Depois de alterar arquivos da interface ou as imagens em `public/`, execute novamente `docker compose up -d --build --wait`. Esses arquivos são incorporados à imagem durante o build. O build versiona as URLs do favicon, dos ícones de instalação e do manifesto pelo conteúdo; trocar uma imagem gera uma nova URL, preservando o funcionamento offline. Recarregue a página após a atualização do container.

Essa configuração usa o complemento local indicado por `COMPOSE_FILE`. Para uma implantação em outro servidor ou no Portainer, use apenas `compose.yaml` e siga as etapas abaixo.

## 1. Construir a imagem

Na raiz do projeto, com o código atualizado:

```bash
docker build --pull -t painel-fila-analise:local .
```

Se a construção acontecer no mesmo Docker Engine gerenciado pelo Portainer, use `PANEL_IMAGE=painel-fila-analise:local`. Mantenha desabilitada a opção de baixar novamente a imagem ao implantar essa imagem local.

Para implantar em outro servidor, publique a imagem em um registry acessível pelo Portainer:

```bash
docker tag painel-fila-analise:local seu-registry/painel-fila-analise:1.0.0
docker push seu-registry/painel-fila-analise:1.0.0
```

Configure o acesso ao registry privado no Portainer, se necessário, e use o nome completo em `PANEL_IMAGE`. Não há `build:` na stack: o Portainer documenta limitações para builds em ambientes remotos. A imagem usa as versões de dependências do `package-lock.json`; o Chromium é instalado pela mesma versão do Playwright usada pelo coletor.

O contexto de build tem uma lista explícita de arquivos permitidos. Bancos, `.auth`, `.env`, sessões, arquivos locais e credenciais não são enviados ao Docker nem incorporados à imagem.

## 2. Cadastro de acesso

A stack principal inicia sem arquivo de credenciais no host. Após iniciar o serviço, acesse `/dados-config` diretamente na barra do navegador e cadastre usuário e senha. Eles são cifrados no banco; a chave fica no volume `painel-keys`, separado de `painel-data`.

Para migrar uma instalação antiga, mantenha temporariamente a montagem somente para leitura de suas credenciais no caminho indicado por `SIGFACIL_CREDENTIALS_FILE`. O servidor migra credenciais válidas na inicialização. Após validar o cadastro protegido, remova a montagem e o arquivo legado sob controle do operador. As stacks atuais não incluem essa montagem por padrão; ela é necessária apenas durante uma importação legada.

## 3. Criar a stack no Portainer

Em **Stacks → Add stack → Web editor**, cole o conteúdo de [compose.yaml](../compose.yaml). Alternativamente, use Repository apontando para este arquivo. Configure as variáveis em **Environment variables**:

| Variável | Exemplo / padrão | Uso |
| --- | --- | --- |
| `PANEL_IMAGE` | `painel-fila-analise:local` | Imagem já disponível no host ou registry. |
| `PANEL_ORIGIN` | `https://painel.exemplo.gov.br` | Obrigatória: origem exata utilizada no navegador, incluindo a porta se houver. Pode receber origens separadas por vírgulas. |
| `PANEL_PORT` | `3001` | Porta publicada no host; a porta interna continua 3001. |
| `PANEL_DNS_PRIMARY` | `1.1.1.1` | Resolvedor DNS primário usado pelo container. |
| `PANEL_DNS_SECONDARY` | `8.8.8.8` | Resolvedor DNS secundário usado pelo container. |
| `PANEL_BIND_ADDRESS` | `127.0.0.1` | Interface do host. Use o IP da rede interna ou `0.0.0.0` para acesso pela rede. |
| `WAIT_LIMIT_HOURS` | vazio | Opcional; sem valor, não define limite/SLA. |

Por exemplo, para acessar pela rede interna em `http://192.168.1.10:3001`, use `PANEL_ORIGIN=http://192.168.1.10:3001` e `PANEL_BIND_ADDRESS=192.168.1.10`. Uma origem incorreta permite abrir a página, mas bloqueia os comandos de atualização com HTTP 403. Não use `*`, caminhos de página ou credenciais nessa variável.

Clique em **Deploy the stack** e aguarde o container ficar `healthy`. A stack usa reinício automático, encerramento com até 60 segundos para cancelar a coleta, memória compartilhada de 1 GiB para Chromium e arquivos temporários em memória. O volume de dados é gravável; o restante do sistema de arquivos é somente leitura. Os logs têm rotação de três arquivos de até 10 MB.

O painel não possui autenticação própria. Para disponibilizá-lo fora da máquina, use uma rede com acesso controlado ou um proxy com autenticação/autorização e HTTPS. Se o proxy estiver em outro container, conecte ambos à mesma rede Docker e encaminhe para `painel:3001`; o bind em loopback do host pode continuar como está. Configure `PANEL_ORIGIN` com a URL HTTPS externa. O proxy deve preservar o cabeçalho `Origin`; não é necessário habilitar `trust proxy`. A aplicação é servida na raiz do domínio, não em um subcaminho.

O host/container também precisa alcançar as URLs HTTPS de login e consulta do SIGFÁCIL. A configuração é feita em `/dados-config`, digitando o endereço completo no navegador. As alterações ficam no banco e entram em vigor sem reinício. O arquivo `config/painel.json` fornece os valores iniciais. O volume `painel-keys` persiste a chave das credenciais separadamente do banco; faça backup seguro dessa chave. Restrinja `/dados-config` e `/api/config` por autenticação ou rede administrativa. A configuração e os seletores padrão vão na imagem; para substituí-los, monte arquivos somente para leitura e configure `PANEL_CONFIG_FILE`, `SIGFACIL_SELECTORS` ou `SIGFACIL_LOGIN_SELECTORS` no serviço.

O Compose define resolvedores DNS explícitos para evitar falhas de resolução herdadas pelo Docker. Se a página abrir no navegador do host, mas o container apresentar `EAI_AGAIN` ou falhar antes de carregar o login, confira a resolução dentro do container. Em redes com DNS interno, defina `PANEL_DNS_PRIMARY` e `PANEL_DNS_SECONDARY` no `.env` com os endereços da organização. Depois de alterar esses valores, execute `docker compose up -d --wait` para recriar o serviço com a nova configuração.

## Docker Compose sem Portainer

Crie `.env` a partir de `.env.example` e defina as variáveis `PANEL_*`. O Compose carrega `.env` para interpolar a stack; `npm start` continua sem carregar esse arquivo automaticamente.

```bash
docker build -t painel-fila-analise:local .
docker compose config --quiet
docker compose up -d
docker compose ps
docker compose logs --tail=100 painel
```

O healthcheck consulta `/api/health` localmente, sem chamar o SIGFÁCIL nem iniciar coleta. O painel abre na origem configurada; clique em **Atualizar dados** para consultar a fila.

Para validar uma imagem construída, execute `node scripts/smoke-docker.mjs painel-fila-analise:local` na raiz do projeto. O teste cria uma stack e um volume temporários com dados fictícios, verifica Chromium, interface, origens, persistência e recuperação após reinício e remove apenas seus próprios recursos ao terminar. Não usa credenciais reais nem consulta o SIGFÁCIL.

## Persistência, atualização e backup

`/app/data/real.sqlite` e seus arquivos auxiliares ficam no volume `painel-data`, normalmente chamado `<nome-da-stack>_painel-data`. Recriar ou atualizar o container preserva esse volume. Não use `docker compose down -v` se quiser manter os dados.

Para uma nova versão, construa/publique outra tag, altere `PANEL_IMAGE` e atualize a stack. Preserve os volumes do banco e da chave. O container recupera coletas interrompidas após um reinício, inclusive quando o PID é reutilizado, preservando a última fila publicada. Bloqueios antigos sem identificação suficiente continuam exigindo a recuperação administrativa documentada no README.

Para importar um banco existente, pare a aplicação de origem e o container de destino, copie o banco e eventuais arquivos `-wal`/`-shm` juntos para o volume e ajuste o proprietário para UID/GID 1000. Não copie um SQLite ativo apenas pelo arquivo `.sqlite`. Use o banco de coleta real, sem misturar a demonstração.

Para backup com a stack parada, em um diretório de backup gravável:

```bash
docker run --rm --user 0 --entrypoint tar \
  -v NOME_DA_STACK_painel-data:/data:ro \
  -v "$PWD":/backup \
  painel-fila-analise:local -czf /backup/painel-data.tar.gz -C /data .
```

Faça backup seguro do volume `painel-keys` separadamente, com acesso restrito. A chave original é necessária para ler as credenciais cifradas depois da restauração. Para restaurar, pare a stack e extraia o arquivo no volume, preservando os proprietários. Mantenha somente uma instância do servidor usando esse volume.

## Referências

- [Portainer: criação de stacks](https://docs.portainer.io/user/docker/stacks/add).
- [Portainer: limitações de build em ambientes remotos](https://docs.portainer.io/faqs/known-issues/docker-compose-files-including-build-steps-fail).
- [Playwright: execução em Docker](https://playwright.dev/docs/docker).
