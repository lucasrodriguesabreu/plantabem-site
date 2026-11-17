import { WhatsAppGlyph } from '../brand/WhatsAppGlyph';
import { useMainAction } from '../lib/useAction';

/** No cadastro pelo site: lembra que dá para fazer tudo pelo WhatsApp. Some sem número configurado. */
export function WhatsAppAlternativa() {
  const action = useMainAction('hero');
  if (!action.whatsapp) return null;
  return (
    <p className="whats-alternativa">
      <WhatsAppGlyph size={20} />
      Prefere pelo celular? Faça o teste grátis e o cadastro pelo WhatsApp.
      <a className="link" href={action.href} target="_blank" rel="noopener">
        Abrir o WhatsApp
      </a>
    </p>
  );
}
