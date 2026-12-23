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
| `WHATSAPP_TOKEN` | vazio | Token permanente da Cloud API (usuário do sistema). Com ele e o `WHATSAPP_PHONE_NUMBER_ID`, a API envia de verdade; sem eles, usa o noop (só log) |
| `WHATSAPP_PHONE_NUMBER_ID` | vazio | Id do número na Meta (não é o número de telefone) |
| `WHATSAPP_APP_SECRET` | vazio | Chave secreta do app na Meta: valida o `X-Hub-Signature-256` do webhook. Sem ela, o webhook responde 503 |
| `WHATSAPP_VERIFY_TOKEN` | vazio | Texto que vocês inventam e repetem na tela do webhook da Meta |
| `WHATSAPP_GRAPH_VERSION` | `v23.0` | Versão da Graph API |
| `WHATSAPP_NOTICE_TEMPLATE` | `aviso_semanal` | Modelo (categoria "utilidade") do aviso semanal fora da janela de 24 h: `{{1}}` nome, `{{2}}` resumo. `off` = só avisa dentro da janela |
| `WHATSAPP_DAY_ALERT_TEMPLATE` | `lembrete_do_dia` | Modelo ("utilidade") do lembrete do dia fora da janela de 24 h: `{{1}}` nome, `{{2}}` o que fazer hoje. `off` = só lembra dentro da janela |
| `WHATSAPP_WATER_TEMPLATE` | `lembrete_de_rega` | Modelo ("utilidade") do lembrete de rega fora da janela de 24 h: `{{1}}` nome, `{{2}}` planta, com dois botões de resposta rápida. `off` = só lembra dentro da janela |
| `ANTHROPIC_API_KEY` | vazio | Chave da Claude API. Sem ela, a IA não responde e toda conversa vai para a lista "Precisa de pessoa" |
| `SITE_URL` | `WEB_ORIGIN` | Endereço público do site, usado no link da política de privacidade enviado pelo WhatsApp |
| `MEDIA_DIR` | `api/data/media` | Onde ficam as fotos recebidas |
| `USD_BRL` | `5.5` | Cotação para mostrar o custo da IA em reais nas métricas |
| `GOOGLE_CLIENT_ID` | vazio | Client id OAuth do Google (tipo "Aplicativo da Web"). Sem ele, o botão "Continuar com o Google" não aparece |
| `SIGNUP_TICKET_SECRET` | aleatório a cada início | Assina o comprovante do Google entre o clique no botão e o envio do cadastro. Defina em produção para o comprovante sobreviver a um reinício |

Nenhuma senha ou chave vai para o repositório: `.env` está no `.gitignore`.

## WhatsApp com IA (Cloud API da Meta + Claude)

O cliente fala com uma IA pelo WhatsApp oficial: faz o diagnóstico grátis por
foto, se cadastra, cadastra as plantas e depois tira dúvidas. O formulário do
site continua como alternativa e grava no mesmo banco (`customers.source` diz
de onde veio).

```
Cliente ──► Meta ──► POST /api/webhooks/whatsapp (HMAC verificado, grava, 200 na hora)
                        ▼ fila por contato (uma mensagem por vez; retoma pendentes ao subir)
                services/conversation.ts ─ consentimento LGPD → foto em disco → IA
                        ▼
                services/assistant.ts (Claude) + services/assistantTools.ts (SQLite)
                        ▼
                services/whatsapp.ts (Graph API) ──► Cliente
```

- **Memória:** o banco. A Meta não devolve histórico, então toda mensagem que
  entra e sai fica em `wa_messages`. A IA recebe os dados do contato (cliente,
  plano, plantas) e as últimas 20 mensagens; o que importa para sempre vira
  registro na ficha (`plant_records`), com foto (`plant_photos`).
- **Consentimento:** antes do aceite (botão "Aceito"), nada vai para a IA e as
  fotos não são baixadas. Quem já se cadastrou pelo site com o mesmo número é
  reconhecido e herda o aceite do cadastro.
- **IA:** `claude-opus-5-5`, `effort: "low"`, `fallbacks: "default"` (beta
  `server-side-fallback-2026-07-01`), prompt de sistema fixo com cache, foto em
  base64, loop de ferramentas escrito à mão (máx. 8 rodadas) com ferramentas em
  modo `strict`. As ferramentas recebem o contato do servidor, nunca do modelo.
  Ferramentas: `ver_contexto`, `registrar_consentimento`, `cadastrar_cliente`,
  `cadastrar_planta` (respeita o limite do plano), `ficha_planta`, `renomear_planta`,
  `registrar_diagnostico` (um grátis para quem não assina; "em análise" nunca vira
  "segura"), `definir_cuidados` (rotina de rega, adubação e revisão, que alimenta o
  aviso semanal), `pausar_avisos`, `marcar_feito`, `semana`, `link_pagamento`,
  `encaminhar_socia`.
- **Foto guiada:** o prompt manda pedir a planta inteira com o vaso, depois o close
  do sintoma e o solo, e recusar foto escura, tremida ou longe (sem gastar o
  diagnóstico grátis). Fotos enviadas em sequência (até 3, nos últimos 30 min, ainda
  sem diagnóstico) chegam juntas à IA e geram uma resposta só. Foto acima de 10 MB é
  recusada com um aviso. Todo diagnóstico (inclusive o grátis, sem planta) fica em
  `wa_diagnoses` com as fotos avaliadas e aparece no painel, na conversa do contato;
  `cadastrar_planta` com `usar_diagnostico_gratis` leva o diagnóstico e as fotos para a ficha.
- **Precisa de pessoa:** `encaminhar_socia`, uma recusa do modelo, um erro ou a
  falta de `ANTHROPIC_API_KEY` marcam o contato com `needs_human`. A IA fica em
  silêncio nesse contato até a equipe devolver a conversa no painel.
- **Custo:** cada chamada ao modelo grava os tokens em `ai_runs`; `GET /api/metrics`
  mostra o custo médio por assinante (`aiCostThisMonth`). Para trocar de modelo
  (ex.: `claude-sonnet-5-5`), mude `ASSISTANT_MODEL` em `src/services/assistant.ts`.
- Áudio, vídeo e documentos: a IA responde que por enquanto entende só texto e foto.
- **Aviso semanal:** `src/services/notices.ts`. No dia escolhido pelo cliente (a partir
  das 9 h, horário de São Paulo), manda os cuidados da semana, uma vez por semana. Dentro
  da janela de 24 h vai texto completo; fora dela, o modelo `WHATSAPP_NOTICE_TEMPLATE`
  (`{{1}}` nome, `{{2}}` resumo em uma linha; padrão `aviso_semanal`, `off` não envia), usado só enquanto o
  modelo em blocos `semana_por_cuidado` não estiver aprovado (ver "Modelos em blocos"). Quem pediu para
  pausar (`paused_notices`) e quem não está ativo ficam de fora. Quem dispara é um cron
  da hospedagem (a Hostinger desliga o app parado, então não há agendador interno):

  ```bash
  curl -X POST -H "x-internal-key: $INTERNAL_API_KEY" https://plantabem.com.br/api/internal/notices/run
  ```

  No hPanel → Cron Jobs, de hora em hora. A resposta traz `sent`, `skipped` e `failed`;
  quem falhou é tentado de novo na rodada seguinte.
- **Lembrete do dia:** `src/services/dayAlerts.ts`, na mesma chamada do cron. Às 10 h (horas
  de São Paulo; se o cron falhar, tenta até as 18 h), cada assinante cuja semana tem algo para
  hoje recebe só o dia de hoje, por exemplo "tirar do sol forte" com o aviso de fazer antes de a
  tarde começar. Dia com "nada a fazer" não gera mensagem. Sai uma vez por dia
  (`customers.last_day_alert_on`), não repete no domingo (o aviso semanal já trouxe o dia) e
  respeita `paused_notices`. Dentro da janela de 24 h vai texto; fora dela, o modelo
  `WHATSAPP_DAY_ALERT_TEMPLATE` (padrão `lembrete_do_dia`; `off` não envia), depois de tentar `cuidado_do_dia_1` a `_3` (um bloco por cuidado). A resposta do cron traz `dia`
  com `sent`, `skipped` e `failed`.
- **Lembrete de rega:** `src/services/waterReminders.ts`, na mesma chamada do cron. A partir das 10 h
  (até as 18 h, se o cron falhar), cada assinante recebe uma mensagem por planta que a semana manda
  regar hoje (rotina vencida ou vencendo hoje; dia de chuva forte ou rega adiantada pelo calor seguem
  a mesma regra da semana): *"NOME, sua planta X precisa ser regada hoje."*, com os botões **Já reguei**
  e **Me lembra mais tarde**. "Já reguei" anota a rega na ficha e agenda a próxima (hoje + frequência);
  "Me lembra mais tarde" repete o lembrete cerca de 2 horas depois (o cron roda de hora em hora; os
  "mais tarde" voltam até as 22 h e podem ser adiados de novo). Sem resposta, o lembrete não repete no mesmo
  dia e volta no dia seguinte enquanto a rega continuar atrasada. O estado fica em
  `reminders.water_alert_on` e `reminders.water_snooze_until`; as respostas aos botões são tratadas
  sem a IA (`answerWaterReply` em `conversation.ts`). Dentro da janela de 24 h vai texto com botões; fora
  dela, o modelo `WHATSAPP_WATER_TEMPLATE` com dois botões de resposta rápida (padrão `lembrete_de_rega`; `off` não envia).
  Com o lembrete de rega ativo, o lembrete do dia deixa a rega de fora. A resposta do cron traz `rega`
  com `sent`, `skipped` e `failed`.
- Fora daqui: o clima da cidade no aviso e a cobrança automática.

### Configurar o app na Meta

1. Em [developers.facebook.com](https://developers.facebook.com), **Meus apps → Criar app**,
   tipo **Empresa** (caso de uso "Conectar-se com clientes pelo WhatsApp"), ligado ao
   portfólio empresarial da Plantabem.
2. No app, adicione o produto **WhatsApp** e abra **Configuração da API**. Ali estão o
   **número de teste**, o **Identificação do número de telefone** (vai em
   `WHATSAPP_PHONE_NUMBER_ID`) e um token temporário de 24 h. Em "Para", cadastre e
   confirme (por código) até 5 celulares de vocês: o número de teste só conversa com eles.
3. **Token permanente:** em Configurações do negócio → **Usuários do sistema**, crie um
   usuário administrador, atribua a ele o app e a conta do WhatsApp e gere um token com as
   permissões `whatsapp_business_messaging` e `whatsapp_business_management`
   → `WHATSAPP_TOKEN`.
4. **Chave secreta do app:** Configurações do app → Básico → Chave secreta do app
   → `WHATSAPP_APP_SECRET`.
5. Invente um texto longo para `WHATSAPP_VERIFY_TOKEN` e suba a API com as variáveis.
6. **Webhook:** WhatsApp → Configuração → Webhook → URL de callback
   `https://SEU-DOMINIO/api/webhooks/whatsapp` e o mesmo token de verificação →
   **Verificar e salvar**. Depois, em "Campos do webhook", **assine `messages`**.
7. Chave da Claude API no [Console da Anthropic](https://platform.claude.com) → `ANTHROPIC_API_KEY`.

### Testar com o número de teste

```bash
cd api
npm run dev
cloudflared tunnel --url http://localhost:8787   # em outro terminal; use a URL https que ele mostrar no passo 6
```

Do celular cadastrado em "Para", mande "oi" para o número de teste. Deve chegar o
pedido de aceite com os botões; toque em "Aceito" e mande a foto de uma planta.
Confira as linhas em `wa_messages`, `plant_records` e `ai_runs` e a conversa no painel
(Conversas, ou a aba "Conversa" na ficha do cliente).

Se a verificação do webhook falhar, confira o `WHATSAPP_VERIFY_TOKEN`; se as mensagens
não chegarem, confira se o campo `messages` está assinado e se o celular está na lista
"Para". Respostas 401 no log = `WHATSAPP_APP_SECRET` errado.

### Modelos de mensagem (aprovação na Meta)

Em WhatsApp → Gerenciador → Modelos de mensagem, idioma português (BR):

- **Autenticação** (`WHATSAPP_LOGIN_TEMPLATE`): o modelo padrão de código de uma vez, com
  o código como parâmetro. Usado no login da área do cliente.
- **Utilidade** (`WHATSAPP_NOTICE_TEMPLATE`), por exemplo `aviso_semanal`:
  `Oi, {{1}}! Aviso da semana das suas plantas: {{2}}. Quando fizer, é só me contar por aqui.`
  Exemplos para a aprovação: `{{1}}` = Maria, `{{2}}` = Costela: regar (hoje); Samambaia: adubar (qui).
- **Utilidade** (`WHATSAPP_DAY_ALERT_TEMPLATE`), por exemplo `lembrete_do_dia`:
  `Oi, {{1}}! Lembrete de hoje para as suas plantas: {{2}}. Quando fizer, é só me contar por aqui.`
  Exemplos para a aprovação: `{{1}}` = Maria, `{{2}}` = Costela: tirar do sol forte (afastar do vidro e do sol da tarde).
- **Utilidade** (`WHATSAPP_WATER_TEMPLATE`), por exemplo `lembrete_de_rega`:
  `{{1}}, sua planta {{2}} precisa ser regada hoje.` com dois botões de **resposta rápida**:
  `Já reguei` e `Me lembra mais tarde`. Exemplos: `{{1}}` = Maria, `{{2}}` = Costela.

#### Modelos em blocos (os que o sistema prefere)

A Meta não aceita quebra de linha dentro de uma variável, então a separação dos assuntos fica no texto
fixo do modelo. Cadastre estes quatro, categoria **Utilidade**, idioma português (BR), com o nome e o texto
exatamente iguais (o texto vive em `src/services/templates.ts`; um teste confere se está igual aqui).
Não precisa mudar variável nenhuma na hospedagem: o sistema tenta o modelo em blocos primeiro e, enquanto
ele não estiver aprovado, usa o antigo (`aviso_semanal` / `lembrete_do_dia`). Não apague os antigos.

**`semana_por_cuidado`**

```text
Olá, {{1}}. Estes são os cuidados agendados na sua assinatura Plantabem para a semana de {{2}}:

💧 *Rega, só se a terra estiver seca*
{{3}}

⛅ *Sol, frio e chuva*
{{4}}

🌱 *Adubação*
{{5}}

🔎 *Olhar folhas e pragas*
{{6}}

Responda a esta mensagem quando concluir algum deles.
```

Exemplos: `{{1}}` = Maria, `{{2}}` = 20/12 a 26/12, `{{3}}` = Costela e Jiboia (segunda), `{{4}}` = Tirar do sol forte: Costela (segunda a sexta), `{{5}}` = Costela (quarta), `{{6}}` = Jiboia (terça).

**`cuidado_do_dia_1`**

```text
Olá, {{1}}. Este é o cuidado agendado para hoje na sua assinatura Plantabem:

{{2}}

Responda a esta mensagem quando concluir.
```

Exemplos: `{{1}}` = Maria, `{{2}}` = ☀️ Tirar do sol forte: Costela (afastar do vidro e do sol da tarde).

**`cuidado_do_dia_2`**

```text
Olá, {{1}}. Estes são os cuidados agendados para hoje na sua assinatura Plantabem:

{{2}}

{{3}}

Responda a esta mensagem quando concluir algum deles.
```

Exemplos: `{{1}}` = Maria, `{{2}}` = ☀️ Tirar do sol forte: Costela (afastar do vidro e do sol da tarde), `{{3}}` = 🌱 Adubar: Jiboia (com a terra úmida, logo depois de regar).

**`cuidado_do_dia_3`**

```text
Olá, {{1}}. Estes são os cuidados agendados para hoje na sua assinatura Plantabem:

{{2}}

{{3}}

{{4}}

Responda a esta mensagem quando concluir algum deles.
```

Exemplos: `{{1}}` = Maria, `{{2}}` = ☀️ Tirar do sol forte: Costela (afastar do vidro e do sol da tarde), `{{3}}` = 🌱 Adubar: Jiboia (com a terra úmida, logo depois de regar), `{{4}}` = 🔎 Olhar folhas e pragas: Costela (frente e verso das folhas e a base do caule).

### Número próprio (produção)

Adicionem o número oficial em WhatsApp → Configuração da API → Adicionar número
(nome de exibição aprovado pela Meta, verificação do negócio e forma de pagamento
das conversas), troquem o `WHATSAPP_PHONE_NUMBER_ID` e deixem o app no modo ativo
(pede a URL da política de privacidade do site). `WHATSAPP_NUMBER` continua sendo o
número mostrado no site (`wa.me`).

## Avaliação por fotos na área do cliente

No `/minha-area`, na ficha de cada planta, o cliente envia **3 fotos** (planta inteira com o vaso,
de perto e solo/base) e a IA avalia as três juntas, com as mesmas regras do WhatsApp: foto escura,
tremida ou longe devolve o que melhorar e **não grava nada**; "em análise" nunca vira "segura"; a
orientação aponta o veterinário/CIATox se um pet comeu a planta.

`POST /api/me/plants/:id/diagnose` (sessão de cliente, `multipart/form-data`):

| Campo | Descrição |
|---|---|
| `inteira`, `perto`, `solo` | Arquivos de imagem (JPG, PNG ou WebP, conferidos pelos bytes; até 10 MB cada). Pelo menos um; a tela exige os três |
| `observacao` | Texto opcional (até 500 caracteres) |

Respostas: `201 { ok: true, diagnosis, photoIds }` (fotos em `plant_photos`, registro `diagnostico` no
histórico, `plants.health`/`toxicity` atualizados e a espécie preenchida se ainda não havia);
`200 { ok: false, needsRetake: true, feedback }` (fotos ruins); `403` sem assinatura ativa; `429` acima de
5 avaliações por dia por cliente; `503` sem `ANTHROPIC_API_KEY`; `502` se a IA falhar (nada é gravado).
O custo entra em `ai_runs` (sem contato). O navegador reduz cada foto para até 1600 px antes de enviar.

Para ver a tela sem gastar a Claude API: `node api/scripts/demo.ts` sobe a API com **IA simulada** (resposta
pronta, não olha as fotos), um cliente de exemplo e dados em pasta temporária; depois `npm --prefix web run dev`
e entre em `/minha-area` com o WhatsApp (11) 99999-0000 (o código aparece no log). Escrever "refazer" na
observação mostra o aviso de foto ruim.

## Cadastro com o Google

No passo "Você" do `/cadastro`, o botão oficial "Continuar com o Google"
(Google Identity Services) traz o nome e o e-mail confirmados; o cliente segue
as etapas de sempre. Não há senha nem login de cliente: a conta Google fica
ligada ao cadastro (`customers.google_sub`, `email_verified_at`) para um login
futuro. O cadastro só com e-mail continua igual.

1. O site carrega o botão com o `googleClientId` de `GET /api/config`.
2. O Google devolve um ID token; o site manda para `POST /api/signup/google`
   `{ credential }`. A API confere o token (assinatura, emissor, validade e o
   client id) com a `google-auth-library` e exige e-mail confirmado. Resposta:
   `{ name, email, picture, ticket }`. 409 `google_ja_cadastrado` se a conta já tem
   cadastro em andamento.
3. O `/api/signup` recebe `googleTicket`: o e-mail gravado passa a ser o da conta
   Google. O comprovante vale 6 h; vencido ou adulterado → 400 `google_expirado`.

**Configurar no Google Cloud:**

1. Em [console.cloud.google.com](https://console.cloud.google.com), crie (ou escolha)
   um projeto da Plantabem.
2. **APIs e serviços → Tela de consentimento OAuth** (Google Auth Platform): tipo
   **Externo**, nome "Plantabem", e-mail de suporte, logo, links da página inicial e da
   política de privacidade (`/privacidade`) e o domínio `plantabem.com.br`. Escopos:
   só os básicos (`openid`, `email`, `profile`), que não pedem verificação do Google.
   Publique o app (em "Teste" só os usuários de teste conseguem entrar).
3. **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web.**
   Em **Origens JavaScript autorizadas**, coloque `https://plantabem.com.br` (e
   `https://www.plantabem.com.br`, se usar) e, para desenvolvimento,
   `http://localhost` e `http://localhost:5173`. O botão não precisa de URI de
   redirecionamento.
4. Copie o **ID do cliente** para `GOOGLE_CLIENT_ID` e reinicie a API.

## Pagamento

`src/services/payment.ts` — interface `PaymentService`, escolhida em
`src/services/index.ts`:

- Com `FINANCEIRO_URL` e `CHECKOUT_LINK_SECRET` definidos, usa
  `RedirectPaymentService`: assina um "ticket" (cliente, plano, ciclo, nome,
  e-mail, WhatsApp; expira em 30 min) e devolve a URL `https://financeiro.../checkout?t=...`.
  Quem fala com o Mercado Pago é o app **`financeiro/`** (subdomínio isolado,
  só ele tem as credenciais) — ver `financeiro/README.md`.
- Sem essas variáveis, usa `NoopPaymentService` (devolve o `PAYMENT_LINK` fixo);
  a equipe ativa o cliente manualmente (`PATCH /api/customers/:id/status` →
  `ativo`) e registra cada renovação (`POST /api/customers/:id/renew`) pelo painel.

Quando o Mercado Pago aprova um pagamento, o app financeiro chama de volta
`POST /api/internal/payments/confirm` (header `x-internal-key: INTERNAL_API_KEY`),
que ativa (1ª vez) ou renova (depois) o cliente — mesma lógica de
`src/lib/billing.ts` usada pelo painel. A resposta traz `renewalDate` (até quando o
plano vale) e `whatsapp` do cliente, que o financeiro grava junto do pagamento.

No cartão, o cliente pode escolher a cobrança recorrente (assinatura do Mercado Pago,
gerida pelo financeiro): cada cobrança aprovada cai no mesmo `payments/confirm` e
renova o plano. Ao **cancelar** um cliente (`PATCH /api/customers/:id/status` →
`cancelado`), a API chama o financeiro (`POST /api/internal/subscriptions/cancel`)
para parar a cobrança no cartão; se a chamada falhar, o cancelamento vale e o erro
fica no log — cancele então a assinatura no painel do Mercado Pago.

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
| GET | `/api/config` | `{ paymentLink, whatsappNumber, googleClientId }` (vazios se não configurados) |
| GET | `/api/plans` | Tabela de planos (ver abaixo) |
| POST | `/api/signup` | Cadastro (limite: 10 por IP a cada 15 min). Aceita `googleTicket` (ver "Cadastro com o Google") |
| POST | `/api/signup/google` | `{ credential }` (ID token do botão do Google) → `{ name, email, picture, ticket }` (mesmo limite) |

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
| GET | `/api/customers/:id` | `{ customer, pets, plants[] (cada uma com reminders[], records[] e photos[]), interactions, minutesThisMonth, contacts[] }`. `customer.source` é `site` ou `whatsapp` |
| PATCH | `/api/customers/:id/status` | `{ status, reason?, startDate? }`. `cancelado` exige `reason`. A 1ª ativação grava `startDate` (padrão: hoje), `renewalDate` = início + 30 dias e 1 mês pago (anual: + 365 dias e 12 meses) |
| POST | `/api/customers/:id/renew` | Registra mais um ciclo pago (só clientes ativos): mensal `monthsPaid + 1`, `renewalDate + 30 dias`; anual `+ 12` e `+ 365 dias` |
| DELETE | `/api/customers/:id` | **Exclusão LGPD**: apaga cliente, pets, plantas, ficha (registros e fotos), lembretes, interações, conversas do WhatsApp e os arquivos de foto em disco. O custo da IA (`ai_runs`) fica, sem vínculo com a pessoa |
| POST | `/api/customers/:id/plants` | Adiciona planta (409 se já atingiu o limite do plano do cliente). Aceita também `species` e `toxicity` |
| PATCH | `/api/plants/:id` | Edição parcial: `nickname`, `species`, `light`, `potType`, `environment`, `toxicity` (`toxica` \| `segura` \| `incerta`), `notes` |
| DELETE | `/api/plants/:id` | Remove planta, com os lembretes, o histórico, os diagnósticos e as fotos dela. As fotos que vieram pelo WhatsApp continuam na conversa |
| POST | `/api/customers/:id/interactions` | `{ minutes, question, answerSummary?, topic?, date? }`. O membro da equipe vem da sessão |
| DELETE | `/api/interactions/:id` | Remove interação |
| POST | `/api/reminders` | `{ plantId, type: rega \| adubacao \| revisao, nextDate, frequencyDays? }` |
| GET | `/api/reminders/:id` | Um lembrete |
| PATCH | `/api/reminders/:id` | Edição parcial: `type`, `nextDate`, `frequencyDays`, `doneAt` |
| POST | `/api/reminders/:id/done` | Marca feito hoje; se tem frequência, `nextDate` = hoje + frequência |
| DELETE | `/api/reminders/:id` | Remove |
| GET | `/api/reminders/week` | Pendentes até hoje + 7 dias (inclui atrasados, com `overdue: true`), de clientes não cancelados, com nome da planta e do cliente |
| GET | `/api/metrics` | Ver abaixo |
| GET | `/api/whatsapp/contacts?needsHuman=1&limit=` | Contatos do WhatsApp; os que "precisam de pessoa" primeiro. Cada um traz `windowOpen` (janela de 24 h da Meta) |
| GET | `/api/whatsapp/contacts/:id/messages` | `{ contact, messages[] }` (até 300; fotos em `mediaUrl`) |
| POST | `/api/whatsapp/contacts/:id/reply` | `{ text }`: resposta da sócia pelo WhatsApp, gravada com `author = 'equipe'`. 409 fora da janela de 24 h |
| POST | `/api/whatsapp/contacts/:id/takeover` | A equipe assume; a IA para de responder |
| POST | `/api/whatsapp/contacts/:id/handback` | Devolve a conversa para a IA |
| DELETE | `/api/whatsapp/contacts/:id` | Exclusão LGPD de um contato sem cadastro (mensagens e fotos) |
| GET | `/api/whatsapp/messages/:id/media`, `/api/whatsapp/photos/:id` | Arquivo da foto |

### Webhook (sem sessão; autenticado pela assinatura da Meta)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/webhooks/whatsapp` | Desafio de verificação (`hub.verify_token`) |
| POST | `/api/webhooks/whatsapp` | Mensagens e status. Exige `X-Hub-Signature-256` válido (401 sem ele). Idempotente pelo id da mensagem. Fora do CORS, limite de corpo de 1 MB |

`topic` nas interações é opcional e serve para agrupar perguntas parecidas
(ex.: "toxicidade", "rega"); sem ele, o agrupamento usa o texto da pergunta.

### `GET /api/metrics`

```json
{
  "goals": { "payingCustomers": 30, "secondMonthRenewalRate": 0.6, "aiCostMaxShareOfPlan": 0.2 },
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
  "aiCostThisMonth": {
    "month": "2026-11", "requests": 410, "costUsd": 6.1, "costBrl": 33.55, "usdBrl": 5.5,
    "avgPerActiveCustomerBrl": 2.8, "targetMaxPerCustomerBrl": 3.98,
    "byModel": [{ "model": "claude-opus-5-5", "runs": 410, "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0, "contacts": 30, "costUsd": 6.1 }]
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
- **Custo da IA**: tokens de `ai_runs` no mês × preço de cada modelo (`src/lib/aiPricing.ts`), em dólar e em reais (`USD_BRL`). `avgPerActiveCustomerBrl` divide pelo número de ativos (inclui o custo dos testes grátis); a meta é até 20% do plano Vaso mensal.

## Estrutura

```
src/
  index.ts          servidor HTTP
  app.ts            montagem do app (CORS, limites, rotas)
  config.ts         variáveis de ambiente
  db.ts             conexão SQLite + migrações (PRAGMA user_version)
  plans.ts          tabela de planos, ciclos e limites (fonte única)
  routes/           public, auth, customers, records (plantas/lembretes/interações), metrics,
                    whatsapp (webhook da Meta), conversations (conversas no painel)
  services/         whatsapp.ts (Cloud API / noop), assistant.ts (Claude), assistantTools.ts,
                    conversation.ts (fila → IA → resposta), payment.ts
  lib/              erros, validação (zod), datas, senha, limite de requisições, fila, mídia, preços da IA
scripts/create-staff.ts
test/api.test.ts, test/whatsapp.test.ts (Claude falso injetado; nada sai para a rede)
```

Para mudar o esquema do banco, acrescente uma migração no fim da lista em
`src/db.ts` (nunca edite uma que já rodou).

Limite de requisições é em memória: vale para um único processo.
