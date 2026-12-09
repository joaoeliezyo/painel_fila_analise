# Verificação da entrega — 03/12/2026

Ambiente: Linux, Node 24.11.1 e Chrome local via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/google/chrome/chrome`. Foram usados somente dados sintéticos. Não houve conexão autenticada ao SIGFÁCIL.

## Resultado

- `npm test`: **19 testes passaram**.
- `npm run build`: **passou**, incluindo checagem TypeScript, Vite e geração do service worker com 8 recursos públicos.
- `npm run test:e2e`: **8 testes passaram** em Chromium/Chrome headless.
- `npm run demo`: lista completa publicada no SQLite local, com **70 protocolos únicos em 7 páginas**, links preservados e 70 detalhes lidos. Cenário padrão: 14 sem analista e 63 com timestamp de espera válido.

## Comportamentos confirmados com fixtures

Paginação completa; zero somente com confirmação; total instável, fim prematuro, página vazia intermediária, status inesperado, página repetida, falha de carregamento e sessão expirada sem substituir a última lista válida. Falhas de detalhe mantêm o processo, reaproveitam valores com data quando disponíveis e permitem retry individual. REDESIM divergente é rejeitado. Exigências são persistidas separadamente. O bloqueio de coleta permanece durante a leitura dos detalhes; retries individuais usam o mesmo bloqueio.

Comparação de listas completas identifica entradas, saídas observadas, retornos e troca de analista. Listas incompletas não entram nessa comparação.

Com relógio fixo: espera no fuso de Fortaleza, fuso configurável, rejeição de datas inválidas/futuras/ausentes, mediana e maior espera com cobertura, limite opcional, filtros e ordenação com indisponíveis no final. Atribuído vazio ou só espaços prevalece sobre nomes antigos; nomes preenchidos divergentes geram diagnóstico.

No DOM sintético: última movimentação **pela posição exibida**, inclusive quando `Conferido em` é cronologicamente anterior a outras linhas; último nome em Atribuições; dois status distintos; expansão das seções e confirmação de vazio. Seção sem estrutura reconhecida não é classificada silenciosamente como vazia.

No navegador: ordem KPIs → gráficos → tabela; filtros; janela de detalhes; retry; lista vazia e falha de coleta; viewport móvel de **390 × 844**, sem transbordamento da página e com tabela rolável. Foram inspecionadas capturas da interface em desktop e do estado offline.

PWA: manifesto standalone com PNG 192/512, ativação do service worker, recarregamento offline da interface, mensagem de API indisponível e ausência de linhas de processos offline. Cache inspecionado: somente recursos públicos, sem `/api/` e sem dados dos protocolos. API envia `no-store`. Mutações entre origens e cenários inválidos são recusados.

Capturas geradas em `test-results/painel-desktop.png`, `painel-mobile.png` e `painel-offline.png` (artefatos locais ignorados pelo Git).

## Validação ainda necessária

A instalação pela interface do navegador e a experiência de instalação em dispositivos reais estão documentadas para verificação manual; os testes automatizados confirmam o manifesto e o shell offline, sem simular a ação de instalar.

A fonte oficial e todo o fluxo real autenticado — seletores, pesquisa, paginação, links disparados por clique, seções expandidas/vazias e reconciliação com a tela — aguardam validação assistida. O mapa de `tests/fixtures/` é sintético. Siga [COLETA_REAL.md](COLETA_REAL.md). A integração real não está declarada validada.

## Atualização após a sessão assistida de homologação

A verificação autenticada foi realizada em 03/12/2026 no fuso de Fortaleza: **98 protocolos em 10 páginas e 98 detalhes conferidos**. Os resultados, correções e cenários não observados estão em [HOMOLOGACAO.md](HOMOLOGACAO.md). A suíte atual passou com **25 testes de regras**, **11 testes de navegador** e build concluído. As limitações acima descrevem a entrega inicial da demonstração; o relatório de homologação atualiza somente o que foi efetivamente observado, sem estender essa validação a outros ambientes.
