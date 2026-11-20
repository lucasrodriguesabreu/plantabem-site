# Antes de testar: o que falta ligar em produção

Conferido em 20/11/2026 em `plantabem.com.br`. O site, o cadastro e o painel abrem e a API responde.
O que ainda **não funciona** é o que depende das variáveis abaixo. Elas ficam em
**hPanel → Sites → plantabem.com.br → Variáveis de ambiente** (depois de salvar, é preciso
**reimplantar** ou esperar a próxima implantação para valer).

Hoje existem só 5 variáveis: `WEB_ORIGIN`, `SITE_URL`, `TRUST_PROXY`, `GOOGLE_CLIENT_ID`, `WHATSAPP_NUMBER`.

| O que fica desligado | Variáveis que faltam | Onde pegar |
|---|---|---|
| Código de login da área do cliente e conversa no WhatsApp | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Meta for Developers (ver manual 3) |
| IA (diagnóstico por foto, WhatsApp e área do cliente) | `ANTHROPIC_API_KEY` | platform.claude.com → API Keys, e crédito em Billing |
| Login por código fora da janela de 24 h | `WHATSAPP_LOGIN_TEMPLATE` | Modelo de **autenticação** aprovado na Meta |
| Aviso semanal fora da janela de 24 h | `WHATSAPP_NOTICE_TEMPLATE` | Modelo de **utilidade** aprovado na Meta |
| Aviso semanal (cron) e confirmação de pagamento | `INTERNAL_API_KEY` | Texto longo e aleatório; **o mesmo** no app `financeiro` |
| Link de pagamento no fim do cadastro | `FINANCEIRO_URL` (`https://financeiro.plantabem.com.br`), `CHECKOUT_LINK_SECRET`, `INTERNAL_API_KEY` | Os dois segredos têm de ser iguais nos dois apps |
| Cadastro com Google | `GOOGLE_CLIENT_ID` real | Hoje está com o valor de exemplo (`000000000000-exemplo…`). Troque pelo real ou apague a variável para esconder o botão |
| Segurança do cadastro | `SIGNUP_TICKET_SECRET` | Texto longo e aleatório |
| Primeiro acesso ao painel | `STAFF_EMAIL`, `STAFF_PASSWORD` (10+ caracteres), `STAFF_NAME` | Só se ainda não existir usuário da equipe (ver manual 2) |

Já corrigido: `WHATSAPP_NUMBER` agora está como `5551991336950` (o número oficial). O site só passa a mostrar o
número novo depois da próxima implantação.

Dicas:
- Para gerar um segredo aleatório: no Terminal, `openssl rand -hex 32`.
- Nunca cole chaves em conversas, e-mails ou no GitHub. Só nas variáveis da Hostinger.
- Sem as variáveis, nada quebra: os recursos só ficam desligados (por exemplo, a IA manda a conversa para "Precisa de pessoa").

## Teste rápido de que a produção está viva (30 segundos)

No navegador, abra estes endereços:

| Endereço | Deve mostrar |
|---|---|
| `https://plantabem.com.br/api/health` | `{"ok":true}` |
| `https://plantabem.com.br/api/config` | `whatsappNumber` = `5551991336950` |
| `https://plantabem.com.br/cadastro` | a tela de cadastro |
| `https://plantabem.com.br/painel` | a tela de entrada da equipe |
| `https://plantabem.com.br/minha-area` | a tela "Entrar" do cliente |
