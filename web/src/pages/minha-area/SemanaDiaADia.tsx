import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../brand/Brand';
import type { IconName } from '../../brand/marca';
import { api, ApiError } from '../../lib/api';
import './semana.css';

/**
 * A semana dia a dia (a mesma que vai pelo WhatsApp): hoje e os próximos 6 dias, com a
 * previsão do tempo da cidade e o que fazer com cada planta. Passar o mouse, tocar ou
 * navegar com o teclado num dia mostra o detalhe: como fazer e por quê.
 */

type WeatherKind = 'sol' | 'nublado' | 'chuva' | 'calor' | 'frio';
type PlanCare = 'rega' | 'adubacao' | 'revisao' | 'sol' | 'frio' | 'chuva';

interface PlanTask {
  reminderId: number | null;
  plantId: number;
  plant: string;
  care: PlanCare;
  label: string;
  note: string | null;
  why: string;
  overdue: boolean;
}
interface PlanDay {
  date: string;
  weekday: string;
  short: string;
  weather: { kind: WeatherKind; tMax: number; tMin: number; rainMm: number; rainProb: number } | null;
  tasks: PlanTask[];
}
interface WeekPlan {
  city: string;
  from: string;
  to: string;
  hasWeather: boolean;
  /** Teste grátis: só os primeiros dias. */
  trial: boolean;
  plants: { id: number; nickname: string }[];
  days: PlanDay[];
}

const CARE_ICON: Record<PlanCare, IconName> = { rega: 'rega', adubacao: 'adubacao', revisao: 'olhar', sol: 'mudar', frio: 'frio', chuva: 'chuva' };
const WEATHER_LABEL: Record<WeatherKind, string> = { sol: 'Sol', nublado: 'Nublado', chuva: 'Chuva', calor: 'Calor', frio: 'Frio' };
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dayNum = (iso: string) => String(Number(iso.slice(8, 10)));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function SemanaDiaADia({ plantId, title, onChanged }: { plantId?: number; title: string; onChanged?: () => Promise<void> }) {
  const [plan, setPlan] = useState<WeekPlan | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setPlan(await api<WeekPlan>(plantId ? `/me/semana?planta=${plantId}` : '/me/semana'));
      setError('');
    } catch (e) {
      setError((e as ApiError).message);
    }
  }, [plantId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <p className="erro-campo" role="alert">
        Não deu para carregar a semana: {error}
      </p>
    );
  }
  if (!plan) return <p role="status" className="apoio">Carregando a semana…</p>;
  if (!plan.plants.length) return null;

  const visible = (d: PlanDay) => d.tasks.filter((t) => filter === null || t.plantId === filter);
  const many = plan.plants.length > 1;
  const day = plan.days[selected]!;
  const dayTasks = visible(day);

  async function done(reminderId: number) {
    setBusy(reminderId);
    try {
      await api(`/me/reminders/${reminderId}/done`, { method: 'POST' });
      await Promise.all([load(), onChanged?.()]);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ma__secao sem" aria-labelledby="sem-titulo">
      <div className="sem__topo">
        <div>
          <h2 className="t2" id="sem-titulo">
            {title}
          </h2>
          <p className="apoio">
            {ddmm(plan.from)} a {ddmm(plan.to)}
            {plan.hasWeather ? ` · previsão do tempo para ${plan.city}` : ' · sem a previsão do tempo agora'}
          </p>
        </div>
        {many && (
          <div className="sem__filtros" role="group" aria-label="Mostrar a semana de">
            <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>
              Todas
            </button>
            {plan.plants.map((p) => (
              <button key={p.id} type="button" aria-pressed={filter === p.id} onClick={() => setFilter(p.id)}>
                {p.nickname}
              </button>
            ))}
          </div>
        )}
      </div>

      <ol className="sem__dias" style={{ ['--dias' as string]: plan.days.length }}>
        {plan.days.map((d, i) => {
          const tasks = visible(d);
          return (
            <li key={d.date}>
              <button
                type="button"
                className={`sem__dia${i === 0 ? ' sem__dia--hoje' : ''}${d.weather ? ` sem__dia--${d.weather.kind}` : ''}`}
                aria-pressed={i === selected}
                aria-controls="sem-detalhe"
                aria-label={`${cap(d.weekday)}, ${ddmm(d.date)}: ${tasks.length ? tasks.map((t) => `${t.plant}, ${t.label}`).join('; ') : 'nada a fazer'}`}
                onMouseEnter={() => setSelected(i)}
                onFocus={() => setSelected(i)}
                onClick={() => setSelected(i)}
              >
                <span className="sem__sem">{i === 0 ? 'hoje' : d.short}</span>
                <span className="sem__num num">{dayNum(d.date)}</span>
                {d.weather ? (
                  <span className={`sem__tempo sem__tempo--${d.weather.kind}`}>
                    <Icon name={d.weather.kind} size={18} label={WEATHER_LABEL[d.weather.kind]} />
                    <span className="num">{d.weather.tMax}°</span>
                  </span>
                ) : (
                  <span className="sem__tempo" aria-hidden="true" />
                )}
                <span className="sem__tarefas">
                  {tasks.length ? (
                    tasks.map((t, k) => (
                      <span key={k} className={`sem__tarefa sem__tarefa--${t.care}${t.overdue ? ' sem__tarefa--atrasada' : ''}`}>
                        <Icon name={CARE_ICON[t.care]} size={18} />
                        <span>
                          <b>{cap(t.label)}</b>
                          {many && filter === null && <small>{t.plant}</small>}
                        </span>
                      </span>
                    ))
                  ) : (
                    <span className="sem__nada">Nada a fazer</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {plan.trial && (
        <p className="sem__teste">
          No teste grátis você vê os próximos {plan.days.length} dias. A semana completa, ajustada ao clima, chega todo domingo no WhatsApp para quem assina.
        </p>
      )}

      <div className="sem__detalhe" id="sem-detalhe" aria-live="polite">
        <p className="sem__detalhe-dia">
          <strong>
            {selected === 0 ? `Hoje, ${day.weekday}` : cap(day.weekday)}, {ddmm(day.date)}
          </strong>
          {day.weather && (
            <span>
              {' '}
              · {WEATHER_LABEL[day.weather.kind]}, máxima de {day.weather.tMax}° e mínima de {day.weather.tMin}°
              {day.weather.rainMm > 0 ? `, ${day.weather.rainMm} mm de chuva` : ''}
            </span>
          )}
        </p>
        {dayTasks.length === 0 ? (
          <p className="apoio">Nada a fazer neste dia. Se alguma planta estiver diferente, mande uma foto no WhatsApp.</p>
        ) : (
          <ul className="sem__detalhe-lista">
            {dayTasks.map((t, k) => (
              <li key={k}>
                <Icon name={CARE_ICON[t.care]} size={22} />
                <div>
                  <p>
                    <strong>
                      {many ? `${t.plant}: ` : ''}
                      {cap(t.label)}
                    </strong>
                    {t.overdue && <span className="sem__atrasado">atrasado</span>}
                  </p>
                  {t.note && <p>{cap(t.note)}.</p>}
                  <p className="apoio">Por quê: {t.why}</p>
                </div>
                {t.reminderId !== null && selected === 0 && (
                  <button type="button" className="btn pequeno secundario" disabled={busy === t.reminderId} onClick={() => done(t.reminderId!)}>
                    {busy === t.reminderId ? 'Marcando…' : 'Feito'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
