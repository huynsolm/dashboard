import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, applyTheme } from './App';
import './theme.css';

applyTheme((localStorage.getItem('theme') as 'light' | 'dark' | null) ?? null);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
