import type { ReactNode } from 'react';
import { CARE, WEATHER } from '../brand/marca';
import { HealthBadge, Icon } from '../brand/Brand';
import type { Health } from '../brand/marca';
import type { Week } from '../lib/demo';
import './folhinha.css';

/**
 * A folhinha: cabeçalho impresso com dois furos de pendurar, serrilha e a
 * folha da semana. Cada dia tem numeral grande, o tempo previsto e o cuidado;
 * dia sem cuidado também é desenhado. "Hoje" é o único vermelho.
 */
export function Folhinha({
  head,
  week,
  plant,
  place,
  health,
  today = -1,
  className,
  pile = 0,
  ui = false,
  example = false,
}: {
  head?: ReactNode;
  week: Week;
  plant: string;
  place: string;
  health: Health;
  today?: number;
  className?: string;
  pile?: number; // folhas passadas aparecendo por baixo
  ui?: boolean; // marca a folhinha como interface do produto
  example?: boolean; // rotula a folha como exemplo
}) {
  return (
    <div className={`folhinha${className ? ` ${className}` : ''}`} data-ui={ui || undefined}>
      {head && (
        <div className="folhinha__cabeca">
          <span className="folhinha__furo folhinha__furo--e" aria-hidden="true" />
          <span className="folhinha__furo folhinha__furo--d" aria-hidden="true" />
          {head}
        </div>
      )}
      <div className="folhinha__pilha" data-pile={pile}>
        {Array.from({ length: pile }, (_, i) => (
          <span key={i} className="folhinha__passada" aria-hidden="true" style={{ ['--i' as string]: i + 1 }} />
        ))}
        <WeekSheet week={week} plant={plant} place={place} health={health} today={today} example={example} />
      </div>
    </div>
  );
}

export function WeekSheet({ week, plant, place, health, today = -1, example = false }: { week: Week; plant: string; place: string; health: Health; today?: number; example?: boolean }) {
  return (
    <article className="semana-folha" data-ui aria-label={`Semana de ${week.label}: cuidados da ${plant}`}>
      <div className="semana-folha__topo">
        <p className="semana-folha__planta">
          {example && <span className="exemplo">Exemplo</span>} <strong>{plant}</strong> <span>{place}</span>
        </p>
        <HealthBadge state={health} />
        <p className="semana-folha__datas num">{week.label}</p>
      </div>
      <ol className="semana-folha__dias">
        {week.days.map((d, i) => (
          <li key={d.date} className={`dia dia--${d.weather}${i === today ? ' dia--hoje' : ''}${d.care ? '' : ' dia--vazio'}${i >= 5 ? ' dia--fim' : ''}`}>
            <span className="dia__semana">{i === today ? 'hoje' : d.weekday}</span>
            <span className="dia__numero num" aria-label={`${d.weekday}, ${d.date} de ${week.month}`}>
              {d.date}
            </span>
            <span className={`dia__tempo dia__tempo--${d.weather}`}>
              <Icon name={d.weather} size={20} label={WEATHER[d.weather]} />
              <span className="num">{d.temp}°</span>
            </span>
            {d.care ? (
              <span className="dia__cuidado">
                <Icon name={d.care} size={22} />
                <span className="dia__tarefa">{CARE[d.care]}</span>
                {d.note && <span className="dia__nota">{d.note}</span>}
              </span>
            ) : (
              <span className="dia__cuidado dia__cuidado--nada">
                <span className="dia__traco" aria-hidden="true" />
                <span className="dia__tarefa">Nada a fazer</span>
              </span>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}
