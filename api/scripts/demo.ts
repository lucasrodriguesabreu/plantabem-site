/**
 * Demonstração local da área do cliente: a semana dia a dia (com a previsão do tempo real de
 * São Paulo, pela Open-Meteo; `WEATHER=off` desliga) e a avaliação por fotos.
 *
 * Sobe a API com banco e fotos em pasta temporária, um cliente ativo com duas plantas e uma
 * IA SIMULADA: ela devolve uma avaliação pronta e NÃO olha as fotos. Serve só para ver a tela
 * funcionando sem gastar a Claude API. Escreva "refazer" na observação para ver o aviso de foto ruim.
 *
 *   node api/scripts/demo.ts      (a API fica em http://localhost:8787; o site: npm --prefix web run dev)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDb, run } from '../src/db.ts';
import { addDays, todayISO } from '../src/lib/dates.ts';
import { hashPassword } from '../src/lib/password.ts';
import { NoopAssistant, type EvaluationResult, type PhotoEvaluationInput } from '../src/services/assistant.ts';
import { DisabledGoogleAuth } from '../src/services/google.ts';
import { NoopWhatsAppService } from '../src/services/whatsapp.ts';
import { NoWeather, OpenMeteoWeather } from '../src/services/weather.ts';

class SimulatedAssistant extends NoopAssistant {
  override async evaluate(input: PhotoEvaluationInput): Promise<EvaluationResult> {
    await new Promise((r) => setTimeout(r, 2000));
    const usage = [{ model: 'simulado', inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }];
    const base = { especie: null, estado: 'analise' as const, toxicidade: 'incerta' as const, titulo: 'Fotos para refazer', orientacao: '' };
    if (/refazer/i.test(input.note ?? '')) {
      return {
        usage,
        evaluation: { ...base, fotos_boas: false, o_que_melhorar: 'A foto de perto ficou escura e sem foco. Chegue mais perto da folha, com luz natural e sem flash.' },
      };
    }
    const monstera = /Costela/.test(input.context);
    return {
      usage,
      evaluation: {
        fotos_boas: true,
        o_que_melhorar: null,
        especie: monstera ? 'Costela-de-adão (Monstera deliciosa)' : null,
        estado: 'atencao',
        toxicidade: monstera ? 'toxica' : 'incerta',
        titulo: 'Sinais de excesso de rega',
        orientacao:
          '1. Espere a terra secar uns 3 cm antes de regar de novo.\n2. Confira se o vaso escoa bem e esvazie o pratinho.\n3. Corte as folhas amarelas já murchas.\n4. Mande uma foto nova daqui a uma semana para eu comparar.\n\n(Avaliação simulada da demonstração: a IA real analisa as suas fotos.)',
      },
    };
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plantabem-demo-'));
const config = {
  ...loadConfig({ ...process.env, DEV_LOGIN_CODES: '1' }),
  dbPath: path.join(dir, 'demo.db'),
  mediaDir: path.join(dir, 'media'),
  webOrigin: 'http://localhost:5173',
  port: 8787,
};
const db = openDb(config.dbPath);
const now = new Date().toISOString();
const customerId = Number(
  run(
    db,
    `INSERT INTO customers (name, whatsapp, city, plan, cycle, notice_day, status, lgpd_consent, lgpd_consent_at, created_at, updated_at)
     VALUES ('Maria Demonstração', '11999990000', 'São Paulo', 'varanda', 'mensal', 'seg', 'ativo', 1, ?, ?, ?)`,
    now, now, now,
  ).lastInsertRowid,
);
const today = todayISO();
const plants = [
  { nickname: 'Costela', location: 'sala, perto da janela', light: 'meia_sombra', env: 'dentro', pot: 'plástico com furo', care: [['rega', 0, 7], ['adubacao', 5, 30]] },
  { nickname: 'Samambaia', location: 'varanda', light: 'sol_direto', env: 'fora', pot: 'cerâmica sem furo', care: [['rega', -1, 3], ['revisao', 6, 15]] },
] as const;
for (const p of plants) {
  const plantId = Number(
    run(
      db,
      `INSERT INTO plants (customer_id, nickname, light, pot_type, environment, location, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      customerId, p.nickname, p.light, p.pot, p.env, p.location, now, now,
    ).lastInsertRowid,
  );
  for (const [type, inDays, every] of p.care) {
    run(db, 'INSERT INTO reminders (plant_id, type, next_date, frequency_days, created_at) VALUES (?, ?, ?, ?, ?)', plantId, type, addDays(today, inDays), every, now);
  }
}
run(
  db,
  'INSERT INTO staff_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
  'demo@plantabem.local', 'Equipe (demo)', await hashPassword('demo-senha-123456'), now,
);

const app = createApp({
  db,
  config,
  services: {
    whatsapp: new NoopWhatsAppService(),
    payment: { createCheckout: async () => ({ url: '' }) },
    assistant: new SimulatedAssistant(),
    google: new DisabledGoogleAuth(),
    weather: config.weather.enabled ? new OpenMeteoWeather({ apiKey: config.weather.apiKey }) : new NoWeather(),
  },
});
serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.info(`DEMO na porta ${info.port} · IA SIMULADA · dados em ${dir}`);
  console.info('Entrar em /minha-area com o WhatsApp (11) 99999-0000; o código aparece aqui no log.');
  console.info('Painel da equipe: demo@plantabem.local / demo-senha-123456');
});
