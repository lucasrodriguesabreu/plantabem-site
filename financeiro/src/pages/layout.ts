export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * `JSON.stringify` para embutir dados (potencialmente digitados pelo cliente,
 * como nome/e-mail) dentro de um `<script>` inline. Sem isto, um nome como
 * `</script><script>...` fecharia a tag e executaria o que vier depois.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** Casca HTML comum das páginas deste app (sem build: CSS e JS embutidos). */
export function page(opts: { title: string; body: string; head?: string }): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(opts.title)}</title>
<style>
  :root { --verde: #2f5233; --verde-claro: #e8f0e6; --creme: #faf7f2; --texto: #22281f; --erro: #b3261e; --borda: #d9d2c4; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--creme); color: var(--texto); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .wrap { max-width: 480px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 1.4rem; margin: 0 0 4px; }
  h2 { font-size: 1.05rem; margin: 0 0 12px; }
  p { margin: 0 0 12px; }
  .caixa { background: #fff; border: 1px solid var(--borda); border-radius: 14px; padding: 20px; margin-bottom: 16px; }
  .preco { font-size: 1.6rem; font-weight: 600; color: var(--verde); }
  label { display: block; font-size: .85rem; margin: 10px 0 4px; font-weight: 600; }
  input, select { width: 100%; padding: 10px 12px; border: 1px solid var(--borda); border-radius: 8px; font-size: 1rem; background: #fff; color: var(--texto); }
  input:focus, select:focus, button:focus { outline: 2px solid var(--verde); outline-offset: 1px; }
  button { cursor: pointer; font: inherit; }
  .btn { display: inline-block; width: 100%; padding: 12px 16px; border-radius: 999px; border: none; background: var(--verde); color: #fff; font-weight: 600; text-align: center; text-decoration: none; margin-top: 14px; }
  .btn:disabled { opacity: .6; cursor: wait; }
  .btn--linha { background: transparent; border: 1px solid var(--verde); color: var(--verde); }
  .abas { display: flex; gap: 8px; margin-bottom: 16px; }
  .aba { flex: 1; padding: 10px; border-radius: 10px; border: 1px solid var(--borda); background: #fff; font-weight: 600; }
  .aba[aria-selected="true"] { background: var(--verde); color: #fff; border-color: var(--verde); }
  .erro { color: var(--erro); font-size: .9rem; margin-top: 8px; }
  .aviso { background: var(--verde-claro); border-radius: 10px; padding: 12px 14px; font-size: .92rem; }
  table { width: 100%; border-collapse: collapse; font-size: .9rem; }
  th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--borda); white-space: nowrap; }
  th { color: #555; font-weight: 600; }
  .pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: .78rem; font-weight: 600; }
  .pill--approved { background: #dff3e0; color: #1e6b2e; }
  .pill--pending, .pill--in_process { background: #fff2d6; color: #8a5a00; }
  .pill--rejected, .pill--cancelled { background: #fbdede; color: #a3241c; }
  .qr { display: block; max-width: 240px; margin: 12px auto; border: 1px solid var(--borda); border-radius: 12px; }
  .copia { word-break: break-all; font: 12px/1.4 ui-monospace, monospace; background: #f1efe8; border-radius: 8px; padding: 10px; }
  .topo { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; gap: 12px; flex-wrap: wrap; }
  .campo-linha { display: flex; gap: 10px; }
  .campo-linha > div { flex: 1; }
</style>
${opts.head ?? ''}
</head>
<body>
<div class="wrap">
${opts.body}
</div>
</body>
</html>`;
}
