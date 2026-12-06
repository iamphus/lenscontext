import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import shadowStyles from './styles.css?inline';

const HOST_TAG = 'lenscontext-root';

function mountLensContext() {
  // Prevent duplicate injection if chrome.scripting.executeScript runs on an already-mounted frame
  if (document.getElementById(HOST_TAG)) {
    return;
  }

  // Skip tiny hidden tracking/analytics iframes to keep memory footprint near zero
  if (window !== window.top && (window.innerWidth < 120 || window.innerHeight < 80)) {
    return;
  }

  const host = document.createElement('div');
  host.id = HOST_TAG;
  host.style.cssText =
    'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;';

  const shadowRoot = host.attachShadow({ mode: 'open' });

  // Inject compiled Tailwind + design tokens strictly inside Shadow DOM
  const styleEl = document.createElement('style');
  styleEl.textContent = shadowStyles;
  shadowRoot.appendChild(styleEl);

  const mountPoint = document.createElement('div');
  shadowRoot.appendChild(mountPoint);

  (document.documentElement || document.body).appendChild(host);

  createRoot(mountPoint).render(
    <React.StrictMode>
      <App hostElement={host} />
    </React.StrictMode>,
  );
}

mountLensContext();
