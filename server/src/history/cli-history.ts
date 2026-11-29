import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DraftPart } from '@harness/protocol/draft';

export type CliPrompt = { parts: DraftPart[]; project: string | null; sessionId: string | null; time: number };

type Raw = Record<string, unknown>;

const record = (value: unknown): Raw => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {});
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

async function pasteText(claudeFolder: string, paste: Raw): Promise<string | null> {
  const inline = text(paste.content);
  if (inline !== null) return inline;
  const hash = text(paste.contentHash);
  if (hash === null || !/^[\w-]+$/.test(hash)) return null;
  try {
    return await fsp.readFile(path.join(claudeFolder, 'paste-cache', `${hash}.txt`), 'utf8');
  } catch {
    return null;
  }
}

async function partsOf(claudeFolder: string, display: string, pasted: Raw): Promise<DraftPart[]> {
  const parts: DraftPart[] = [];
  let rest = display;
  const push = (value: string): void => {
    if (value === '') return;
    const last = parts.at(-1);
    if (last?.kind === 'text') parts[parts.length - 1] = { kind: 'text', text: last.text + value };
    else parts.push({ kind: 'text', text: value });
  };
  for (const found of display.matchAll(/\[Pasted text #(\d+)[^\]]*\]/g)) {
    const id = Number(found[1]);
    const paste = record(pasted[String(id)]);
    const content = text(paste.type) === 'text' ? await pasteText(claudeFolder, paste) : null;
    const at = rest.indexOf(found[0]);
    push(rest.slice(0, at));
    if (content === null) push(found[0]);
    else parts.push({ kind: 'paste', id, text: content });
    rest = rest.slice(at + found[0].length);
  }
  push(rest);
  return parts;
}

export async function readCliHistory(claudeFolder: string): Promise<CliPrompt[]> {
  let body: string;
  try {
    body = await fsp.readFile(path.join(claudeFolder, 'history.jsonl'), 'utf8');
  } catch {
    return [];
  }
  const prompts: CliPrompt[] = [];
  for (const line of body.split('\n')) {
    if (line.trim() === '') continue;
    let raw: Raw;
    try {
      raw = record(JSON.parse(line));
    } catch {
      continue;
    }
    const display = text(raw.display);
    const time = typeof raw.timestamp === 'number' ? raw.timestamp : null;
    if (display === null || display.trim() === '' || time === null) continue;
    prompts.push({ parts: await partsOf(claudeFolder, display, record(raw.pastedContents)), project: text(raw.project), sessionId: text(raw.sessionId), time });
  }
  return prompts;
}
