# Plantabem

O jardineiro de bolso: uma IA própria acompanha as plantas do cliente pelo WhatsApp. O primeiro diagnóstico por foto é grátis; depois, toda semana, o cliente recebe o que fazer com cada planta, de acordo com o clima da cidade, com ficha e histórico de cada uma. Planos Vaso (até 5 plantas, R$ 19,90), Varanda (até 15, R$ 34,90) e Jardim (até 40, R$ 59,90), mensal ou anual. Domínio: plantabem.com.br.

## O que tem aqui

| Pasta | Conteúdo |
|---|---|
| `brand/` | Identidade “Folhinha de Parede”: logo (SVG e PNG), avatar do WhatsApp, ícones, manual `Plantabem-Assinatura-de-Marca.pdf`, imagem de compartilhamento, anúncios do diagnóstico grátis (1:1, 4:5, 9:16), brief de fotografia e os scripts que geram tudo. Cores e ícones vêm de `brand/scripts/marca.mjs` |
| `web/` | Site em React + Vite + TypeScript: página de venda, cadastro com plano/ciclo/dia do aviso, confirmação, termos, privacidade, créditos e painel da equipe (`/painel`) |
| `api/` | API em Node + Hono + SQLite: cadastro, login da equipe, clientes, plantas, lembretes, atendimentos, métricas e exclusão LGPD. Detalhes em `api/README.md` |
| `financeiro/` | App isolado (subdomínio `financeiro.plantabem.com.br`): checkout do Mercado Pago (cartão e Pix) e extrato das transações. Detalhes em `financeiro/README.md` |
| `PRODUCT.md`, `DESIGN.md` | Fatos do produto e sistema visual |

## Rodar localmente

Node 22 ou mais novo.

```bash
cd api && npm install && cp .env.example .env
STAFF_EMAIL=voce@exemplo.com STAFF_PASSWORD='uma-senha-forte' npm run create-staff
npm run dev            # API em http://localhost:8787
```

Em outro terminal:

```bash
cd web && npm install && npm run dev   # site em http://localhost:5173
```

O Vite encaminha `/api` para a API local. O painel fica em http://localhost:5173/painel.

## Ainda não ligado

- **WhatsApp:** o número oficial é o 51 99133-6950, na Cloud API da Meta. Em produção, preencha `WHATSAPP_NUMBER=5551991336950` (botão "Abrir o WhatsApp" do site), as chaves `WHATSAPP_*` e `ANTHROPIC_API_KEY` em `api/.env`, configure o webhook e agende o aviso semanal; o passo a passo está em `api/README.md` (seção "WhatsApp com IA").

## Pagamento (Mercado Pago)

Cartão de crédito e Pix com QR code, pelo app isolado `financeiro/` (subdomínio
`financeiro.plantabem.com.br`, pasta `/financeiro` na hospedagem) — só ele tem
as credenciais do Mercado Pago. Passo a passo de configuração e deploy em
`financeiro/README.md`. Resumo:

1. Suba o app `financeiro/` no subdomínio, com as credenciais do Mercado Pago
   (`MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET`) e os dois segredos
   compartilhados com a API (`CHECKOUT_LINK_SECRET`, `INTERNAL_API_KEY`).
2. Na API (`api/.env`), defina os MESMOS dois segredos e `FINANCEIRO_URL`.
3. Pronto: `POST /api/signup` passa a devolver o link de checkout de verdade
   (`Done.tsx` já mostra esse link), e pagamento aprovado ativa o cliente sozinho.

Sem essas variáveis, cai no modo antigo: link fixo (`PAYMENT_LINK`) e ativação
manual pelo painel.

## Produção (Hostinger)

Site e API rodam juntos num único Web app Node.js da Hostinger, ligado a este
repositório (branch `master`, implantação automática a cada push). A API serve o
site construído: `plantabem.com.br/api/...` é a API e todo o resto é o site.

Configuração em **Implantações → Configurações e reimplantação**:

| Campo | Valor |
|---|---|
| Configuração predefinida | Other |
| Versão do Node | 24.x |
| Diretório raiz | `api` (o painel não deixa escolher a raiz do repositório) |
| Comando de construção | `npm run build` (compila a API e constrói `../web`; falha se não achar `web/`) |
| Diretório de saída | vazio |
| Arquivo de entrada | `server.js` (ou seja, `api/server.js`) |

**O app `financeiro/` é um segundo Web app Node.js, separado**, apontando para o
subdomínio `financeiro.plantabem.com.br` (diretório raiz `financeiro`, arquivo de
entrada `server.js`, mesmas versão do Node e comando de build `npm run build`).
Ver `financeiro/README.md`.


A Hostinger publica só a pasta `api/` e carrega a entrada com `require()` (LiteSpeed):
por isso o build copia o site para `api/public` e o `api/server.js` não usa `await`
no nível de cima.

Variáveis de ambiente (as da API estão em `api/.env.example` e `api/README.md`):

| Variável | Valor |
|---|---|
| `WEB_ORIGIN`, `SITE_URL` | `https://plantabem.com.br` |
| `TRUST_PROXY` | `1` |
| `SIGNUP_TICKET_SECRET` | texto longo e aleatório |
| `STAFF_EMAIL`, `STAFF_PASSWORD`, `STAFF_NAME` | só no primeiro deploy: criam o primeiro usuário da equipe se não houver nenhum. Apague `STAFF_PASSWORD` depois |
| `WHATSAPP_*`, `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID` | quando houver as contas (sem elas, os recursos ficam desligados) |

O banco e as fotos ficam em `~/plantabem-data` (pasta pessoal da conta), fora das
pastas de versão que cada deploy cria; mude com `DATA_DIR`. Para testar como na
Hostinger: `cd api && npm install && npm run build && PORT=8899 node server.js`.

## Manuais de teste

Em `docs/manuais/`, para quem vai testar (linguagem simples):
`00-antes-de-testar.md` (o que falta ligar na Hostinger), `01-testar-como-cliente.md` (novo cadastro, área do cliente e 3 fotos),
`02-acesso-ao-painel.md` (painel da equipe) e `03-testar-o-whatsapp.md` (conversa com a IA e aviso semanal).

## Regenerar a marca

```bash
cd brand && npm install && npm run build   # logo, PNGs, manual em PDF, og.png e anúncios (usa o Google Chrome instalado); também atualiza web/src/brand/marca.ts
```
