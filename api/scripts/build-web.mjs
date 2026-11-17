// Parte do `npm run build` da API: constrói também o site (../web), que a API
// serve em produção. Se ../web não existir (ex.: o deploy só copiou a pasta
// api/), falha de propósito: um build com erro mantém a versão anterior no ar.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
if (!fs.existsSync(path.join(web, 'package.json'))) {
  console.error(`[build] ${web} não encontrado: o site não pode ser construído junto com a API.`);
  process.exit(1);
}
const run = (cmd) => execSync(cmd, { cwd: web, stdio: 'inherit' });
console.info(`[build] construindo o site em ${web}`);
run('npm ci --include=dev');
run('npm run build');
if (!fs.existsSync(path.join(web, 'dist', 'index.html'))) {
  console.error('[build] web/dist/index.html não foi gerado.');
  process.exit(1);
}
// A Hostinger publica só a pasta api/: o site vai junto, em api/public.
const publicDir = path.resolve(web, '..', 'api', 'public');
fs.rmSync(publicDir, { recursive: true, force: true });
fs.cpSync(path.join(web, 'dist'), publicDir, { recursive: true });
console.info(`[build] site pronto em web/dist e copiado para ${publicDir}`);
