// Entrada de produção (Hostinger: diretório raiz "financeiro", arquivo de
// entrada "server.js", subdomínio financeiro.plantabem.com.br).
//
// A Hostinger (LiteSpeed) carrega este arquivo com require(): por isso ele não
// pode ter `await` no nível de cima. A API entra por import() dinâmico.

// Banco é o MySQL da hospedagem (DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD):
// configure essas variáveis no painel da Hostinger (aba "Node.js" → variáveis
// de ambiente) ou num .env local. Nunca grave a senha aqui no código.
process.env.NODE_ENV ||= 'production';

import('./dist/src/index.js').catch((err) => {
  console.error('[financeiro] o app não subiu:', err);
  process.exitCode = 1;
});
