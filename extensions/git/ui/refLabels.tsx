import type { MouseEvent } from 'react';
import type { z } from '@harness/extension-api';
import type { RefLabel, Refs } from '../shared.ts';
import { graphBorder, graphFill, lane } from './Graph.tsx';
import { SidebarIcon, type HostMark, type SidebarIconName } from './sidebar/icons.tsx';

type Label = z.infer<typeof RefLabel>;
type RefsData = z.infer<typeof Refs>;
type Worktree = RefsData['worktrees'][number];

export type Mark = HostMark | 'worktree' | 'tag' | 'stash' | 'head';
export type ChipLabel = Label | { kind: 'place'; name: string; current: false };
export type Chip = { label: ChipLabel; text: string; marks: Mark[]; current: boolean; title: string };

export const markWidth = 18;
const namePad = 12;
const checkWidth = 15;
const borders = 2;
export const chipGap = 4;
const fontSize = 12;

export function hostOf(url: string): HostMark {
  const host = (/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/\s]+@)?([^/:\s]+)/i.exec(url.trim())?.[1] ?? '').toLowerCase();
  if (host.includes('github')) return 'github';
  if (host.includes('gitlab')) return 'gitlab';
  if (host.includes('bitbucket')) return 'bitbucket';
  if (host.includes('dev.azure.com') || host.endsWith('visualstudio.com')) return 'azure';
  return 'remote';
}

export function remoteHost(name: string, refs: RefsData | null | undefined): HostMark {
  const remote = refs?.remotes.filter((item) => name.startsWith(`${item.name}/`)).sort((a, b) => b.name.length - a.name.length)[0];
  return remote === undefined ? 'remote' : hostOf(remote.url);
}

export function refChips(labels: readonly Label[], refs: RefsData | null | undefined, compact: boolean): Chip[] {
  const remotes = new Map(labels.filter((label) => label.kind === 'remote').map((label) => [label.name, label]));
  const joined = new Set<string>();
  const upstreams = new Map<string, Label>();
  if (compact) {
    for (const label of labels) {
      if (label.kind !== 'branch') continue;
      const branch = refs?.branches.find((item) => item.name === label.name);
      const upstream = branch === undefined ? [...remotes.keys()].find((name) => name.slice(name.indexOf('/') + 1) === label.name) : branch.upstream;
      const found = upstream == null ? undefined : remotes.get(upstream);
      if (found === undefined || joined.has(found.name)) continue;
      joined.add(found.name);
      upstreams.set(label.name, found);
    }
  }
  const chips: Chip[] = [];
  for (const label of labels) {
    if (label.kind === 'remote' && joined.has(label.name)) continue;
    if (label.kind === 'branch') {
      const upstream = upstreams.get(label.name);
      if (upstream !== undefined) chips.push({ label: upstream, text: '', marks: [remoteHost(upstream.name, refs)], current: false, title: upstream.name });
      const worktree = label.current ? null : (refs?.branches.find((item) => item.name === label.name)?.worktree ?? null);
      chips.push({ label, text: label.name, marks: worktree === null ? [] : ['worktree'], current: label.current, title: worktree === null ? label.name : `${label.name}\nChecked out in ${worktree}` });
      continue;
    }
    const marks: Mark[] = label.kind === 'remote' ? [remoteHost(label.name, refs)] : [label.kind];
    chips.push({ label, text: label.name, marks, current: label.current, title: label.name });
  }
  return chips;
}

const folderName = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder;
const pathKey = (folder: string): string => folder.replace(/[\\/]+$/, '').replaceAll('/', '\\').toLowerCase();

export function placeName(folder: string, worktrees: readonly Worktree[]): string {
  const name = folderName(folder);
  const main = worktrees.find((item) => item.main);
  if (main === undefined || pathKey(main.path) === pathKey(folder)) return name;
  const repo = folderName(main.path);
  const rest = name.slice(repo.length);
  const tail = rest.replace(/^[-_. ]+/, '');
  return name.toLowerCase().startsWith(repo.toLowerCase()) && tail !== '' && tail !== rest ? tail : name;
}

export function withPlaces(chips: readonly Chip[], sha: string, refs: RefsData | null | undefined, here: string | null): Chip[] {
  const worktrees = refs?.worktrees ?? [];
  const result = [...chips];
  if (here === null) return result;
  for (const place of worktrees) {
    if (place.sha !== sha || place.missing || pathKey(place.path) === pathKey(here)) continue;
    const chip: Chip = { label: { kind: 'place', name: place.path, current: false }, text: placeName(place.path, worktrees), marks: [], current: false, title: [place.path, place.branch ?? 'Detached HEAD', sha.slice(0, 7)].join('\n') };
    const branchAt = place.branch === null ? -1 : result.findIndex((item) => item.label.kind === 'branch' && item.label.name === place.branch);
    let at = branchAt === -1 ? result.filter((item) => item.label.kind === 'head').length : branchAt + 1;
    while (result[at]?.label.kind === 'place') at++;
    result.splice(at, 0, chip);
  }
  return result;
}

export function stashChip(sha: string, refs: RefsData | null | undefined): Chip | null {
  const stash = refs?.stashes.find((item) => item.sha === sha);
  if (stash === undefined) return null;
  const name = `stash@{${stash.index}}`;
  return { label: { kind: 'stash', name, current: false }, text: name, marks: ['stash'], current: false, title: `${name}: ${stash.message}` };
}

const placeExtra = 2 + 12 + 12 + 4;

export function chipWidth(chip: Chip, measure: (text: string, bold: boolean) => number): number {
  if (chip.label.kind === 'place') return placeExtra + measure(chip.text, false);
  const name = chip.text === '' ? 0 : namePad + (chip.current && chip.label.kind !== 'head' ? checkWidth : 0) + measure(chip.text, chip.current);
  return borders + chip.marks.length * markWidth + name;
}

export function fitChips(widths: readonly number[], room: number, more: (hidden: number) => number, least = 1): number {
  let used = 0;
  for (let index = 0; index < widths.length; index++) {
    const next = used + (index > 0 ? chipGap : 0) + (widths[index] ?? 0);
    const rest = widths.length - index - 1;
    if (next + (rest > 0 ? chipGap + more(rest) : 0) > room) return Math.max(least, index);
    used = next;
  }
  return widths.length;
}

let context: CanvasRenderingContext2D | null = null;
let family = '';
const measured = new Map<string, number>();

export function textWidth(text: string, bold: boolean): number {
  const key = `${bold ? 'b' : 'n'}${text}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  context ??= document.createElement('canvas').getContext('2d');
  if (context === null) return text.length * 7;
  if (family === '') family = getComputedStyle(document.body).fontFamily;
  context.font = `${bold ? 700 : 400} ${fontSize}px ${family}`;
  const width = Math.ceil(context.measureText(text).width) + 1;
  measured.set(key, width);
  return width;
}

export const moreWidth = (hidden: number): number => borders + 8 + textWidth(`+${hidden}`, false);

const markIcon = (mark: Mark): SidebarIconName => (mark === 'worktree' ? 'folder' : mark);

export function RefChip({ chip, color, shrink = false, found = null, onMenu, onOpen }: { chip: Chip; color: number | null; shrink?: boolean; found?: string | null; onMenu?(event: MouseEvent): void; onOpen?(): void }) {
  if (chip.label.kind === 'place')
    return (
      <span
        data-testid="worktree-label"
        title={chip.title}
        onContextMenu={onMenu}
        onClick={
          onOpen === undefined
            ? undefined
            : (event) => {
                event.stopPropagation();
                onOpen();
              }
        }
        className={`inline-flex h-[18px] max-w-full items-center gap-1 overflow-hidden rounded-full border border-dashed border-muted px-1.5 text-sm leading-none font-normal whitespace-nowrap text-muted hover:text-text ${shrink ? 'min-w-[44px] shrink' : 'flex-none'}`}
      >
        <SidebarIcon name="worktree" className="size-3" />
        <span className="min-w-0 truncate leading-4">{foundParts(chip.text, found).map((part, index) => (index % 2 === 1 ? <mark key={index} className="bg-transparent font-bold text-acc2">{part}</mark> : part))}</span>
      </span>
    );
  const border = color === null ? 'border-faint' : lane(graphBorder, color);
  const fill = color === null ? 'bg-line2' : lane(graphFill, color);
  return (
    <span
      data-testid="ref-label"
      data-current={chip.current || undefined}
      title={chip.title}
      onContextMenu={onMenu}
      onDoubleClick={
        onOpen === undefined
          ? undefined
          : (event) => {
              event.stopPropagation();
              onOpen();
            }
      }
      className={`inline-flex h-[18px] max-w-full items-stretch overflow-hidden rounded-[3px] border text-sm leading-none font-normal ${border} ${shrink ? 'min-w-[44px] shrink' : 'flex-none'}`}
    >
      {chip.marks.map((mark) => (
        <span key={mark} aria-label={markNames[mark]} className={`flex w-[18px] flex-none items-center justify-center ${chip.text === '' && hasFound(chip, found) ? 'text-acc2' : 'text-muted'} ${chip.text === '' ? '' : `border-r ${border}`}`}>
          <SidebarIcon name={markIcon(mark)} className="size-3" />
        </span>
      ))}
      {chip.text !== '' && (
        <span className={`flex min-w-0 flex-auto items-center gap-1 px-1.5 whitespace-nowrap text-text ${fill} ${chip.current ? 'font-bold' : ''}`}>
          {chip.current && chip.label.kind !== 'head' && <SidebarIcon name="check" className="size-[11px] [stroke-width:2.2]" />}
          <span className="min-w-0 truncate leading-4">{foundParts(chip.text, found).map((part, index) => (index % 2 === 1 ? <mark key={index} data-testid="ref-found" className="bg-transparent font-bold text-acc2">{part}</mark> : part))}</span>
        </span>
      )}
    </span>
  );
}

export const hasFound = (chip: Chip, found: string | null): boolean => found !== null && found !== '' && chip.label.name.toLowerCase().includes(found);

export function foundParts(text: string, found: string | null): string[] {
  const at = found === null || found === '' ? -1 : text.toLowerCase().indexOf(found);
  if (found === null || at === -1) return [text];
  return [text.slice(0, at), text.slice(at, at + found.length), text.slice(at + found.length)];
}

const markNames: Record<Mark, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  azure: 'Azure DevOps',
  remote: 'Remote',
  worktree: 'Checked out in another worktree',
  tag: 'Tag',
  stash: 'Stash',
  head: 'Detached HEAD',
};
