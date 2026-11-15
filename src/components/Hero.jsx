import { WhatsAppIcon, LeafIcon, DropletIcon, PawShieldIcon } from './Icons.jsx'
import { whatsappLink } from '../data/contact.js'

export default function Hero() {
  return (
    <section id="topo" className="hero">
      <div className="container hero__inner">
        <div className="hero__content">
          <span className="eyebrow">🌱 Cuidado de plantas, no seu bolso</span>
          <h1>
            Suas plantas <span className="text-accent">sempre bem cuidadas</span>, mesmo sem você
            lembrar.
          </h1>
          <p className="hero__lead">
            A PlantaBem é o seu jardineiro de bolso: cadastre suas plantinhas, identificamos a
            espécie automaticamente e enviamos lembretes de rega pelo WhatsApp, com a quantidade
            certa de água — para que nenhuma planta fique esquecida.
          </p>
          <div className="hero__actions">
            <a
              className="btn btn--whatsapp"
              href={whatsappLink()}
              target="_blank"
              rel="noopener noreferrer"
            >
              <WhatsAppIcon /> Contratar pelo WhatsApp
            </a>
            <a className="btn btn--ghost" href="#planos">
              Ver planos e valores
            </a>
          </div>
          <ul className="hero__badges">
            <li>
              <LeafIcon /> Identificação de espécies
            </li>
            <li>
              <DropletIcon /> Lembretes de rega
            </li>
            <li>
              <PawShieldIcon /> Alerta de plantas tóxicas
            </li>
          </ul>
        </div>

        <div className="hero__art" aria-hidden="true">
          <div className="hero__card hero__card--chat">
            <strong>PlantaBem 🌿</strong>
            <p>Bom dia! Hora de regar a sua Samambaia 🌿 — recomendamos 250ml de água hoje.</p>
            <span className="hero__chat-actions">
              <span className="chip chip--done">✔ Já reguei</span>
              <span className="chip">Lembrar mais tarde</span>
            </span>
          </div>
          <div className="hero__pot" />
        </div>
      </div>
    </section>
  )
}
