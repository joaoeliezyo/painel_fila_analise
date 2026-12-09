# Configuração dos destinos

O arquivo `urls.json` define um único destino para a coleta, sem separação entre produção e homologação:

```json
{
  "loginUrl": "https://autenticacao.piauidigital.pi.gov.br/",
  "listingUrl": "https://interno.piauidigital.pi.gov.br/sigfacil/visualizar-processos/"
}
```

- `loginUrl`: página onde o operador digita login e senha.
- `listingUrl`: página de consulta da fila, com caminho iniciado por `/sigfacil/`.

As URLs precisam ser completas, usar HTTPS e não conter credenciais embutidas ou fragmentos. Os links dos detalhes são extraídos da listagem, resolvidos a partir da página consultada e validados na mesma origem. Não é necessário cadastrar uma URL para cada protocolo.

## Autenticação e atualização

Preencha o arquivo local `.auth/credentials.json` com `username` e `password` do usuário de consulta. Esse arquivo não é versionado nem publicado. `credentials.example.json` é somente o modelo com campos vazios; não coloque credenciais reais nele. O caminho pode ser alterado por `SIGFACIL_CREDENTIALS_FILE`.

Inicie com `npm start` e clique em **Atualizar dados** no painel. A autenticação e a leitura são realizadas em um navegador invisível. A interface mostra cada etapa e uma barra horizontal com progresso baseado nas contagens da fila e dos detalhes. Não é necessário login manual ou confirmação no terminal para atualizar pela aplicação.

O arquivo `selectors.login.json` define os campos de usuário, senha e botão de entrada do site. Os seletores atuais correspondem ao formulário público `/login/check`. Para outro formulário, use `SIGFACIL_LOGIN_SELECTORS`. O coletor não preenche credenciais em formulário com destino fora da origem de login configurada.

O comando `npm run collect` permanece como alternativa administrativa manual. Para conferir o resultado da leitura, consulte `docs/COLETA_REAL.md`. A demonstração permanece sem acesso ao SIGFÁCIL.

## Precedência das configurações

1. O arquivo padrão é `config/urls.json`, relativo à raiz do projeto.
2. `SIGFACIL_URLS_FILE` pode selecionar outro arquivo com o mesmo formato.
3. `SIGFACIL_LOGIN_URL` e `SIGFACIL_LIST_URL`, quando definidas, substituem seus respectivos valores do arquivo por compatibilidade com comandos anteriores.

As alterações são lidas ao iniciar o coletor ou o servidor. Use o mesmo arquivo nos dois. Se a origem da listagem mudar, o banco antigo não pode ser reaproveitado para outra origem; escolha outro `DATABASE_PATH`.

O arquivo `urls.json` configura somente URLs. Login e senha pertencem exclusivamente ao arquivo local de credenciais. `selectors.sigfacil.json` continua responsável apenas pelos seletores usados na leitura das páginas.
