import type { SessionModel, Subagent, TranscriptLine } from '@harness/extension-api';
import { countsOf, type DiffCounts, type DiffHunk, type FileChange, type SessionChanges, type TurnChange } from '@harness/protocol/diffs';
import { applyHunks, diffHunks, lineCounts } from './lines.ts';

export type Edit = { file: string; toolUseId: string | null; turn: string | null; subagent: boolean; original: string | null; content: string | null; created: boolean; hunks: DiffHunk[] };

export type DiskFile = { text: string } | { binary: number } | null;

type Step = { edit: Edit; before: string | null; after: string | null };

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

function editOf(line: TranscriptLine, turn: string | null, subagent: boolean): Edit | null {
  const result = line.toolUseResult;
  if (result === undefined || typeof result.filePath !== 'string' || !Array.isArray(result.structuredPatch)) return null;
  const write = result.type === 'create' || result.type === 'update';
  const created = result.type === 'create';
  const block = Array.isArray(line.content) ? line.content.find((item) => item.type === 'tool_result') : undefined;
  return {
    file: result.filePath,
    toolUseId: typeof block?.tool_use_id === 'string' ? block.tool_use_id : null,
    turn,
    subagent,
    original: created ? '' : typeof result.originalFile === 'string' ? result.originalFile : null,
    content: write && typeof result.content === 'string' ? result.content : null,
    created,
    hunks: result.structuredPatch.map((hunk) => {
      const item = record(hunk);
      return { oldStart: Number(item.oldStart), oldLines: Number(item.oldLines), newStart: Number(item.newStart), newLines: Number(item.newLines), lines: Array.isArray(item.lines) ? item.lines.map(String) : [] };
    }),
  };
}

function partsOf(model: SessionModel): Map<string, string> {
  const byUuid = new Map(model.lines.map((line) => [line.uuid, line]));
  const parts = new Map<string, string>();
  for (const turn of model.turns) {
    if (turn.sidePath) continue;
    let part = turn.lines[0];
    for (const uuid of turn.lines) {
      if (byUuid.get(uuid)?.kind === 'prompt') part = uuid;
      if (part !== undefined && byUuid.get(part)?.forkedFrom === undefined) parts.set(uuid, part);
    }
  }
  return parts;
}

export function editsOf(model: SessionModel): Edit[] {
  const calledAt = Map.groupBy(
    model.subagents.filter((subagent) => subagent.callLine !== null),
    (subagent) => subagent.callLine as string,
  );
  const edits: Edit[] = [];
  const add = (line: TranscriptLine, turn: string | null, subagent: boolean, seen: Set<Subagent>): void => {
    for (const child of calledAt.get(line.uuid) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      for (const childLine of child.lines) add({ ...childLine, sidePath: false }, turn, true, seen);
    }
    const edit = editOf(line, turn, subagent);
    if (edit !== null) edits.push(edit);
  };
  const seen = new Set<Subagent>();
  const parts = partsOf(model);
  for (const line of model.lines) if (line.forkedFrom === undefined) add(line, parts.get(line.uuid) ?? null, false, seen);
  return edits;
}

const textOf = (disk: DiskFile): string | null => (disk !== null && 'text' in disk ? disk.text : null);

function stepsOf(edits: readonly Edit[], read: (path: string) => DiskFile): Step[] {
  const known = new Map<string, string | null>();
  const steps = edits.map((edit) => {
    const guess = edit.original ?? known.get(edit.file) ?? null;
    const applied = guess === null ? null : applyHunks(guess, edit.hunks);
    const after = edit.content ?? applied;
    known.set(edit.file, after);
    return { edit, before: edit.original ?? (applied === null ? null : guess), after };
  });
  const next = new Map<string, string | null>();
  for (const step of steps.toReversed()) {
    const file = step.edit.file;
    if (step.before === null) {
      step.after ??= next.has(file) ? (next.get(file) ?? null) : textOf(read(file));
      step.before = step.after === null ? null : applyHunks(step.after, step.edit.hunks, true);
    }
    next.set(file, step.before);
  }
  return steps;
}

const size = (text: string): number => Buffer.byteLength(text, 'utf8');

function changeOf(path: string, steps: readonly Step[], before: string | null, now: DiskFile | string): FileChange | null {
  const first = steps[0];
  if (first === undefined) return null;
  const subagent = steps.some((step) => step.edit.subagent);
  const last = steps.at(-1)?.after ?? null;
  const base = { path, created: first.edit.created, subagent, subagentOnly: subagent && steps.every((step) => step.edit.subagent), outside: false, binary: null };
  if (now !== null && typeof now === 'object' && 'binary' in now) return { ...base, hunks: [], added: 0, removed: 0, deleted: false, partial: false, binary: { oldSize: before === null ? 0 : size(before), newSize: now.binary } };
  const after = now === null ? null : typeof now === 'string' ? now : now.text;
  if (after === null && first.edit.created) return null;
  if (before === null) {
    const hunks = steps.flatMap((step) => step.edit.hunks);
    return { ...base, hunks, ...lineCounts(hunks), deleted: after === null, partial: true };
  }
  const hunks = diffHunks(before, after ?? '');
  if (hunks.length === 0) return null;
  const outside = typeof now !== 'string' && last !== null && (after === null || diffHunks(last, after).length > 0);
  return { ...base, hunks, ...lineCounts(hunks), deleted: after === null, partial: false, outside };
}

function byFile(steps: readonly Step[]): Map<string, Step[]> {
  return Map.groupBy(steps, (step) => step.edit.file);
}

function promptText(line: TranscriptLine | undefined): string {
  const content = line?.content;
  const text = typeof content === 'string' ? content : (content ?? []).flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join('\n');
  return text.trim().split('\n')[0] ?? '';
}

function turnChanges(model: SessionModel, steps: readonly Step[]): TurnChange[] {
  const byUuid = new Map(model.lines.map((line) => [line.uuid, line]));
  const prompts = [...new Set(partsOf(model).values())];
  const groups = Map.groupBy(
    steps.filter((step) => step.edit.turn !== null),
    (step) => step.edit.turn as string,
  );
  return [...groups].flatMap(([id, turnSteps]) => {
    const files = [...byFile(turnSteps)].flatMap(([path, fileSteps]) => {
      const last = fileSteps.at(-1) as Step;
      const before = fileSteps[0]?.before ?? null;
      const change = before === null || last.after === null ? changeOf(path, fileSteps, null, '') : changeOf(path, fileSteps, before, last.after);
      return change === null ? [] : [change];
    });
    return files.length === 0 ? [] : [{ id, index: prompts.indexOf(id) + 1, prompt: promptText(byUuid.get(id)), tools: turnSteps.flatMap((step) => (step.edit.toolUseId === null ? [] : [step.edit.toolUseId])), files }];
  });
}

export function sessionChanges(model: SessionModel, read: (path: string) => DiskFile): SessionChanges {
  const steps = stepsOf(editsOf(model), read);
  const session = [...byFile(steps)].flatMap(([path, fileSteps]) => {
    const change = changeOf(path, fileSteps, fileSteps[0]?.before ?? null, read(path));
    return change === null ? [] : [change];
  });
  return { session, turns: turnChanges(model, steps) };
}

export function turnCounts(model: SessionModel, read: (path: string) => DiskFile): Map<string, DiffCounts> {
  return new Map(turnChanges(model, stepsOf(editsOf(model), read)).map((turn) => [turn.id, countsOf(turn.files)]));
}

function rewindSteps(model: SessionModel, steps: readonly Step[], prompt: string): Step[] {
  const prompts = [...new Set(partsOf(model).values())];
  const from = prompts.indexOf(prompt);
  if (from < 0) return [];
  const later = new Set(prompts.slice(from));
  return steps.filter((step) => step.edit.turn !== null && later.has(step.edit.turn));
}

export function rewindPreview(model: SessionModel, prompt: string, read: (path: string) => DiskFile): FileChange[] {
  return [...byFile(rewindSteps(model, stepsOf(editsOf(model), read), prompt))].flatMap(([path, fileSteps]) => {
    const change = changeOf(path, fileSteps, fileSteps[0]?.before ?? null, read(path));
    return change === null ? [] : [change];
  });
}

export type FileSides = { left: string | null; right: string | null; disk: boolean };

export function fileSides(model: SessionModel, diff: string, path: string, read: (path: string) => DiskFile): FileSides | null {
  const steps = stepsOf(editsOf(model), read);
  const picked = diff === 'session' ? steps : diff.startsWith('rewind:') ? rewindSteps(model, steps, diff.slice('rewind:'.length)) : steps.filter((step) => step.edit.turn === diff);
  const mine = picked.filter((step) => step.edit.file === path);
  const first = mine[0];
  if (first === undefined) return null;
  const disk = diff === 'session' || diff.startsWith('rewind:');
  return { left: first.before, right: disk ? null : (mine.at(-1)?.after ?? null), disk };
}
