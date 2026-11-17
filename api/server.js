// Entrada de produção (Hostinger: diretório raiz "api", arquivo de entrada "server.js").
// Sobe a API compilada (dist/) servindo também o site construído (../web/dist):
// plantabem.com.br/api/... é a API e todo o resto é o site.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Banco e fotos ficam na pasta pessoal da conta, fora das versões de deploy:
// cada deploy da Hostinger cria uma pasta nova, e o que estivesse nela se perderia.
const dataDir = process.env.DATA_DIR || path.join(os.homedir(), 'plantabem-data');
process.env.DATABASE_PATH ||= path.join(dataDir, 'plantabem.db');
process.env.MEDIA_DIR ||= path.join(dataDir, 'media');
process.env.STATIC_DIR ||= path.join(here, '..', 'web', 'dist');
process.env.NODE_ENV ||= 'production';

await import('./dist/src/index.js');
