import type { SubagentLane, ToolDetail } from '@harness/extension-api';

export type DiffLine = { kind: 'add' | 'remove' | 'same'; text: string; old: number | null; new: number | null };

type Hunk = { oldStart: number; newStart: number; lines: string[] };

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/));

function hunksOf(meta: Record<string, unknown> | null): Hunk[] {
  const patch = meta?.structuredPatch;
  if (!Array.isArray(patch)) return [];
  return patch.map(record).map((hunk) => ({ oldStart: Number(hunk.oldStart) || 1, newStart: Number(hunk.newStart) || 1, lines: Array.isArray(hunk.lines) ? hunk.lines.map(str) : [] }));
}

function linesOfHunk(hunk: Hunk): DiffLine[] {
  let old = hunk.oldStart;
  let next = hunk.newStart;
  return hunk.lines.map((line): DiffLine => {
    const text = line.slice(1);
    if (line.startsWith('+')) return { kind: 'add', text, old: null, new: next++ };
    if (line.startsWith('-')) return { kind: 'remove', text, old: old++, new: null };
    return { kind: 'same', text, old: old++, new: next++ };
  });
}

export const newFileLines = 6;

export function diffOf(name: string, detail: ToolDetail): { file: string; lines: DiffLine[]; created: boolean } | null {
  const file = str(detail.input.file_path);
  const hunks = hunksOf(detail.meta);
  if (hunks.length > 0) return { file, lines: hunks.flatMap(linesOfHunk), created: false };
  if (name === 'Write') {
    const lines = linesOf(str(detail.input.content));
    return { file, lines: lines.map((text, index) => ({ kind: 'add', text, old: null, new: index + 1 })), created: true };
  }
  if (name === 'Edit') {
    const before = linesOf(str(detail.input.old_string));
    const after = linesOf(str(detail.input.new_string));
    return {
      file,
      lines: [...before.map((text, index): DiffLine => ({ kind: 'remove', text, old: index + 1, new: null })), ...after.map((text, index): DiffLine => ({ kind: 'add', text, old: null, new: index + 1 }))],
      created: false,
    };
  }
  return null;
}

export type Source = { title: string; url: string };

export function sourcesOf(name: string, detail: ToolDetail): Source[] {
  if (name === 'WebFetch') {
    const url = str(detail.input.url);
    return url === '' ? [] : [{ title: 'Open the page', url }];
  }
  const text = (detail.result ?? []).flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n');
  const sources: Source[] = [];
  for (const match of text.matchAll(/Links:\s*(\[[^\n]*\])/g)) {
    try {
      for (const item of JSON.parse(match[1] ?? '[]') as unknown[]) {
        const link = record(item);
        if (typeof link.url === 'string') sources.push({ title: str(link.title) || link.url, url: link.url });
      }
    } catch {
      continue;
    }
  }
  return sources;
}

export function cardOf(name: string, detail: ToolDetail): { title: string; lines: string[]; link: string | null } {
  const text = (detail.result ?? []).flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n');
  const link = /https?:\/\/\S+/.exec(text)?.[0]?.replace(/[)\].,]+$/, '') ?? (str(detail.input.url) || null);
  if (name === 'ReportFindings') {
    const findings = Array.isArray(detail.input.findings) ? detail.input.findings.map(record) : [];
    return { title: `${findings.length} finding${findings.length === 1 ? '' : 's'}`, lines: findings.map((finding) => str(finding.short_summary) || str(finding.summary)).filter((line) => line !== ''), link: null };
  }
  const first = text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
  const about = str(detail.input.description) || str(detail.input.title) || str(detail.input.name);
  return { title: name, lines: [about, first].filter((line) => line !== ''), link: name === 'Artifact' ? link : null };
}

export const sizeText = (size: number | null): string =>
  size === null ? '' : size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

const fullBar = 50;

export const barWidth = (uses: number): number => Math.min(100, Math.round((uses / fullBar) * 100));

function tokensText(tokens: number): string {
  if (tokens < 1000) return `${tokens} tokens`;
  const [value, unit] = tokens < 1_000_000 ? [tokens / 1000, 'k'] : [tokens / 1_000_000, 'M'];
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit} tokens`;
}

function timeText(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export const laneText = (lane: SubagentLane): { uses: string; tokens: string; context: string | undefined; time: string | null } => ({
  uses: `${lane.uses} tool${lane.uses === 1 ? '' : 's'}`,
  tokens: lane.tokens === null ? '— tokens' : tokensText(lane.tokens),
  context: lane.context === null ? undefined : `Context at the end: ${tokensText(lane.context)}`,
  time: lane.ms === null ? null : timeText(lane.ms),
});
