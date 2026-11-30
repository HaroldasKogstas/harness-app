import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import extensions from 'virtual:harness-extensions';
import { App } from './App.tsx';
import { Region } from './boundary.tsx';
import { HoverText } from './HoverText.tsx';
import './index.css';

const root = document.getElementById('root');
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Region name="window" className="m-4 flex-col items-start p-4">
        <App extensions={extensions} />
      </Region>
      <HoverText />
    </StrictMode>,
  );
}
