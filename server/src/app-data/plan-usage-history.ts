import fs from 'node:fs';
import path from 'node:path';

export type PlanUsageSample = { t: number; fiveHour: number; sevenDay: number };

export type PlanUsageHistory = { samples: PlanUsageSample[]; problem: string | null };

const obj = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

export function readPlanUsageHistory(appDataFolder: string | null): PlanUsageHistory {
  if (appDataFolder === null) return { samples: [], problem: null };
  let text: string;
  try {
    text = fs.readFileSync(path.join(appDataFolder, 'plan-usage-history.json'), 'utf8');
  } catch {
    return { samples: [], problem: null };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { samples: [], problem: 'The file is not JSON.' };
  }
  const list = obj(raw)?.samples;
  if (!Array.isArray(list)) return { samples: [], problem: 'The file has no samples list.' };
  const samples: PlanUsageSample[] = [];
  for (const item of list) {
    const t = obj(item)?.t;
    const u = obj(obj(item)?.u);
    if (typeof t !== 'number' || typeof u?.fh !== 'number' || typeof u.sd !== 'number') return { samples: [], problem: 'A sample has no number t, u.fh, or u.sd.' };
    samples.push({ t, fiveHour: u.fh, sevenDay: u.sd });
  }
  return { samples, problem: null };
}
