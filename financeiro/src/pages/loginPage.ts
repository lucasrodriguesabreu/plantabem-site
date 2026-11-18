import { esc, page } from './layout.ts';

export function renderLoginPage(error?: string): string {
  const body = `
    <div class="caixa" style="margin-top:10vh">
      <h1>Entrar</h1>
      <p>Extrato de pagamentos da Plantabem.</p>
      <form id="form-login">
        <label for="email">E-mail</label>
        <input id="email" name="email" type="email" autocomplete="username" required maxlength="200">
        <label for="senha">Senha</label>
        <input id="senha" name="senha" type="password" autocomplete="current-password" required maxlength="200">
        <p id="erro" class="erro" role="alert">${error ? esc(error) : ''}</p>
        <button class="btn" type="submit" id="botao">Entrar</button>
      </form>
    </div>
    <script>
      document.getElementById('form-login').addEventListener('submit', function (e) {
        e.preventDefault();
        var botao = document.getElementById('botao');
        var erro = document.getElementById('erro');
        botao.disabled = true;
        botao.textContent = 'Entrando…';
        erro.textContent = '';
        fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: document.getElementById('email').value, password: document.getElementById('senha').value }),
        }).then(function (res) {
          return res.json().then(function (data) { return { ok: res.ok, data: data }; });
        }).then(function (r) {
          botao.disabled = false;
          botao.textContent = 'Entrar';
          if (!r.ok) {
            erro.textContent = (r.data && r.data.error && r.data.error.message) || 'Não foi possível entrar.';
            return;
          }
          window.location.href = '/extrato';
        }).catch(function () {
          botao.disabled = false;
          botao.textContent = 'Entrar';
          erro.textContent = 'Não conseguimos falar com o servidor.';
        });
      });
    </script>`;
  return page({ title: 'Entrar · Financeiro Plantabem', body });
}
