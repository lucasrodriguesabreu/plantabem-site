import { Link } from 'react-router-dom';
import { Symbol } from '../brand/Brand';
import './pages.css';

export function NotFound() {
  return (
    <div className="pagina">
      <div className="wrap pagina-in nao-achei">
        <Symbol size={96} className="nao-achei-tile" />
        <h1 className="t1">Esta página não existe</h1>
        <p className="medida grande">Talvez o endereço tenha mudado. Comece pela página inicial ou cadastre suas plantas.</p>
        <div className="hero-acao">
          <Link to="/" className="btn btn--primary">
            Página inicial
          </Link>
          <Link to="/cadastro" className="btn btn--secondary">
            Cadastrar minhas plantas
          </Link>
        </div>
      </div>
    </div>
  );
}
