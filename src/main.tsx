import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initPostHog } from './posthog';
import { App } from './ui/App';
import { LocaleProvider } from './ui/i18n/LocaleProvider';
import './ui/styles.css';

initPostHog();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <App />
    </LocaleProvider>
  </StrictMode>,
);
