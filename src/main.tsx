import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyAppearance, FALLBACK_SETTINGS } from './theme';
import './styles.css';

// 首屏先应用默认外观，避免闪烁
applyAppearance(FALLBACK_SETTINGS.appearance);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
