# Operação do calendário

## Recolha e publicação

O workflow [.github/workflows/scraper.yml](../.github/workflows/scraper.yml) corre em `master`, no ambiente `scraper-production`, com a ligação PostgreSQL `SCRAPER_DATABASE_URL`. O agendamento semanal é quarta-feira às 01h10 UTC. Os organizadores são consultados no dia 1 às 05h10 UTC. O GitHub pode atrasar ou omitir arranques. Verificar o painel de administração depois do dia 2 e se passarem mais de oito dias sem a recolha semanal.

Em Actions, escolher **Recolha do calendário** e **Run workflow**. Escolher `weekly`, `organizers` ou `stopandgo`. Não repetir um trabalho em execução. O resumo público contém totais operacionais. Os erros de leitura por URL e os avisos de qualidade ficam no painel reservado. Uma execução parcial pode ter gravado eventos válidos. Uma página adiada não equivale a uma prova em falta.

A Stop and Go usa primeiro as listagens de ciclismo, depois sinais de modalidade e uma amostra rotativa de páginas ambíguas. Cada tentativa trata até 90 candidatos de detalhe. Sitemap, listagens e inscrições podem exigir pedidos adicionais. Há pelo menos dois segundos entre pedidos. Exclusões recentes expiram após 14 dias para páginas indisponíveis, 28 para outras épocas e 42 para eventos passados ou de outras modalidades. As listagens explícitas têm prioridade sobre estas exclusões. A mudança de época invalida o histórico.

Respeitar sempre o período de espera da fonte. Em HTTP 401 ou 403 o trabalho termina a recolha da fonte, com espera de 24 horas por omissão. Um 429 permite até três retomas com um minuto de margem, dentro do orçamento de duas horas. Confirmar a causa com o fornecedor se a recusa persistir. Não forçar um recomeço. Para os organizadores, uma correção de leitura admite uma nova tentativa controlada no mesmo mês apenas após erro e respeitando todos os bloqueios.

O processo publica quatro conjuntos comprimidos no PostgreSQL numa transação, apenas com dados públicos. As chaves operacionais ficam fora da limpeza de logs. Uma alteração das linhas invalida a versão e volta a ativar as consultas diretas na próxima leitura sem cache. As caches das listas usam cinco minutos e as páginas de prova e o sitemap usam revalidação de quinze minutos. Após uma retirada urgente, invalidar também as caches de páginas e CDN e verificar os endereços afetados.

## Alertas

O Vercel continua responsável pelos quatro horários enquanto estiverem declarados em `vercel.json`. Manter o ambiente `alerts-production` limitado à branch `master`, sem tags. Usar uma ligação com permissões mínimas e apenas credenciais de produção correspondentes ao site. Nunca copiar segredos para o repositório, logs ou argumentos de comandos.

1. Configurar como segredos do ambiente `ALERTS_DATABASE_URL`, `CLERK_SECRET_KEY`, `RESEND_API_KEY`, `EDITION_ALERTS_FROM_EMAIL`, `VAPID_PRIVATE_KEY` e `VAPID_PUBLIC_KEY`. Preservar o par VAPID das subscrições existentes.
2. Executar manualmente **Alertas do calendário**. O modo `check` valida formatos, par VAPID e leitura das tabelas. Não testa o envio nem a validade remota das chaves dos fornecedores.
3. Para migrar o email, remover os três horários correspondentes, publicar, confirmar a ausência dos horários antigos e aguardar o fim dos trabalhos ativos. Só depois definir a variável do repositório `EXTERNAL_EMAIL_ENABLED=true`. O processamento diário fica agendado para as 04h17 UTC. Rever os totais e qualquer estado `needs-review` antes de repetir envios.
4. Para migrar push, usar um agendador externo com garantias de horário. Após retirar o horário antigo, aguardar o fim do workflow ativo de até 25 horas. Só então configurar `EXTERNAL_PUSH_ENABLED=true` e executar `node maintenance/run-alerts.mjs push` a cada 15 minutos. Não existe envio push agendado pelo GitHub.
5. Para reverter, desativar primeiro o emissor externo e esperar pelo fim dos trabalhos. Repor os horários originais no Vercel e verificar email e push separadamente.

## Verificação da publicação

Confirmar a revisão de produção, as respostas de `/api/app-version`, `/api/sync-version`, `/api/events?year=2027` e `/sitemap.xml`, a ausência de horários de scraping no Vercel e a resposta 410 dos antigos disparos de recolha. Acompanhar CPU ativa de funções e middleware, pedidos por rota, cache e erros de origem durante a primeira semana. Uma medição local de tempo de execução não determina a poupança faturada.
