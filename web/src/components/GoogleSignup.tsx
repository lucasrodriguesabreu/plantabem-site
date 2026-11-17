import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type Config } from '../lib/api';

/**
 * Botão oficial "Continuar com o Google" (Google Identity Services).
 *
 * O Google devolve um ID token; a API confere e responde com nome, e-mail
 * confirmado e um comprovante que vai junto no envio do cadastro. Sem
 * `GOOGLE_CLIENT_ID` na API, o componente não aparece.
 */

export interface GoogleLink {
  name: string | null;
  email: string;
  ticket: string;
}

interface GsiCredential {
  credential: string;
}
interface Gsi {
  accounts: {
    id: {
      initialize(opts: { client_id: string; callback: (r: GsiCredential) => void; context?: string; ux_mode?: string; itp_support?: boolean }): void;
      renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
    };
  };
}
declare global {
  interface Window {
    google?: Gsi;
  }
}

const GSI_SRC = 'https://accounts.google.com/gsi/client';
let gsiPromise: Promise<Gsi> | null = null;

export function loadGsi(): Promise<Gsi> {
  gsiPromise ??= new Promise<Gsi>((resolve, reject) => {
    if (window.google?.accounts) return resolve(window.google);
    const s = document.createElement('script');
    s.src = GSI_SRC;
    s.async = true;
    s.onload = () => (window.google?.accounts ? resolve(window.google) : reject(new Error('gsi')));
    s.onerror = () => {
      gsiPromise = null;
      reject(new Error('gsi'));
    };
    document.head.appendChild(s);
  });
  return gsiPromise;
}

let clientIdCache: string | null = null;

export function GoogleSignup({ onLinked, orText = 'ou preencha' }: { onLinked: (link: GoogleLink) => void; orText?: string }) {
  const [clientId, setClientId] = useState<string | null>(clientIdCache);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const onLinkedRef = useRef(onLinked);
  onLinkedRef.current = onLinked;

  useEffect(() => {
    if (clientIdCache !== null) return;
    api<Config>('/config')
      .then((c) => {
        clientIdCache = c.googleClientId ?? '';
        setClientId(clientIdCache);
      })
      .catch(() => setClientId(''));
  }, []);

  useEffect(() => {
    if (!clientId || !holder.current) return;
    let live = true;
    loadGsi()
      .then((g) => {
        if (!live || !holder.current) return;
        g.accounts.id.initialize({
          client_id: clientId,
          context: 'signup',
          ux_mode: 'popup',
          itp_support: true,
          callback: async ({ credential }) => {
            setError('');
            setBusy(true);
            try {
              const r = await api<GoogleLink>('/signup/google', { method: 'POST', json: { credential } });
              onLinkedRef.current(r);
            } catch (e) {
              setError((e as ApiError).message);
            } finally {
              setBusy(false);
            }
          },
        });
        g.accounts.id.renderButton(holder.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'pt-BR',
          width: Math.min(360, holder.current.clientWidth || 360),
        });
      })
      .catch(() => live && setError('Não foi possível carregar o botão do Google. Preencha os dados abaixo.'));
    return () => {
      live = false;
    };
  }, [clientId]);

  if (!clientId) return null;
  return (
    <div className="google-cadastro">
      <div className="google-cadastro__botao" ref={holder} aria-busy={busy || undefined} />
      <p className="dica">Traz seu nome e e-mail confirmados. Sem senha para criar nem para lembrar.</p>
      {busy && <p className="dica" role="status">Confirmando com o Google…</p>}
      {error && (
        <p className="erro-campo" role="alert">
          {error}
        </p>
      )}
      <p className="google-cadastro__ou" aria-hidden="true">
        <span>{orText}</span>
      </p>
    </div>
  );
}
