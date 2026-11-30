import { esc, jsonForScript, page } from './layout.ts';
import type { Plan, Cycle } from '../plans.ts';
import { reais } from '../plans.ts';

export function renderCheckoutError(message = 'Link de pagamento inválido ou expirado. Volte ao site e cadastre-se de novo.'): string {
  return page({
    title: 'Pagamento · Plantabem',
    body: `
      <div class="caixa">
        <h1>Não foi possível abrir o pagamento</h1>
        <p class="erro">${esc(message)}</p>
        <a class="btn btn--linha" href="https://plantabem.com.br/cadastro">Voltar ao cadastro</a>
      </div>`,
  });
}

export interface CheckoutPageInput {
  ticket: string;
  plan: Plan;
  cycle: Cycle;
  amountCents: number;
  name: string;
  email: string | null;
  cpf?: string;
  publicKey: string;
  siteUrl: string;
}

const cycleText: Record<Cycle, string> = { mensal: 'cobrado todo mês', anual: 'cobrado uma vez por ano' };
const recurringText: Record<Cycle, string> = { mensal: 'todo mês', anual: 'uma vez por ano' };

export function renderCheckoutPage(input: CheckoutPageInput): string {
  const firstName = input.name.trim().split(/\s+/)[0] ?? '';
  const body = `
    <div class="topo">
      <h1>${firstName ? `Olá, ${esc(firstName)}` : 'Pagamento da assinatura'}</h1>
    </div>
    <div class="caixa">
      <h2>Plano ${esc(input.plan.name)}</h2>
      <p class="preco">R$ ${reais(input.amountCents)}</p>
      <p>${cycleText[input.cycle]}. A semana das suas plantas começa assim que o pagamento for aprovado.</p>
    </div>

    <div role="tablist" class="abas" aria-label="Forma de pagamento">
      <button type="button" class="aba" id="tab-cartao" role="tab" aria-selected="true" aria-controls="painel-cartao">Cartão de crédito</button>
      <button type="button" class="aba" id="tab-pix" role="tab" aria-selected="false" aria-controls="painel-pix">Pix</button>
    </div>

    <section id="painel-cartao" role="tabpanel" aria-labelledby="tab-cartao">
      <div class="caixa">
        <label for="recorrente" style="display:flex;gap:10px;align-items:flex-start;margin-top:0;font-weight:600">
          <input type="checkbox" id="recorrente" checked style="width:auto;margin-top:4px">
          <span>Renovar automaticamente no cartão</span>
        </label>
        <p id="recorrente-aviso" class="aviso" style="margin-top:8px">
          O mesmo cartão será cobrado ${recurringText[input.cycle]} (R$ ${reais(input.amountCents)}) até você cancelar, sem precisar renovar.
          A 1ª cobrança sai em até cerca de 1 hora e o plano começa em seguida. Para cancelar, é só avisar a Plantabem pelo WhatsApp.
        </p>
        <div id="cardPaymentBrick_container"></div>
        <p id="cartao-status" class="erro" role="status" aria-live="polite"></p>
      </div>
    </section>

    <section id="painel-pix" role="tabpanel" aria-labelledby="tab-pix" hidden>
      <div class="caixa">
        <form id="form-pix">
          <label for="pix-email">E-mail</label>
          <input id="pix-email" name="email" type="email" required maxlength="200" value="${esc(input.email ?? '')}">
          <label for="pix-cpf">CPF (só números)</label>
          <input id="pix-cpf" name="cpf" inputmode="numeric" pattern="\\d{11}" maxlength="11" required placeholder="00000000000">
          <button class="btn" type="submit" id="pix-gerar">Gerar Pix</button>
          <p id="pix-erro" class="erro" role="alert"></p>
        </form>
        <div id="pix-resultado" hidden>
          <p class="aviso">Escaneie o QR code no app do seu banco, ou copie o código abaixo.</p>
          <img id="pix-qr" class="qr" alt="QR code do Pix">
          <p class="copia" id="pix-copia"></p>
          <button class="btn btn--linha" type="button" id="pix-copiar">Copiar código</button>
          <p id="pix-status" class="aviso" role="status" aria-live="polite" style="margin-top:12px">Aguardando o pagamento…</p>
        </div>
      </div>
    </section>

    <p style="text-align:center;font-size:.85rem;color:#666">Pagamento processado com segurança pelo Mercado Pago. A Plantabem não vê nem guarda o número do seu cartão.</p>
  `;

  const head = `<script src="https://sdk.mercadopago.com/js/v2" defer></script>`;

  const script = `
<script>
(function () {
  "use strict";
  var TICKET = ${jsonForScript(input.ticket)};
  var AMOUNT = ${(input.amountCents / 100).toFixed(2)};
  var PAYER_EMAIL = ${jsonForScript(input.email ?? '')};
  var SITE_URL = ${jsonForScript(input.siteUrl)};
  var PUBLIC_KEY = ${jsonForScript(input.publicKey)};

  function api(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ ticket: TICKET }, body || {})),
    }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    });
  }

  function selectTab(name) {
    var cartaoSel = name === 'cartao';
    document.getElementById('tab-cartao').setAttribute('aria-selected', String(cartaoSel));
    document.getElementById('tab-pix').setAttribute('aria-selected', String(!cartaoSel));
    document.getElementById('painel-cartao').hidden = !cartaoSel;
    document.getElementById('painel-pix').hidden = cartaoSel;
  }
  document.getElementById('tab-cartao').addEventListener('click', function () { selectTab('cartao'); });
  document.getElementById('tab-pix').addEventListener('click', function () { selectTab('pix'); });

  function statusMessage(status) {
    if (status === 'approved') return 'Pagamento aprovado! Redirecionando…';
    if (status === 'in_process' || status === 'pending') return 'Pagamento em análise…';
    if (status === 'rejected') return 'Pagamento recusado. Tente outro cartão ou use o Pix.';
    return 'Status: ' + status;
  }

  function goToDone() {
    window.location.href = SITE_URL + '/cadastro/pronto';
  }

  var recorrente = document.getElementById('recorrente');
  recorrente.addEventListener('change', function () {
    document.getElementById('recorrente-aviso').hidden = !recorrente.checked;
  });

  // ---------- Cartão (Payment Brick) ----------
  if (!PUBLIC_KEY) {
    document.getElementById('cartao-status').textContent = 'Pagamento por cartão indisponível no momento. Use o Pix.';
  } else {
    window.addEventListener('load', function () {
      if (typeof MercadoPago === 'undefined') {
        document.getElementById('cartao-status').textContent = 'Não foi possível carregar o pagamento por cartão. Use o Pix.';
        return;
      }
      var mp = new MercadoPago(PUBLIC_KEY, { locale: 'pt-BR' });
      mp.bricks().create('cardPayment', 'cardPaymentBrick_container', {
        initialization: {
          amount: AMOUNT,
          payer: { email: PAYER_EMAIL || undefined },
        },
        customization: { visual: { style: { theme: 'default' } } },
        callbacks: {
          onReady: function () {},
          onError: function (err) {
            console.error(err);
            document.getElementById('cartao-status').textContent = 'Não foi possível carregar o formulário do cartão.';
          },
          onSubmit: function (cardFormData) {
            return new Promise(function (resolve, reject) {
              document.getElementById('cartao-status').textContent = '';
              var email = (cardFormData.payer && cardFormData.payer.email) || PAYER_EMAIL;

              if (recorrente.checked) {
                // Cobrança recorrente: o mesmo token vira uma assinatura (a 1ª cobrança sai em até ~1 h).
                api('/api/checkout/subscription', { token: cardFormData.token, email: email }).then(function (r) {
                  if (!r.ok) {
                    document.getElementById('cartao-status').textContent = (r.data && r.data.error && r.data.error.message) || 'Não foi possível ativar a cobrança automática.';
                    reject();
                    return;
                  }
                  if (r.data.status === 'authorized' || r.data.status === 'pending') {
                    document.getElementById('cartao-status').textContent = 'Cartão aprovado! A cobrança automática foi ativada. A 1ª cobrança sai em até cerca de 1 hora e seu plano começa em seguida.';
                    resolve();
                    setTimeout(goToDone, 3500);
                  } else {
                    document.getElementById('cartao-status').textContent = 'Não foi possível ativar a cobrança automática. Tente outro cartão ou use o Pix.';
                    reject();
                  }
                }).catch(function () {
                  document.getElementById('cartao-status').textContent = 'Não conseguimos falar com o servidor. Tente de novo.';
                  reject();
                });
                return;
              }

              api('/api/checkout/card', {
                token: cardFormData.token,
                installments: cardFormData.installments,
                paymentMethodId: cardFormData.payment_method_id,
                issuerId: cardFormData.issuer_id,
                email: email,
                cpf: cardFormData.payer && cardFormData.payer.identification && cardFormData.payer.identification.number,
              }).then(function (r) {
                if (!r.ok) {
                  document.getElementById('cartao-status').textContent = (r.data && r.data.error && r.data.error.message) || 'Não foi possível processar o pagamento.';
                  reject();
                  return;
                }
                if (r.data.status === 'approved') {
                  document.getElementById('cartao-status').textContent = statusMessage('approved');
                  resolve();
                  setTimeout(goToDone, 1200);
                } else if (r.data.status === 'rejected') {
                  document.getElementById('cartao-status').textContent = r.data.message || statusMessage('rejected');
                  reject();
                } else {
                  document.getElementById('cartao-status').textContent = statusMessage(r.data.status);
                  resolve();
                }
              }).catch(function () {
                document.getElementById('cartao-status').textContent = 'Não conseguimos falar com o servidor. Tente de novo.';
                reject();
              });
            });
          },
        },
      });
    });
  }

  // ---------- Pix ----------
  var pixForm = document.getElementById('form-pix');
  var pixPollTimer = null;
  pixForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var email = document.getElementById('pix-email').value.trim();
    var cpf = document.getElementById('pix-cpf').value.replace(/\\D/g, '');
    var erroEl = document.getElementById('pix-erro');
    erroEl.textContent = '';
    if (!/^\\d{11}$/.test(cpf)) {
      erroEl.textContent = 'Informe os 11 números do CPF.';
      return;
    }
    var botao = document.getElementById('pix-gerar');
    botao.disabled = true;
    botao.textContent = 'Gerando…';
    api('/api/checkout/pix', { email: email, cpf: cpf }).then(function (r) {
      botao.disabled = false;
      botao.textContent = 'Gerar Pix';
      if (!r.ok) {
        erroEl.textContent = (r.data && r.data.error && r.data.error.message) || 'Não foi possível gerar o Pix.';
        return;
      }
      pixForm.hidden = true;
      var resultado = document.getElementById('pix-resultado');
      resultado.hidden = false;
      document.getElementById('pix-qr').src = 'data:image/png;base64,' + r.data.qrCodeBase64;
      document.getElementById('pix-copia').textContent = r.data.qrCode;
      pollPix(r.data.paymentId);
    });
  });

  document.getElementById('pix-copiar').addEventListener('click', function () {
    var texto = document.getElementById('pix-copia').textContent || '';
    navigator.clipboard && navigator.clipboard.writeText(texto);
    var btn = document.getElementById('pix-copiar');
    var original = btn.textContent;
    btn.textContent = 'Copiado!';
    setTimeout(function () { btn.textContent = original; }, 2000);
  });

  function pollPix(paymentId) {
    var tentativas = 0;
    pixPollTimer = setInterval(function () {
      tentativas++;
      fetch('/api/checkout/status/' + paymentId + '?t=' + encodeURIComponent(TICKET))
        .then(function (res) { return res.json(); })
        .then(function (data) {
          var statusEl = document.getElementById('pix-status');
          statusEl.textContent = statusMessage(data.status);
          if (data.status === 'approved') {
            clearInterval(pixPollTimer);
            setTimeout(goToDone, 1500);
          } else if (data.status === 'rejected' || data.status === 'cancelled' || tentativas > 150) {
            clearInterval(pixPollTimer);
          }
        })
        .catch(function () {});
    }, 4000);
  }
})();
</script>`;

  return page({ title: `Pagamento · Plano ${input.plan.name}`, head, body: body + script });
}
