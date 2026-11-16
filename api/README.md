# Plantabem — API

Back-end do teste de validação da Plantabem (assinatura com atendimento pelo
WhatsApp e aviso semanal no dia que o cliente escolhe). Faz o cadastro público e
serve o painel interno da equipe.

## Planos (v2)

Fonte única: `src/plans.ts` (também servida em `GET /api/plans`). Valores em centavos.

| Plano | Plantas | Mensal | Anual |
| --- | --- | --- | --- |
| `vaso` | até 5 | 1990 (R$ 19,90) | 17910 (R$ 179,10) |
| `varanda` | até 15 | 3490 (R$ 34,90) | 31410 (R$ 314,10) |
| `jardim` | até 40 | 5990 (R$ 59,90) | 53910 (R$ 539,10) |

Acima de 40 plantas (empresas) é sob consulta e não passa pelo cadastro.
Ciclos: `mensal` (renova a cada 30 dias) e `anual` (a cada 365 dias, conta 12
meses pagos). Dia do aviso semanal: `seg` `ter` `qua` `qui` `sex` `sab` `dom`.

Stack: Node 26 · TypeScript · Hono (`@hono/node-server`) · SQLite embutido
(`node:sqlite`, sem dependências nativas) · zod · `node --test`.

O Node roda os arquivos `.ts` direto (remoção de tipos nativa), então `dev`,
`test` e `create-staff` não precisam de build. O `build` gera `dist/` para produção.

## Como rodar

```bash
cd api
npm install
cp .env.example .env          # ajuste WEB_ORIGIN, PAYMENT_LINK etc.
STAFF_EMAIL=voce@exemplo.com STAFF_PASSWORD='uma-senha-forte' STAFF_NAME=Você npm run create-staff
npm run dev                   # http://localhost:8787
```

| Script | O que faz |
| --- | --- |
| `npm run dev` | Sobe a API com recarga automática (`node --watch`) |
| `npm run build` | Compila para `dist/` com `tsc` |
| `npm start` | Roda a versão compilada (`dist/src/index.js`) |
| `npm test` | Roda os testes (banco em memória, nada é gravado em disco) |
| `npm run typecheck` | Só verifica tipos |
| `npm run create-staff` | Cria um usuário da equipe com `STAFF_EMAIL`/`STAFF_PASSWORD` (e `STAFF_NAME` opcional). Se o e-mail já existe, troca a senha e encerra as sessões dele |

O banco fica em `api/data/plantabem.db` (diretório ignorado pelo git) e as
tabelas são criadas/migradas automaticamente na inicialização. Backup = copiar
esse arquivo (com o servidor parado, ou usando `sqlite3 .backup`).

## Variáveis de ambiente

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PORT` | `8787` | Porta HTTP |
| `WEB_ORIGIN` | `http://localhost:5173` | Única origem liberada no CORS (com cookies). Vazio = CORS desligado |
| `PAYMENT_LINK` | vazio | Link de pagamento devolvido em `/api/config` e no signup |
| `WHATSAPP_NUMBER` | vazio | Número da equipe (só dígitos) devolvido em `/api/config` |
| `DATABASE_PATH` | `api/data/plantabem.db` | Arquivo SQLite |
| `NODE_ENV` | — | `production` liga o atributo `Secure` no cookie de sessão |
| `TRUST_PROXY` | `0` | `1` para usar `X-Forwarded-For` no limite por IP (só atrás de proxy reverso) |
| `MINUTES_LIMIT` | `30` | Minutos/cliente/mês acima dos quais o cliente aparece em `customersOverLimit` |
| `SESSION_DAYS` | `14` | Validade da sessão da equipe |
| `STAFF_EMAIL`, `STAFF_PASSWORD`, `STAFF_NAME` | — | Só para `npm run create-staff` |

Nenhuma senha ou chave vai para o repositório: `.env` está no `.gitignore`.

## Integrações (ainda não ligadas)

- `src/services/whatsapp.ts` — interface `WhatsAppService`; a implementação
  atual (`NoopWhatsAppService`) só registra no log.
- `src/services/payment.ts` — interface `PaymentService`; a atual
  (`NoopPaymentService`) devolve o `PAYMENT_LINK` fixo.

Os comentários nesses arquivos explicam onde a integração real entra. As
implementações são escolhidas em `src/services/index.ts`.

Enquanto não há pagamento integrado, a equipe ativa o cliente
(`PATCH /api/customers/:id/status` → `ativo`) e registra cada renovação
(`POST /api/customers/:id/renew`) pelo painel.

## Erros

Todos os erros são JSON, com mensagem em português:

```json
{ "error": { "code": "dados_invalidos", "message": "Alguns dados estão inválidos. Confira os campos.",
             "details": [{ "field": "plants", "message": "O plano Vaso cobre até 5 plantas. Para 6 plantas, escolha o plano Varanda (até 15)." }] } }
```

Códigos HTTP usados: 400 (validação), 401 (sem sessão / login inválido), 404,
409 (conflito: WhatsApp já cadastrado, limite de plantas, renovar não ativo),
413, 415 (corpo não é JSON), 429 (limite de requisições), 500.

## Rotas

Corpos de requisição sempre em JSON (`Content-Type: application/json`).
Datas de negócio em `AAAA-MM-DD` no fuso de São Paulo; carimbos de data/hora em ISO UTC.

### Públicas

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/health` | `{ ok: true }` |
| GET | `/api/config` | `{ paymentLink, whatsappNumber }` (vazios se não configurados) |
| GET | `/api/plans` | Tabela de planos (ver abaixo) |
| POST | `/api/signup` | Cadastro (limite: 10 por IP a cada 15 min) |

`GET /api/plans`:

```json
{
  "currency": "BRL",
  "plans": [
    { "id": "vaso", "name": "Vaso", "maxPlants": 5, "prices": { "mensal": 1990, "anual": 17910 } },
    { "id": "varanda", "name": "Varanda", "maxPlants": 15, "prices": { "mensal": 3490, "anual": 31410 } },
    { "id": "jardim", "name": "Jardim", "maxPlants": 40, "prices": { "mensal": 5990, "anual": 53910 } }
  ],
  "cycles": ["mensal", "anual"],
  "weekdays": ["seg", "ter", "qua", "qui", "sex", "sab", "dom"],
  "enterprise": { "minPlants": 41, "price": null, "note": "Sob consulta" }
}
```

`POST /api/signup`:

```json
{
  "name": "Maria Souza",
  "whatsapp": "(11) 98765-4321",
  "email": "maria@exemplo.com",
  "city": "São Paulo",
  "lgpdConsent": true,
  "plan": "varanda",
  "cycle": "mensal",
  "noticeDay": "sab",
  "pets": [{ "species": "gato", "name": "Mingau" }],
  "plants": [
    { "nickname": "Costela", "light": "meia_sombra", "potType": "plástico", "environment": "dentro", "notes": "opcional" }
  ]
}
```

- `whatsapp`: aceita máscara e `+55`; é gravado só com dígitos (DDD + número).
- `email` é opcional; `pets` é opcional ou vazio (máx. 10).
- `plan` (`vaso` | `varanda` | `jardim`), `cycle` (`mensal` | `anual`) e `noticeDay`
  (`seg` … `dom`) são obrigatórios.
- `plants`: de 1 até o limite do plano escolhido; acima dele o erro em `plants`
  sugere o plano seguinte, e acima de 40 diz que é sob consulta. `light`: `sol_direto` | `meia_sombra` | `sombra`; `environment`: `dentro` | `fora`.
  Espécie e toxicidade ficam para a equipe (`species: null`, `toxicity: "incerta"`).
- `lgpdConsent` precisa ser `true`; a data do consentimento é gravada.
- Tudo é gravado numa única transação. Resposta `201`:
  `{ "id": 1, "status": "aguardando_pagamento", "plan": "varanda", "cycle": "mensal", "noticeDay": "sab", "amountCents": 3490, "paymentLink": "..." }`.
  O checkout (`services.payment.createCheckout`) recebe plano, ciclo e valor.
- `409 whatsapp_ja_cadastrado` se já existe cadastro não cancelado com o mesmo WhatsApp.

### Autenticação da equipe

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/api/auth/login` | `{ email, password }` → `{ user }` e cookie `pb_session` (limite: 10 por IP a cada 15 min) |
| POST | `/api/auth/logout` | Encerra a sessão e apaga o cookie |
| GET | `/api/auth/me` | `{ user }` ou 401 |

Cookie `pb_session`: `HttpOnly`, `SameSite=Lax`, `Secure` em produção. O banco
guarda só o SHA-256 do token. Senhas com `crypto.scrypt` e comparação em tempo
constante. O front deve chamar a API com `credentials: 'include'`.

Por causa do `SameSite=Lax`, front e API precisam estar no mesmo *site*
(ex.: `plantabem.com.br` e `api.plantabem.com.br`, ou a API atrás de `/api` no
mesmo domínio). Em desenvolvimento, `localhost:5173` → `localhost:8787` funciona.

### Protegidas (exigem sessão)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/customers?status=&q=&limit=&offset=` | Cada cliente traz `plan`, `cycle` e `noticeDay`. Lista com `plantCount`, `petCount`, `minutesThisMonth`. `q` busca em nome, e-mail, cidade e WhatsApp. Resposta `{ items, total, limit, offset }` |
| GET | `/api/customers/:id` | `{ customer, pets, plants[] (cada uma com reminders[]), interactions, minutesThisMonth }` |
| PATCH | `/api/customers/:id/status` | `{ status, reason?, startDate? }`. `cancelado` exige `reason`. A 1ª ativação grava `startDate` (padrão: hoje), `renewalDate` = início + 30 dias e 1 mês pago (anual: + 365 dias e 12 meses) |
| POST | `/api/customers/:id/renew` | Registra mais um ciclo pago (só clientes ativos): mensal `monthsPaid + 1`, `renewalDate + 30 dias`; anual `+ 12` e `+ 365 dias` |
| DELETE | `/api/customers/:id` | **Exclusão LGPD**: apaga cliente, pets, plantas, lembretes e interações |
| POST | `/api/customers/:id/plants` | Adiciona planta (409 se já atingiu o limite do plano do cliente). Aceita também `species` e `toxicity` |
| PATCH | `/api/plants/:id` | Edição parcial: `nickname`, `species`, `light`, `potType`, `environment`, `toxicity` (`toxica` \| `segura` \| `incerta`), `notes` |
| DELETE | `/api/plants/:id` | Remove planta (e os lembretes dela) |
| POST | `/api/customers/:id/interactions` | `{ minutes, question, answerSummary?, topic?, date? }`. O membro da equipe vem da sessão |
| DELETE | `/api/interactions/:id` | Remove interação |
| POST | `/api/reminders` | `{ plantId, type: rega \| adubacao \| revisao, nextDate, frequencyDays? }` |
| GET | `/api/reminders/:id` | Um lembrete |
| PATCH | `/api/reminders/:id` | Edição parcial: `type`, `nextDate`, `frequencyDays`, `doneAt` |
| POST | `/api/reminders/:id/done` | Marca feito hoje; se tem frequência, `nextDate` = hoje + frequência |
| DELETE | `/api/reminders/:id` | Remove |
| GET | `/api/reminders/week` | Pendentes até hoje + 7 dias (inclui atrasados, com `overdue: true`), de clientes não cancelados, com nome da planta e do cliente |
| GET | `/api/metrics` | Ver abaixo |

`topic` nas interações é opcional e serve para agrupar perguntas parecidas
(ex.: "toxicidade", "rega"); sem ele, o agrupamento usa o texto da pergunta.

### `GET /api/metrics`

```json
{
  "goals": { "payingCustomers": 30, "secondMonthRenewalRate": 0.6 },
  "customers": {
    "activePaying": 12, "awaitingPayment": 3, "cancelled": 2,
    "byPlan": { "vaso": 7, "varanda": 4, "jardim": 1 },
    "byCycle": { "mensal": 10, "anual": 2 }
  },
  "newThisWeek": { "signups": 5, "activations": 4 },
  "secondMonthRenewal": { "eligible": 8, "renewed": 5, "rate": 0.625 },
  "minutesThisMonth": {
    "month": "2026-11", "totalMinutes": 240, "limitPerCustomer": 30,
    "avgPerActiveCustomer": 20, "avgPerCustomerServed": 24,
    "customersOverLimit": [{ "customerId": 7, "name": "…", "status": "ativo", "minutes": 42 }]
  },
  "cancellationReasons": [{ "reason": "Achou caro", "count": 2 }],
  "topQuestions": [{ "question": "toxicidade", "count": 9 }]
}
```

Definições:
- **Pagantes ativos**: clientes com status `ativo`; `byPlan` e `byCycle` repartem esses ativos.
- **Novos na semana**: `signups` = cadastros nos últimos 7 dias; `activations` = clientes com início (1º pagamento) nos últimos 7 dias.
- **Renovação do 2º mês**: só assinantes mensais. Entre clientes mensais cujo início foi há 30 dias ou mais (`eligible`), quantos têm 2 ou mais meses pagos (`renewed`). `rate` é `null` enquanto ninguém completou o 1º mês.
- **Minutos no mês**: soma das interações do mês corrente. `avgPerActiveCustomer` divide pelo número de ativos; `avgPerCustomerServed`, por quem foi atendido no mês.
- **Motivos de cancelamento** e **perguntas frequentes**: agrupados sem diferenciar maiúsculas/minúsculas.

## Estrutura

```
src/
  index.ts          servidor HTTP
  app.ts            montagem do app (CORS, limites, rotas)
  config.ts         variáveis de ambiente
  db.ts             conexão SQLite + migrações (PRAGMA user_version)
  plans.ts          tabela de planos, ciclos e limites (fonte única)
  routes/           public, auth, customers, records (plantas/lembretes/interações), metrics
  services/         whatsapp.ts e payment.ts (pontos de extensão, hoje "noop")
  lib/              erros, validação (zod), datas, senha, limite de requisições
scripts/create-staff.ts
test/api.test.ts
```

Para mudar o esquema do banco, acrescente uma migração no fim da lista em
`src/db.ts` (nunca edite uma que já rodou).

Limite de requisições é em memória: vale para um único processo.
