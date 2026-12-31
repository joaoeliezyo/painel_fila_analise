# Organização do projeto

A raiz contém a entrada HTML do Vite, os manifestos de dependências e as configurações das ferramentas. Os comandos devem ser executados nessa pasta.

```text
.agents/skills/                Instruções locais para manutenção do projeto
Dockerfile                    Imagem de produção com Node.js e Chromium
compose.yaml                  Stack para Docker Standalone e Portainer
compose.local.yaml            Build e montagem dos dados locais para teste com Docker
config/                       Valores iniciais neutros, seletores e modelo de importação legada
docs/
  COLETA_REAL.md               Operação e configuração da coleta autenticada
  DOCKER.md                   Implantação, persistência e operação no Portainer
  ESTRUTURA.md                 Mapa de pastas e convenções
public/                       Logo, ícones e manifesto servidos pelo Vite
scripts/                      Service worker, capturas, benchmark, diagnóstico de vínculos e teste Docker
src/
  collector/                  Fontes, autenticação headless, paginação, validação e CLI de coleta
  config/                     Leitura e validação dos valores iniciais
  server/                     API Express, agendamento, credenciais cifradas e persistência SQLite
  shared/                     Tipos e regras compartilhados entre API e painel
  web/
    main.tsx                  Inicialização do React e registro do PWA
    App.tsx                   Estado, consulta à API e composição da interface
    components/               Gráficos, configuração, rodapé e diálogo de detalhes
    lib/                      Formatação de datas para apresentação
    styles/                   CSS comum, componentes e regras responsivas
tests/
  unit/                       Testes de domínio, configuração e coleta sintética
  browser/                    Testes Playwright da interface e do adaptador
  fixtures/                   HTMLs e seletores sintéticos para testes
```

## Arquivos locais e gerados

- `data/real.sqlite` contém os dados coletados. A demonstração usa um banco separado, recriado por uma nova simulação. Relatórios de diagnóstico e benchmark são gerados pelas ferramentas quando utilizadas.
- `node_modules/`, `dist/`, `test-results/` e `playwright-report/` são gerados pelas ferramentas e ficam fora do Git.
- Credenciais cadastradas pela página são cifradas no SQLite. A chave fica em arquivo privado, no volume `painel-keys` do Docker ou no caminho indicado por `PANEL_KEY_FILE`. Preserve banco e chave; ambos ficam fora do Git.
- Arquivos de chaves (`*.key`, `*.pem`, `*.p12`, `*.pfx`), pastas `keys/`, `.auth/` em qualquer nível e arquivos convencionais de estado de sessão são ignorados. `.auth/credentials.json` é uma opção de importação legada, não uma dependência das stacks atuais. `config/credentials.example.json` permanece como modelo vazio.
- `config/painel.json` é versionado com valores iniciais neutros. Configurações efetivas e feriados da instalação pertencem ao banco e são alterados em `/dados-config`.
- `.env.example` documenta as variáveis; ele não é carregado automaticamente. Segredos e sessões não devem entrar em `public/`, `src/` ou fixtures.
- `.aws/` e `.codex/`, quando fornecidas pelo ambiente, não fazem parte da aplicação e não devem ser reorganizadas.

## Interface

A aplicação usa `public/logo-independente.svg`, `public/icon.svg` e os ícones PNG do manifesto.

As regras de layout e dimensões do header ficam concentradas em `header.css`; evite duplicá-las nos estilos gerais. `ConfigPage` importa `config.css` diretamente.

`src/web/styles/app.css` importa os estilos na ordem: base, layout, gráficos, tabela, rodapé, diálogo, regras responsivas, simplificação da interface e cabeçalho. Preserve essa ordem ao adicionar estilos para manter a precedência das regras.

Componentes React usam nomes em PascalCase. Novas regras de negócio compartilhadas pertencem a `src/shared/`; transformações de apresentação da interface ficam em `src/web/lib/`.

## Verificação

```bash
npm ci
npm run typecheck
PANEL_CONFIG_FILE=tests/fixtures/painel.settings.json npm test
npm run build
PANEL_CONFIG_FILE=tests/fixtures/painel.settings.json npm run test:e2e
```

Os testes de navegador exigem o build e iniciam um servidor próprio na porta 3002, com banco temporário de demonstração. O painel em 3001 pode continuar aberto. Para usar outra porta: `E2E_PORT=3003 npm run test:e2e`. Para usar Chrome já instalado, configure `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, conforme o README.
