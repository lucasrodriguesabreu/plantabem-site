// Parte do `npm run build` da API: constrói também o site (../web), que a API
// serve em produção.
//
// Se ../web não existir, há dois casos:
// - reimplantação por mudança de variáveis de ambiente (a Hostinger restaura só a
//   pasta api/ da implantação anterior): se o site já está em api/public, mantém e segue;
// - qualquer outro: falha de propósito, porque um build com erro mantém a versão
//   anterior no ar (melhor do que publicar uma API sem site).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const web = path.join(root, 'web');
if (!fs.existsSync(path.join(web, 'package.json'))) {
  const built = path.join(root, 'api', 'public', 'index.html');
  if (fs.existsSync(built)) {
    console.warn(`[build] ${web} não encontrado, mas o site já está em ${path.dirname(built)}: mantendo o site existente.`);
    process.exit(0);
  }
  console.error(`[build] ${web} não encontrado e não há site pronto em api/public: o site não pode ser construído junto com a API.`);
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
