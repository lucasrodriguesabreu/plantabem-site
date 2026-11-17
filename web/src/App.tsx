import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { SiteLayout } from './components/SiteLayout';
import { Home } from './pages/Home';
import { Signup } from './pages/Signup';
import { Done } from './pages/Done';
import { Credits, Terms, Privacy } from './pages/Legal';
import { NotFound } from './pages/NotFound';

const Panel = lazy(() => import('./pages/painel/Panel'));
const MinhaArea = lazy(() => import('./pages/minha-area/MinhaArea'));

function ScrollReset() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export function App() {
  return (
    <>
      <ScrollReset />
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<Home />} />
          <Route path="cadastro" element={<Signup />} />
          <Route path="cadastro/pronto" element={<Done />} />
          <Route path="termos" element={<Terms />} />
          <Route path="privacidade" element={<Privacy />} />
          <Route path="creditos" element={<Credits />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route
          path="minha-area/*"
          element={
            <Suspense fallback={<p className="wrap" style={{ padding: 48 }}>Carregando sua área…</p>}>
              <MinhaArea />
            </Suspense>
          }
        />
        <Route
          path="painel/*"
          element={
            <Suspense fallback={<p className="wrap" style={{ padding: 48 }}>Carregando o painel…</p>}>
              <Panel />
            </Suspense>
          }
        />
      </Routes>
    </>
  );
}
