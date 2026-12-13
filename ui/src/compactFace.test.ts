import { expect, test } from 'vitest';
import { compactFace } from './compactFace.ts';

test('the chip shows the point of the running Engine and the picked value waits until the Engine starts again, and with no running Engine nothing waits', () => {
  expect(compactFace(undefined, 'auto')).toEqual({ value: 'auto', face: null, next: null, title: 'Auto-compact window: Auto, the default of all Sessions. The Engine reports where the Session compacts at the end of its next Turn.' });
  expect(compactFace({ own: null, point: 367_000, window: 1_000_000, engine: 'auto', held: false }, 'auto')).toMatchObject({ face: '367k', next: null, title: 'Auto-compact window: Auto, the default of all Sessions. The Session compacts at 367,000 tokens.' });
  expect(compactFace({ own: 1_000_000, point: 367_000, window: 1_000_000, engine: 'auto', held: false }, 'auto')).toEqual({
    value: 1_000_000,
    face: '367k',
    next: '1M from the next Turn. The Engine starts again when the Session is idle.',
    title: 'Auto-compact window: 1M · full window, the value of this Session. 1M from the next Turn. The Engine starts again when the Session is idle. Now the Session compacts at 367,000 tokens (Auto).',
  });
  expect(compactFace({ own: 400_000, point: null, window: null, engine: 'auto', held: true }, 'auto')).toMatchObject({ face: null, next: '400k from the next start of the Engine. Remote Control keeps this Engine running.' });
  expect(compactFace({ own: 400_000, point: null, window: null, engine: null, held: false }, 'auto')).toMatchObject({ face: '400k', next: null });
  expect(compactFace({ own: null, point: 967_000, window: 1_000_000, engine: 1_000_000, held: false }, 1_000_000)).toMatchObject({ face: '967k', next: null });
});
