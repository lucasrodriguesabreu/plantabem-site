import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { WhatsAppGlyph } from '../brand/WhatsAppGlyph';
import type { MainAction } from '../lib/useAction';

const arrow = (
  <svg className="m-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Computador com mouse: o teste é feito no celular, então mostramos o QR code. */
function isDesktop() {
  return typeof window !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine) and (min-width: 900px)').matches;
}

/**
 * O botão da ação principal. Quando abre o WhatsApp, leva o glifo; no
 * computador, abre um destacável com o QR code para continuar no celular.
 */
export function ActionLink({ action, className }: { action: MainAction; className?: string }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState('');
  const wrap = useRef<HTMLSpanElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open || qr) return;
    QRCode.toDataURL(action.href, { margin: 1, width: 360, color: { dark: '#151515', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [open, qr, action.href]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onClick = (e: globalThis.MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  if (!action.external) {
    return (
      <Link className={className} to={action.href}>
        {action.label}
        {arrow}
      </Link>
    );
  }

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (action.whatsapp && isDesktop()) {
      e.preventDefault();
      setOpen((o) => !o);
    }
  };

  return (
    <span className="acao-whats" ref={wrap}>
      <a className={className} href={action.href} target="_blank" rel="noopener" onClick={onClick} aria-expanded={action.whatsapp ? open : undefined} aria-controls={action.whatsapp ? panelId : undefined}>
        {action.whatsapp && <WhatsAppGlyph size={20} className="acao-whats__glifo" />}
        {action.label}
        {!action.whatsapp && arrow}
      </a>
      {action.whatsapp && open && (
        <span className="qr-destacavel" id={panelId} role="dialog" aria-label="Teste grátis pelo celular">
          <span className="qr-destacavel__titulo">Continue no celular</span>
          <span className="qr-destacavel__texto">Aponte a câmera do celular para o código: a conversa abre no WhatsApp com a mensagem pronta.</span>
          {qr ? <img className="qr-destacavel__img" src={qr} width={180} height={180} alt="QR code que abre a conversa da Plantabem no WhatsApp" /> : <span className="qr-destacavel__img" aria-hidden="true" />}
          <a className="link" href={action.href} target="_blank" rel="noopener">
            Abrir no WhatsApp Web
          </a>
        </span>
      )}
    </span>
  );
}
