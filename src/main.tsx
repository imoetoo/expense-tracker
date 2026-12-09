import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque/wdth.css';
import '@fontsource-variable/figtree/wght.css';
import './styles.css';
import { App } from './App';
import { postToSheet } from './lib/sheetsApi';
import { Store } from './lib/store';
import { StoreContext } from './lib/useStore';

const store = new Store(window.localStorage, postToSheet);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreContext.Provider value={store}>
      <App />
    </StoreContext.Provider>
  </StrictMode>,
);
