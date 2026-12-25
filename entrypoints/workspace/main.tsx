import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SidePanelApp } from '@/ui/sidepanel/SidePanelApp';
import './style.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <SidePanelApp layout="workspace" />
    </StrictMode>,
  );
}
