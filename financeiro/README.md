# Plantabem — financeiro

App isolado que fala com a API do Mercado Pago: aceita pagamento por **cartão
de crédito** e **Pix com QR code** para as assinaturas da Plantabem, e mostra o
**extrato das transações**. Vive no subdomínio `financeiro.plantabem.com.br`
(pasta `/financeiro` na hospedagem), separado do site e da API principal
(`web/` e `api/`) de propósito: só este app guarda as credenciais do Mercado
Pago — se o site principal tiver um problema de segurança, o Mercado Pago não
é afetado, e vice-versa.

Stack: Node 24 · TypeScript · Hono (`@hono/node-server`) · MySQL (hospedagem,
via `mysql2`) · zod. Sem build de front: as páginas (`/checkout`, `/extrato`,
`/entrar`) são HTML gerado no servidor com um pouco de JavaScript simples
embutido — sem React, sem bundler.

## Como as três partes se falam

```
web/ (React)  ──POST /api/signup──►  api/ (Hono)
                                        │ assina um "ticket" (cliente, plano, ciclo)
                                        ▼
                              financeiro/checkout?t=TICKET
                                        │ cliente paga (cartão ou Pix)
                                        ▼
                          financeiro fala com api.mercadopago.com
                                        │ aprovado (webhook OU polling da tela de status)
                                        ▼
                api/internal/payments/confirm  (header x-internal-key)
                                        │
                                        ▼
                     cliente é ativado/renovado (api/src/lib/billing.ts)
```

A API principal **nunca** tem as credenciais do Mercado Pago. O financeiro
**nunca** tem acesso ao banco principal (clientes, plantas etc.) — só manda um
`customerId` de volta para a API confirmar.

## Credenciais do Mercado Pago

Em **Mercado Pago → Seu negócio → Configurações → Suas integrações →
(sua aplicação) → Credenciais de produção**:

- **Public key** → `MP_PUBLIC_KEY` (pode ir para o navegador; é para isso que existe).
- **Access token** → `MP_ACCESS_TOKEN` (fica só no servidor; é com ele que criamos
  as cobranças de verdade. **Nunca** coloque num commit, num log ou no front).

Em **Webhooks** (na mesma aplicação), configure a URL
`https://financeiro.plantabem.com.br/api/webhooks/mercadopago`, eventos
`Pagamentos` **e `Planos e assinaturas`** (a cobrança recorrente no cartão
notifica por este segundo evento; sem ele o plano não renova sozinho), e copie a
**Assinatura secreta** → `MP_WEBHOOK_SECRET` (confere o
header `x-signature` de cada notificação; sem ela, qualquer um poderia chamar
o webhook se fingindo de Mercado Pago).

`Client id`/`Client secret` (OAuth) **não são usados aqui**: servem para apps
tipo marketplace, que processam pagamentos *em nome de outros* vendedores
Mercado Pago. Como a Plantabem cobra na própria conta, só o par
public key/access token é necessário — pode deixar de fora do `.env`.

## Variáveis de ambiente

Copie `.env.example` para `.env` e ajuste:

| Variável | Uso |
| --- | --- |
| `PORT` | Porta HTTP (padrão `8788`) |
| `SELF_URL` | URL pública deste app (vai no `notification_url` mandado ao Mercado Pago) |
| `SITE_URL` | URL do site principal (para onde o cliente volta depois de pagar) |
| `MP_PUBLIC_KEY` | Chave pública (Payment Brick no `/checkout`) |
| `MP_ACCESS_TOKEN` | Token privado (cria e consulta pagamentos) |
| `MP_WEBHOOK_SECRET` | Assinatura secreta (confere o webhook) |
| `CHECKOUT_LINK_SECRET` | Confere o ticket do link de checkout. **Tem que ser igual** ao `CHECKOUT_LINK_SECRET` de `api/.env` |
| `INTERNAL_API_KEY` | Autentica a chamada de volta para a API. **Tem que ser igual** ao `INTERNAL_API_KEY` de `api/.env` |
| `API_URL` | Base da API principal (onde mora `POST /api/internal/payments/confirm`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` | Login do extrato (gere o hash com `npm run create-admin`) |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexão com o MySQL da hospedagem (guarda `payments`/`admin_sessions`). **Nunca** coloque a senha de verdade num commit — só no `.env` local ou nas variáveis de ambiente do painel da hospedagem |
| `TRUST_PROXY`, `SESSION_DAYS`, `NODE_ENV` | Mesmo significado de `api/README.md` |

**Nos dois lados** (`api/.env` e `financeiro/.env`) defina os mesmos valores
para `CHECKOUT_LINK_SECRET` e `INTERNAL_API_KEY` — são textos longos e
aleatórios que você mesmo inventa (ex.: `openssl rand -hex 32`), diferentes um
do outro. Sem eles, o financeiro recusa o link de checkout e a API ignora a
confirmação de pagamento.

## Como rodar

```bash
cd financeiro
npm install
cp .env.example .env            # preencha as credenciais do Mercado Pago, os 2 segredos e o MySQL (DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD)
ADMIN_PASSWORD='uma-senha-forte' npm run create-admin   # cole o hash em ADMIN_PASSWORD_HASH, defina ADMIN_EMAIL
npm run dev                     # http://localhost:8788
```

As tabelas (`payments`, `subscriptions`, `admin_sessions`, `schema_migrations`) são criadas
automaticamente no MySQL na primeira vez que o app sobe (`openDb()` roda as
migrações pendentes; numa base que já existia, a 2ª migração só acrescenta colunas).

## Cobrança recorrente no cartão

No `/checkout`, a aba **Cartão** tem a opção *Renovar automaticamente no cartão*
(marcada por padrão; o texto avisa que a cobrança se repete até o cliente cancelar).
Marcada, o token do cartão vira uma **assinatura** do Mercado Pago
(`POST /api/checkout/subscription`, API `/preapproval`): mensal = a cada 1 mês,
anual = a cada 12 meses, no valor de `src/plans.ts`. Desmarcada (ou no Pix), o
pagamento é único, como antes.

- A 1ª cobrança sai em até cerca de **1 hora** após criar a assinatura (regra do
  Mercado Pago); o cliente só é ativado quando ela é aprovada.
- Cada cobrança chega pelo webhook `subscription_authorized_payment`, vira uma linha
  em `payments` (com `subscription_id`) e renova o plano na API pelo mesmo caminho do
  pagamento único. Cobrança recusada: o Mercado Pago tenta de novo (até 4 vezes) e,
  após 3 parcelas recusadas, cancela a assinatura (evento `subscription_preapproval`).
- Cliente cancelado no painel da equipe: a API chama `POST /api/internal/subscriptions/cancel`
  (`x-internal-key`) e a assinatura é cancelada no Mercado Pago. Se essa chamada falhar,
  fica só no log da API: cancele a assinatura no painel do Mercado Pago.
- `POST /api/payments/sync` (botão «Sincronizar» do extrato) também reconsulta as
  assinaturas em vigor, caso algum webhook tenha se perdido.
- Em teste, o `payer_email` da assinatura precisa ser de um usuário de teste do Mercado Pago.

## Base de dados: vencimento e WhatsApp

`payments` guarda, além do pagamento, o que permite cruzar com a base da API:

| Coluna | O que é |
| --- | --- |
| `whatsapp` | WhatsApp do cliente (só dígitos, DDD + número). Vem do ticket de checkout; se faltar, é preenchido quando a API confirma o pagamento |
| `plan_expires_at` | Até quando o plano vale depois deste pagamento (AAAA-MM-DD), o `renewal_date` que a API devolve ao confirmar. Vazio enquanto o pagamento não foi aprovado e confirmado |
| `subscription_id` | Assinatura recorrente de origem (`subscriptions.mp_preapproval_id`); vazio = pagamento único |

`subscriptions` tem uma linha por assinatura recorrente: `customer_id`, `whatsapp`,
`mp_preapproval_id`, `status` (`pending`, `authorized`, `paused` ou `cancelled`), `plan`,
`cycle`, `amount_cents`, `next_payment_date`, `plan_expires_at` e `cancelled_at`.

Pagamentos feitos antes dessa mudança ficam com `whatsapp` e `plan_expires_at` vazios.

Para testar de ponta a ponta localmente, use as [credenciais de teste](https://www.mercadopago.com.br/developers/pt/docs/checkout-api/additional-content/test-cards)
do Mercado Pago (cartões e usuários de teste) e um túnel (`cloudflared tunnel
--url http://localhost:8788`) para o webhook conseguir chegar até você.

## Rotas

| Rota | O que faz |
| --- | --- |
| `GET /checkout?t=TICKET` | Página de pagamento (cartão e Pix). O `ticket` vem da API principal e expira em 30 min |
| `POST /api/checkout/pix` | Cria o pagamento Pix; devolve o QR code |
| `POST /api/checkout/card` | Cria o pagamento no cartão (token gerado pelo Payment Brick) |
| `POST /api/checkout/subscription` | Cria a assinatura recorrente no cartão (mesmo token do Brick) |
| `GET /api/checkout/status/:id` | A tela do Pix usa para saber quando foi aprovado (também consulta o Mercado Pago direto, não depende só do webhook) |
| `POST /api/webhooks/mercadopago` | Notificação do Mercado Pago (assinatura conferida); atualiza o status e confirma na API principal |
| `GET /entrar`, `POST /api/auth/login`, `POST /api/auth/logout` | Login do extrato (uma conta só, de `ADMIN_EMAIL`/`ADMIN_PASSWORD_HASH`) |
| `GET /extrato` | Página do extrato (lista local, atualizada pelo webhook) |
| `GET /api/payments` | Extrato em JSON (filtros: `status`, `q`, `from`, `to`, `limit`, `offset`) |
| `POST /api/payments/sync` | Busca na API do Mercado Pago (últimos 30 dias) o que não chegou pelo webhook, e reconsulta as assinaturas em vigor |
| `POST /api/internal/subscriptions/cancel` | Chamada pela API (`x-internal-key`) ao cancelar um cliente: cancela a cobrança recorrente dele |

## Segurança

- O `access token` e a `assinatura secreta` do Mercado Pago só existem como
  variáveis de ambiente neste app — nunca em código, nunca no front, nunca em log.
- As credenciais do MySQL (`DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASSWORD`)
  seguem a mesma regra: só em `.env` local (fora do git) ou nas variáveis de
  ambiente do painel da hospedagem — nunca em código, commit ou log.
- O preço cobrado **nunca** vem do navegador: `/api/checkout/pix` e `/api/checkout/card`
  recalculam o valor a partir de `plan`/`cycle` (dentro do ticket assinado) na
  tabela `src/plans.ts` — a mesma de `api/src/plans.ts` (mude os dois juntos).
  Alterar o DOM ou interceptar a requisição não muda quanto é cobrado de verdade.
- O número do cartão nunca passa pelo nosso servidor: o Payment Brick tokeniza
  dentro de um iframe do próprio Mercado Pago (SAQ A); só o `token` chega aqui.
  Isso também significa que este app está fora do escopo de PCI-DSS.
- O webhook confere `x-signature` (HMAC do segredo) e, mesmo assim, nunca
  confia no corpo da notificação: sempre busca o pagamento de novo em
  `api.mercadopago.com` com o `access token` antes de agir.
- A chamada de volta para a API principal usa um cabeçalho secreto
  (`x-internal-key`) e é idempotente: um pagamento só ativa/renova o cliente
  uma vez, mesmo que o Mercado Pago reenvie o webhook.
- Sessão do extrato: cookie `httpOnly`, `Secure` em produção, expira em
  `SESSION_DAYS` dias; senha com scrypt (nunca texto puro).

## Produção (Hostinger)

Segundo Web app Node.js da Hostinger (além do de `api/`), apontando para o
subdomínio `financeiro.plantabem.com.br`:

| Campo | Valor |
|---|---|
| Diretório raiz | `financeiro` |
| Versão do Node | 24.x |
| Comando de construção | `npm run build` |
| Arquivo de entrada | `server.js` |

O banco é o MySQL da hospedagem (ver variáveis `DB_HOST`/`DB_PORT`/`DB_NAME`/
`DB_USER`/`DB_PASSWORD` acima) — sobrevive aos deploys porque fica fora das
pastas de versão que a Hostinger cria a cada deploy.
