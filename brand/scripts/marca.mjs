// Fonte única da marca Plantabem: cores, geometria do símbolo e ícones.
// build-logo.mjs gera os SVGs a partir daqui e escreve web/src/brand/marca.ts,
// para o site usar exatamente os mesmos valores.

// ---------- Cores (tintas de gráfica de folhinha) ----------
export const COLORS = {
  parede: '#1A5F3E', // verde da parede e da marca: chão dominante
  paredeEscura: '#134A30', // hover e tom sobre tom
  papel: '#FFFFFF', // a folha
  tinta: '#151515', // texto e numerais
  domingo: '#D3261D', // só "hoje" e "precisa de cuidado"
  passado: '#E7E5DF', // folhas passadas, histórico
  passadoTinta: '#4B4A45', // texto secundário sobre papel e passado
  chuva: '#2C64B0', // só chuva e frio na previsão
  calor: '#C8641A', // só calor na previsão
};

// ---------- Símbolo: uma folhinha 100x100 ----------
// Cabeçalho com dois furos de pendurar, serrilha, e a folha do dia: no lugar
// do número, uma folha vazada. "Folhinha" é calendário e é folha pequena.
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const lens = ([ax, ay], [bx, by], r) => `M${ax} ${ay}A${r} ${r} 0 0 1 ${bx} ${by}A${r} ${r} 0 0 1 ${ax} ${ay}Z`;
function vein([ax, ay], [bx, by], w) {
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const len = Math.hypot(bx - ax, by - ay);
  const nx = (-(by - ay) / len) * w, ny = ((bx - ax) / len) * w;
  const f = (n) => n.toFixed(2);
  return `M${f(ax)} ${f(ay)}L${f(mx + nx)} ${f(my + ny)}L${f(bx)} ${f(by)}L${f(mx - nx)} ${f(my - ny)}Z`;
}

const HEAD = 21;
const SHEET = 27;
const LEAF_A = [27, 89];
const LEAF_B = [73, 41];

function teeth() {
  let d = '';
  for (let x = 4; x < 100; x += 10) d += `M${x} ${HEAD}h3v${SHEET - HEAD}h-3Z`;
  return d;
}

export const SYMBOL_D =
  `M0 0H100V${HEAD}H0Z` + circle(28, 10.5, 4.2) + circle(72, 10.5, 4.2) +
  teeth() +
  `M0 ${SHEET}H100V100H0Z` + lens(LEAF_A, LEAF_B, 48) +
  vein([LEAF_A[0] + 7, LEAF_A[1] - 7], [LEAF_B[0] - 9, LEAF_B[1] + 9], 1.5);

// Favicon (16 a 48 px): furos maiores, sem serrilha nem nervura, folha mais larga.
export const FAVICON_D =
  `M0 0H100V24H0Z` + circle(28, 12, 6) + circle(72, 12, 6) +
  `M0 32H100V100H0Z` + lens([24, 90], [76, 42], 40);

// ---------- Ícones (grade 24, traço 2, pontas arredondadas) ----------
// Desenhados para a marca; usados no site, no manual e nas peças.
const c = (cx, cy, r) => circle(cx, cy, r);
export const ICONS = {
  // cuidados
  rega: 'M12 3.5C12 3.5 5.5 10.6 5.5 14.6a6.5 6.5 0 0 0 13 0C18.5 10.6 12 3.5 12 3.5Z',
  adubacao: c(6.5, 18, 2) + c(12, 19.5, 2) + c(17.5, 18, 2) + 'M12 15.5V8M12 10c0-2.8 2-4.5 5-4.5c0 2.8-2 4.5-5 4.5Z',
  poda: c(7, 17.5, 2.7) + c(17, 17.5, 2.7) + 'M9 15.4L18.5 4M15 15.4L5.5 4',
  mudar: 'M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3',
  replantio: 'M5.5 13h13L17 20.5H7ZM12 10V3.5M9 6.5l3-3 3 3',
  foto: 'M3.5 8h3.8l1.7-2.6h6l1.7 2.6h3.8v11h-17Z' + c(12, 13.4, 3.3),
  olhar: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z' + c(12, 12, 2.6),
  // tempo
  sol: c(12, 12, 4) + 'M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8',
  nublado: 'M7 18h10.5a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7.3 11.2 3.4 3.4 0 0 0 7 18Z',
  chuva: 'M7 14h10.5a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7.3 7.2 3.4 3.4 0 0 0 7 14ZM8.5 17.5l-1.2 3M12.5 17.5l-1.2 3M16.5 17.5l-1.2 3',
  calor: 'M9 14.5V5a2.5 2.5 0 0 1 5 0v9.5a4.5 4.5 0 1 1-5 0ZM11.5 9v8.5M18 5h3M18 9h2',
  frio: 'M9 14.5V5a2.5 2.5 0 0 1 5 0v9.5a4.5 4.5 0 1 1-5 0ZM11.5 15.5v2M19 3.5v7M16 5.2l6 3.6M16 8.8l6-3.6',
  // estado da planta
  bem: c(12, 12, 8) + 'M8.3 12.3l2.6 2.6 4.8-5.3',
  atencao: 'M12 3.8l9 15.7H3ZM12 10v4.2M12 16.9v.1',
  analise: 'M8 12h.01M12 12h.01M16 12h.01', // anel tracejado desenhado à parte
  // apoio
  whatsapp: 'M4 20l1.2-4.1A8.2 8.2 0 1 1 8.4 19Z',
  seta: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
};

// o "em análise" leva um anel tracejado: o estado incerto nunca é cheio
export const ANALISE_RING = { cx: 12, cy: 12, r: 8, dash: '2.6 2.4' };

export const HEALTH = {
  bem: { label: 'Bem', icon: 'bem', color: COLORS.parede },
  atencao: { label: 'Precisa de atenção', icon: 'atencao', color: COLORS.domingo },
  analise: { label: 'Em análise', icon: 'analise', color: COLORS.tinta },
};

export const CARE = {
  rega: 'Regar',
  adubacao: 'Adubar',
  poda: 'Podar',
  mudar: 'Mudar de lugar',
  replantio: 'Replantar',
  olhar: 'Olhar as folhas',
  foto: 'Mandar foto nova',
};

export const WEATHER = {
  sol: 'Sol',
  nublado: 'Nublado',
  chuva: 'Chuva',
  calor: 'Calor',
  frio: 'Frio',
};

export function iconSvg(name, { size = 24, color = 'currentColor', stroke = 2 } = {}) {
  const ring = name === 'analise'
    ? `<circle cx="${ANALISE_RING.cx}" cy="${ANALISE_RING.cy}" r="${ANALISE_RING.r}" stroke-dasharray="${ANALISE_RING.dash}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ring}<path d="${ICONS[name]}"/></svg>`;
}
