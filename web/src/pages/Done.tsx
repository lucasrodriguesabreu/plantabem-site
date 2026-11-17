import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PlantMark } from '../brand/Brand';
import { api, type Config, type Light } from '../lib/api';
import { WEEKDAYS, perMonth, planById, reais, type Cycle, type PlanId, type Weekday } from '../lib/plans';
import './pages.css';

interface DoneState {
  name?: string;
  paymentLink?: string;
  plants?: { nickname: string; light: Light | '' }[];
  plan?: PlanId;
  cycle?: Cycle;
  noticeDay?: Weekday;
}

export function Done() {
  const state = (useLocation().state ?? {}) as DoneState;
  const [config, setConfig] = useState<Config | null>(null);

  useEffect(() => {
    api<Config>('/config')
      .then(setConfig)
      .catch(() => setConfig({ paymentLink: '', whatsappNumber: '' }));
  }, []);

  const paymentLink = state.paymentLink || config?.paymentLink || '';
  const whatsapp = config?.whatsappNumber || '';
  const plan = state.plan ? planById(state.plan) : null;
  const price = plan ? (state.cycle === 'anual' ? `R$ ${reais(plan.annual)} por ano (equivale a R$ ${perMonth(plan.annual)} por mês)` : `R$ ${reais(plan.monthly)} por mês`) : '';
  const day = WEEKDAYS.find((w) => w.id === state.noticeDay)?.label.toLowerCase();

  return (
    <div className="pagina">
      <div className="wrap pagina-in">
        <h1 className="t1">{state.name ? `Pronto, ${state.name}.` : 'Cadastro recebido.'}</h1>
        {state.plants && state.plants.length > 0 && (
          <ul className="pronto-plantas" aria-label="Suas plantas">
            {state.plants.map((p, i) => (
              <li key={i}>
                <PlantMark nickname={p.nickname} />
                <span>{p.nickname}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="medida grande">
          Cada planta já tem uma ficha. Ela fica “em análise” até a primeira foto: aí a IA identifica a espécie e monta a primeira semana.
        </p>

        <ol className="proximos">
          <li>
            <h2 className="t3">Pague a assinatura</h2>
            {paymentLink ? (
              <>
                <p>{plan ? `Plano ${plan.name}: ${price}.` : ''} A semana das suas plantas começa quando o pagamento for confirmado.</p>
                <a className="btn btn--primary" href={paymentLink} target="_blank" rel="noopener noreferrer">
                  Ir para o pagamento
                </a>
              </>
            ) : (
              <p>
                {plan ? `Plano ${plan.name}: ${price}. ` : ''}Ainda estamos ligando o pagamento on-line. Nos próximos dias você recebe o link no WhatsApp que informou. Nada é cobrado antes disso.
              </p>
            )}
          </li>
          <li>
            <h2 className="t3">Mande a primeira foto</h2>
            {whatsapp ? (
              <>
                <p>Salve o número e mande a foto de cada planta, de longe e de perto. Quem responde é uma IA.{day ? ` O aviso da semana chega toda ${day}.` : ''}</p>
                <a className="btn btn--secondary" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer">
                  Abrir o WhatsApp da Plantabem
                </a>
              </>
            ) : (
              <p>O nosso número de WhatsApp vai chegar junto com o link de pagamento. Aí é só responder com a foto.</p>
            )}
          </li>
        </ol>

        <p className="aviso">
          <strong>Seu pet ou seu filho comeu uma planta?</strong> Não espere a resposta da IA: procure um veterinário, um médico ou o centro de informação toxicológica agora.
        </p>
        <p>
          Suas plantas, os cuidados da semana e o histórico de cada uma ficam na{' '}
          <Link className="link" to="/minha-area">
            sua área
          </Link>
          . Para entrar, use o WhatsApp do cadastro.
        </p>
        <p>
          <Link className="link" to="/">Voltar para a página inicial</Link>
        </p>
      </div>
    </div>
  );
}
