import type { Bridge } from '@harness/protocol';
import { startWater, waterLooks } from '@harness/protocol/glyph-water';

const canvas = document.querySelector('canvas');
const water = new URLSearchParams(location.search).get('water');
const look = waterLooks.find((item) => item === water);
if (canvas !== null && look !== undefined) {
  const harness = (window as Window & { harness?: Bridge }).harness;
  startWater(canvas, { look, onShown: harness?.onShown });
  requestAnimationFrame(() => {
    canvas.dataset.on = '';
  });
}
