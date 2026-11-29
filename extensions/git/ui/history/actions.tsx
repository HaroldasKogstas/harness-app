import { useEffect, useState } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { selectedLines } from './parts.tsx';
import { baseOf, openFileView } from './views.ts';

export function openFileHistory(region: RegionProps, path: string, from?: string | null): void {
  if (region.page.repo !== null) openFileView({ repo: region.page.repo, kind: 'history', path, from: from ?? null, lines: null, folder: false });
}

export function openFolderHistory(region: RegionProps, path: string, from?: string | null): void {
  if (region.page.repo !== null) openFileView({ repo: region.page.repo, kind: 'history', path, from: from ?? null, lines: null, folder: true });
}

export function openLineHistory(region: RegionProps, path: string, lines: readonly [number, number], from?: string | null): void {
  if (region.page.repo !== null) openFileView({ repo: region.page.repo, kind: 'history', path, from: from ?? null, lines, folder: false });
}

export function lineHistoryMenu(region: RegionProps, path: string, rev: string | null, line: number | null | undefined, at: { x: number; y: number }): MenuEntry[][] {
  if (line == null) return [];
  const host = document.elementFromPoint(at.x, at.y)?.closest('[data-diff-host]') ?? null;
  const lines = selectedLines(host, line);
  return [[{ id: 'history-lines', label: lines[0] === lines[1] ? 'History of this line' : `History of the selected lines (${lines[0]}–${lines[1]})`, run: () => openLineHistory(region, path, lines, rev) }]];
}

const mostItems = 200;

function looseMatch(needle: string, text: string): boolean {
  let from = 0;
  for (const char of needle) {
    from = text.indexOf(char, from) + 1;
    if (from === 0) return false;
  }
  return true;
}

export type HistoryItem = { id: string; kind: string; label: string; detail: string; run(): null };

export function useFileHistoryItems(region: RegionProps, query: string): HistoryItem[] {
  const { api, page } = region;
  const repo = page.repo;
  const needle = query
    .trim()
    .toLowerCase()
    .replace(/^(file\s*)?history:?\s*/, '')
    .replace(/\s+/g, '');
  const wanted = repo !== null && needle.length >= 2;
  const [files, setFiles] = useState<{ repo: string; paths: string[] } | null>(null);
  useEffect(() => {
    if (!wanted || files?.repo === repo) return;
    let live = true;
    api.call('historyFiles', { repo, rev: 'HEAD' }).then(
      ({ paths }) => live && setFiles({ repo, paths }),
      () => live && setFiles({ repo, paths: [] }),
    );
    return () => {
      live = false;
    };
  }, [wanted, repo]);
  if (!wanted || files?.repo !== repo) return [];
  const found: HistoryItem[] = [];
  for (const file of files.paths) {
    const name = baseOf(file).toLowerCase();
    if (!file.toLowerCase().includes(needle) && !looseMatch(needle, name)) continue;
    found.push({ id: `history:${file}`, kind: 'History', label: `File history: ${baseOf(file)}`, detail: file, run: () => (openFileHistory(region, file, null), null) });
    if (found.length >= mostItems) break;
  }
  return found;
}
