import { glOptions, runGl, type GlAnswer, type GlAsk } from '@harness/protocol/gl-calls';

const port = self as unknown as { onmessage: ((event: MessageEvent<GlAsk>) => void) | null; postMessage(message: GlAnswer): void };
const pictures = new Map<number, { gl: WebGLRenderingContext; results: Map<number, unknown> }>();

function start(id: number, canvas: OffscreenCanvas): void {
  const gl = canvas.getContext('webgl', glOptions);
  if (gl === null) return;
  const results = new Map<number, unknown>();
  pictures.set(id, { gl, results });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    port.postMessage({ id, event: event.type });
  });
  canvas.addEventListener('webglcontextrestored', (event) => {
    results.clear();
    port.postMessage({ id, event: event.type });
  });
}

function probe(): number {
  const from = performance.now();
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return performance.now() - from;
}

port.onmessage = ({ data }) => {
  if ('canvas' in data) return start(data.id, data.canvas);
  if ('probe' in data) return port.postMessage({ id: data.id, ms: probe() });
  const picture = pictures.get(data.id);
  if (picture === undefined) return;
  if ('end' in data) {
    pictures.delete(data.id);
    picture.gl.getExtension('WEBGL_lose_context')?.loseContext();
    return;
  }
  try {
    if (!picture.gl.isContextLost()) runGl(picture.gl, data.calls, picture.results);
  } catch (error) {
    if (!picture.gl.isContextLost()) console.error(error);
  }
  port.postMessage({ id: data.id });
};
