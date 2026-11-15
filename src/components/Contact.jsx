import { WhatsAppIcon } from './Icons.jsx'
import { whatsappLink } from '../data/contact.js'

export default function Contact() {
  return (
    <section id="contato" className="section section--cta">
      <div className="container cta__inner">
        <h2>Pronto para nunca mais esquecer de regar suas plantas?</h2>
        <p>Fale agora com a nossa equipe pelo WhatsApp e contrate o seu jardineiro de bolso.</p>
        <a
          className="btn btn--whatsapp btn--lg"
          href={whatsappLink()}
          target="_blank"
          rel="noopener noreferrer"
        >
          <WhatsAppIcon /> Falar no WhatsApp
        </a>
      </div>
    </section>
  )
}
