/**
 * Preço da Claude API em US$ por milhão de tokens (tabela de 2026-11).
 * Usado só para estimar o custo por assinante nas métricas; a fatura real
 * está no Console da Anthropic. Modelo desconhecido usa o preço do Opus 5.5.
 */
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export function priceFor(model: string): Price {
  return PRICES[model] ?? PRICES['claude-opus-5-5']!;
}

export function costUsd(model: string, t: { input: number; output: number; cacheRead: number; cacheWrite: number }): number {
  const p = priceFor(model);
  return (t.input * p.input + t.output * p.output + t.cacheRead * p.cacheRead + t.cacheWrite * p.cacheWrite) / 1_000_000;
}
