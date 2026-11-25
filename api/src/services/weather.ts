/**
 * Previsão do tempo pela cidade do cliente (Open-Meteo: sem cadastro para uso de teste;
 * com `OPEN_METEO_API_KEY`, usa o endereço do plano comercial). Só o nome da cidade sai
 * daqui, nunca dado do cliente. Qualquer falha devolve `null`: a semana segue sem o clima.
 */

export interface DayForecast {
  date: string; // AAAA-MM-DD, fuso de São Paulo
  tMax: number;
  tMin: number;
  rainMm: number;
  rainProb: number; // 0–100
  code: number; // código WMO do tempo
}

export interface WeatherService {
  forecast(city: string, days?: number): Promise<DayForecast[] | null>;
}

/** Sem previsão (testes e quando o clima está desligado). */
export class NoWeather implements WeatherService {
  async forecast(): Promise<null> {
    return null;
  }
}

/** Previsão fixa, para testes. */
export class FixedWeather implements WeatherService {
  private days: DayForecast[];
  constructor(days: DayForecast[]) {
    this.days = days;
  }
  async forecast(): Promise<DayForecast[]> {
    return this.days;
  }
}

const UF: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal',
  ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
  PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** "Campinas, SP" → { name: "Campinas", state: "São Paulo" }; "Porto Alegre - RS" também. */
export function parseCity(city: string): { name: string; state: string | null } {
  const parts = city.split(/\s*[,/–-]\s*/).map((s) => s.trim()).filter(Boolean);
  const name = parts[0] ?? city.trim();
  const rest = parts.slice(1).join(' ');
  const uf = rest.toUpperCase();
  const state = UF[uf] ?? (rest ? Object.values(UF).find((s) => norm(s) === norm(rest)) ?? null : null);
  return { name, state };
}

type Geo = { latitude: number; longitude: number } | null;
const TIMEOUT_MS = 5000;
const FORECAST_TTL_MS = 3 * 60 * 60 * 1000;

export class OpenMeteoWeather implements WeatherService {
  private geoCache = new Map<string, Geo>();
  private forecastCache = new Map<string, { at: number; days: DayForecast[] }>();
  private fetchFn: typeof fetch;
  private apiKey: string;

  constructor(opts: { apiKey?: string; fetchFn?: typeof fetch } = {}) {
    this.apiKey = opts.apiKey ?? '';
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  private async getJson(url: URL): Promise<any> {
    if (this.apiKey) url.searchParams.set('apikey', this.apiKey);
    const res = await this.fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Open-Meteo respondeu ${res.status}`);
    return res.json();
  }

  private async geocode(city: string): Promise<Geo> {
    const key = norm(city);
    if (this.geoCache.has(key)) return this.geoCache.get(key)!;
    const { name, state } = parseCity(city);
    const url = new URL(this.apiKey ? 'https://customer-geocoding-api.open-meteo.com/v1/search' : 'https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', name);
    url.searchParams.set('count', '10');
    url.searchParams.set('language', 'pt');
    url.searchParams.set('countryCode', 'BR');
    const data = await this.getJson(url);
    const results: { latitude: number; longitude: number; admin1?: string }[] = data.results ?? [];
    const hit = (state && results.find((r) => r.admin1 && norm(r.admin1) === norm(state))) || results[0];
    const geo = hit ? { latitude: hit.latitude, longitude: hit.longitude } : null;
    this.geoCache.set(key, geo);
    return geo;
  }

  async forecast(city: string, days = 7): Promise<DayForecast[] | null> {
    if (!city.trim()) return null;
    const cacheKey = `${norm(city)}|${days}`;
    const cached = this.forecastCache.get(cacheKey);
    if (cached && Date.now() - cached.at < FORECAST_TTL_MS) return cached.days;
    try {
      const geo = await this.geocode(city);
      if (!geo) return null;
      const url = new URL(this.apiKey ? 'https://customer-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', String(geo.latitude));
      url.searchParams.set('longitude', String(geo.longitude));
      url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code');
      url.searchParams.set('timezone', 'America/Sao_Paulo');
      url.searchParams.set('forecast_days', String(days));
      const d = (await this.getJson(url)).daily;
      if (!d?.time?.length) return null;
      const list: DayForecast[] = d.time.map((date: string, i: number) => ({
        date,
        tMax: Math.round(d.temperature_2m_max[i]),
        tMin: Math.round(d.temperature_2m_min[i]),
        rainMm: Number(d.precipitation_sum[i] ?? 0),
        rainProb: Number(d.precipitation_probability_max[i] ?? 0),
        code: Number(d.weather_code[i] ?? 0),
      }));
      this.forecastCache.set(cacheKey, { at: Date.now(), days: list });
      return list;
    } catch (err) {
      console.warn(`[clima] sem previsão para "${city}":`, err instanceof Error ? err.message : err);
      return null;
    }
  }
}
