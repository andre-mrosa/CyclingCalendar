# Cycling Calendar

Calendário de provas de ciclismo em Portugal, com pesquisa, uma área «As minhas provas», estados de participação e seguimento de novas edições. Aplicação Next.js, PostgreSQL/Prisma e autenticação Clerk.

## Desenvolvimento

```powershell
npm ci
# Configurar .env.local a partir de .env.example
npm run dev
```

Validação antes de publicar:

```powershell
npm test
npm run lint
npm run build
```

As migrações de produção são aplicadas com `npx prisma migrate deploy`, usando a ligação da base correta. Não executar operações de reset numa base existente. Ver [preparação da BD](maintenance/DATABASE.md).

## Sincronização

O cron consulta as cinco fontes à quarta-feira, às 01:00 UTC (01:00 no inverno / 02:00 no verão em Portugal continental): FPC, Cabreira, Stop and Go, Recorde Pessoal e Apedalar. O plano cobre o ano atual e o seguinte; a recolha histórica está desativada. O workflow persiste as etapas e uma reserva na BD impede execuções simultâneas. Os organizadores mantêm a recolha mensal. O painel permite executar apenas Stop and Go; os períodos de espera e a retoma após HTTP 429 continuam a ser respeitados.

MQ Series e Bairrada 150 têm uma recolha separada no dia 1 de cada mês às 05:00 UTC. O estado persistente impede consultas repetidas no mesmo mês. Provas anunciadas só por mês mostram «—» no dia; aberturas de inscrições mensais podem ser exportadas como lembrete previsto no dia 1. Ver [recolha mensal dos organizadores](maintenance/ORGANIZADORES-MENSAL-2026-11-05.md).

A recolha guarda factos mínimos, respeita recusas de acesso e reutiliza páginas já descarregadas. A classificação e as correspondências entre fontes passam por regras partilhadas. Datas, modalidades e escalões sem evidência ficam por confirmar. O painel de qualidade distingue resultados válidos de falhas de leitura; processados não significa provas novas.

### Recolha em GitHub Actions

No GitHub, cria o ambiente `scraper-production` com o segredo `SCRAPER_DATABASE_URL`. Usa a ligação PostgreSQL de produção com TLS. O workflow **Recolha do calendário** está disponível em **Actions** e pode executar `weekly`, `organizers` ou `stopandgo` a partir de `master`. A execução grava provas, estado e registos na base indicada.

A ativação dos horários usa a variável do repositório `SCRAPER_SCHEDULES_ENABLED=true`. Depois de confirmar a primeira recolha em produção pelo GitHub, transfere os dois agendamentos de recolha de `vercel.json` antes de ativar a variável. Os horários no GitHub são quarta-feira às 01:10 UTC e dia 1 às 05:10 UTC. Os agendamentos dos alertas e os comandos manuais do painel continuam na Vercel.

O comando correspondente é `node maintenance/run-scraper.mjs weekly` com `SCRAPER_DATABASE_URL` definido. A retoma do Stop and Go respeita o período de espera persistido. Se a espera ultrapassar o tempo disponível no job, a execução indica quando a fonte permite nova tentativa.

- [Classificação automática](maintenance/SCRAPER-CLASSIFICATION.md)
- [Auditoria atual dos scrapers](maintenance/SCRAPER-AUDIT-2026-11-02.md)
- [Favoritos e novas edições](maintenance/FAVORITE-EDITIONS.md)
- [Agenda, estados pessoais e avisos de alterações](maintenance/PERSONAL-CALENDAR-2026-11-02.md)
- [Notificações mobile](maintenance/favorite-push.md)
- [App instalada: offline e atualizações](maintenance/PWA-2026-11-04.md)
- [Privacidade e retenção](maintenance/PRIVACY-OPERATIONS.md)
- [Revisão legal e limites](maintenance/LEGAL-COMPLIANCE-2026-10-30.md)
- [SEO](maintenance/SEO-2026-10-28.md)

Emails e push exigem configuração do serviço e consentimento de cada utilizador. Um estado pessoal como «Já estou inscrito» não efetua uma inscrição na organização.

## Organização

- `app/`: páginas, componentes, APIs, workflows e regras do calendário.
- `prisma/`: schema e histórico completo de migrações.
- `tests/`: testes e fixtures locais.
- `public/`: recursos publicados, incluindo ícones e service worker.
- `maintenance/`: ferramentas operacionais e relatórios técnicos com datas e limites de validação.
- `.agents/skills/`: cópia canónica das ferramentas de apoio aos agentes.

Os recursos da marca são gerados com `npm run brand:icons`. Para exportações destinadas ao Google, executar `node maintenance/export-google-logo.mjs`; a pasta `exports/` é gerada e não entra no Git nem no deploy.

Credenciais, bases locais, backups e `.qa-tools/` ficam fora do Git. As rotas de compatibilidade e as migrações antigas são conservadas para instalações e clientes existentes.
