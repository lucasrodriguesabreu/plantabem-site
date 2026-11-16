import type { CSSProperties } from 'react';
import { ANALISE_RING, COLORS, FAVICON_D, HEALTH, ICONS, NOME, SYMBOL_D, WORDMARK, type Health, type IconName } from './marca';

// ---------- logo ----------
// Mesma geometria de brand/logo: símbolo de 100 + 24 de respiro + nome em curvas.
const WM_SIZE = 88 / 100;
const WM_TX = 124 - WORDMARK.x1 * WM_SIZE;
const WM_W = Math.ceil(WM_TX + WORDMARK.x2 * WM_SIZE);
const CAP = WORDMARK.cap; // altura de maiúscula da Archivo 800
const WM_TY = 27 + (73 + CAP * 88) / 2;

/** Logo horizontal. Abaixo de 200 px de largura usa o símbolo simplificado (favicon). */
export function Logo({ width = 168, negative = false, className }: { width?: number; negative?: boolean; className?: string }) {
  const small = width < 200;
  const sym = negative ? COLORS.papel : COLORS.parede;
  const txt = negative ? COLORS.papel : COLORS.tinta;
  const h = 100 + Math.max(0, Math.ceil(WORDMARK.y2 * WM_SIZE + WM_TY - 100));
  return (
    <svg className={className} viewBox={`0 0 ${WM_W} ${h}`} width={width} height={(width * h) / WM_W} role="img" aria-label={NOME}>
      <path fill={sym} fillRule="evenodd" d={small ? FAVICON_D : SYMBOL_D} />
      <path fill={txt} transform={`translate(${WM_TX.toFixed(2)} ${WM_TY.toFixed(2)}) scale(${WM_SIZE})`} d={WORDMARK.d} />
    </svg>
  );
}

export function Symbol({ size = 40, color = COLORS.parede, className }: { size?: number; color?: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <path fill={color} fillRule="evenodd" d={size < 48 ? FAVICON_D : SYMBOL_D} />
    </svg>
  );
}

// ---------- ícones (grade 24, traço 2) ----------
export function Icon({ name, size = 24, stroke = 2, className, style, label }: { name: IconName; size?: number; stroke?: number; className?: string; style?: CSSProperties; label?: string }) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {name === 'analise' && <circle cx={ANALISE_RING.cx} cy={ANALISE_RING.cy} r={ANALISE_RING.r} strokeDasharray={ANALISE_RING.dash} />}
      <path d={ICONS[name]} />
    </svg>
  );
}

// ---------- estado da planta: cor + forma + texto ----------
export function HealthBadge({ state, className }: { state: Health; className?: string }) {
  const h = HEALTH[state];
  return (
    <span className={`saude saude--${state}${className ? ` ${className}` : ''}`}>
      <Icon name={h.icon as IconName} size={18} style={{ color: h.color }} />
      {h.label}
    </span>
  );
}

// ---------- modo pet: só texto, sem cor própria ----------
export type Toxicity = 'segura' | 'incerta' | 'toxica';
export const TOX_LABEL: Record<Toxicity, string> = {
  segura: 'Segura para pets',
  incerta: 'Em análise',
  toxica: 'Tóxica para pets',
};
export function ToxBadge({ toxicity, short = false }: { toxicity: Toxicity; short?: boolean }) {
  const text = short ? TOX_LABEL[toxicity].replace(' para pets', '') : TOX_LABEL[toxicity];
  return <span className={`tox tox--${toxicity}`}>{text}</span>;
}

/** Marca de uma planta no painel: uma folhinha pequena com a inicial do apelido. */
export function PlantMark({ nickname, className }: { nickname: string; className?: string }) {
  const initial = nickname.trim().charAt(0).toUpperCase() || '?';
  return (
    <span className={`plant-mark${className ? ` ${className}` : ''}`} aria-hidden="true">
      <span className="plant-mark__cabeca" />
      <span className="plant-mark__letra">{initial}</span>
    </span>
  );
}

export const LIGHT_LABEL = { sol_direto: 'Sol direto', meia_sombra: 'Meia-sombra', sombra: 'Sombra' } as const;
