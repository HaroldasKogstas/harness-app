import { expect, test } from 'vitest';
import { attachmentUrl } from './FileStrip.tsx';
import { pictureOf } from './thumbs.ts';

test('an attachment is the same picture after the first Prompt moves it from the folder of the Tab into the folder of the Session', () => {
  const inTab = attachmentUrl('C:\\data\\attachments\\tab-1\\0a1b2c3d-build.png');
  expect(pictureOf(attachmentUrl('C:\\data\\attachments\\5e55\\0a1b2c3d-build.png'))).toBe(pictureOf(inTab));
  expect(pictureOf(attachmentUrl('C:\\data\\attachments\\tab-1\\99999999-build.png'))).not.toBe(pictureOf(inTab));
  expect(pictureOf('/file-image?path=C%3A%5Cwork%5Cbuild.png')).toBe('/file-image?path=C%3A%5Cwork%5Cbuild.png');
});
