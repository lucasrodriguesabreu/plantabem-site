import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { NoopAssistant } from '../src/services/assistant.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plantabem-site-'));
fs.mkdirSync(path.join(dir, 'assets'));
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Plantabem</title><div id="root"></div>');
fs.writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const app = createApp({
  db: openDb(':memory:'),
  config: { ...loadConfig({}), dbPath: ':memory:', staticDir: dir },
  services: {
    whatsapp: new NoopWhatsAppService({ quiet: true }),
    payment: { createCheckout: async () => ({ url: '' }) },
    assistant: new NoopAssistant(),
    google: new DisabledGoogleAuth(),
  },
});

describe('site servido pela API (produção na Hostinger)', () => {
  test('a página inicial e as rotas do React devolvem o index.html', async () => {
    for (const p of ['/', '/cadastro', '/painel/conversas/3']) {
      const res = await app.request(p);
      assert.equal(res.status, 200, p);
      assert.match(await res.text(), /<div id="root">/, p);
    }
  });

  test('arquivos de assets saem com cache longo', async () => {
    const res = await app.request('/assets/index-abc123.js');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') ?? '', /immutable/);
  });

  test('a API continua respondendo JSON, inclusive 404', async () => {
    assert.deepEqual(await (await app.request('/api/health')).json(), { ok: true });
    const missing = await app.request('/api/nao-existe');
    assert.equal(missing.status, 404);
    assert.equal(((await missing.json()) as any).error.code, 'rota_nao_encontrada');
  });

  test('o popup do Google não é bloqueado pelo COOP', async () => {
    const res = await app.request('/');
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  });
});
