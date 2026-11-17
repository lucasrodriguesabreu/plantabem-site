import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Logo } from '../brand/Brand';
import { useMainAction } from '../lib/useAction';
import { ActionLink } from './ActionLink';
import './site.css';

const LINKS = [
  { href: '/#semana', label: 'Semana' },
  { href: '/#ficha', label: 'Ficha' },
  { href: '/#ia', label: 'IA' },
  { href: '/#planos', label: 'Planos' },
  { href: '/#perguntas', label: 'Perguntas' },
];

export function SiteLayout() {
  const { pathname } = useLocation();
  const home = pathname === '/';
  const inSignup = pathname.startsWith('/cadastro');
  const action = useMainAction('topo');
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    document.documentElement.classList.toggle('menu-aberto', open);
  }, [open]);

  return (
    <>
      <header className="nav">
        <div className="wrap nav__bar">
          <a className="skip-link" href="#top">
            Pular para o conteúdo
          </a>
          <Link className="nav__logo" to="/" aria-label="Plantabem, página inicial">
            <Logo width={172} />
          </Link>
          {!inSignup && (
            <nav className="nav__links" aria-label="Seções" id="menu" data-open={open || undefined}>
              {LINKS.map((l) => (
                <a key={l.href} className="nav__link" href={home ? l.href.slice(1) : l.href} onClick={() => setOpen(false)}>
                  {l.label}
                </a>
              ))}
            </nav>
          )}
          {!inSignup && (
            <div className="nav__actions">
              <ActionLink action={action} className="btn btn--primary btn--teste" />
            </div>
          )}
          {!inSignup && (
            <button className="nav__toggle" type="button" aria-expanded={open} aria-controls="menu" aria-label={open ? 'Fechar o menu' : 'Abrir o menu'} onClick={() => setOpen((o) => !o)}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d={open ? 'M4 4l12 12M16 4L4 16' : 'M2 6h16M2 14h16'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
      </header>
      <main id="top">
        <Outlet />
      </main>
      <Footer home={home} />
    </>
  );
}

function Footer({ home }: { home: boolean }) {
  const action = useMainAction('fim');
  return (
    <footer className={home ? 'closing' : 'rodape'}>
      <div className="wrap">
        {home && (
          <div className="closing__close cupom">
            <h2 className="closing__title">O primeiro diagnóstico da sua planta é grátis.</h2>
            <p className="closing__lead">Mande uma foto. A IA diz o que ela tem e o que fazer esta semana. Para continuar recebendo a semana de cada planta, planos a partir de R$ 19,90 por mês.</p>
            <div className="btn-row">
              <ActionLink action={action} className="btn btn--primary" />
            </div>
          </div>
        )}
        <div className="closing__base">
          <div className="closing__marca">
            <Logo width={210} negative />
            <p>O jardineiro de bolso, no seu WhatsApp. Quem responde é uma IA.</p>
          </div>
          <nav className="closing__links" aria-label="Rodapé">
            <a className="nav__link" href="/#planos">
              Planos
            </a>
            <a className="nav__link" href="/#perguntas">
              Perguntas
            </a>
            <Link className="nav__link" to="/minha-area">
              Minha área
            </Link>
            <Link className="nav__link" to="/termos">
              Termos de uso
            </Link>
            <Link className="nav__link" to="/privacidade">
              Privacidade e fotos
            </Link>
          </nav>
          <p className="closing__legal">
            © 2026 Plantabem · <Link className="nav__link" to="/creditos">Fotografias via Wikimedia Commons</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
