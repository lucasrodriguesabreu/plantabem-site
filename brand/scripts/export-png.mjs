// Exporta PNGs (fundo transparente) a partir dos SVGs do logo.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const logo = path.resolve(here, '../logo');
const png = path.join(logo, 'png');
fs.mkdirSync(png, { recursive: true });

const jobs = [
  ['simbolo.svg', 1024], ['simbolo.svg', 512], ['simbolo.svg', 180], ['favicon.svg', 32], ['favicon.svg', 16],
  ['simbolo-negativo.svg', 1024], ['logo-horizontal.svg', 2000], ['logo-horizontal-negativo.svg', 2000],
  ['logo-horizontal-tinta.svg', 2000], ['logo-horizontal-pequeno.svg', 528], ['logo-horizontal-pequeno-negativo.svg', 528],
  ['logo-empilhado.svg', 1200], ['logo-empilhado-negativo.svg', 1200],
];
for (const [file, width] of jobs) {
  const src = fs.readFileSync(path.join(logo, file), 'utf8');
  const [, vw, vh] = src.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const height = Math.round(width * vh / vw);
  const html = path.join(png, '_tmp.html');
  fs.writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent"><img src="../${file}" style="display:block;width:${width}px;height:${height}px"></body></html>`);
  const out = path.join(png, `${file.replace('.svg', '')}-${width}.png`);
  execFileSync(path.join(here, 'chrome.sh'), [html, out, 'screenshot', `${width},${height}`]);
  fs.rmSync(html);
  console.log(path.basename(out));
}
