# Capturas da interface

As oito imagens usadas no README principal contêm exclusivamente dados fictícios. O script parte de `demoSource` e monta um cenário próprio, sem modificar o modo de demonstração da aplicação.

A referência fixa é **29/12/2026 às 07h30 em Fortaleza**. O expediente é das **08h às 18h**, com sábado e domingo ignorados e **25/12/2026** como feriado. A distribuição dos analistas e os tempos de espera são preparados para preencher os gráficos e seus eixos atuais.

## Cenário

- **70 protocolos `DEMO`** ao todo, com empresas e analistas fictícios.
- **60 processos na fila principal**, incluindo três principais com dois vinculados cada. Três processos não têm movimentação disponível para exemplificar a cobertura dos indicadores.
- **6 vinculados**, `DEMO00000061` a `DEMO00000066`, associados aos principais `DEMO00000001`, `DEMO00000002` e `DEMO00000003`. Os vínculos passam pela mesma conferência de identidade usada na coleta; o vinculado não recebe uma cópia dos dados do principal.
- **4 aguardando expediente**, `DEMO00000067` a `DEMO00000070`: entradas em 28/12 às 18h25 e 23h10, e em 29/12 às 06h40 e 07h20. Na referência das capturas, todos aguardam as 08h de 29/12 e têm espera zero.
- Os processos `DEMO00000007` e `DEMO00000008` chegaram, respectivamente, no domingo 27/12 e no feriado 25/12. A contagem começou na segunda 28/12 às 08h; ambos acumulam 10h de expediente na referência das imagens.

| Arquivo | Conteúdo |
| --- | --- |
| `visao-geral-desktop.png` | Cabeçalho com menu em uma linha e **Outros processos** sem quantitativo, indicadores e quatro gráficos, com eixos de 4h e 2 processos no gráfico de carga × espera. |
| `fila-desktop.png` | Busca na fila principal, exibindo nove processos, inclusive os principais com seus vínculos e entradas em dias ignorados. |
| `detalhes-desktop.png` | Detalhes do principal fictício `DEMO00000001`, seus dois vinculados e o botão do SIGFÁCIL no topo. |
| `processos-vinculados-desktop.png` | Os seis vinculados e a referência ao principal de cada um. |
| `vinculado-detalhes-desktop.png` | Detalhe de `DEMO00000061`, com explicação da análise conjunta e acesso ao principal. |
| `aguardando-expediente-desktop.png` | Os quatro processos recebidos fora do horário, com datas, horários e espera zero. |
| `visao-geral-mobile.png` | Indicadores e gráfico em uma viewport de 390 × 844. |
| `aguardando-expediente-mobile.png` | Fila de entradas fora do expediente na mesma viewport móvel, com rolagem da tabela restrita ao seu contêiner. |

## Regenerar com Docker

Na raiz do projeto, construa a imagem atual e execute:

```bash
docker compose build painel
mkdir -p docs/screenshots
docker run --rm --init --network none --shm-size=1g \
  --mount type=bind,src="$PWD/scripts/capture-screenshots.mjs",dst=/app/scripts/capture-screenshots.mjs,readonly \
  --mount type=bind,src="$PWD/docs/screenshots",dst=/app/docs/screenshots \
  painel-fila-analise:local node --import tsx scripts/capture-screenshots.mjs
```

O container não possui rede externa, não publica portas e não monta `data/`, `.auth/` ou o volume de chaves. O script cria configuração, banco, servidor e caminhos de credenciais exclusivos em um diretório temporário. Nenhuma credencial é necessária. As URLs dos protocolos apontam para `internal.example.test`; o navegador bloqueia destinos externos, alterações de configuração e disparos de coleta pela interface.

Antes das capturas, o script confere o total e a separação entre principais, vinculados e processos aguardando expediente, além dos tempos esperados. As respostas da API precisam confirmar o modo `demo`, os 70 protocolos e os nomes fictícios. O relógio do navegador fica pausado na referência para impedir que o tempo altere as imagens.

As capturas também validam o menu em uma única linha no desktop e no celular, o texto **Outros processos** sem quantitativo, a presença dos vínculos nos detalhes, a espera zero dos processos fora do expediente, a ausência de erros de JavaScript e de transbordamento da página móvel. Ao terminar, servidor e banco temporários são removidos. O painel real pode continuar funcionando durante a geração.

Com Node e dependências instalados, a alternativa nativa é `node --import tsx scripts/capture-screenshots.mjs`. Os mesmos caminhos temporários e bloqueios do navegador são usados. O Chromium deve estar instalado; `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` permite selecionar outro executável, e `SCREENSHOT_PORT` permite alterar a porta temporária padrão 3003. Um diretório de saída alternativo pode ser passado como primeiro argumento.
