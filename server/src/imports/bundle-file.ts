import fs from 'node:fs';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { originOfEntrypoint, type ImportFacts, type SessionLink } from '@harness/protocol/sessions';

export const bundleFormat = 1;


export type ImportFiles = { transcript: Uint8Array; side: Array<{ name: string; data: Uint8Array }> };

const segment = /^[^<>:"|?*\\/\u0000-\u001f]+$/;

const deviceName = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

const sessionIdShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function badPath(name: string): boolean {
  const parts = name.split('/');
  return name.startsWith('/') || parts.some((part) => part === '' || part === '.' || part === '..' || !segment.test(part) || /[. ]$/.test(part) || deviceName.test(part));
}

function checkedId(sessionId: string): string {
  if (!sessionIdShape.test(sessionId)) throw new Error(`The file names "${sessionId}", which is not a Session ID.`);
  return sessionId;
}

type Line = Record<string, unknown>;

function linesOf(text: string): Line[] {
  return text.split('\n').flatMap((line) => {
    if (line.trim() === '') return [];
    try {
      const value: unknown = JSON.parse(line);
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? [value as Line] : [];
    } catch {
      return [];
    }
  });
}

function transcriptFacts(text: string, fallbackId: string): Omit<ImportFacts, 'kind' | 'device' | 'link' | 'size'> {
  const lines = linesOf(text);
  if (!lines.some((line) => line.type === 'user' || line.type === 'assistant')) throw new Error('The file holds no Prompt and no reply, so it is not a transcript of Claude Code.');
  const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
  const last = <T>(pick: (line: Line) => T | null): T | null => {
    for (let index = lines.length - 1; index >= 0; index--) {
      const value = pick(lines[index] ?? {});
      if (value !== null) return value;
    }
    return null;
  };
  const first = lines.find((line) => str(line.cwd) !== null);
  return {
    sessionId: last((line) => str(line.sessionId)) ?? fallbackId,
    name: last((line) => (line.type === 'custom-title' ? str(line.customTitle) : null)) ?? last((line) => (line.type === 'ai-title' ? str(line.aiTitle) : null)),
    origin: originOfEntrypoint(str(lines.find((line) => str(line.entrypoint) !== null)?.entrypoint)),
    engineVersion: last((line) => str(line.version)),
    cwd: first === undefined ? null : str(first.cwd),
  };
}

function readable<T>(problem: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new Error(`${problem} (${error instanceof Error ? error.message : String(error)})`);
  }
}

export function readImport(file: string): { facts: ImportFacts; files: ImportFiles } {
  const data = fs.readFileSync(file);
  if (path.extname(file).toLowerCase() === '.jsonl') {
    const facts = transcriptFacts(data.toString('utf8'), path.basename(file, path.extname(file)));
    checkedId(facts.sessionId);
    return { facts: { ...facts, kind: 'jsonl', device: null, link: null, size: data.length }, files: { transcript: data, side: [] } };
  }
  if (path.extname(file).toLowerCase() !== '.zip') throw new Error('Import takes a Session bundle (.zip) or a transcript (.jsonl).');
  const names: string[] = [];
  const entries = readable('The file is not a zip file, or a part of it is missing.', () =>
    unzipSync(data, {
      filter: (entry) => {
        if (entry.name.endsWith('/')) return false;
        names.push(entry.name);
        return entry.name === 'manifest.json' || entry.name.startsWith('transcript/') || entry.name.startsWith('session/');
      },
    }),
  );
  const bad = names.find(badPath);
  if (bad !== undefined) throw new Error(`The bundle holds a path that is not safe: ${bad}`);
  const manifestData = entries['manifest.json'];
  if (manifestData === undefined) throw new Error('The bundle has no manifest.json.');
  const manifest = readable('The manifest.json of the bundle cannot be read.', () => JSON.parse(strFromU8(manifestData)) as Record<string, unknown> | null);
  if (manifest === null || typeof manifest !== 'object') throw new Error('The manifest.json of the bundle cannot be read.');
  if (typeof manifest.format !== 'number' || manifest.format > bundleFormat) throw new Error(`A newer Harness made this bundle (format ${String(manifest.format)}). This Harness reads format ${bundleFormat}.`);
  const transcripts = Object.keys(entries).filter((name) => /^transcript\/[^/]+\.jsonl$/.test(name));
  const transcriptName = transcripts[0];
  if (transcriptName === undefined || transcripts.length > 1) throw new Error('A bundle holds exactly one transcript.');
  const transcript = entries[transcriptName] ?? new Uint8Array();
  const facts = transcriptFacts(strFromU8(transcript), path.posix.basename(transcriptName, '.jsonl'));
  const sessionId = checkedId(typeof manifest.sessionId === 'string' ? manifest.sessionId : facts.sessionId);
  const prefix = `session/${sessionId}/`;
  const side = Object.entries(entries)
    .filter(([name]) => name.startsWith(prefix))
    .map(([name, bytes]) => ({ name: name.slice(prefix.length), data: bytes }));
  const origin = manifest.origin === 'app' || manifest.origin === 'cli' || manifest.origin === 'rider' || manifest.origin === 'harness' ? manifest.origin : facts.origin;
  return {
    facts: {
      ...facts,
      kind: 'bundle',
      sessionId,
      name: typeof manifest.name === 'string' ? manifest.name : facts.name,
      origin,
      device: typeof manifest.device === 'string' ? manifest.device : null,
      link: linkOf(manifest.link),
      engineVersion: typeof manifest.engineVersion === 'string' ? manifest.engineVersion : facts.engineVersion,
      size: transcript.length,
    },
    files: { transcript, side },
  };
}

function linkOf(value: unknown): SessionLink | null {
  if (value === null || typeof value !== 'object') return null;
  const link = value as Record<string, unknown>;
  if (link.kind === 'fork' && typeof link.source === 'string') return { kind: 'fork', source: link.source, forkPoint: typeof link.forkPoint === 'string' ? link.forkPoint : null };
  if (link.kind === 'child' && typeof link.parent === 'string') return { kind: 'child', parent: link.parent };
  return null;
}

export function withSessionId(data: Uint8Array, sessionId: string): Buffer {
  const text = Buffer.from(data).toString('utf8');
  return Buffer.from(
    text
      .split('\n')
      .map((line) => {
        if (line.trim() === '') return line;
        try {
          const value = JSON.parse(line) as Line;
          if (typeof value.sessionId !== 'string') return line;
          value.sessionId = sessionId;
          return JSON.stringify(value);
        } catch {
          return line;
        }
      })
      .join('\n'),
  );
}
