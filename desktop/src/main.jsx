import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ServerSetupScreen from './components/ServerSetupScreen.jsx';
import { NEEDS_SERVER } from './api';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './theme.css';

// O app se chamava SafeCord: preferências, contas logadas, emojis recentes etc. ficavam em
// chaves "safecord_*". Copia pra "battlecord_*" uma vez — ninguém é deslogado nem perde nada.
try {
  for (let i = localStorage.length - 1; i >= 0; i -= 1) {
    const key = localStorage.key(i);
    if (!key?.startsWith('safecord_')) continue;
    const next = `battlecord_${key.slice('safecord_'.length)}`;
    if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key));
    localStorage.removeItem(key);
  }
} catch { /* sem localStorage (modo privado): segue normal */ }

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary label="BattleCord">
      {NEEDS_SERVER ? <ServerSetupScreen /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>
);
