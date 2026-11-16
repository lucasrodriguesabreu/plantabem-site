// Gera o manual "Assinatura de marca" (HTML -> PDF), a imagem de
// compartilhamento (og.png) e os anúncios do diagnóstico grátis (PNG),
// tudo com o Chrome headless. O build falha se um par de cor documentado
// não passar no contraste mínimo.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { COLORS as C, ICONS, CARE, WEATHER, HEALTH, iconSvg } from './marca.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const logoDir = path.join(root, 'logo');
const chrome = (html, out, mode, size) => execFileSync(path.join(here, 'chrome.sh'), [html, out, mode, size].filter(Boolean));
const svg = (name) => fs.readFileSync(path.join(logoDir, name), 'utf8');
const inline = (name, w) => svg(name).replace(/ width="[\d.]+" height="[\d.]+"/, w ? ` width="${w}"` : '').replace('<svg ', '<svg style="height:auto;max-width:100%" ');

// ---------- contraste ----------
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const fmt = (n) => n.toFixed(1).replace('.', ',');
const pairs = [
  ['Tinta', C.tinta, 'Papel', C.papel, 7, 'Texto corrido'],
  ['Papel', C.papel, 'Parede', C.parede, 7, 'Texto sobre a parede verde'],
  ['Parede', C.parede, 'Papel', C.papel, 4.5, 'Marca, botões e títulos sobre papel'],
  ['Tinta apagada', C.passadoTinta, 'Papel', C.papel, 7, 'Texto de apoio'],
  ['Tinta apagada', C.passadoTinta, 'Folha passada', C.passado, 4.5, 'Datas e notas no histórico'],
  ['Domingo', C.domingo, 'Papel', C.papel, 4.5, 'Numeral de hoje, atenção'],
  ['Chuva', C.chuva, 'Papel', C.papel, 3, 'Ícone de chuva e frio'],
  ['Calor', C.calor, 'Papel', C.papel, 3, 'Ícone de calor'],
];
const fails = pairs.filter((p) => contrast(p[1], p[3]) < p[4]);
if (fails.length) {
  console.error('Contraste abaixo do mínimo:', fails.map((p) => `${p[0]} sobre ${p[2]} ${fmt(contrast(p[1], p[3]))}:1`).join('; '));
  process.exit(1);
}

// ---------- peças reutilizadas ----------
const fontDir = '../node_modules/@fontsource-variable/archivo/files';
const fontCss = (dir) => `@font-face{font-family:'Archivo';font-style:normal;font-display:block;font-weight:100 900;font-stretch:62% 125%;src:url(${dir}/archivo-latin-wdth-normal.woff2) format('woff2')}
@font-face{font-family:'Archivo';font-style:normal;font-display:block;font-weight:100 900;font-stretch:62% 125%;src:url(${dir}/archivo-latin-ext-wdth-normal.woff2) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}`;

const WEEK = [
  ['seg', 16, 'sol', 29, 'rega'],
  ['ter', 17, 'sol', 31, null],
  ['qua', 18, 'calor', 33, 'mudar'],
  ['qui', 19, 'nublado', 27, null],
  ['sex', 20, 'chuva', 22, null],
  ['sáb', 21, 'nublado', 24, 'adubacao'],
  ['dom', 22, 'sol', 28, null],
];
const wColor = (w) => (w === 'chuva' || w === 'frio' ? C.chuva : w === 'calor' ? C.calor : C.passadoTinta);
const weekSheet = (compact = false) => `<div class="semana${compact ? ' semana--c' : ''}">
  <div class="semana__topo"><b>Costela</b> <span>Sala, perto da janela · São Paulo</span><span class="semana__datas">16 a 22 de novembro</span></div>
  <ol class="dias">${WEEK.map(([wd, n, w, t, c], i) => `<li class="${i === 0 ? 'hoje' : ''}${c ? '' : ' vazio'}">
    <span class="d">${i === 0 ? 'hoje' : wd}</span><span class="n">${n}</span>
    <span class="t">${iconSvg(w, { size: 18, color: wColor(w) })}${t}°</span>
    <span class="c">${c ? iconSvg(c, { size: 20, color: i === 0 ? C.domingo : C.parede }) + `<b>${CARE[c]}</b>` : '<i></i><em>Nada a fazer</em>'}</span>
  </li>`).join('')}</ol></div>`;

const sheetCss = `
.semana{background:${C.papel};color:${C.tinta};padding:5mm 6mm 6mm}
.semana__topo{display:flex;gap:3mm;align-items:baseline;padding-bottom:3mm;border-bottom:.3mm solid rgba(21,21,21,.14);font-size:10pt}
.semana__topo span{color:${C.passadoTinta}}.semana__datas{margin-left:auto;font-weight:600}
.dias{display:grid;grid-template-columns:repeat(7,1fr);list-style:none;margin:0;padding:0}
.dias li{display:grid;gap:1.6mm;align-content:start;padding:3mm 2mm 0;border-left:.3mm solid rgba(21,21,21,.14)}
.dias li:first-child{border-left:0;padding-left:0}
.dias .d{font-size:8pt;font-weight:600;color:${C.passadoTinta}}
.dias .n{font-stretch:62%;font-weight:900;font-size:30pt;line-height:.86;letter-spacing:-.03em}
.dias .hoje .n,.dias .hoje .d{color:${C.domingo}}
.dias .t{display:flex;align-items:center;gap:1mm;font-size:8pt;font-weight:600}
.dias .c{display:grid;gap:1mm;padding-top:2mm;border-top:.3mm dotted rgba(21,21,21,.32);font-size:8pt}
.dias .c i{display:block;width:4mm;height:4mm;background:linear-gradient(rgba(21,21,21,.32),rgba(21,21,21,.32)) center/3.4mm .5mm no-repeat}
.dias .c em{font-style:normal;color:${C.passadoTinta}}
.semana--c .dias .n{font-size:22pt}`;

const healthBadge = (k) => {
  const h = HEALTH[k];
  return `<span class="saude${k === 'atencao' ? ' saude--a' : ''}">${iconSvg(h.icon, { size: 16, color: h.color })}${h.label}</span>`;
};

// ---------- manual ----------
const page = (cls, body, n) => `<section class="page ${cls}">${body}${n ? `<footer><span>Plantabem · Assinatura de marca</span><span>${n}</span></footer>` : ''}</section>`;
const swatch = (name, hex, role, ink) => `<div class="sw"><div class="sw__c" style="background:${hex};color:${ink}">${name}</div><p><b>${hex}</b><br>${role}</p></div>`;
const iconGrid = (names, labels) => names.map((n) => `<figure class="ic">${iconSvg(n, { size: 34, color: C.tinta })}<figcaption>${labels[n] || n}</figcaption></figure>`).join('');

const manualHtml = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Plantabem: assinatura de marca</title><style>
${fontCss(fontDir)}
@page{size:297mm 210mm;margin:0}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:'Archivo',sans-serif;color:${C.tinta};-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:10.5pt;line-height:1.5}
.page{width:297mm;height:210mm;padding:16mm 18mm 20mm;position:relative;overflow:hidden;page-break-after:always;background:${C.papel}}
.page.parede{background:${C.parede};color:${C.papel}}
.page.passado{background:${C.passado}}
h1{font-size:54pt;line-height:.98;letter-spacing:-.035em;margin:0;font-weight:800}
h2{font-size:28pt;line-height:1.05;letter-spacing:-.025em;margin:0 0 6mm;font-weight:800}
h3{font-size:12pt;margin:0 0 2mm;font-weight:800}
p{margin:0 0 3mm;max-width:120mm}
footer{position:absolute;left:18mm;right:18mm;bottom:9mm;display:flex;justify-content:space-between;font-size:8pt;color:${C.passadoTinta}}
.parede footer{color:#e3efe8}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:12mm}
.cols3{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}
.folha{background:${C.papel};color:${C.tinta};box-shadow:0 4mm 8mm -4mm rgba(0,0,0,.45);position:relative}
.folha__cab{padding:12mm 12mm 8mm;position:relative}
.folha__cab::before,.folha__cab::after{content:'';position:absolute;top:4mm;width:3.4mm;height:3.4mm;border-radius:50%;background:${C.parede}}
.folha__cab::before{left:28%}.folha__cab::after{left:72%}
.serrilha{border-top:.6mm dashed rgba(21,21,21,.32)}
.capa{display:grid;grid-template-columns:150mm 1fr;gap:14mm;align-items:center;height:100%}
.capa .folha__cab h1{margin-top:8mm}
.lede{font-size:14pt;line-height:1.45;max-width:150mm}
.kv{display:grid;grid-template-columns:34mm 1fr;gap:2mm 6mm;font-size:9.5pt}
.kv dt{color:${C.passadoTinta}}.kv dd{margin:0;font-weight:600}
.big-sym{width:100mm}
.anot{font-size:9pt}
.anot li{margin-bottom:2mm}
.logos{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
.logos > div{padding:8mm;display:flex;align-items:center;justify-content:center;min-height:42mm;background:${C.papel};box-shadow:inset 0 0 0 .3mm rgba(21,21,21,.14)}
.logos > div.v{background:${C.parede}}
.logos small{display:block;font-size:8pt;color:${C.passadoTinta};margin-top:2mm}
.errado{display:grid;grid-template-columns:repeat(4,1fr);gap:5mm;margin-top:6mm}
.errado figure{margin:0;font-size:8.5pt}
.errado .box{height:30mm;display:flex;align-items:center;justify-content:center;background:${C.papel};box-shadow:inset 0 0 0 .3mm rgba(21,21,21,.14);overflow:hidden;position:relative}
.errado .box::after{content:'';position:absolute;inset:0;background:linear-gradient(to top right,transparent calc(50% - .4mm),${C.domingo} calc(50% - .4mm),${C.domingo} calc(50% + .4mm),transparent calc(50% + .4mm))}
.sws{display:grid;grid-template-columns:repeat(5,1fr);gap:5mm}
.sw__c{height:30mm;padding:3mm;font-weight:800;font-size:10pt;display:flex;align-items:flex-end;box-shadow:inset 0 0 0 .3mm rgba(21,21,21,.14)}
.sw p{font-size:8.5pt;margin-top:2mm}
table{border-collapse:collapse;width:100%;font-size:9pt}
td,th{text-align:left;padding:2mm 3mm;border-top:.3mm solid rgba(21,21,21,.14)}
.tipo .n{font-stretch:62%;font-weight:900;font-size:110pt;line-height:.8;letter-spacing:-.03em;color:${C.parede}}
.escala div{display:flex;gap:6mm;align-items:baseline;border-top:.3mm solid rgba(21,21,21,.14);padding:2.5mm 0}
.escala span{width:40mm;font-size:8pt;color:${C.passadoTinta};flex:none}
.ics{display:grid;grid-template-columns:repeat(7,1fr);gap:4mm}
.ic{margin:0;display:grid;justify-items:center;gap:2mm;font-size:8pt;padding:4mm 0;background:${C.papel};box-shadow:inset 0 0 0 .3mm rgba(21,21,21,.14)}
.saude{display:inline-flex;align-items:center;gap:1.5mm;font-size:9pt;font-weight:700;padding:1.5mm 3mm 1.5mm 2mm;box-shadow:inset 0 0 0 .3mm rgba(21,21,21,.32);margin-right:2mm;background:${C.papel}}
.saude--a{box-shadow:inset 0 0 0 .5mm ${C.domingo}}
.tox{display:inline-block;font-size:9pt;font-weight:700;padding:1mm 2.5mm;box-shadow:inset 0 0 0 .3mm rgba(21,21,21,.32);margin-right:2mm}
.voz{display:grid;grid-template-columns:1fr 1fr;gap:10mm}
.voz li{margin-bottom:3mm}
.sim b{color:${C.parede}}.nao b{color:${C.domingo}}
.fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm}
.fotos img{width:100%;height:62mm;object-fit:cover;display:block}
.fmts{display:grid;grid-template-columns:repeat(4,auto);gap:8mm;align-items:end;justify-content:start}
.fmts figure{margin:0;font-size:8.5pt}
.fmts img{display:block;box-shadow:0 0 0 .3mm rgba(21,21,21,.14)}
.aviso{background:#e2f2e6;padding:5mm 6mm;font-size:9.5pt;line-height:1.55;white-space:pre-line;max-width:110mm;border-radius:2mm}
${sheetCss}
</style></head><body>

${page('parede', `<div class="capa">
  <div class="folha"><div class="folha__cab">${inline('logo-horizontal.svg', 300)}<h1>Assinatura<br>de marca</h1></div><div class="serrilha"></div>${weekSheet(true)}</div>
  <div><p class="lede">Logo, cores, tipografia, ícones, a folhinha, voz, imagem e formatos.</p><p>Versão 1 · 16 de novembro de 2026<br>Substitui a identidade “Varanda de Ladrilho”.</p></div>
</div>`)}

${page('', `<h2>A ideia: uma folhinha para cada planta</h2>
<div class="cols"><div>
<p class="lede">Folhinha é o calendário de parede da farmácia e da padaria. É também uma folha pequena. A Plantabem dá a cada planta a sua folhinha: a semana impressa com o que fazer em cada dia, de acordo com o tempo da cidade.</p>
<p>As folhas arrancadas não somem: viram o histórico da planta. A marca é sobre <b>cuidado com continuidade</b>, com registro (ficha, fotos, o que foi feito) e orientação (o que fazer nesta semana, passo a passo quando a planta precisa).</p>
</div><div>
<dl class="kv"><dt>Quem</dt><dd>Iniciantes que moram em apartamento e têm uma planta sofrendo.</dd>
<dt>Promessa</dt><dd>Toda semana, o que fazer com cada planta, de acordo com o clima da sua cidade.</dd>
<dt>Quem responde</dt><dd>Uma IA, dito com clareza. Na dúvida, “em análise” e uma das sócias.</dd>
<dt>O que a marca recusa</dt><dd>O verde-folha com celular e três cartões de todo app de planta. Toxicidade não é o tema da marca: o modo pet é um recurso.</dd></dl>
</div></div>`, 2)}

${page('', `<h2>O símbolo</h2>
<div class="cols"><div>${inline('simbolo.svg', 360)}</div><div class="anot">
<p>Uma folhinha vista de frente: cabeçalho com dois furos de pendurar, a serrilha de destacar e a folha do dia. No lugar do número do dia, uma folha vazada, com nervura.</p>
<ol><li><b>Cabeçalho e furos:</b> é o que pendura a folhinha na parede; os furos são do tamanho do cabeçalho, nunca decorativos.</li>
<li><b>Serrilha:</b> dez dentes, a fronteira entre o que fica e o que se arranca.</li>
<li><b>Folha do dia:</b> lente de dois arcos de raio 48 sobre a diagonal, nervura afinando nas pontas.</li></ol>
<p>Abaixo de 48 px (12 mm), use o <b>símbolo simplificado</b>: sem serrilha nem nervura, furos e folha maiores.</p>
<div style="display:flex;gap:8mm;align-items:end">${inline('favicon.svg', 64)}${inline('favicon.svg', 32)}${inline('favicon.svg', 16)}</div>
</div></div>`, 3)}

${page('', `<h2>Versões do logo</h2>
<div class="logos">
<div>${inline('logo-horizontal.svg', 330)}</div>
<div class="v">${inline('logo-horizontal-negativo.svg', 330).replace(/<rect[^>]*\/>/, '')}</div>
<div><div style="text-align:center">${inline('logo-empilhado.svg', 130)}<small>Empilhado: avatares, selos, espaços quadrados</small></div></div>
<div><div style="text-align:center">${inline('logo-horizontal-tinta.svg', 260)}<small>Uma cor (tinta): carimbo, fax, impressão em uma cor</small></div></div>
</div>
<p style="margin-top:6mm;max-width:none">Respiro: a altura do cabeçalho do símbolo (21% da altura do logo) em volta de tudo. Tamanho mínimo: horizontal completo com 200 px ou 50 mm de largura; abaixo disso, o horizontal pequeno, com o símbolo simplificado. O nome é desenhado por script (<code>brand/scripts/build-logo.mjs</code>): se o INPI pedir troca, muda-se uma linha.</p>`, 4)}

${page('', `<h2>Usos incorretos</h2>
<div class="errado">
<figure><div class="box">${inline('logo-horizontal.svg', 170).replace('<svg ', '<svg style="transform:rotate(-12deg);height:auto" ')}</div>Girar</figure>
<figure><div class="box">${inline('logo-horizontal.svg', 170).replace('<svg ', '<svg style="transform:scaleX(1.5);height:auto" ')}</div>Esticar</figure>
<figure><div class="box">${inline('logo-horizontal.svg', 170).replace(/#1A5F3E/g, '#7CC6C0')}</div>Trocar a cor do símbolo</figure>
<figure><div class="box" style="background:${C.domingo}">${inline('logo-horizontal-negativo.svg', 170).replace(/<rect[^>]*\/>/, '')}</div>Fundo vermelho de domingo</figure>
</div>
<p style="margin-top:8mm">O vermelho de domingo marca o dia de hoje e o que precisa de atenção. Ele nunca é fundo de marca. Sombras, contornos, degradês e cantos arredondados também ficam de fora: a folhinha é impressa em tinta chapada, cantos retos.</p>`, 5)}

${page('', `<h2>Cores: tintas de gráfica</h2>
<div class="sws">
${swatch('Parede', C.parede, 'Cor da marca e chão dominante: a parede onde a folhinha pende. 30 a 60% da tela.', C.papel)}
${swatch('Papel', C.papel, 'A folha: cartões, fichas, a semana.', C.tinta)}
${swatch('Tinta', C.tinta, 'Texto e numerais.', C.papel)}
${swatch('Domingo', C.domingo, 'Só o dia de hoje e “precisa de atenção”.', C.papel)}
${swatch('Folha passada', C.passado, 'Histórico, folhas já arrancadas.', C.tinta)}
</div>
<div class="sws" style="grid-template-columns:repeat(5,1fr);margin-top:5mm">
${swatch('Chuva', C.chuva, 'Só chuva e frio na previsão (ícones).', C.papel)}
${swatch('Calor', C.calor, 'Só calor na previsão (ícones).', C.papel)}
${swatch('Tinta apagada', C.passadoTinta, 'Texto de apoio, datas.', C.papel)}
${swatch('Parede escura', C.paredeEscura, 'Hover e tom sobre tom.', C.papel)}
</div>
<table style="margin-top:6mm"><tr><th>Par</th><th>Uso</th><th>Contraste</th><th>Mínimo</th></tr>
${pairs.map((p) => `<tr><td>${p[0]} sobre ${p[2]}</td><td>${p[5]}</td><td><b>${fmt(contrast(p[1], p[3]))}:1</b></td><td>${fmt(p[4])}:1</td></tr>`).join('')}</table>`, 6)}

${page('', `<h2>Archivo, uma família só</h2>
<div class="cols tipo"><div>
<div class="n">16 17 18</div>
<p style="margin-top:6mm">Os numerais são a voz da folhinha: Archivo condensada (largura 62%), peso 900. Títulos em Archivo 800, texto em 400 a 600. Fonte livre (OFL), servida pelo próprio site.</p>
</div><div class="escala">
<div><span>Título 1 · 54/56 · 800</span><b style="font-size:26pt;letter-spacing:-.03em">Jardineiro de IA</b></div>
<div><span>Título 2 · 48/51 · 800</span><b style="font-size:20pt;letter-spacing:-.028em">A semana muda com o tempo.</b></div>
<div><span>Título 3 · 26/31 · 750</span><b style="font-size:14pt">Lembra de cada planta</b></div>
<div><span>Texto · 16/26 · 400</span><span style="width:auto;font-size:10.5pt;color:${C.tinta}">Mande a foto da planta e diga onde ela fica.</span></div>
<div><span>Numeral · condensada 62% · 900</span><b style="font-stretch:62%;font-weight:900;font-size:26pt">19,90</b></div>
</div></div>`, 7)}

${page('', `<h2>Ícones e estados</h2>
<h3>Cuidados</h3><div class="ics">${iconGrid(Object.keys(CARE), CARE)}</div>
<h3 style="margin-top:5mm">Tempo</h3><div class="ics">${iconGrid(Object.keys(WEATHER), WEATHER)}</div>
<p style="margin-top:4mm;max-width:none">Grade de 24, traço 2, pontas arredondadas. Desenhados para a marca em <code>brand/scripts/marca.mjs</code>.</p>
<h3 style="margin-top:4mm">Estado da planta: cor, forma e texto juntos</h3>
<p>${healthBadge('bem')}${healthBadge('atencao')}${healthBadge('analise')}</p>
<p style="max-width:none">“Em análise” é sempre anel tracejado: o estado incerto nunca é cheio. Modo pet: só texto, sem cor própria — <span class="tox">Segura para pets</span><span class="tox">Em análise</span><span class="tox">Tóxica para pets</span></p>`, 8)}

${page('parede', `<h2>A folhinha da semana</h2>
<div class="cols" style="grid-template-columns:180mm 1fr"><div class="folha">${weekSheet()}</div><div>
<p>Sete dias sempre desenhados, mesmo os sem cuidado (“Nada a fazer”). Cada dia: numeral grande, o tempo previsto com ícone e temperatura, o cuidado com ícone e uma nota curta.</p>
<p>Hoje é o único vermelho. Quando a previsão muda, a folhinha muda: chuva adia a rega, calor adianta.</p>
<p>Arrancar a folha leva a semana para o histórico da planta.</p>
</div></div>`, 9)}

${page('passado', `<h2>A ficha e o histórico</h2>
<div class="cols"><div class="folha" style="padding:0"><div style="background:${C.parede};color:${C.papel};padding:7mm 8mm"><b style="font-size:20pt">Costela</b><br>Costela-de-adão (Monstera deliciosa)<br><span style="display:inline-block;margin-top:3mm">${healthBadge('bem')}</span></div>
<dl class="kv" style="padding:6mm 8mm"><dt>Lugar</dt><dd>Sala, perto da janela</dd><dt>Luz</dt><dd>Meia-sombra, sol só de manhã</dd><dt>Vaso</dt><dd>Plástico, 25 cm, com furo</dd><dt>Cidade</dt><dd>São Paulo</dd></dl></div>
<div><table><tr><td style="font-stretch:62%;font-weight:900;font-size:16pt;color:${C.parede}">16 nov</td><td><b>A folha nova abriu sem manchas</b><br>Comparando com a foto de 19 de outubro…</td></tr>
<tr><td style="font-stretch:62%;font-weight:900;font-size:16pt">2 nov</td><td><b>Adubação feita</b></td></tr>
<tr><td style="font-stretch:62%;font-weight:900;font-size:16pt;color:${C.parede}">19 out</td><td><b>Folhas amarelas na base</b><br>Excesso de água: o vaso não tinha furo.<br>${healthBadge('atencao')}</td></tr>
<tr><td style="font-stretch:62%;font-weight:900;font-size:16pt">5 out</td><td><b>Primeira foto e cadastro</b></td></tr></table>
<p style="margin-top:5mm">A ficha é o registro vivo: tudo o que a IA viu e orientou, com data. A frase da marca para ela: “a resposta de hoje leva em conta a foto do mês passado”.</p></div></div>`, 10)}

${page('', `<h2>Como a Plantabem fala</h2>
<div class="voz"><ul class="sim"><li><b>Sim:</b> “O que fazer esta semana.”</li><li><b>Sim:</b> “Como ela está desde o mês passado.”</li><li><b>Sim:</b> “Quem responde é uma IA.”</li><li><b>Sim:</b> “Em análise: mande outra foto, de perto.”</li><li><b>Sim:</b> “Adubação”, “rega”, “replantio”.</li></ul>
<ul class="nao"><li><b>Não:</b> “Uma pessoa responde.” / “Nossa especialista.”</li><li><b>Não:</b> “Não é tóxica” sem certeza.</li><li><b>Não:</b> depoimentos, números de clientes ou selos que não existem.</li><li><b>Não:</b> “vitaminas”, “SaaS”, “revolucionário”.</li><li><b>Não:</b> cobrar (“você esqueceu de regar”). A marca acompanha.</li></ul></div>
<h3 style="margin-top:4mm">O aviso da semana no WhatsApp (modelo)</h3>
<div class="aviso">A semana das suas plantas · 16 a 22 de nov · São Paulo
Seg (hoje): regar a Costela até a água sair pelo furo.
Qua, 33°: afastar a Costela do vidro depois das 14 h. Regar a Jiboia.
Sex: chuva. Nada a fazer.
Sáb: adubar a Costela. Podar o Manjericão.
Responda “feito” quando terminar, ou “pausar” para pausar os avisos.</div>`, 11)}

${page('', `<h2>Imagem</h2>
<div class="fotos"><img src="../../web/public/fotos/photo-f112213721-960.jpg"><img src="../../web/public/fotos/photo-f145504411-500.jpg"><img src="../../web/public/fotos/photo-f61823176-500.jpg"></div>
<p style="margin-top:6mm;max-width:none">Apartamento real, luz de janela, a planta comum como ela está — inclusive sofrendo. A mesma planta em datas diferentes vale mais que dez plantas bonitas. Mãos cuidando, nunca pose. Pet só como coadjuvante. As fotos acima são provisórias (Wikimedia Commons); o roteiro da sessão própria está em <code>brand/creative-brief-fotos.md</code>.</p>`, 12)}

${page('', `<h2>Formatos</h2>
<div class="fmts">
<figure><img src="../logo/png/avatar-whatsapp-640.png" style="width:44mm;border-radius:50%">Avatar do WhatsApp e redes · 640 × 640</figure>
<figure><img src="../og/og.png" style="width:84mm">Compartilhamento (og.png) · 1200 × 630</figure>
<figure><img src="../anuncios/png/anuncio-1x1.png" style="width:52mm">Anúncio 1:1 · 1080 × 1080</figure>
<figure><img src="../anuncios/png/anuncio-4x5.png" style="width:42mm">Anúncio 4:5 · 1080 × 1350</figure>
<figure><img src="../anuncios/png/anuncio-9x16.png" style="width:32mm">Story 9:16 · 1080 × 1920</figure>
</div>
<p style="margin-top:6mm;max-width:none">Os anúncios divulgam o diagnóstico grátis (até R$ 200 no teste). Gere tudo de novo com <code>cd brand &amp;&amp; npm run build</code>.</p>`, 13)}

</body></html>`;

// ---------- og e anúncios ----------
const adCss = `${fontCss('../node_modules/@fontsource-variable/archivo/files')}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:'Archivo',sans-serif;-webkit-font-smoothing:antialiased}
.ad{background:${C.parede};color:${C.papel};position:relative;overflow:hidden;display:flex;flex-direction:column}
.folha{background:${C.papel};color:${C.tinta};box-shadow:0 30px 60px -30px rgba(0,0,0,.6)}
.folha__cab{position:relative;padding:64px 56px 36px}
.folha__cab::before,.folha__cab::after{content:'';position:absolute;top:22px;width:20px;height:20px;border-radius:50%;background:${C.parede}}
.folha__cab::before{left:28%}.folha__cab::after{left:72%}
.serrilha{border-top:4px dashed rgba(21,21,21,.32)}
h1{margin:0;font-weight:800;letter-spacing:-.035em;line-height:.98}
.sub{font-size:30px;line-height:1.35;margin:20px 0 0;color:${C.tinta}}
.cta{display:inline-flex;align-items:center;gap:16px;background:${C.papel};color:${C.tinta};font-weight:800;font-size:34px;padding:26px 36px}
.foot{display:flex;justify-content:space-between;align-items:center}
.preco{font-size:26px;color:#fff}
${sheetCss.replace(/mm/g, 'px')}
.semana{padding:28px 40px 36px}
.semana__topo{font-size:24px;gap:16px;padding-bottom:16px;border-bottom-width:2px}
.dias li{gap:10px;padding:18px 10px 0;border-left-width:2px}
.dias .d{font-size:20px}.dias .n{font-size:84px}.dias .t{font-size:20px;gap:6px}.dias .c{font-size:19px;gap:6px;padding-top:10px;border-top-width:2px}
.dias .t svg{width:26px;height:26px}.dias .c svg{width:30px;height:30px}
.dias .c i{width:24px;height:24px;background-size:20px 3px}
`;
const logoNeg = inline('logo-horizontal-negativo.svg').replace(/<rect[^>]*\/>/, '');
const ad = (w, h, opts) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>${adCss}
.ad{width:${w}px;height:${h}px;padding:${opts.pad}px;gap:${opts.gap}px}
h1{font-size:${opts.h1}px}
${opts.css || ''}</style></head><body><div class="ad">
<div class="logo" style="width:${opts.logo}px">${logoNeg}</div>
<div class="folha"><div class="folha__cab"><h1>${opts.title}</h1><p class="sub">${opts.sub}</p></div>${opts.week ? `<div class="serrilha"></div>${weekSheet()}` : ''}</div>
<div class="foot"><span class="cta">Mande a foto no WhatsApp ${iconSvg('seta', { size: 34, color: C.tinta, stroke: 2.5 })}</span>${opts.preco ? `<span class="preco">Depois, a partir de R$ 19,90/mês</span>` : ''}</div>
</div></body></html>`;

const outputs = [
  ['og/og.html', 'og/og.png', '1200,630', `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>${adCss}
.ad{width:1200px;height:630px;padding:56px 64px;display:grid;grid-template-columns:560px 1fr;gap:56px;align-items:center}
h1{font-size:64px}.sub{font-size:26px}.semana .dias .n{font-size:58px}.dias .c b{font-size:15px}.dias .c em{font-size:15px}
</style></head><body><div class="ad"><div><div style="width:330px;margin-bottom:40px">${logoNeg}</div><h1 style="color:#fff">O jardineiro de IA no seu WhatsApp</h1><p class="sub" style="color:#fff">Toda semana, o que fazer com cada planta, de acordo com o clima da sua cidade.</p></div>
<div class="folha">${weekSheet()}</div></div></body></html>`],
  ['anuncios/anuncio-1x1.html', 'anuncios/png/anuncio-1x1.png', '1080,1080', ad(1080, 1080, { pad: 64, gap: 44, h1: 76, logo: 300, title: 'Primeiro diagnóstico grátis', sub: 'Sua planta está sofrendo e você não sabe por quê? Mande uma foto: a IA diz o que ela tem e o que fazer.', week: false, preco: true, css: '.folha{flex:1}.folha__cab{padding:80px 64px}.sub{font-size:38px}' })],
  ['anuncios/anuncio-4x5.html', 'anuncios/png/anuncio-4x5.png', '1080,1350', ad(1080, 1350, { pad: 64, gap: 40, h1: 72, logo: 300, title: 'Primeiro diagnóstico grátis', sub: 'Sua planta está sofrendo e você não sabe por quê? Mande uma foto: a IA diz o que ela tem e o que fazer.', week: true, preco: true, css: '.ad{justify-content:center}' })],
  ['anuncios/anuncio-9x16.html', 'anuncios/png/anuncio-9x16.png', '1080,1920', ad(1080, 1920, { pad: 72, gap: 56, h1: 96, logo: 340, title: 'Primeiro diagnóstico grátis', sub: 'Sua planta está sofrendo e você não sabe por quê? Mande uma foto no WhatsApp. Depois, toda semana, o que fazer com cada uma.', week: true, preco: false, css: '.ad{justify-content:center}.foot{flex-direction:column;align-items:flex-start;gap:24px}.sub{font-size:36px}' })],
];
for (const [htmlRel, pngRel, size, html] of outputs) {
  const h = path.join(root, htmlRel), o = path.join(root, pngRel);
  fs.mkdirSync(path.dirname(h), { recursive: true });
  fs.mkdirSync(path.dirname(o), { recursive: true });
  fs.writeFileSync(h, html);
  chrome(h, o, 'screenshot', size);
  console.log(pngRel);
}
fs.copyFileSync(path.join(root, 'og/og.png'), path.resolve(root, '../web/public/og.png'));

// avatar em PNG para o WhatsApp
{
  const h = path.join(logoDir, 'png', '_avatar.html');
  fs.writeFileSync(h, `<!doctype html><html><body style="margin:0"><img src="../avatar-whatsapp.svg" style="display:block;width:640px;height:640px"></body></html>`);
  chrome(h, path.join(logoDir, 'png', 'avatar-whatsapp-640.png'), 'screenshot', '640,640');
  fs.rmSync(h);
}

const manualPath = path.join(root, 'manual', 'assinatura-de-marca.html');
fs.mkdirSync(path.dirname(manualPath), { recursive: true });
fs.writeFileSync(manualPath, manualHtml);
chrome(manualPath, path.join(root, 'Plantabem-Assinatura-de-Marca.pdf'), 'pdf');
console.log('Plantabem-Assinatura-de-Marca.pdf');
