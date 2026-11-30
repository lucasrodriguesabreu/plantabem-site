import { page } from './layout.ts';

export function renderExtratoPage(): string {
  const body = `
    <div class="topo">
      <h1>Extrato de pagamentos</h1>
      <button class="btn btn--linha" id="sair" type="button" style="width:auto;margin-top:0;padding:8px 16px">Sair</button>
    </div>

    <div class="caixa">
      <div class="campo-linha">
        <div>
          <label for="f-status">Status</label>
          <select id="f-status">
            <option value="">Todos</option>
            <option value="approved">Aprovado</option>
            <option value="pending">Pendente</option>
            <option value="in_process">Em análise</option>
            <option value="rejected">Recusado</option>
            <option value="cancelled">Cancelado</option>
            <option value="refunded">Estornado</option>
          </select>
        </div>
        <div>
          <label for="f-q">Cliente, WhatsApp, e-mail ou id do pagamento</label>
          <input id="f-q" type="text" placeholder="ex.: 123">
        </div>
      </div>
      <div class="campo-linha">
        <button class="btn" id="filtrar" type="button">Filtrar</button>
        <button class="btn btn--linha" id="sincronizar" type="button">Sincronizar com o Mercado Pago</button>
      </div>
      <p id="sync-msg" class="aviso" role="status" style="display:none;margin-top:10px"></p>
    </div>

    <div class="caixa" style="overflow-x:auto">
      <table>
        <thead>
          <tr><th>Data</th><th>Cliente</th><th>Plano</th><th>Plano vence em</th><th>Valor</th><th>Método</th><th>Status</th><th>Pagamento</th></tr>
        </thead>
        <tbody id="linhas"><tr><td colspan="8">Carregando…</td></tr></tbody>
      </table>
      <div class="campo-linha" style="margin-top:14px">
        <button class="btn btn--linha" id="anterior" type="button">← Anteriores</button>
        <button class="btn btn--linha" id="proximo" type="button">Próximos →</button>
      </div>
    </div>

    <script>
      var LIMIT = 30;
      var offset = 0;
      var statusLabel = {
        approved: 'Aprovado', pending: 'Pendente', in_process: 'Em análise',
        rejected: 'Recusado', cancelled: 'Cancelado', refunded: 'Estornado', charged_back: 'Contestado',
      };
      var methodLabel = { pix: 'Pix', credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito', bank_transfer: 'Pix', ticket: 'Boleto' };

      function esc(s) {
        var d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        return d.innerHTML;
      }
      function reais(cents) { return 'R$ ' + (cents / 100).toFixed(2).replace('.', ','); }
      function dia(iso) {
        if (!iso) return '—';
        var m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})/.exec(iso);
        return m ? m[3] + '/' + m[2] + '/' + m[1] : '—';
      }
      function fone(d) {
        if (!d) return '';
        var s = String(d).replace(/[^0-9]/g, '');
        if (s.length === 11) return '(' + s.slice(0, 2) + ') ' + s.slice(2, 7) + '-' + s.slice(7);
        if (s.length === 10) return '(' + s.slice(0, 2) + ') ' + s.slice(2, 6) + '-' + s.slice(6);
        return s;
      }
      function dataHora(iso) {
        if (!iso) return '—';
        var d = new Date(iso);
        return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      }

      function carregar() {
        var qs = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
        var status = document.getElementById('f-status').value;
        var q = document.getElementById('f-q').value.trim();
        if (status) qs.set('status', status);
        if (q) qs.set('q', q);
        document.getElementById('linhas').innerHTML = '<tr><td colspan="8">Carregando…</td></tr>';
        fetch('/api/payments?' + qs.toString()).then(function (res) {
          if (res.status === 401) { window.location.href = '/entrar'; return null; }
          return res.json();
        }).then(function (data) {
          if (!data) return;
          var linhas = document.getElementById('linhas');
          if (!data.items.length) { linhas.innerHTML = '<tr><td colspan="8">Nenhum pagamento encontrado.</td></tr>'; return; }
          linhas.innerHTML = data.items.map(function (p) {
            return '<tr>' +
              '<td>' + dataHora(p.dateCreated) + '</td>' +
              '<td>#' + esc(p.customerId) +
                (p.whatsapp ? '<br>' + esc(fone(p.whatsapp)) : '') +
                (p.payerEmail ? '<br><span style="color:#777">' + esc(p.payerEmail) + '</span>' : '') + '</td>' +
              '<td>' + esc(p.plan) + ' · ' + esc(p.cycle) + (p.subscriptionId ? '<br><span style="color:#777">recorrente</span>' : '') + '</td>' +
              '<td>' + dia(p.planExpiresAt) + '</td>' +
              '<td>' + reais(p.amountCents) + '</td>' +
              '<td>' + esc(methodLabel[p.paymentTypeId] || p.paymentMethodId || '—') + '</td>' +
              '<td><span class="pill pill--' + esc(p.status) + '">' + esc(statusLabel[p.status] || p.status) + '</span></td>' +
              '<td style="font-size:.8rem;color:#777">' + esc(p.mpPaymentId) + '</td>' +
            '</tr>';
          }).join('');
        }).catch(function () {
          document.getElementById('linhas').innerHTML = '<tr><td colspan="8">Não foi possível carregar.</td></tr>';
        });
      }

      document.getElementById('filtrar').addEventListener('click', function () { offset = 0; carregar(); });
      document.getElementById('anterior').addEventListener('click', function () { offset = Math.max(0, offset - LIMIT); carregar(); });
      document.getElementById('proximo').addEventListener('click', function () { offset += LIMIT; carregar(); });
      document.getElementById('sair').addEventListener('click', function () {
        fetch('/api/auth/logout', { method: 'POST' }).then(function () { window.location.href = '/entrar'; });
      });
      document.getElementById('sincronizar').addEventListener('click', function () {
        var btn = document.getElementById('sincronizar');
        var msg = document.getElementById('sync-msg');
        btn.disabled = true;
        btn.textContent = 'Sincronizando…';
        msg.style.display = 'none';
        fetch('/api/payments/sync', { method: 'POST' }).then(function (res) { return res.json(); }).then(function (data) {
          btn.disabled = false;
          btn.textContent = 'Sincronizar com o Mercado Pago';
          msg.style.display = 'block';
          msg.textContent = data.added != null ? ('Sincronizado: ' + data.added + ' pagamento(s) novo(s)' + (data.charges ? ' e ' + data.charges + ' cobrança(s) recorrente(s).' : '.')) : 'Não foi possível sincronizar.';
          offset = 0;
          carregar();
        }).catch(function () {
          btn.disabled = false;
          btn.textContent = 'Sincronizar com o Mercado Pago';
        });
      });

      carregar();
    </script>`;
  return page({ title: 'Extrato · Financeiro Plantabem', body });
}
