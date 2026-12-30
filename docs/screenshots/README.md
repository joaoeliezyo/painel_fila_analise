# Capturas da interface

Estas imagens são usadas no README principal e contêm exclusivamente os dados fictícios de `demoSource`: 70 protocolos `DEMO`, empresas fictícias e analistas de demonstração. A referência de horário é 29/12/2026 às 12h, no fuso de Fortaleza.

| Arquivo | Conteúdo |
| --- | --- |
| `visao-geral-desktop.png` | Cabeçalho, indicadores e quatro gráficos. |
| `fila-desktop.png` | Busca por empresa e tabela filtrada com nove processos fictícios. |
| `detalhes-desktop.png` | Detalhes do protocolo fictício `DEMO00000001`. |
| `visao-geral-mobile.png` | Indicadores e gráfico em uma viewport de 390 × 844. |

## Regenerar com Docker

Na raiz do projeto, construa a imagem atual e execute:

```bash
docker compose build painel
mkdir -p docs/screenshots
docker run --rm --init --shm-size=1g \
  --mount type=bind,src="$PWD/scripts/capture-screenshots.mjs",dst=/app/scripts/capture-screenshots.mjs,readonly \
  --mount type=bind,src="$PWD/docs/screenshots",dst=/app/docs/screenshots \
  painel-fila-analise:local node --import tsx scripts/capture-screenshots.mjs
```

O script cria um banco e um servidor temporários dentro do container, não publica portas e não monta `data/` ou `.auth/`. As respostas da API são conferidas para garantir o modo `demo`; navegações externas são bloqueadas. O servidor, o banco temporário e o container são encerrados ao terminar. O painel real pode continuar funcionando durante a captura.

Com Node e dependências instalados, a alternativa nativa é `node --import tsx scripts/capture-screenshots.mjs`. O Chromium deve estar instalado; `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` permite selecionar outro executável, e `SCREENSHOT_PORT` permite alterar a porta temporária padrão 3003.
