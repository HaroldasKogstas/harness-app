import { z } from 'zod';

export type ProcessFact = { pid: number; parent: number; name: string; start: string | null };

const ProcessLine = z.object({ pid: z.number().int(), parent: z.number().int(), name: z.string(), start: z.string().regex(/^\d+$/).nullable() });

export function parseProcesses(output: string): ProcessFact[] {
  return output.split('\n').flatMap((line) => (line.trim() === '' ? [] : [ProcessLine.parse(JSON.parse(line))]));
}
