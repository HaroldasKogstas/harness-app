import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { replaceFile } from './files.ts';

export type ChangeGroup = { name: string | null; lines: string[] };

export type ChangeSection = { version: string; date: string | null; groups: ChangeGroup[] };

export type WhatsNew = { version: string; sections: ChangeSection[] };

const versionParts = (version: string): number[] | null => {
  const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return found === null ? null : found.slice(1).map(Number);
};

export function compareVersions(a: string, b: string): number {
  const [pa, pb] = [versionParts(a) ?? [0, 0, 0], versionParts(b) ?? [0, 0, 0]];
  for (let index = 0; index < 3; index++) if (pa[index] !== pb[index]) return (pa[index] ?? 0) - (pb[index] ?? 0);
  return 0;
}

const plainLine = (text: string): string => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();

export function parseChangelog(text: string): ChangeSection[] {
  const sections: ChangeSection[] = [];
  let section: ChangeSection | null = null;
  let group: ChangeGroup | null = null;
  let bullet = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const head = /^##\s+v?(\d+\.\d+\.\d+)(?:\s+[-–]\s+(.+))?$/.exec(line);
    if (head !== null) {
      section = { version: head[1] ?? '', date: head[2]?.trim() ?? null, groups: [] };
      sections.push(section);
      group = null;
      bullet = false;
      continue;
    }
    if (/^##\s/.test(line)) {
      section = null;
      continue;
    }
    if (section === null) continue;
    const named = /^###\s+(.+)$/.exec(line);
    if (named !== null) {
      group = { name: named[1]?.trim() ?? null, lines: [] };
      section.groups.push(group);
      bullet = false;
      continue;
    }
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (item !== null) {
      if (group === null) {
        group = { name: null, lines: [] };
        section.groups.push(group);
      }
      group.lines.push(plainLine(item[1] ?? ''));
      bullet = true;
      continue;
    }
    if (bullet && group !== null && /^\s+\S/.test(line)) {
      group.lines[group.lines.length - 1] = `${group.lines.at(-1) ?? ''} ${plainLine(line)}`;
      continue;
    }
    bullet = false;
  }
  return sections.map((found) => ({ ...found, groups: found.groups.filter((named) => named.lines.length > 0) }));
}

export function changesBetween(text: string, from: string | undefined, to: string): ChangeSection[] {
  return parseChangelog(text)
    .filter((section) => section.groups.length > 0 && compareVersions(section.version, to) <= 0 && (from === undefined || versionParts(from) === null ? section.version === to : compareVersions(section.version, from) > 0))
    .sort((a, b) => compareVersions(b.version, a.version));
}

const WhatsNewRecord = z.object({ from: z.object({ commit: z.string(), number: z.string().optional() }), build: z.number().int().optional() });

export type WhatsNewRecord = z.infer<typeof WhatsNewRecord>;

const recordFile = (dataDir: string): string => path.join(dataDir, 'builds', 'whats-new.json');

export const changelogFile = (buildDir: string): string => path.join(buildDir, 'CHANGELOG.md');

export function readWhatsNewRecord(dataDir: string): WhatsNewRecord | null {
  try {
    return WhatsNewRecord.parse(JSON.parse(fs.readFileSync(recordFile(dataDir), 'utf8')));
  } catch {
    return null;
  }
}

export function writeWhatsNewRecord(dataDir: string, record: WhatsNewRecord): void {
  const file = recordFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(record));
  replaceFile(next, file);
}

export function clearWhatsNewRecord(dataDir: string): void {
  fs.rmSync(recordFile(dataDir), { force: true });
}
