import { expect, test } from 'vitest';
import { lfsMatch, patternOf } from './match.ts';

test('a pattern with no slash matches the file name in any folder, and a pattern with a slash matches from the root', () => {
  expect(lfsMatch('*.psd', 'Assets/Art/Hero.psd')).toBe(true);
  expect(lfsMatch('*.psd', 'Assets/Art/Hero.PSD')).toBe(true);
  expect(lfsMatch('*.psd', 'Assets/Art/Hero.psd.meta')).toBe(false);
  expect(lfsMatch('Assets/*.fbx', 'Assets/Hero.fbx')).toBe(true);
  expect(lfsMatch('Assets/*.fbx', 'Assets/Models/Hero.fbx')).toBe(false);
  expect(lfsMatch('/Assets/**/*.fbx', 'Assets/Models/Deep/Hero.fbx')).toBe(true);
  expect(lfsMatch('Assets/**', 'Assets/Models/Hero.fbx')).toBe(true);
  expect(lfsMatch('My[[:space:]]File.wav', 'Audio/My File.wav')).toBe(true);
  expect(lfsMatch('tex?.png', 'tex1.png')).toBe(true);
  expect(lfsMatch('*.[jJ]pg', 'a/b.Jpg')).toBe(true);
  expect(lfsMatch('a+b.(1).bin', 'a+b.(1).bin')).toBe(true);
  expect(patternOf(['*.wav', '*.psd'], 'x/y.psd')).toBe('*.psd');
  expect(patternOf(['*.wav'], 'x/y.psd')).toBeNull();
});
