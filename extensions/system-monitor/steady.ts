import type { SystemGpu, SystemSample } from '@harness/extension-api';

const holdMs = 10_000;
const mainEngines = ['3D', 'Copy', 'Video Decode', 'Video Encode'];
const leastUse = 0.5;

type Kept = { fields: Map<string, { value: unknown; t: number }>; engines: Set<string> };

export function createSteady(): (sample: SystemSample) => SystemSample {
  const gpus = new Map<string, Kept>();
  let busiest: { top: NonNullable<SystemSample['cpu']>['top']; t: number } | null = null;
  const steadyGpu = (gpu: SystemGpu, t: number): SystemGpu => {
    const kept = gpus.get(gpu.id) ?? { fields: new Map(), engines: new Set() };
    gpus.set(gpu.id, kept);
    for (const [name, value] of Object.entries(gpu)) if (value !== undefined) kept.fields.set(name, { value, t });
    for (const engine of gpu.engines ?? []) if (mainEngines.includes(engine.name) || engine.use >= leastUse) kept.engines.add(engine.name);
    const held = Object.fromEntries([...kept.fields].filter(([, field]) => t - field.t <= holdMs).map(([name, field]) => [name, field.value]));
    return { ...held, ...gpu, engines: [...kept.engines].map((name) => ({ name, use: gpu.engines?.find((engine) => engine.name === name)?.use ?? 0 })) } as SystemGpu;
  };
  return (sample) => {
    if (sample.cpu?.top !== undefined) busiest = { top: sample.cpu.top, t: sample.t };
    const held = busiest !== null && sample.t - busiest.t <= holdMs ? busiest.top : undefined;
    return {
      ...sample,
      ...(sample.cpu === undefined || held === undefined ? {} : { cpu: { ...sample.cpu, top: held } }),
      ...(sample.gpus === undefined ? {} : { gpus: sample.gpus.map((gpu) => steadyGpu(gpu, sample.t)) }),
    };
  };
}
