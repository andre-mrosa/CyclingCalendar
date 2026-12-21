# Sessões do Cycling Calendar

A aplicação usa Better Auth e PostgreSQL. O identificador de uma conta migrada mantém-se igual ao anterior para preservar as relações com guardadas, alertas, inscrições e pedidos. Os novos identificadores também começam por `user_`.

## Configuração

- Definir `BETTER_AUTH_SECRET` com um segredo aleatório de pelo menos 32 bytes. Manter a chave estável, pois também protege os acessos OAuth.
- Definir `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. Em produção, registar o retorno `https://www.cyclingcalendar.pt/api/auth/callback/google`. Em desenvolvimento usar outro cliente, a origem local `BETTER_AUTH_URL` e uma base de testes.
- Definir `RESEND_API_KEY` e `EDITION_ALERTS_FROM_EMAIL` para códigos por email. Estes códigos expiram ao fim de dez minutos e não são palavras-passe.
- Usar `POSTGRES_URL_NON_POOLING` para as migrações do Prisma. A aplicação continua a usar a ligação partilhada.

## Comportamento

A opção de manter a sessão cria um cookie persistente e uma sessão de 365 dias. A consulta do perfil renova o prazo no máximo uma vez por dia. Sem a opção, o cookie é temporário e o servidor limita a sessão a 24 horas. O indicador `cycling_active` apenas evita pedidos anónimos. Todas as operações autenticadas validam o cookie HttpOnly no servidor e a sessão na base de dados. As alterações administrativas exigem uma sessão criada nos últimos 30 minutos.

A entrada por Google pede as permissões de calendário apenas quando escolhidas. Também se pode ligar o calendário a partir do menu de conta com o mesmo email verificado. A migração não transporta tokens OAuth nem sessões. Cada dispositivo precisa de entrar uma vez. A opção de terminar outras sessões encontra-se no menu de conta.

## Operação após a migração

O importador inicial deixou de estar exposto. Não voltar a importar contas nem reativar o webhook antigo. Os novos dados pertencem às tabelas CcUser, CcProfile, CcSession e CcAccount. Os trabalhos de alertas leem as contas diretamente na base de dados. Durante a transição, verificar também as cópias antigas ao processar pedidos de eliminação.

Em caso de incidente, preservar os dados atuais antes de qualquer reversão. A versão anterior lê o estado histórico do Clerk e não recebe alterações posteriores à migração. Não substituir nem apagar as tabelas novas. Validar o primeiro acesso por Google, a autorização do Calendar e o primeiro código de email antes de desativar definitivamente o serviço antigo.

Os testes em `tests/local-auth.test.mjs` usam SQLite em memória, uma entrega de email simulada e respostas OAuth fictícias. Não usam credenciais nem enviam mensagens reais.
