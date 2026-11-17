import fs from 'node:fs';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import type { AppEnv } from '../types.ts';

/**
 * Serve o site já construído (`web/dist`) pelo mesmo servidor da API.
 *
 * Em produção (Hostinger) site e API rodam juntos: `plantabem.com.br/api/...`
 * é a API e todo o resto é o site. Rotas do React (/cadastro, /painel...) que
 * não são arquivos caem no `index.html`.
 */
export function mountStaticSite(app: Hono<AppEnv>, staticDir: string) {
  const root = path.resolve(staticDir);
  const indexFile = path.join(root, 'index.html');
  if (!fs.existsSync(indexFile)) {
    console.error(`[site] ${indexFile} não existe: o site não será servido (rode o build do web/).`);
    return;
  }

  const isApi = (p: string) => p === '/api' || p.startsWith('/api/');
  const files = serveStatic<AppEnv>({ root });

  app.use('*', (c, next) => {
    if (isApi(c.req.path) || (c.req.method !== 'GET' && c.req.method !== 'HEAD')) return next();
    // Arquivos com hash no nome (assets/) nunca mudam; o resto revalida em minutos.
    // Se não for arquivo, o fallback abaixo troca para no-cache.
    c.header('Cache-Control', c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
    return files(c, next);
  });

  // Fallback do SPA: qualquer GET fora de /api que não seja arquivo devolve o index.html.
  app.get('*', (c, next) => {
    if (isApi(c.req.path)) return next();
    c.header('Cache-Control', 'no-cache');
    // Asset que não existe (ex.: versão antiga em cache) é 404, não a página inicial.
    if (c.req.path.startsWith('/assets/')) return c.text('Não encontrado.', 404);
    return c.html(fs.readFileSync(indexFile, 'utf8'));
  });
}
