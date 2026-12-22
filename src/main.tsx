import { createRoot } from 'react-dom/client';
import { AiConnect } from '@tensorpass/aiconnect';
import { AiConnectProvider } from '@tensorpass/aiconnect-react';
import '@tensorpass/aiconnect-react/styles.css';
import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import './ui/style.css';
import { Engine } from './engine/engine.ts';
import { App } from './ui/App.tsx';

// `npm run dev` and ?played answers the chat with a scripted stand-in, so the tool loop can be tried without an account.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('played')) {
  (await import('./dev/playedWallet.ts')).playWallet();
}

const engine = new Engine();
const client = new AiConnect({
  siteKey: import.meta.env.VITE_TENSORPASS_SITE_KEY, signInCallback: new URL('callback.html', document.baseURI).href,
});
if (import.meta.env.DEV) Object.assign(window, { engine });

createRoot(document.getElementById('root')!).render(
  <AiConnectProvider client={client} locale="en"><App engine={engine} /></AiConnectProvider>,
);
