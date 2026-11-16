import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/archivo/wdth.css';
import './styles/global.css';
import { App } from './App';

// Render síncrono: a camada de movimento (public/assets/motion) e o momento
// da página procuram o hero logo depois deste módulo.
const root = createRoot(document.getElementById('root')!);
flushSync(() => root.render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
));
