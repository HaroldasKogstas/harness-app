import { expect, test, vi } from 'vitest';
import { recordGl, runGl, type GlCall } from './gl-calls.ts';

test('the calls of a picture wait for no answer of the graphics card: they go out as one batch, and the worker runs them in the same order with the real objects', async () => {
  vi.stubGlobal('WebGLRenderingContext', { VERTEX_SHADER: 1, COMPILE_STATUS: 2, TEXTURE_2D: 3 });
  const batches: GlCall[][] = [];
  const { gl, size } = recordGl((calls) => batches.push(structuredClone(calls)));
  const shader = gl.createShader(gl.VERTEX_SHADER) as WebGLShader;
  expect(gl.getShaderParameter(shader, gl.COMPILE_STATUS)).toBe(true);
  size(20, 10);
  const program = gl.createProgram();
  const place = gl.getUniformLocation(program, 'time');
  gl.uniform1f(place, 0.5);
  gl.bindTexture(gl.TEXTURE_2D, null);
  expect(batches).toEqual([]);
  await Promise.resolve();
  gl.uniform1f(place, 0.7);
  await Promise.resolve();
  expect(batches.map((batch) => batch.length)).toEqual([6, 1]);

  const ran: unknown[][] = [];
  const canvas = { width: 1, height: 1 };
  const call = (name: string, result?: unknown) => (...args: unknown[]): unknown => {
    ran.push([name, ...args]);
    return result;
  };
  const real = { canvas, createShader: call('createShader', 'shader'), createProgram: call('createProgram', 'program'), getUniformLocation: call('getUniformLocation', 'place'), uniform1f: call('uniform1f'), bindTexture: call('bindTexture') } as unknown as WebGLRenderingContext;
  const results = new Map<number, unknown>();
  for (const batch of batches) runGl(real, batch, results);
  expect(ran).toEqual([['createShader', 1], ['createProgram'], ['getUniformLocation', 'program', 'time'], ['uniform1f', 'place', 0.5], ['bindTexture', 3, null], ['uniform1f', 'place', 0.7]]);
  expect(canvas).toEqual({ width: 20, height: 10 });
  expect(results.size).toBe(3);
  vi.unstubAllGlobals();
});
