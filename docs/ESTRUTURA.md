# Organização do projeto

A raiz contém a entrada HTML do Vite, os manifestos de dependências e as configurações das ferramentas. Os comandos devem ser executados nessa pasta.

```text
.agents/skills/                Instruções locais para manutenção do projeto
config/                       URLs, seletores de login e de leitura, modelo de credenciais
docs/
  COLETA_REAL.md               Operação e configuração da coleta autenticada
  HOMOLOGACAO.md               Evidências da homologação
  VALIDACAO.md                 Registro das verificações originais
  ESTRUTURA.md                 Mapa de pastas e convenções
  references/
    design/                   HTML de referência e SVG original fornecidos
    requirements/             Especificação original do projeto
public/                       Logo, ícones e manifesto servidos pelo Vite
scripts/                      Geração do service worker para produção
src/
  collector/                  Fontes, autenticação headless, paginação, validação e CLI de coleta
  server/                     API Express, controle da atualização e persistência SQLite
  shared/                     Tipos e regras compartilhados entre API e painel
  web/
    main.tsx                  Inicialização do React e registro do PWA
    App.tsx                   Estado, consulta à API e composição da interface
    components/               Gráficos, rodapé e diálogo de detalhes
    lib/                      Formatação de datas para apresentação
    styles/                   CSS comum, componentes e regras responsivas
tests/
  unit/                       Testes de domínio, configuração e coleta sintética
  browser/                    Testes Playwright da interface e do adaptador
  fixtures/                   HTMLs e seletores sintéticos para testes
```

## Arquivos locais e gerados

- `data/` contém bancos e perfis de navegador locais. Apenas demonstração e dados coletados usam bancos separados; bancos antigos são preservados como históricos. A reorganização não migra nem altera os dados.
- `node_modules/`, `dist/`, `test-results/` e `playwright-report/` são gerados pelas ferramentas e ficam fora do Git.
- `.auth/credentials.json` guarda o usuário e a senha localmente, com acesso restrito ao proprietário e fora do Git. `config/credentials.example.json` contém apenas o modelo vazio.
- `.env.example` documenta as variáveis; ele não é carregado automaticamente. Segredos e sessões não devem entrar em `public/`, `src/` ou fixtures.
- `.aws/` e `.codex/`, quando fornecidas pelo ambiente, não fazem parte da aplicação e não devem ser reorganizadas.

## Interface e referências

A aplicação usa `public/logo-independente.svg`. O original recebido fica em `docs/references/design/logo-independente.original.svg`, junto de `novo_design.html`. Esses documentos de referência não são publicados pelo build.

`src/web/styles/app.css` importa os estilos na ordem: base, layout, gráficos, tabela, rodapé, diálogo e regras responsivas. Preserve essa ordem ao adicionar estilos para manter a precedência das regras.

Componentes React usam nomes em PascalCase. Novas regras de negócio compartilhadas pertencem a `src/shared/`; transformações de apresentação da interface ficam em `src/web/lib/`.

## Verificação

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Os testes de navegador exigem o build e iniciam um servidor próprio na porta 3002, com banco temporário de demonstração. O painel em 3001 pode continuar aberto. Para usar outra porta: `E2E_PORT=3003 npm run test:e2e`. Para usar Chrome já instalado, configure `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, conforme o README.
