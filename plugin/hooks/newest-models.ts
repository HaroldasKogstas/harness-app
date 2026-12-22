type Start = { model?: string; resume?: unknown };

type Claude = { env: { get(name: string): Promise<string | undefined> }; fs: { read(file: string): Promise<string> } };

type Hook = ($: Claude, start: Start, next: (start: Start) => Promise<unknown>) => Promise<unknown>;

export function register(on: (event: 'agent.spawn', hook: Hook) => void): void {
  on('agent.spawn', async ($, start, next) => {
    const file = await $.env.get('HARNESS_NEWEST_MODELS');
    if (start.model === undefined || start.resume !== undefined || file === undefined) return next(start);
    const newest = JSON.parse(await $.fs.read(file)) as Record<string, string>;
    return next({ ...start, model: newest[start.model] ?? start.model });
  });
}
