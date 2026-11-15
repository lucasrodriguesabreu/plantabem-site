import { WhatsAppIcon } from './Icons.jsx'
import { whatsappLink } from '../data/contact.js'

export default function WhatsAppButton() {
  return (
    <a
      className="whatsapp-fab"
      href={whatsappLink()}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar no WhatsApp"
    >
      <WhatsAppIcon />
    </a>
  )
}
