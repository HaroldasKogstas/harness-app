import { expect, test } from 'vitest';
import { frameLoads, frameSources, noFrames, permitted } from './frames.ts';

const harness = 'http://127.0.0.1:47900';
const desk = 'https://desk-pc.demo-net.ts.net';

test('the frame list is the exact origins of frame-src in the policy of the engine server', () => {
  const headers = { 'content-security-policy': [`default-src 'none'; frame-src 'self' ${desk} https://travel-laptop.demo-net.ts.net/ https://*.demo-net.ts.net https: * data: https://pocket-phone.demo-net.ts.net/path; frame-ancestors 'none'`] };
  expect([...frameSources(headers)]).toEqual([desk, 'https://travel-laptop.demo-net.ts.net']);
  expect([...frameSources({ 'Content-Security-Policy': `frame-src ${desk}` })]).toEqual([desk]);
  expect(frameSources({ 'Content-Security-Policy': ["default-src 'none'"] }).size).toBe(0);
  expect(frameSources(undefined).size).toBe(0);
});

test('a frame loads only from the Harness origin or from an origin of the frame list', () => {
  const frames = new Set([desk]);
  expect(frameLoads(`${desk}/enter?ticket=x`, harness, frames)).toBe(true);
  expect(frameLoads(`${harness}/`, harness, frames)).toBe(true);
  expect(frameLoads('https://desk-pc.demo-net.ts.net:8443/', harness, frames)).toBe(false);
  expect(frameLoads('http://desk-pc.demo-net.ts.net/', harness, frames)).toBe(false);
  expect(frameLoads('https://example.com/', harness, frames)).toBe(false);
  expect(frameLoads(`${desk}/`, harness, noFrames)).toBe(false);
  expect(frameLoads('file:///C:/work/demo/page.html', harness, frames)).toBe(false);
});

test('a frame of a trusted PC gets only the clipboard, and no clipboard in a test window', () => {
  const ask = { url: `${desk}/`, mainFrame: false, harness, frames: new Set([desk]), devClipboard: false };
  expect(permitted({ ...ask, permission: 'clipboard-read' })).toBe(true);
  expect(permitted({ ...ask, permission: 'clipboard-sanitized-write' })).toBe(true);
  expect(permitted({ ...ask, permission: 'notifications' })).toBe(false);
  expect(permitted({ ...ask, permission: 'media' })).toBe(false);
  expect(permitted({ ...ask, permission: 'clipboard-read', devClipboard: true })).toBe(false);
  expect(permitted({ ...ask, permission: 'clipboard-read', frames: noFrames })).toBe(false);
  expect(permitted({ ...ask, permission: 'clipboard-read', url: 'https://example.com/' })).toBe(false);
  expect(permitted({ ...ask, permission: 'notifications', url: `${harness}/` })).toBe(true);
  expect(permitted({ ...ask, permission: 'notifications', url: 'https://example.com/', mainFrame: true })).toBe(true);
});
