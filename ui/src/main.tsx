import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import extensions from 'virtual:harness-extensions';
import { colorsChanged } from '@harness/protocol/color-scheme';
import { batchFrames, drawSoon, runFrames } from '@harness/protocol/frames';
import { App } from './App.tsx';
import { Region } from './boundary.tsx';
import { bridge } from './bridge.ts';
import { HoverText } from './HoverText.tsx';
import { setWindowShown } from './shown.tsx';
import './index.css';

batchFrames((draw) => flushSync(draw));
bridge()?.onShown?.((shown) => {
  document.documentElement.toggleAttribute('data-out-of-sight', !shown);
  runFrames(shown);
  setWindowShown(shown);
});
document.addEventListener('contextrestored', () => drawSoon(colorsChanged), true);

const root = document.getElementById('root');
if (root !== null) {
  const listen = root.addEventListener.bind(root);
  root.addEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
    if (type !== 'animationiteration') listen(type, listener, options);
  };
  createRoot(root).render(
    <StrictMode>
      <Region name="window" className="m-4 flex-col items-start p-4">
        <App extensions={extensions} />
      </Region>
      <HoverText />
    </StrictMode>,
  );
}
