import { Link } from 'react-router-dom';
import type { MainAction } from '../lib/useAction';

/** O botão da ação principal: mesma redação no topo, no hero e no fechamento. */
export function ActionLink({ action, className }: { action: MainAction; className?: string }) {
  const arrow = (
    <svg className="m-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
  if (action.external) {
    return (
      <a className={className} href={action.href} target="_blank" rel="noopener">
        {action.label}
        {arrow}
      </a>
    );
  }
  return (
    <Link className={className} to={action.href}>
      {action.label}
      {arrow}
    </Link>
  );
}
