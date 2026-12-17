import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { CashOutGuide } from './CashOutGuide.tsx';
import './styles.css';

const path = window.location.pathname.replace(/\/$/, '') || '/';
const sandboxApp = path === '/sandbox' || path.startsWith('/approve/');
const sandboxPitch = path === '/sandbox/pitch';
const LegacyPage = sandboxPitch
  ? lazy(() => import('./Pitch.tsx').then(({ Pitch }) => ({ default: Pitch })))
  : lazy(() => import('./App.tsx').then(({ App }) => ({ default: App })));

if (sandboxApp || sandboxPitch) document.title = 'BridgeKey | Sandbox prototype';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {sandboxApp || sandboxPitch ? <Suspense><LegacyPage /></Suspense> : <CashOutGuide />}
  </StrictMode>,
);
