import { plans } from '../data/plans.js'
import { CheckIcon, WhatsAppIcon } from './Icons.jsx'
import { whatsappLink } from '../data/contact.js'

export default function Plans() {
  return (
    <section id="planos" className="section">
      <div className="container">
        <h2 className="section__title">Planos e valores</h2>
        <p className="section__subtitle">Escolha o plano ideal para o tamanho do seu jardim.</p>

        <div className="plans">
          {plans.map((plan) => (
            <article key={plan.id} className={`plan-card ${plan.highlight ? 'is-highlight' : ''}`}>
              {plan.highlight && <span className="plan-card__badge">Mais popular</span>}
              <h3>{plan.name}</h3>
              <p className="plan-card__description">{plan.description}</p>
              <p className="plan-card__price">
                {plan.price}
                <span>{plan.period}</span>
              </p>
              <ul className="plan-card__features">
                {plan.features.map((feature) => (
                  <li key={feature}>
                    <CheckIcon /> {feature}
                  </li>
                ))}
              </ul>
              <a
                className={`btn ${plan.highlight ? 'btn--whatsapp' : 'btn--ghost'} plan-card__cta`}
                href={whatsappLink(`Olá! Quero contratar o plano ${plan.name} da PlantaBem.`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon /> Contratar
              </a>
            </article>
          ))}
        </div>

        <p className="plans__note">
          * Valores ilustrativos. Fale com a gente no WhatsApp para confirmar as condições atuais.
        </p>
      </div>
    </section>
  )
}
