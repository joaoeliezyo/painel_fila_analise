# Painel da fila de análise singular — JUCEPI

Aplicação local em TypeScript, React/Vite, SQLite e Playwright. O modo demonstração usa exclusivamente empresas, analistas e protocolos fictícios, sem acessar o SIGFÁCIL.

## Executar a aplicação

Requer Node.js **24.11 ou superior** e npm. SQLite é fornecido pelo módulo `node:sqlite` do Node; não requer servidor de banco.

```bash
npm install
npm run build
npm start
```

Abra **http://127.0.0.1:3001** e clique em **Atualizar dados**. Preencha `.auth/credentials.json` antes da primeira atualização; a autenticação ocorre inteiramente em segundo plano.

Para usar somente dados fictícios: `npm run demo` e `SIGFACIL_PROFILE=demo npm start`. A demonstração tem 70 protocolos em 7 páginas e não acessa o SIGFÁCIL. Para desenvolvimento com atualização automática:

```bash
npm run dev
```

Abra **http://127.0.0.1:5173** (Vite; API em 3001). O PWA/offline deve ser verificado com o **build de produção**, em 3001.

Use a versão de Node indicada em `.nvmrc` (por exemplo, com `nvm use`) e execute os comandos a partir da raiz do projeto.

## URLs, credenciais e atualização automática

Edite [config/urls.json](config/urls.json) para informar `loginUrl` e `listingUrl`. Há um único destino de coleta. As credenciais ficam exclusivamente no arquivo local `.auth/credentials.json`, já criado com campos vazios e permissões de leitura/escrita somente para o proprietário:

```json
{
  "username": "SEU_USUARIO_DE_CONSULTA",
  "password": "SUA_SENHA"
}
```

Preencha o arquivo no computador do servidor. Não envie as credenciais pelo chat nem coloque valores reais em `config/credentials.example.json`, que é apenas um modelo versionável. A pasta `.auth/` fica fora do Git e dos arquivos públicos. O arquivo é lido a cada atualização, permitindo trocar a senha sem reiniciar o servidor. `SIGFACIL_CREDENTIALS_FILE` permite selecionar outro arquivo local.

No painel, clique em **Atualizar dados**. A aplicação autentica em um navegador invisível e consulta a fila e os detalhes. Nenhuma janela de login ou confirmação pelo terminal é necessária. O botão de releitura de um detalhe usa o mesmo fluxo. **Cancelar atualização** encerra a operação e preserva os dados válidos.

Processos com uma leitura completa salva passam a verificar Exigência, Histórico de Andamento do Processo e Atribuições em cada atualização. A exigência pode ser alterada ou ficar vazia; seus registros são atualizados somente após confirmar a leitura da seção. A identificação REDESIM é conferida antes de abrir as demais seções, e o responsável atual continua vindo da listagem final. Dados do processo e da empresa são preservados; processos novos ou sem dados válidos recebem leitura completa. Falha em qualquer seção mutável preserva os dados anteriores e sinaliza a leitura como falha. O reaproveitamento também funciona quando um processo retorna à fila. A data da leitura completa é mantida, separada da data de atualização do histórico. Se a atualização falhar, os valores anteriores permanecem disponíveis com indicação de falha e podem ser relidos pelo painel.

Quando uma coleta deixa detalhes pendentes, o botão **Ler detalhes pendentes** retoma somente esses registros, com nova autenticação automática, sem refazer a lista já validada. Divergências entre o protocolo REDESIM do detalhe e o da listagem são mantidas como falha, sem associar os dados ao processo errado. O motivo aparece no diálogo de detalhes.

Se o total ou a paginação mudar enquanto o coletor percorre a fila, a aplicação refaz a pesquisa automaticamente até três vezes na mesma sessão autenticada, sem repetir o login. O painel informa a tentativa atual e o motivo. Cada leitura aguarda o término do AJAX da tabela. Somente uma lista completa e consistente é publicada; se a fila continuar mudando, a última lista válida é mantida e a mensagem explica a divergência observada.

Processos vinculados têm dados e andamentos próprios. A presença do protocolo em “Processos Vinculados” confirma a relação, mas não autoriza associar os dados da matriz ao processo da filial. A leitura só é aceita quando o REDESIM do detalhe próprio coincide com o protocolo da fila. Divergências de identificação ficam restritas ao processo afetado e não contam para o limite de falhas de acesso; o erro registra o protocolo esperado e o encontrado.

A coleta normal usa duas abas independentes para os detalhes, mantendo a paginação e a conferência final em sequência. Resultados são associados e contabilizados na ordem da listagem; se o limite de três falhas consecutivas de leitura ou acesso for atingido, o par já iniciado termina e novos pares não são agendados. A publicação continua sendo feita somente após a conferência final.

As páginas da coleta reaproveitam o cache nativo do Chromium para arquivos estáticos. Documentos e requisições de dados (XHR/fetch) usam cabeçalhos que impedem reaproveitar respostas antigas. A validação de destino continua ativa antes das navegações e nos redirecionamentos, sem interceptar todos os arquivos estáticos. Campos de cada seção e os dados de cada página da fila são extraídos em lote, após o carregamento confirmado.

Após ler os detalhes, o coletor refaz somente a listagem para conferir entradas, saídas e responsáveis. A publicação exige duas listagens completas consecutivas com os mesmos protocolos e dados da tabela; se nada mudou, a listagem inicial e a primeira conferência bastam. São permitidas até três consultas finais, sem repetir os detalhes nem o login. Mudanças de protocolo ou responsável são detectadas mesmo quando o total permanece igual. Processos cuja saída foi confirmada deixam a fila exibida, atribuições atualizam o responsável e entradas novas ficam com detalhes pendentes para releitura. A lista final, os detalhes disponíveis e os eventos são publicados juntos, em uma transação. Enquanto isso, o painel mantém a última coleta válida. Se a conferência falhar, não são publicadas remoções ou alterações parciais. A conferência reduz a defasagem, mas não bloqueia alterações no sistema de origem após a última leitura.

O status informa preparação, autenticação, leitura da lista, leitura dos detalhes, conferência final, finalização e conclusão. Durante autenticação, a barra é indeterminada. Após conhecer o total, o percentual corresponde às unidades observadas: cada protocolo listado e cada detalhe processado contam uma unidade, de um total de duas unidades por processo. A barra fica limitada a 99% até a finalização e indica a etapa de conferência antes da publicação. Se a leitura parar deixando detalhes pendentes, a conclusão mantém o percentual parcial e informa as pendências. Falhas de detalhe contam como tentativas processadas e aparecem no contador de falhas.

Login e senha não são retornados pela API nem incorporados ao build/PWA. A sessão autenticada não é exportada para arquivos. Credenciais rejeitadas não são repetidas automaticamente. Caso o site exija CAPTCHA ou validação adicional, a atualização apresenta erro; não tenta contornar essa etapa.

O mapa da autenticação é [config/selectors.login.json](config/selectors.login.json), baseado na tela pública observada. `SIGFACIL_LOGIN_SELECTORS` permite selecionar outro mapa se o formulário mudar. O mapa de leitura da fila continua em `config/selectors.sigfacil.json`. Consulte [docs/COLETA_REAL.md](docs/COLETA_REAL.md) para validar a extração.

Chrome em `/opt/google/chrome/chrome` é usado quando o Chromium gerenciado não está disponível. `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` permite indicar outro executável. Não é necessária sessão gráfica para a atualização pela aplicação.

O comando `npm run collect` permanece como alternativa administrativa com login manual no terminal. A atualização normal é iniciada pela aplicação. As variáveis legadas de URL prevalecem sobre `config/urls.json`; consulte [config/README.md](config/README.md).

## Coletas manuais e cenários

A interface permite executar os cenários de demonstração. Também estão disponíveis no terminal:

```bash
npm run collect -- demo normal
npm run collect -- demo changes
npm run collect -- demo return
npm run collect -- demo detail-error
npm run collect -- demo pagination-error
npm run collect -- demo expired
npm run collect -- demo repeated
npm run collect -- demo empty
```

`changes` remove o primeiro protocolo, adiciona outro e troca um analista. `return`, após `changes`, demonstra o retorno do primeiro protocolo. Saídas são ausências observadas no filtro, sem classificação de desfecho. `detail-error` mantém todos os processos e permite retry individual na janela de detalhes. Falhas de listagem preservam a última lista completa. Um zero só é publicado quando a pesquisa confirma vazio.

Os dados ficam em `data/demo.sqlite`, ignorado pelo Git. `DATABASE_PATH` permite escolher outro banco. Demonstração e coleta real exigem bancos separados. As configurações são variáveis do ambiente: `.env.example` é referência, não é carregado automaticamente.

```bash
WAIT_LIMIT_HOURS=48 TIMEZONE=America/Fortaleza npm start
```

Sem `WAIT_LIMIT_HOURS`, nenhum KPI de limite é exibido e nenhum SLA é presumido. O aviso de lista desatualizada surge após 15 minutos. A espera usa horas corridas e continua avançando para a última lista válida. Para entradas depois das 13h30 de sexta-feira e antes das 8h de segunda-feira, no fuso da movimentação, a contagem começa às 8h dessa segunda-feira e fica em zero até esse horário. Até segunda às 8h, esses processos aparecem na lista **Processos de final de semana**, com filtros e detalhes próprios, e ficam fora da fila, dos indicadores e dos gráficos principais. Às 8h, passam automaticamente para a fila principal. Os gráficos históricos usam a categoria de cada processo no horário da coleta; o histórico bruto de coletas é preservado. Entradas fora desse intervalo mantêm a contagem desde a última movimentação, inclusive durante fins de semana posteriores. Timestamps inválidos, ausentes ou futuros ficam indisponíveis e são excluídos de maior espera, mediana e limite, com cobertura visível. A movimentação guarda texto original, instante ISO e fuso da leitura.

Cada operação reserva a coleta desde a preparação da autenticação. Ao reiniciar o servidor, bloqueios com PID comprovadamente encerrado são liberados e execuções interrompidas são sinalizadas, mantendo a última fila válida. Bloqueios antigos sem PID exigem recuperação administrativa. **Somente depois de confirmar que nenhum coletor está ativo**, encerre o registro interrompido com:

```bash
npm run collect -- recover
```

## Testes e build

```bash
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

Se já houver Chrome instalado, pode-se dispensar o download do Chromium:

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/google/chrome/chrome npm run test:e2e
```

Os testes de navegador iniciam a API local com um banco temporário exclusivo, sem modificar a demonstração. Usam a porta **3002**, mantendo o painel em 3001 disponível. `E2E_PORT` permite escolher outra porta livre. Capturas móvel/offline são gravadas em `test-results/` (ignorado pelo Git).

## PWA e instalação

Execute o build e `npm start`. No Chrome/Edge, abra a URL local e use a opção de instalar aplicativo do navegador; confirme o manifesto em DevTools → Application. Em dispositivos móveis, é preciso HTTPS válido para acesso remoto; a instalação local não autoriza expor o servidor.

Após a primeira abertura online e ativação do service worker, desligue a conexão e reabra/recarregue o aplicativo instalado: a interface deve abrir com a mensagem **API indisponível**. Nenhum processo é apresentado a partir do cache. O service worker é gerado com uma lista explícita dos arquivos públicos da interface. API, respostas de processos e credenciais ficam fora do cache. O servidor envia `Cache-Control: no-store` em `/api`.

## Arquitetura e integração real

- `src/collector/`: orquestração, validação, fonte fictícia, adaptador Playwright e comando manual.
- `src/server/store.ts`: transações SQLite, listas, execuções, detalhes, exigências separadas e mudanças observadas.
- `src/server/index.ts`: API e interface de produção, exclusivamente em loopback.
- `src/shared/domain.ts`: regra de espera, responsável, KPIs, filtros e ordenação.
- `src/web/App.tsx`: composição do painel, estado e integração com a API.
- `src/web/components/`, `lib/` e `styles/`: componentes, formatação e estilos da interface.
- `scripts/build-sw.ts` e `public/`: shell offline, manifesto e ícones PNG 192/512.
- `tests/unit/`, `tests/browser/` e `tests/fixtures/`: testes de lógica, navegador e dados sintéticos.
- `docs/references/`: requisitos originais e referências de design, separados dos arquivos servidos.

O mapa completo das pastas e as regras de organização estão em [docs/ESTRUTURA.md](docs/ESTRUTURA.md).

Leia [docs/COLETA_REAL.md](docs/COLETA_REAL.md) antes de habilitar a coleta autenticada. O mapa de leitura foi baseado em uma sessão assistida; o registro histórico está em `docs/HOMOLOGACAO.md`. A integração em outro ambiente exige sua própria confirmação do DOM e reconciliação. As fixtures isoladamente não comprovam o funcionamento no sistema real.

O servidor escuta somente em `127.0.0.1`. A API não retorna cookies ou estado de autenticação do SIGFÁCIL; esses dados ficam somente na memória dos navegadores da operação. Antes de qualquer disponibilização externa, implemente autenticação e autorização do painel/API, HTTPS e restrições de rede em um gateway apropriado. A versão entregue destina-se ao acesso local.

Os resultados executados e os limites da verificação estão em [docs/VALIDACAO.md](docs/VALIDACAO.md).

## Coleta autenticada de consulta

Por padrão, `npm start` abre o painel de dados coletados. O coletor acessa um único sistema, definido em `config/urls.json`, e usa `config/selectors.sigfacil.json` para ler as páginas. As ações são limitadas à autenticação, filtros de consulta, paginação e abertura dos detalhes.

```bash
npm run collect
npm run collect -- --retry PROTOCOLO
npm run collect -- --verify
SIGFACIL_PROFILE=real npm start
```

Os dados coletados ficam em `data/real.sqlite`. O modo de demonstração continua separado em `data/demo.sqlite`, exclusivamente para testes com dados fictícios. O nome interno `real` identifica os dados coletados, sem representar um segundo ambiente de acesso.

Bancos antigos, inclusive `data/homologacao.sqlite`, são preservados como arquivos históricos; eles não são mesclados automaticamente com a fila coletada. A nova configuração não abre nem modifica esses bancos.

### Medição do tempo de coleta

Com Node 24 e as credenciais locais configuradas, é possível medir somente a versão atual:

```bash
npm run benchmark:collection -- optimized
```

Cada comando executa uma coleta real, incluindo a conferência final, e atualiza a lista válida do banco configurado. Os relatórios em `data/benchmarks/` registram tempos, quantidade de leituras completas e de atualizações parciais, falhas e pendências. Não registram protocolos, empresas ou credenciais. O tempo de autenticação e preparação inicial é separado do tempo de coleta. Compare também a quantidade de processos e as falhas: variações na fila e no serviço podem afetar o resultado.

Os resultados históricos `before.json` e `after.json` foram preservados; a nova medição está em `optimized.json`. A opção `--full` força a leitura completa, mantendo cache, duas abas e extração em lote; ela não recria a versão histórica sequencial. O [comparativo das três versões](docs/DESEMPENHO_COLETA.md) detalha os tempos e os limites da medição.
