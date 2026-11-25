import { useEffect, useState } from 'react';
import { api, type Config } from './api';

/**
 * A ação principal da página: o teste grátis pelo WhatsApp, com uma só redação
 * em todo lugar (topo, hero e fechamento).
 *
 * Com o número oficial configurado na API (`WHATSAPP_NUMBER`), abre a conversa
 * com uma mensagem pronta; a origem vai no fim do texto para a API saber de
 * onde o contato veio. Sem número (antes da verificação da Meta), o teste grátis
 * ainda não existe, então a ação leva ao cadastro pelo site.
 */
export type Origem = 'topo' | 'hero' | 'fim';

export interface MainAction {
  label: string;
  href: string;
  external: boolean;
  /** true quando a ação abre o WhatsApp (mostra o glifo e, no computador, o QR code). */
  whatsapp: boolean;
}

let cache: Config | null = null;

export function useConfig() {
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
  return config;
}

export function whatsappLink(number: string, origem: Origem) {
  const digits = number.replace(/\D/g, '');
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  const text = `Oi! Quero o teste grátis da Plantabem. (site-${origem})`;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export function useMainAction(origem: Origem = 'hero'): MainAction {
  const config = useConfig();
  const number = config?.whatsappNumber?.replace(/\D/g, '');
  if (number) {
    return { label: 'Teste grátis', href: whatsappLink(number, origem), external: true, whatsapp: true };
  }
  return { label: 'Cadastrar minhas plantas', href: '/cadastro', external: false, whatsapp: false };
}
