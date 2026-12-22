export type GlCall = { name: string; args: unknown[]; made: number };
export type GlAsk = { id: number; canvas: OffscreenCanvas } | { id: number; calls: GlCall[] } | { id: number; end: true } | { id: number; probe: true };
export type GlAnswer = { id: number; event?: string; ms?: number };
export type GlSurface = { gl: WebGLRenderingContext; size(width: number, height: number): void; behind(again: () => void): boolean; end(): void };

type Methods = Record<string, (...args: unknown[]) => unknown>;

export const glOptions: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' };

export function directGl(canvas: HTMLCanvasElement): GlSurface | null {
  const gl = canvas.getContext('webgl', glOptions);
  if (gl === null) return null;
  return {
    gl,
    size(width, height) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    },
    behind: () => false,
    end: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

export function recordGl(send: (calls: GlCall[]) => void): Pick<GlSurface, 'gl' | 'size'> {
  let calls: GlCall[] = [];
  let last = 0;
  const add = (name: string, args: unknown[]): { made: number } => {
    if (calls.length === 0) {
      queueMicrotask(() => {
        const batch = calls;
        calls = [];
        send(batch);
      });
    }
    calls.push({ name, args, made: ++last });
    return { made: last };
  };
  const constants = WebGLRenderingContext as unknown as Record<string, unknown>;
  const gl = new Proxy({}, { get: (_target, name: string) => (typeof constants[name] === 'number' ? constants[name] : (...args: unknown[]) => (name.endsWith('Parameter') ? true : add(name, args))) });
  return { gl: gl as WebGLRenderingContext, size: (width, height) => void add('size', [width, height]) };
}

export function runGl(gl: WebGLRenderingContext, calls: readonly GlCall[], results: Map<number, unknown>): void {
  const methods = gl as unknown as Methods;
  const valueOf = (arg: unknown): unknown => (typeof arg === 'object' && arg !== null && 'made' in arg ? results.get(arg.made as number) : arg);
  for (const { name, args, made } of calls) {
    if (name === 'size') {
      [gl.canvas.width, gl.canvas.height] = args as [number, number];
      continue;
    }
    const result = methods[name]?.(...args.map(valueOf));
    if (result !== undefined) results.set(made, result);
  }
}
