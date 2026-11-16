import { useEffect, useState } from 'react';
import { api, type Config } from './api';

/**
 * A ação principal da página, com uma só redação em todo lugar.
 * Com o número oficial do WhatsApp configurado na API: abre a conversa para o
 * diagnóstico grátis. Sem número (antes da verificação): leva ao cadastro.
 */
export interface MainAction {
  label: string;
  href: string;
  external: boolean;
}

const MSG = 'Oi! Quero o diagnóstico grátis da minha planta.';
let cache: Config | null = null;

export function useMainAction(): MainAction {
  const [config, setConfig] = useState<Config | null>(cache);
  useEffect(() => {
    if (cache) return;
    api<Config>('/config')
      .then((c) => {
        cache = c;
        setConfig(c);
      })
      .catch(() => {});
  }, []);
  const number = config?.whatsappNumber?.replace(/\D/g, '');
  if (number) {
    return { label: 'Mandar foto no WhatsApp', href: `https://wa.me/${number.startsWith('55') ? number : `55${number}`}?text=${encodeURIComponent(MSG)}`, external: true };
  }
  return { label: 'Cadastrar minhas plantas', href: '/cadastro', external: false };
}
