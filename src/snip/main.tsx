import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { SnipPage } from './SnipPage';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <SnipPage />
    </React.StrictMode>,
  );
}
