// Gera todas as versões do logo Plantabem em SVG (texto convertido em curvas),
// copia o que o site usa para web/public/brand e escreve web/src/brand/marca.ts.
// O nome vem de NOME: se o INPI pedir troca, mude aqui e rode `npm run build`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import { COLORS as C, SYMBOL_D, FAVICON_D, ICONS, ANALISE_RING, HEALTH, CARE, WEATHER } from './marca.mjs';

export const NOME = 'Plantabem';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, 'logo');
const webPublic = path.resolve(root, '../web/public/brand');
const webSrc = path.resolve(root, '../web/src/brand');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const fontFile = path.join(root, 'node_modules/@fontsource/archivo/files/archivo-latin-800-normal.woff');
const buf = fs.readFileSync(fontFile);
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const capRatio = font.tables.os2.sCapHeight / font.unitsPerEm;

function wordmark(size) {
  const p = font.getPath(NOME, 0, 0, size, { kerning: true, letterSpacing: -0.03 });
  return { d: p.toPathData(2), bb: p.getBoundingBox() };
}

const symbol = (fill, x = 0, y = 0, size = 100, d = SYMBOL_D) =>
  `<path fill="${fill}" fill-rule="evenodd" transform="translate(${x} ${y}) scale(${size / 100})" d="${d}"/>`;

function svg(w, h, body, bg) {
  const rect = bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${NOME}">${rect}${body}</svg>\n`;
}

// Horizontal: a altura de maiúscula do nome alinha com a folha do símbolo
// (do topo da folha de papel até a base).
function horizontal(symbolFill, textFill, bg, small = false) {
  const S = 100;
  const size = 88;
  const wm = wordmark(size);
  const capH = capRatio * size;
  const gap = 24;
  const ty = 27 + (73 + capH) / 2; // centraliza no corpo da folhinha, abaixo do cabeçalho
  const tx = S + gap - wm.bb.x1;
  const w = Math.ceil(tx + wm.bb.x2);
  const pad = bg ? 28 : 0;
  const body = `<g transform="translate(${pad} ${pad})">${symbol(symbolFill, 0, 0, S, small ? FAVICON_D : SYMBOL_D)}<path fill="${textFill}" transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)})" d="${wm.d}"/></g>`;
  return svg(w + pad * 2, S + Math.ceil(Math.max(0, wm.bb.y2 + ty - S)) + pad * 2, body, bg);
}

function stacked(symbolFill, textFill, bg) {
  const size = 60;
  const wm = wordmark(size);
  const tw = wm.bb.x2 - wm.bb.x1;
  const S = 112;
  const w = Math.ceil(Math.max(tw, S));
  const ty = S + 26 + capRatio * size;
  const h = Math.ceil(ty + wm.bb.y2);
  const pad = bg ? 28 : 0;
  const body = `<g transform="translate(${pad} ${pad})">${symbol(symbolFill, (w - S) / 2, 0, S)}<path fill="${textFill}" transform="translate(${((w - tw) / 2 - wm.bb.x1).toFixed(2)} ${ty.toFixed(2)})" d="${wm.d}"/></g>`;
  return svg(w + pad * 2, h + pad * 2, body, bg);
}

// Avatar do WhatsApp e redes: o recorte é redondo, então o símbolo fica no
// quadrado inscrito com folga.
const avatar = (fg, bg) => svg(640, 640, symbol(fg, 190, 190, 260), bg);

const files = {
  'simbolo.svg': svg(100, 100, symbol(C.parede)),
  'simbolo-tinta.svg': svg(100, 100, symbol(C.tinta)),
  'simbolo-negativo.svg': svg(140, 140, symbol(C.papel, 20, 20), C.parede),
  'favicon.svg': svg(100, 100, symbol(C.parede, 0, 0, 100, FAVICON_D)),
  'avatar-whatsapp.svg': avatar(C.papel, C.parede),
  'logo-horizontal.svg': horizontal(C.parede, C.tinta),
  'logo-horizontal-tinta.svg': horizontal(C.tinta, C.tinta),
  'logo-horizontal-negativo.svg': horizontal(C.papel, C.papel, C.parede),
  'logo-horizontal-pequeno.svg': horizontal(C.parede, C.tinta, null, true),
  'logo-horizontal-pequeno-negativo.svg': horizontal(C.papel, C.papel, C.parede, true),
  'logo-empilhado.svg': stacked(C.parede, C.tinta),
  'logo-empilhado-negativo.svg': stacked(C.papel, C.papel, C.parede),
};

for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(out, name), content);
const wm100 = wordmark(100);
fs.writeFileSync(path.join(out, 'wordmark-path.json'), JSON.stringify(wm100));

// ---------- site ----------
fs.rmSync(webPublic, { recursive: true, force: true });
fs.mkdirSync(webPublic, { recursive: true });
for (const f of ['favicon.svg', 'simbolo.svg', 'logo-horizontal.svg', 'logo-horizontal-negativo.svg', 'logo-horizontal-pequeno.svg', 'logo-horizontal-pequeno-negativo.svg']) {
  fs.copyFileSync(path.join(out, f), path.join(webPublic, f));
}
fs.copyFileSync(path.join(out, 'favicon.svg'), path.resolve(root, '../web/public/favicon.svg'));

const ts = `// Gerado por brand/scripts/build-logo.mjs a partir de brand/scripts/marca.mjs.
// Não edite à mão: mude a fonte e rode \`cd brand && npm run build\`.

export const NOME = ${JSON.stringify(NOME)};
export const COLORS = ${JSON.stringify(C, null, 2)} as const;
export const SYMBOL_D = ${JSON.stringify(SYMBOL_D)};
export const FAVICON_D = ${JSON.stringify(FAVICON_D)};
export const WORDMARK = ${JSON.stringify({ d: wm100.d, x1: wm100.bb.x1, y1: wm100.bb.y1, x2: wm100.bb.x2, y2: wm100.bb.y2, cap: capRatio })};
export const ICONS = ${JSON.stringify(ICONS, null, 2)} as const;
export type IconName = keyof typeof ICONS;
export const ANALISE_RING = ${JSON.stringify(ANALISE_RING)};
export const HEALTH = ${JSON.stringify(HEALTH, null, 2)} as const;
export type Health = keyof typeof HEALTH;
export const CARE = ${JSON.stringify(CARE, null, 2)} as const;
export type Care = keyof typeof CARE;
export const WEATHER = ${JSON.stringify(WEATHER, null, 2)} as const;
export type Weather = keyof typeof WEATHER;
`;
fs.mkdirSync(webSrc, { recursive: true });
fs.writeFileSync(path.join(webSrc, 'marca.ts'), ts);

console.log('SVG gerados:', Object.keys(files).join(', '));
console.log('Site: web/public/brand e web/src/brand/marca.ts atualizados');
