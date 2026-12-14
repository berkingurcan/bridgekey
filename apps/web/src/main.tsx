import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { Pitch } from './Pitch.tsx';
import './styles.css';

const path = window.location.pathname.replace(/\/$/, '') || '/';
const page = path === '/pitch' ? <Pitch /> : <App />;

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>);
