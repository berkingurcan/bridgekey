import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { CashOutGuide } from './CashOutGuide.tsx';
import './styles.css';

const path = window.location.pathname.replace(/\/$/, '') || '/';
const sandboxApp = path === '/sandbox' || path.startsWith('/approve/');
const sandboxPitch = path === '/sandbox/pitch';
const isPitch = path === '/pitch' || sandboxPitch;
const Pitch = lazy(() => import('./Pitch.tsx').then(({ Pitch }) => ({ default: Pitch })));
const SandboxApp = lazy(() => import('./App.tsx').then(({ App }) => ({ default: App })));

if (sandboxApp || sandboxPitch) document.title = 'BridgeKey | Sandbox prototype';
else if (isPitch) document.title = 'BridgeKey | Philippines cash-out pitch';

const page = isPitch ? <Pitch sandbox={sandboxPitch} /> : sandboxApp ? <SandboxApp /> : <CashOutGuide />;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense>{page}</Suspense>
  </StrictMode>,
);
