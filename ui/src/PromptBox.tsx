import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { cleanHidden, draftAtEnd, draftText, emptyDraft, isLongPaste, isShell, lineFeeds, pasteLabel, withLineFeeds, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { FileStrip } from './chat/FileStrip.tsx';
import { PathStrip } from './chat/PathPreview.tsx';
import { PictureGroup } from './chat/PictureGroup.tsx';
import { picturePathsOf } from '@harness/protocol/file-refs';
import { Icon } from './icons.tsx';
import { Spinner } from './Spinner.tsx';
import { ChatContext } from './chat/context.ts';
import { useKeyPart, useKeys } from './keys.tsx';
import { usePopup } from './popups.ts';
import type { HistoryEntry, HistoryScope, SearchEntry } from '@harness/protocol/history';
import { found, HistorySearch, nextScope } from './HistorySearch.tsx';
import { commandMarks, completed, menuRows, SlashMenu, templated, type MenuCommand } from './SlashMenu.tsx';
import { argMarks, argRows, argTaken } from './commandArgs.ts';
import { ArgMenu } from './ArgMenu.tsx';
import { mentioned, MentionMenu, mentionRows } from './MentionMenu.tsx';
import { allCommands, menuAfter, menuHolds, takesEnter, type BoxMenu } from './boxMenu.ts';
import { mentionPattern, type MentionItem } from '@harness/protocol/mentions';
import { useLate, Wait } from './Wait.tsx';
import { editorCap } from './promptHeight.ts';
import { AddButton } from './compact/AddButton.tsx';
import { touchFirst, usePhone, useTooSoon } from './compact/mode.ts';
import { focusHeld } from './remote/frameLink.ts';
import type { PickFrom } from './remote/pick.ts';
import { editable } from './typeAhead.ts';
import { DeviceMark, entryDevice } from './devices/DeviceMark.tsx';
import { useScrollBar } from './scrollBars.tsx';
import { movedDraft, unitText, wholeText } from './pathMoves.ts';
import { PathStays } from './PathStays.tsx';
import { startsStep } from './undoSteps.ts';
import { usePathMoves, type PathLink, type Stay } from './usePathMoves.ts';

const draftSaveMs = 500;

const savers = new Set<() => void>();

export function saveDrafts(): void {
  for (const save of savers) save();
}

const blank = (draft: Draft): boolean => /^!?$/.test(draftText(draft.parts).trim()) && !draft.parts.some((part) => part.kind === 'file');
const onlyBlanks = (draft: Draft): boolean => draft.parts.every((part) => part.kind === 'text' && part.text.trim() === '');
const typingMs = 600;
export const escEscMs = 500;

type Atom = { node: Node; units: number };

function atomsOf(root: HTMLElement): Atom[] {
  const atoms: Atom[] = [];
  const visit = (node: Node): void => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) atoms.push({ node: child, units: child.textContent?.length ?? 0 });
      else if (child instanceof HTMLElement && child.dataset.paste !== undefined) atoms.push({ node: child, units: 1 });
      else if (child instanceof HTMLElement && child.dataset.end !== undefined) continue;
      else if (child.nodeName === 'BR') atoms.push({ node: child, units: 1 });
      else visit(child);
    }
  };
  visit(root);
  return atoms;
}

const commandHighlight = 'prompt-command';
const argHighlight = 'prompt-arg';
const painted = new Map<HTMLElement, Range[]>();
const argPainted = new Map<HTMLElement, Range[]>();

function repaint(): void {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return;
  for (const [name, map] of [[commandHighlight, painted], [argHighlight, argPainted]] as const) {
    const ranges = [...map.values()].flat();
    if (ranges.length === 0) CSS.highlights.delete(name);
    else CSS.highlights.set(name, new Highlight(...ranges));
  }
}

function paintCommands(root: HTMLElement, commands: readonly MenuCommand[], on: boolean): void {
  const atoms = atomsOf(root);
  const text = on ? atoms.map((atom) => (atom.node.nodeType === Node.TEXT_NODE ? (atom.node.textContent ?? '') : atom.node.nodeName === 'BR' ? '\n' : '\uFFFC')).join('') : '';
  const marks = on ? commandMarks(text, commands) : [];
  const args = on ? argMarks(text, commands) : [];
  if (marks.length === 0 && args.length === 0 && !painted.has(root) && !argPainted.has(root)) return;
  const place = (at: number, end: boolean): [Node, number] | null => {
    let left = at;
    for (const atom of atoms) {
      if (atom.node.nodeType === Node.TEXT_NODE && (end ? left <= atom.units : left < atom.units)) return [atom.node, left];
      left -= atom.units;
    }
    return null;
  };
  const rangesOf = (list: Array<[number, number]>): Range[] =>
    list.flatMap(([from, to]) => {
      const start = place(from, false);
      const end = place(to, true);
      if (start === null || end === null) return [];
      const range = document.createRange();
      range.setStart(...start);
      range.setEnd(...end);
      return [range];
    });
  for (const [map, list] of [[painted, marks], [argPainted, args]] as const) {
    const ranges = rangesOf(list);
    if (ranges.length === 0) map.delete(root);
    else map.set(root, ranges);
  }
  repaint();
}

type PictureRange = { key: string; range: Range };

function pictureRanges(root: HTMLElement, keys: ReadonlySet<string>): PictureRange[] {
  if (keys.size === 0) return [];
  const atoms = atomsOf(root);
  const text = atoms.map((atom) => (atom.node.nodeType === Node.TEXT_NODE ? (atom.node.textContent ?? '') : atom.node.nodeName === 'BR' ? '\n' : '￼')).join('');
  const place = (at: number, end: boolean): [Node, number] | null => {
    let left = at;
    for (const atom of atoms) {
      if (atom.node.nodeType === Node.TEXT_NODE && (end ? left <= atom.units : left < atom.units)) return [atom.node, left];
      left -= atom.units;
    }
    return null;
  };
  return picturePathsOf(text).flatMap((item) => {
    if (!keys.has(item.text)) return [];
    const from = place(item.index, false);
    const to = place(item.index + item.text.length, true);
    if (from === null || to === null) return [];
    const range = document.createRange();
    range.setStart(...from);
    range.setEnd(...to);
    return [{ key: item.text, range }];
  });
}

const pictured = new Map<HTMLElement, PictureRange[]>();

function paintPictures(root: HTMLElement, keys: ReadonlySet<string>): void {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return;
  const ranges = pictureRanges(root, keys);
  if (ranges.length === 0 && !pictured.has(root)) return;
  if (ranges.length === 0) pictured.delete(root);
  else pictured.set(root, ranges);
  const all = [...pictured.values()].flat().map((item) => item.range);
  if (all.length === 0) CSS.highlights.delete('prompt-picture');
  else CSS.highlights.set('prompt-picture', new Highlight(...all));
}

function pictureAt(root: HTMLElement, x: number, y: number): string | null {
  for (const item of pictured.get(root) ?? []) {
    for (const rect of item.range.getClientRects()) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return item.key;
    }
  }
  return null;
}

function markPath(root: HTMLElement | null, key: string | null): void {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return;
  CSS.highlights.delete('prompt-path');
  if (root === null || key === null) return;
  const ranges = pictureRanges(root, new Set([key])).map((item) => item.range);
  if (ranges.length === 0) return;
  const highlight = new Highlight(...ranges);
  highlight.priority = 1;
  CSS.highlights.set('prompt-path', highlight);
}

function chipOf(id: number, text: string): HTMLElement {
  const chip = document.createElement('span');
  chip.dataset.paste = String(id);
  chip.dataset.text = text;
  chip.contentEditable = 'false';
  chip.spellcheck = false;
  chip.className = 'paste-chip';
  chip.textContent = pasteLabel(id, text) + (touchFirst() ? ' ' : '');
  return chip;
}

function cursorOf(root: HTMLElement): number {
  const selection = document.getSelection();
  const count = (node: HTMLElement): number => atomsOf(node).reduce((sum, atom) => sum + atom.units, 0);
  if (selection === null || selection.rangeCount === 0 || !root.contains(selection.getRangeAt(0).startContainer)) return count(root);
  const range = selection.getRangeAt(0);
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const holder = document.createElement('div');
  holder.append(before.cloneContents());
  return count(holder);
}

function unitBox(root: HTMLElement, at: number): DOMRect | null {
  if (typeof Range.prototype.getClientRects !== 'function') return null;
  let left = at;
  let last: DOMRect | null = null;
  for (const atom of atomsOf(root)) {
    const text = atom.node.nodeType === Node.TEXT_NODE;
    const range = document.createRange();
    if (left < atom.units) {
      const lineEnd = text && left > 0 && atom.node.textContent?.[left] === '\n';
      if (text) range.setStart(atom.node, lineEnd ? left - 1 : left);
      if (text) range.setEnd(atom.node, lineEnd ? left : left + 1);
      else range.selectNode(atom.node);
      const box = range.getClientRects()[0] ?? last;
      return box !== null && lineEnd ? new DOMRect(box.right, box.top, 0, box.height) : box;
    }
    left -= atom.units;
    range.selectNodeContents(atom.node);
    const end = text ? [...range.getClientRects()].at(-1) : undefined;
    if (end !== undefined) last = new DOMRect(end.right, end.top, 0, end.height);
  }
  return last;
}

function caretBox(root: HTMLElement): DOMRect | null {
  const selection = document.getSelection();
  const node = selection?.focusNode ?? null;
  if (selection === null || node === null || !root.contains(node) || typeof Range.prototype.getClientRects !== 'function') return null;
  const range = document.createRange();
  range.setStart(node, selection.focusOffset);
  const rect = range.getClientRects()[0];
  if (rect !== undefined) return rect;
  const before = node.nodeType === Node.TEXT_NODE ? node : node.childNodes[selection.focusOffset - 1];
  if (before?.nodeType === Node.TEXT_NODE && (before.textContent ?? '').length > 0) {
    const end = node === before ? selection.focusOffset : (before.textContent ?? '').length;
    range.setStart(before, Math.max(0, end - 1));
    range.setEnd(before, Math.max(1, end));
    return range.getClientRects()[0] ?? null;
  }
  const near = before ?? node.childNodes[selection.focusOffset];
  return near instanceof Element ? near.getBoundingClientRect() : null;
}

function caretShown(root: HTMLElement): boolean | null {
  const caret = caretBox(root);
  if (caret === null) return null;
  const frame = root.getBoundingClientRect();
  return caret.top >= frame.top - 1 && caret.bottom <= frame.bottom + 1;
}

function caretAtEnd(root: HTMLElement): boolean {
  const selection = document.getSelection();
  const node = selection?.focusNode ?? null;
  if (selection === null || node === null || !root.contains(node)) return false;
  const after = document.createRange();
  after.setStart(node, selection.focusOffset);
  after.setEnd(root, root.childNodes.length);
  return after.toString() === '';
}

function revealCaret(root: HTMLElement): void {
  if (caretAtEnd(root)) {
    root.scrollTop = root.scrollHeight;
    return;
  }
  const caret = caretBox(root);
  if (caret === null) return;
  const frame = root.getBoundingClientRect();
  const scale = root.offsetHeight > 0 ? frame.height / root.offsetHeight : 1;
  const style = getComputedStyle(root);
  const below = caret.bottom + parseFloat(style.paddingBottom) * scale - frame.bottom;
  const above = frame.top + parseFloat(style.paddingTop) * scale - caret.top;
  if (below > 0) root.scrollTop += below / scale;
  else if (above > 0) root.scrollTop -= above / scale;
}

function onEdgeLine(root: HTMLElement, up: boolean): boolean {
  const read = readDraft(root);
  const text = read.parts.map((part) => (part.kind === 'text' ? part.text : ' ')).join('');
  const rest = up ? text.slice(0, read.cursor) : text.slice(read.cursor);
  if (rest.includes('\n')) return false;
  const selection = document.getSelection();
  if (rest === '' || selection === null || selection.rangeCount === 0 || typeof selection.modify !== 'function') return true;
  const saved = selection.getRangeAt(0).cloneRange();
  const collapsed = selection.isCollapsed;
  selection.modify('move', up ? 'backward' : 'forward', 'lineboundary');
  const edge = readDraft(root).cursor;
  if (edge !== read.cursor) selection.modify('move', up ? 'forward' : 'backward', 'lineboundary');
  if (!collapsed || readDraft(root).cursor !== read.cursor) {
    selectRange(saved);
  }
  return edge !== read.cursor && edge === (up ? 0 : text.length);
}

export function readDraft(root: HTMLElement, withCursor = true): Draft {
  const parts: DraftPart[] = [];
  const pushText = (text: string): void => {
    const last = parts.at(-1);
    if (last?.kind === 'text') parts[parts.length - 1] = { kind: 'text', text: last.text + text };
    else if (text !== '') parts.push({ kind: 'text', text });
  };
  for (const atom of atomsOf(root)) {
    if (atom.node.nodeType === Node.TEXT_NODE) pushText(atom.node.textContent ?? '');
    else if (atom.node.nodeName === 'BR') pushText('\n');
    else {
      const chip = atom.node as HTMLElement;
      parts.push({ kind: 'paste', id: Number(chip.dataset.paste), text: chip.dataset.text ?? '' });
    }
  }
  const last = parts.at(-1);
  if (last?.kind === 'text' && last.text.endsWith('\n') && root.querySelector('[data-end]') === null) {
    if (last.text === '\n') parts.pop();
    else parts[parts.length - 1] = { kind: 'text', text: last.text.slice(0, -1) };
  }
  const units = parts.reduce((sum, part) => sum + (part.kind === 'text' ? part.text.length : 1), 0);
  return { parts, cursor: withCursor ? Math.min(cursorOf(root), units) : 0 };
}

type IsMention = (token: string) => boolean;
type Browse = { list: readonly HistoryEntry[]; index: number; waiting: Draft; adopted: boolean };
type Browsed = { state: Browse; index: number } | null;

const budgetValue = /^@\d+(?:\.\d+)?%?(?:\/@?\d+(?:\.\d+)?%?)?$/;
const absolutePath = /^(?:[A-Za-z]:[\\/]|\\\\[\w-]+\\)/;
const mentionTarget = (token: string): string => token.replace(/^@"?|"$/g, '').replace(/#L\d+(?:-\d+)?$/, '').replace(/\/$/, '');

function mentionsIn(text: string, isMention: IsMention): Array<[number, number]> {
  return [...text.matchAll(mentionPattern)].flatMap((found): Array<[number, number]> => {
    const start = (found.index ?? 0) + (found[1] ?? '').length;
    const token = found[2] ?? '';
    return isMention(token) ? [[start, start + token.length]] : [];
  });
}

function textNodes(text: string, isMention: IsMention): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const [start, end] of mentionsIn(text, isMention)) {
    if (start > at) nodes.push(document.createTextNode(text.slice(at, start)));
    const pill = document.createElement('span');
    pill.dataset.mention = '';
    pill.className = 'mention-pill';
    pill.spellcheck = false;
    pill.textContent = text.slice(start, end);
    nodes.push(pill);
    at = end;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  return nodes;
}

function pillsMatch(root: HTMLElement, isMention: IsMention): boolean {
  const shown = new Map<Element, [number, number]>();
  let at = 0;
  for (const atom of atomsOf(root)) {
    const pill = atom.node.parentElement?.closest('[data-mention]');
    if (pill !== null && pill !== undefined) shown.set(pill, [shown.get(pill)?.[0] ?? at, at + atom.units]);
    at += atom.units;
  }
  const wanted: Array<[number, number]> = [];
  at = 0;
  for (const part of readDraft(root, false).parts) {
    if (part.kind === 'text') wanted.push(...mentionsIn(part.text, isMention).map(([start, end]): [number, number] => [at + start, at + end]));
    at += part.kind === 'text' ? part.text.length : 1;
  }
  return root.querySelectorAll('[data-mention]').length === shown.size && JSON.stringify([...shown.values()]) === JSON.stringify(wanted);
}

export function renderDraft(root: HTMLElement, given: Draft, isMention: IsMention = () => false): void {
  const draft = withLineFeeds(given);
  root.replaceChildren(...draft.parts.flatMap((part) => (part.kind === 'text' ? textNodes(part.text, isMention) : part.kind === 'paste' ? [chipOf(part.id, part.text)] : [])));
  const last = draft.parts.at(-1);
  if (last?.kind === 'text' && last.text.endsWith('\n')) {
    const end = document.createElement('br');
    end.dataset.end = '';
    root.append(end);
  }
  leftAt.set(root, draft.cursor);
  placeCursor(root, draft.cursor);
}

const leftAt = new WeakMap<HTMLElement, number>();

function keepCursor(root: HTMLElement): void {
  if (root.contains(document.getSelection()?.focusNode ?? null)) leftAt.set(root, cursorOf(root));
}

function backToCursor(root: HTMLElement): void {
  const selection = document.getSelection();
  if (selection !== null && !selection.isCollapsed && root.contains(selection.focusNode)) return;
  const cursor = leftAt.get(root);
  if (cursor !== undefined) placeCursor(root, cursor);
}

function selectRange(range: Range): void {
  document.getSelection()?.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
}

function placeCursor(root: HTMLElement, cursor: number): void {
  if (document.activeElement !== root) return;
  const range = document.createRange();
  let left = cursor;
  for (const atom of atomsOf(root)) {
    if (left <= atom.units && atom.node.nodeType === Node.TEXT_NODE) {
      range.setStart(atom.node, left);
      range.collapse(true);
      selectRange(range);
      return;
    }
    left -= atom.units;
    if (left <= 0) {
      range.setStartAfter(atom.node);
      range.collapse(true);
      selectRange(range);
      return;
    }
  }
  range.selectNodeContents(root);
  range.collapse(false);
  selectRange(range);
}

function lineBreakAt(parts: readonly DraftPart[], cursor: number): DraftPart[] | null {
  let at = 0;
  for (const [index, part] of parts.entries()) {
    const units = part.kind === 'text' ? part.text.length : 1;
    if (cursor <= at + units) {
      const offset = cursor - at;
      if (part.kind !== 'text' || offset === 0 || part.text[offset - 1] !== '\\') return null;
      return parts.map((each, place) => (place === index ? { kind: 'text', text: `${part.text.slice(0, offset - 1)}\n${part.text.slice(offset)}` } : each));
    }
    at += units;
  }
  return null;
}

const onButton = (event: Event): boolean => event.target instanceof HTMLButtonElement;

const typesElsewhere = (root: HTMLElement): boolean => document.activeElement !== root && editable(document.activeElement);

function editEnd(from: Draft, to: Draft): number {
  const units = (draft: Draft): string => draft.parts.map((part) => (part.kind === 'text' ? part.text : part.kind === 'paste' ? '\uFFFC' : '')).join('');
  const before = units(from);
  const after = units(to);
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  let tail = 0;
  while (tail < Math.min(before.length, after.length) - same && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return after.length - tail;
}

function withTyped(draft: Draft, typed: readonly DraftPart[]): Draft {
  const parts: DraftPart[] = [];
  for (const part of draft.parts.length === 0 ? typed : [...draft.parts, { kind: 'text' as const, text: '\n' }, ...typed]) {
    const last = parts.at(-1);
    if (part.kind === 'text' && last?.kind === 'text') parts[parts.length - 1] = { kind: 'text', text: last.text + part.text };
    else parts.push(part);
  }
  return draftAtEnd(parts);
}

export type PromptBoxProps = {
  draft: Draft | null;
  readOnly?: string | null;
  sendOff?: string | null;
  saveSoon?: boolean;
  incognito?: boolean;
  running?: boolean;
  stopping?: boolean;
  spellCheck?: boolean;
  pathPreviews?: boolean;
  paths?: PathLink | undefined;
  card?: boolean | 'answer';
  onSend(draft: Draft): void;
  onStop?(): void;
  onStopKey?(): void;
  onSave(draft: Draft): void;
  onLeave?(left: Draft): void;
  onSendNow?(draft: Draft): void;
  onTakeBack?(): void;
  upHint?: boolean;
  onUpToEdit?(): void;
  onRewindMenu?(): void;
  commands?: readonly MenuCommand[];
  menuAll?: boolean;
  menuFooter?: ReactNode;
  onMenuClose?(): void;
  onDefinition?(command: MenuCommand, at: { x: number; y: number } | null, back: () => void): void;
  row?: ReactNode;
  history?: readonly HistoryEntry[] | null;
  onOlder?(): void;
  onUnsent?(draft: Draft): void;
  searchEntries?: readonly SearchEntry[] | null;
  searchMore?: boolean;
  onSearch?(): void;
  stash?: readonly DraftPart[] | null;
  onStash?(parts: DraftPart[] | null): void;
  sendKeepsStash?: boolean;
  onRowKey?(key: 'nextMode' | 'mode' | 'model' | 'effort'): void;
  onAttach?(files: File[]): Promise<FilePart[]>;
  onLateFiles?(files: readonly FilePart[]): void;
  onPickFiles?(from?: PickFrom): Promise<FilePart[]>;
  mentions?: readonly MentionItem[] | null;
  onMentions?(): void;
  pasteInto?: { current: ((text: string) => void) | null };
  instead?: { label: string; off: string | null; run(): void };
  side?: ReactNode;
};

export function PromptBox({ draft, readOnly = null, sendOff = null, saveSoon = false, incognito = false, running = false, stopping = false, spellCheck = true, pathPreviews = false, paths, card = false, onSend, onStop = () => {}, onStopKey = onStop, onSave, onLeave, onSendNow, onTakeBack, upHint = false, onUpToEdit, onRewindMenu, commands = [], menuAll = false, menuFooter, onMenuClose = () => {}, onDefinition, row, onRowKey, history: given = null, onOlder = () => {}, onUnsent: sendUnsent = () => {}, searchEntries = null, searchMore = false, onSearch = () => {}, stash = null, onStash = () => {}, sendKeepsStash = false, mentions = null, onMentions = () => {}, pasteInto, instead, side, onAttach, onLateFiles, onPickFiles }: PromptBoxProps) {
  const editor = useRef<HTMLDivElement>(null);
  const bar = useScrollBar('prompt');
  const popups = useRef<HTMLDivElement>(null);
  const shellOn = useRef(false);
  const composing = useRef(false);
  const filesRef = useRef<FilePart[]>([]);
  const [fileList, setFileList] = useState<FilePart[]>([]);
  const [shell, setShell] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [pathText, setPathText] = useState('');
  const [allText, setAllText] = useState('');
  const pictures = useRef<ReadonlySet<string>>(new Set());
  const [hotPath, setHotPath] = useState<string | null>(null);
  const follow = useRef(true);
  const seenHeight = useRef(0);
  const shownText = useRef('');
  const known = useMemo(() => (mentions === null ? null : new Set(mentions.map((item) => mentionTarget(item.insert)))), [mentions]);
  const askedMentions = useRef(false);
  const tooSoon = useTooSoon(running);

  function keepCaret(): void {
    const root = editor.current;
    if (root === null || document.activeElement !== root) return;
    follow.current = true;
    revealCaret(root);
  }

  function readBox(root: HTMLElement, withCursor = true): Draft {
    const read = readDraft(root, withCursor);
    const files = filesRef.current;
    if (!shellOn.current) return { ...read, parts: [...read.parts, ...files] };
    const [first, ...rest] = read.parts;
    return { parts: [...(first?.kind === 'text' ? [{ kind: 'text' as const, text: `!${first.text}` }, ...rest] : [{ kind: 'text' as const, text: '!' }, ...read.parts]), ...files], cursor: withCursor ? read.cursor + 1 : 0 };
  }

  function setFiles(next: FilePart[]): void {
    filesRef.current = next;
    setFileList(next);
  }

  function renderBox(root: HTMLElement, all: Draft): void {
    shownText.current = draftText(all.parts);
    setFiles(all.parts.filter((part): part is FilePart => part.kind === 'file'));
    const draft = { ...all, parts: all.parts.filter((part) => part.kind !== 'file') };
    setPathText(unitText(draft));
    setAllText(wholeText(draft));
    const first = draft.parts[0];
    const on = isShell(draft.parts);
    shellOn.current = on;
    setShell(on);
    if (!on || first?.kind !== 'text') renderDraft(root, draft, isMention);
    else renderDraft(root, { parts: first.text.length > 1 ? [{ kind: 'text', text: first.text.slice(1) }, ...draft.parts.slice(1)] : draft.parts.slice(1), cursor: Math.max(0, draft.cursor - 1) }, isMention);
    paint();
    keepCaret();
  }

  function isMention(token: string): boolean {
    if (budgetValue.test(token)) return false;
    const target = mentionTarget(token);
    if (absolutePath.test(target)) return true;
    if (known !== null) return known.has(target);
    if (!askedMentions.current) {
      askedMentions.current = true;
      onMentions();
    }
    return false;
  }

  function drawPills(next: Draft): void {
    const root = editor.current;
    if (root !== null && !composing.current && !pillsMatch(root, isMention)) renderBox(root, next);
  }

  function paint(): void {
    const root = editor.current;
    if (root === null) return;
    paintCommands(root, commands, !shellOn.current);
    paintPictures(root, pictures.current);
  }

  function showPictures(keys: ReadonlySet<string>): void {
    pictures.current = keys;
    const root = editor.current;
    if (root !== null) paintPictures(root, keys);
  }

  function hoverText(x: number, y: number): void {
    const root = editor.current;
    if (root === null) return;
    setHotPath(pictured.has(root) ? pictureAt(root, x, y) : null);
  }

  function typed(sameStep = false): void {
    const root = editor.current;
    if (root === null) return;
    const raw = readDraft(root);
    setNote(null);
    if (!composing.current && ((!shellOn.current && isShell(raw.parts)) || draftText(raw.parts).includes('\r'))) renderBox(root, readBox(root));
    changed(readBox(root), true, true, sameStep);
  }

  function composed(): void {
    composing.current = false;
    setTimeout(() => {
      const root = editor.current;
      if (root === null || composing.current) return;
      if ((!shellOn.current && isShell(readDraft(root).parts)) || !pillsMatch(root, isMention)) typed();
    });
  }
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<{ draft: Draft; save(draft: Draft): void } | null>(null);

  function saveLater(next: Draft): void {
    const waiting = pending.current !== null;
    pending.current = { draft: next, save: onSave };
    if (!waiting) saveTimer.current = setTimeout(saveNow, saveSoon ? 0 : draftSaveMs);
  }

  function saveNow(): void {
    const waiting = pending.current;
    dropSave();
    waiting?.save(waiting.draft);
  }

  function dropSave(): void {
    clearTimeout(saveTimer.current);
    pending.current = null;
  }
  const history = useRef<{ drafts: Draft[]; browsed: Browsed[]; index: number; at: number }>({ drafts: [], browsed: [], index: -1, at: 0 });
  const cleaned = useRef(false);
  const loaded = useRef(false);
  const [menu, setMenuState] = useState<BoxMenu | null>(null);
  const menuNow = useRef<BoxMenu | null>(null);
  const browse = useRef<Browse | null>(null);
  const edits = useRef(new Map<string, Draft>());
  const [search, setSearch] = useState<{ query: string; scope: HistoryScope; selected: number; row?: string | undefined; draft: string } | null>(null);
  const [recalled, setRecalled] = useState<HistoryEntry | null>(null);
  const [kept, setKept] = useState<{ from: readonly HistoryEntry[] | null; entries: HistoryEntry[] }>({ from: null, entries: [] });
  const entries = given === null && kept.entries.length === 0 ? null : [...(kept.from === given ? kept.entries : []), ...(given ?? [])];
  const onUnsent = (draft: Draft): void => {
    sendUnsent(draft);
    setKept((old) => ({ from: given, entries: [{ parts: draft.parts, sessionId: null, time: Date.now(), unsent: true }, ...(old.from === given ? old.entries : [])] }));
  };
  const latest = useRef({ onUnsent, entries });
  latest.current = { onUnsent, entries };
  const [note, setNote] = useState<string | null>(null);
  const [empty, setEmpty] = useState(true);
  const [bare, setBare] = useState(true);
  const phone = usePhone();
  const lastEsc = useRef(0);
  const { prompt, drop, page, bound } = useContext(ChatContext);
  const [held, setHeld] = useState<{ now: boolean; text: string } | null>(null);
  const canSend = readOnly === null && sendOff === null && (!empty || uploads > 0);
  const pathMoves = usePathMoves(paths, { read: () => (editor.current === null ? null : readBox(editor.current)), show, send: (now) => void send(now) });
  const stays = pathMoves.stays.filter((stay) => allText.includes(stay.path));
  const movesLate = useLate(pathMoves.out ? 'paths' : null);
  const droppedText = useRef('');
  const draggedAway = useRef(false);

  function attachStays(given: readonly Stay[]): void {
    const attachPath = paths?.attach;
    if (attachPath === undefined) return;
    attaching(
      Promise.all(given.map(async (stay) => ({ stay, part: await attachPath(stay.file) }))).then((done) => {
        const root = editor.current;
        const names = done.flatMap(({ stay, part }) => (part === null ? [] : [{ index: -1, path: stay.path, to: part.name }]));
        if (root !== null && names.length > 0) show(movedDraft(readBox(root), names));
        return done.flatMap(({ part }) => part ?? []);
      }),
    );
  }

  function pastedAt(root: HTMLElement, text: string, at: number): void {
    if (at >= 0 && wholeText(readBox(root)).startsWith(text, at)) pathMoves.pasted(text, at);
  }

  const sendKey = useKeys()('prompt.send')[0];

  const wordsOf = (draft: Draft): string => draftText(draft.parts.filter((part) => part.kind !== 'file'));

  useEffect(() => {
    if (held === null || uploads > 0) return;
    setHeld(null);
    send(held.now);
  }, [held, uploads]);

  function filledBy(next: Draft): void {
    setHeld((old) => (old?.text === wordsOf(next) ? old : null));
    setEmpty(blank(next));
    setBare(/^!?$/.test(unitText({ ...next, parts: next.parts.filter((part) => part.kind !== 'file') })));
  }

  function setMenu(next: BoxMenu | null): void {
    const old = menuNow.current;
    menuNow.current = next;
    setMenuState(next);
    if (old?.all === true && next?.all !== true) onMenuClose();
  }

  function changed(next: Draft, typing: boolean, opens = typing, sameStep = false): void {
    drawPills(next);
    addStep(next, typing, sameStep);
    follow.current = true;
    setPathText(unitText(next));
    setAllText(wholeText(next));
    paint();
    filledBy(next);
    const before = menuNow.current;
    const asked = shellOn.current ? null : menuAfter(before, next, commands, opens);
    if (asked?.kind === 'mention' && (before?.kind !== 'mention' || before.from !== asked.from)) {
      askedMentions.current = true;
      onMentions();
    }
    setMenu(asked);
    shownText.current = draftText(next.parts);
    const browsing = browse.current;
    if (browsing !== null && browsing.index >= 0) {
      remember(browsing.list[browsing.index], next);
      adopt(browsing);
    }
    saveLater(next);
  }

  function addStep(next: Draft, typing: boolean, sameStep = false): void {
    const now = Date.now();
    const record = history.current;
    const last = record.drafts[record.index];
    const joins = sameStep || (typing && last !== undefined && now - record.at < typingMs && !startsStep(unitsOf(record.drafts[record.index - 1] ?? emptyDraft), unitsOf(last), unitsOf(next), next.cursor));
    if (joins) record.drafts[record.index] = next;
    else {
      const browsing = browse.current;
      record.drafts = [...record.drafts.slice(0, record.index + 1), next];
      record.browsed = [...record.browsed.slice(0, record.index + 1), browsing === null ? null : { state: browsing, index: browsing.index }];
      record.index = record.drafts.length - 1;
    }
    record.at = typing ? now : 0;
  }

  function adopt(state: { waiting: Draft; adopted: boolean }): void {
    if (state.adopted) return;
    state.adopted = true;
    const waiting = draftText(state.waiting.parts);
    if (waiting.trim() !== '' && waiting !== shownText.current && !(latest.current.entries ?? []).some((entry) => draftText(entry.parts) === waiting)) onUnsent(state.waiting);
  }

  function display(next: Draft): void {
    const root = editor.current;
    if (root === null) return;
    renderBox(root, next);
    addStep(next, false);
    filledBy(next);
    setMenu(null);
  }

  const unitsOf = (draft: Draft): string => draft.parts.map((part) => (part.kind === 'text' ? part.text : ' ')).join('');
  const sameText = (a: Draft, b: readonly DraftPart[]): boolean => draftText(a.parts) === draftText(b);
  const entryKey = (entry: HistoryEntry): string => JSON.stringify([entry.sessionId, entry.time, entry.unsent, draftText(entry.parts)]);
  const editOf = (entry: HistoryEntry): Draft => edits.current.get(entryKey(entry)) ?? { parts: entry.parts, cursor: 0 };

  function remember(entry: HistoryEntry | undefined, draft: Draft): void {
    if (entry === undefined) return;
    if (sameText(draft, entry.parts)) edits.current.delete(entryKey(entry));
    else edits.current.set(entryKey(entry), draft);
  }

  function forget(): void {
    const browsing = browse.current;
    const entry = browsing === null ? undefined : browsing.list[browsing.index];
    if (entry !== undefined) edits.current.delete(entryKey(entry));
  }

  function flushEdits(sent: HistoryEntry | null, draft: string | null = null): void {
    const known = new Set([...(latest.current.entries ?? []).map((entry) => draftText(entry.parts)), ...(draft === null ? [] : [draft])]);
    const skip = sent === null ? null : entryKey(sent);
    for (const [key, edited] of edits.current) {
      const text = draftText(edited.parts);
      if (key === skip || text.trim() === '' || known.has(text)) continue;
      known.add(text);
      latest.current.onUnsent(edited);
    }
    edits.current.clear();
  }

  function recall(by: number): boolean {
    const root = editor.current;
    const browsed = browse.current?.list ?? null;
    const last = browsed?.at(-1);
    const grown = browsed === null || (entries !== null && last !== undefined && entries.length > browsed.length && entryKey(entries[browsed.length - 1] as HistoryEntry) === entryKey(last));
    const list = grown ? (entries ?? []) : browsed;
    if (browse.current !== null) browse.current.list = list;
    if (root === null) return false;
    if (!onEdgeLine(root, by < 0)) return false;
    const current = readBox(root);
    const state = browse.current ?? { list, index: -1, waiting: current, adopted: false };
    if (state.index >= 0) remember(state.list[state.index], current);
    const index = state.index - by;
    if (by > 0 && browse.current === null) return false;
    if (browse.current === null) onOlder();
    if (index >= list.length) return list.length > 0;
    state.index = index;
    if (index === -1) {
      browse.current = null;
      setRecalled(null);
      display(state.waiting);
      if (state.adopted) saveLater(state.waiting);
      return true;
    }
    browse.current = state;
    const entry = list[index] as HistoryEntry;
    const edited = editOf(entry);
    const shown = { parts: edited.parts, cursor: by < 0 ? unitsOf(edited).length : 0 };
    display(shown);
    if (edits.current.has(entryKey(entry))) adopt(state);
    if (state.adopted) saveLater(shown);
    setRecalled(entry);
    return true;
  }

  function endBrowse(): Draft | null {
    const state = browse.current;
    if (state === null) return null;
    browse.current = null;
    setRecalled(null);
    return state.waiting;
  }

  const menuOn = search !== null || menu === null || menu.closed ? null : menu;
  const slashShown = menuOn?.kind === 'slash' ? menuRows(commands, menuOn.query, menuOn.all === true) : [];
  const mentionShown = menuOn?.kind === 'mention' ? mentionRows(mentions ?? [], menuOn.query) : [];
  const argShown = menuOn?.kind === 'arg' ? argRows(menuOn.query) : [];
  const menuCount = slashShown.length + mentionShown.length + argShown.length;
  const menuOpen = menuCount > 0;
  const mentionWaits = menuOn?.kind === 'mention' && mentions === null;
  const menuSelected = Math.min(menuOn?.selected ?? 0, menuCount - 1);
  const menuSoft = menuOn !== null && !takesEnter(menuOn);
  const selectRow = (index: number): void => {
    const now = menuNow.current;
    if (now !== null) setMenu({ ...now, selected: Math.max(0, Math.min(menuCount - 1, index)), touched: true });
  };

  function pickRow(index: number, run: boolean): void {
    const root = editor.current;
    if (root === null || menuOn === null) return;
    const draft = { ...readBox(root), cursor: menuOn.to };
    if (menuOn.kind === 'arg') {
      const value = argShown[index];
      if (value !== undefined) show(argTaken(draft, menuOn.query, value), true);
      return;
    }
    if (menuOn.kind === 'mention') {
      const item = mentionShown[index];
      if (item !== undefined) show(mentioned(draft, menuOn.query, item));
      return;
    }
    const row = slashShown[index];
    if (row === undefined) return;
    show(row.template === undefined ? completed(draft, menuOn.query, row.name) : templated(draft, menuOn.query, row.template), row.template === undefined);
    if (run && menuOn.query.mode === 'start' && row.directive !== true && row.template === undefined) send();
  }

  function wordBox(): DOMRect | null {
    const root = editor.current;
    return root === null || menuOn === null ? null : unitBox(root, menuOn.from);
  }

  const searchRows = search === null ? [] : found(searchEntries ?? [], search.scope, search.query);
  const ofSession = search !== null && (searchEntries ?? []).some((entry) => entry.scope === 'session');
  const searchPlace = search?.row === undefined ? -1 : searchRows.findIndex((entry) => entryKey(entry) === search.row);
  const searchSelected = search === null ? -1 : searchPlace >= 0 ? searchPlace : Math.min(search.selected, searchRows.length - 1);
  const moveSearch = (to: number): void => {
    const row = searchRows[to];
    setSearch((old) => old && { ...old, selected: to, row: row === undefined ? undefined : entryKey(row) });
  };
  const searchCursor = useRef(0);
  const dragged = useRef<Range | null>(null);

  function openSearch(): void {
    const root = editor.current;
    searchCursor.current = root === null ? 0 : cursorOf(root);
    onSearch();
    setSearch({ query: '', scope: 'all', selected: 0, draft: draftText((browse.current?.waiting ?? (root === null ? null : readBox(root, false)))?.parts ?? []) });
  }

  function closeSearch(): void {
    setSearch(null);
    const root = editor.current;
    if (root === null) return;
    root.focus();
    placeCursor(root, searchCursor.current);
  }

  const besideMenu = (): Array<Element | null> => [popups.current, editor.current, document.querySelector('[role="menu"][aria-label="Command menu"]')];

  const closeMenu = (): void => setMenu(null);
  const escapeMenu = (): void => setMenu(menuNow.current === null || menuNow.current.all === true ? null : { ...menuNow.current, closed: true });

  usePopup(search !== null ? closeSearch : menuOpen || mentionWaits ? closeMenu : null, () => (search !== null ? [popups.current] : besideMenu()), search !== null ? closeSearch : escapeMenu);

  useLayoutEffect(() => {
    if (menuAll) setMenu(allCommands);
    else if (menuNow.current?.all === true) setMenu(null);
  }, [menuAll]);

  const menuWaits = menu !== null;
  useEffect(() => {
    if (!menuWaits) return;
    const moved = (): void => {
      const root = editor.current;
      const selection = document.getSelection();
      if (root === null || menuNow.current === null || selection === null || !root.contains(selection.focusNode)) return;
      if (menuNow.current.all !== true && (!selection.isCollapsed || !menuHolds(menuNow.current, cursorOf(root)))) setMenu(null);
    };
    document.addEventListener('selectionchange', moved);
    return () => document.removeEventListener('selectionchange', moved);
  }, [menuWaits]);

  function pickSearch(index: number): void {
    const root = editor.current;
    const entry = searchRows[index];
    closeSearch();
    if (root === null) return;
    if (entry === undefined) {
      const waiting = endBrowse();
      if (waiting !== null) display(waiting);
      return;
    }
    const current = readBox(root);
    const waiting = endBrowse() ?? current;
    const state = { list: searchRows, index, waiting, adopted: false };
    browse.current = state;
    const edited = editOf(entry);
    const shown = { parts: edited.parts, cursor: unitsOf(edited).length };
    display(shown);
    if (edits.current.has(entryKey(entry))) {
      adopt(state);
      saveLater(shown);
    }
    setRecalled(entry);
  }

  function unstash(): void {
    const root = editor.current;
    if (root === null || stash === null) return;
    const current = readBox(root);
    const browsing = browse.current;
    forget();
    if (draftText(current.parts).trim() !== '' && (browsing === null || !sameText(current, browsing.list[browsing.index]?.parts ?? []))) onUnsent(current);
    endBrowse();
    show({ parts: [...stash], cursor: unitsOf({ parts: [...stash], cursor: 0 }).length });
    onStash(null);
  }

  function putAside(): void {
    const root = editor.current;
    if (root === null) return;
    const current = readBox(root);
    if (draftText(current.parts).trim() === '') return unstash();
    forget();
    const waiting = endBrowse();
    onStash(current.parts);
    show(waiting ?? { parts: [], cursor: 0 });
  }

  function definition(index: number, at: { x: number; y: number } | null): void {
    const root = editor.current;
    const row = slashShown[index];
    if (root === null || row === undefined || onDefinition === undefined) return;
    const cursor = cursorOf(root);
    const kept = menuNow.current;
    onDefinition(row, at, () => {
      if (!root.isConnected) return;
      root.focus();
      placeCursor(root, cursor);
      if (kept?.all !== true) setMenu(kept);
    });
  }

  function show(next: Draft, opens = false): void {
    const root = editor.current;
    if (root === null) return;
    renderBox(root, next);
    changed(next, false, opens);
  }

  useLayoutEffect(() => {
    const root = editor.current;
    if (root === null) return;
    if (!touchFirst() && !focusHeld() && !typesElsewhere(root) && root.closest('[data-group-focus="false"]') === null) root.focus();
    if (draft === null) {
      saveNow();
      loaded.current = false;
      return;
    }
    dropSave();
    endBrowse();
    const typed = loaded.current ? [] : readBox(root, false).parts;
    loaded.current = true;
    const saved = onlyBlanks(draft) ? emptyDraft : draft;
    const shown = typed.length === 0 ? saved : withTyped(saved, typed);
    renderBox(root, shown);
    setMenu(null);
    history.current = { drafts: [shown], browsed: [null], index: 0, at: 0 };
    filledBy(shown);
    if (shown !== saved) changed(shown, false);
  }, [draft]);

  const leave = useRef(onLeave);
  leave.current = onLeave;
  useLayoutEffect(() => {
    const root = editor.current;
    return () => {
      if (root === null) return;
      keepCursor(root);
      leave.current?.({ ...readBox(root), cursor: (leftAt.get(root) ?? 0) + (shellOn.current ? 1 : 0) });
    };
  }, []);

  const commandKey = commands.map((command) => `${command.skill ? '+' : ''}${command.name}`).join(' ');
  useEffect(paint, [commandKey]);

  useEffect(() => {
    if (known === null) return;
    askedMentions.current = false;
    const root = editor.current;
    if (root !== null) drawPills(readBox(root));
  }, [known]);

  useEffect(() => {
    const root = editor.current;
    return () => {
      if (root === null) return;
      painted.delete(root);
      argPainted.delete(root);
      repaint();
      paintPictures(root, new Set());
    };
  }, []);

  useEffect(() => {
    if (prompt === undefined) return;
    prompt.current = () => editor.current?.focus();
    return () => {
      prompt.current = null;
    };
  }, [prompt]);

  useEffect(() => {
    if (drop === undefined || onAttach === undefined) return;
    drop.current = attach;
    return () => {
      drop.current = null;
    };
  });

  const [cap, setCap] = useState<number | null>(null);
  useLayoutEffect(() => {
    const root = editor.current;
    const frame = root?.closest<HTMLElement>('[data-testid="prompt-box"]') ?? null;
    if (root === null || frame === null) return;
    const view = frame.closest<HTMLElement>('[data-chat-view]');
    const scroller = view?.querySelector<HTMLElement>('[data-testid="chat-scroll"]') ?? null;
    const measure = (): void => {
      const style = getComputedStyle(root);
      const floor = (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5) * 3 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const chat = scroller?.offsetHeight ?? 0;
      const rest = view !== null && chat > 0 ? view.clientHeight - chat - root.offsetHeight : frame.offsetHeight - root.offsetHeight;
      const next = Math.round(editorCap({ view: view?.clientHeight ?? document.documentElement.clientHeight, rest, floor }));
      if (Number.isFinite(next)) setCap(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(frame);
    sizes.observe(view ?? document.documentElement);
    if (scroller !== null) sizes.observe(scroller);
    return () => sizes.disconnect();
  }, []);

  useEffect(() => {
    const root = editor.current;
    if (root === null || typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(() => {
      seenHeight.current = root.clientHeight;
      if (follow.current) keepCaret();
    });
    sizes.observe(root);
    return () => sizes.disconnect();
  }, []);

  useEffect(() => {
    if (pasteInto === undefined) return;
    pasteInto.current = (text) => {
      const root = editor.current;
      if (root === null) return;
      root.focus();
      const ids = [...root.querySelectorAll<HTMLElement>('[data-paste]')].map((chip) => Number(chip.dataset.paste));
      insert(chipOf(Math.max(0, ...ids) + 1, text));
    };
    return () => {
      pasteInto.current = null;
    };
  });

  useEffect(() => {
    const leave = (): void => {
      saveNow();
      flushEdits(null, shownText.current);
    };
    const hidden = (): void => {
      if (document.visibilityState === 'hidden') saveNow();
    };
    savers.add(saveNow);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leave);
    window.addEventListener('beforeunload', leave);
    return () => {
      savers.delete(saveNow);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('beforeunload', leave);
      leave();
    };
  }, []);

  function step(by: number): void {
    const record = history.current;
    const from = record.drafts[record.index];
    const next = record.drafts[record.index + by];
    if (from === undefined || next === undefined || editor.current === null) return;
    record.index += by;
    record.at = 0;
    const shown = { ...next, cursor: editEnd(from, next) };
    const browsed = record.browsed[record.index] ?? null;
    browse.current = browsed?.state ?? null;
    if (browsed !== null) {
      browsed.state.index = browsed.index;
      remember(browsed.state.list[browsed.index], shown);
    }
    setRecalled(browsed?.state.list[browsed.index] ?? null);
    renderBox(editor.current, shown);
    setMenu(null);
    filledBy(shown);
    if (browsed === null || browsed.state.adopted) saveLater(shown);
  }

  function insert(node: Node): void {
    const root = editor.current;
    const selection = document.getSelection();
    if (root === null || selection === null) return;
    const range = selection.rangeCount > 0 && root.contains(selection.getRangeAt(0).startContainer) ? selection.getRangeAt(0) : null;
    if (range === null) root.append(node);
    else {
      range.deleteContents();
      range.insertNode(node);
    }
    const after = document.createRange();
    after.setStartAfter(node);
    if ((node.textContent ?? '').endsWith('\n') && root.querySelector('[data-end]') === null) {
      after.setEnd(root, root.childNodes.length);
      if (after.toString() === '') {
        const end = document.createElement('br');
        end.dataset.end = '';
        root.append(end);
      }
      after.setStartAfter(node);
    }
    after.collapse(true);
    selectRange(after);
    if (!shellOn.current && isShell(readDraft(root).parts)) renderBox(root, readBox(root));
    changed(readBox(root), false);
    keepCaret();
  }

  function pasteText(text: string): void {
    const root = editor.current;
    const same = root === null ? undefined : [...root.querySelectorAll<HTMLElement>('[data-paste]')].find((chip) => chip.dataset.text === text);
    if (same !== undefined) expand(same);
    else if (isLongPaste(text)) {
      const ids = root === null ? [] : [...root.querySelectorAll<HTMLElement>('[data-paste]')].map((chip) => Number(chip.dataset.paste));
      insert(chipOf(Math.max(0, ...ids) + 1, text));
      if (root !== null) pastedAt(root, text, wholeText(readBox(root)).lastIndexOf(text));
    } else {
      insert(document.createTextNode(text));
      if (root !== null) pastedAt(root, text, readBox(root).cursor - text.length);
    }
  }

  function beforeInput(event: InputEvent): void {
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      step(event.inputType === 'historyUndo' ? -1 : 1);
    } else if (event.inputType === 'insertText' && event.data !== null && isLongPaste(lineFeeds(event.data))) {
      event.preventDefault();
      pasteText(lineFeeds(event.data));
    } else if (event.inputType.startsWith('delete') && cutChips()) event.preventDefault();
  }

  function cutChips(): boolean {
    const root = editor.current;
    const selection = document.getSelection();
    if (root === null || selection === null || selection.isCollapsed || !root.contains(selection.getRangeAt(0).commonAncestorContainer)) return false;
    const range = selection.getRangeAt(0).cloneRange();
    const chipAt = (node: Node): Element | null => (node instanceof Element ? node : node.parentElement)?.closest('[data-paste]') ?? null;
    const first = chipAt(range.startContainer);
    const last = chipAt(range.endContainer);
    if (first !== null) range.setStartBefore(first);
    if (last !== null) range.setEndAfter(last);
    if (chipText(range) === null) return false;
    range.deleteContents();
    selectRange(range);
    changed(readBox(root), false);
    return true;
  }
  const inputNow = useRef(beforeInput);
  inputNow.current = beforeInput;

  useEffect(() => {
    const root = editor.current;
    const run = (event: InputEvent): void => inputNow.current(event);
    root?.addEventListener('beforeinput', run);
    return () => root?.removeEventListener('beforeinput', run);
  }, []);

  function typeMark(mark: string): void {
    const root = editor.current;
    if (root === null) return;
    root.focus();
    const before = unitText(readBox(root)).slice(0, cursorOf(root));
    document.execCommand('insertText', false, before === '' || /\s$/.test(before) ? mark : ` ${mark}`);
  }

  function addFiles(given: readonly FilePart[]): void {
    const root = editor.current;
    const added = given.filter((file, index) => ![...filesRef.current, ...given.slice(0, index)].some((old) => old.path === file.path));
    if (added.length === 0) return;
    if (root === null) {
      saveDrafts();
      onLateFiles?.(added);
      return;
    }
    setFiles([...filesRef.current, ...added]);
    changed(readBox(root), false);
  }

  function removeFile(index: number): void {
    const root = editor.current;
    if (root === null) return;
    setFiles(filesRef.current.filter((_, place) => place !== index));
    changed(readBox(root), false);
  }

  function attaching(work: Promise<readonly FilePart[]>, given = 0): void {
    setUploads((count) => count + 1);
    void work
      .then(
        (files) => {
          if (files.length < given) setHeld(null);
          addFiles(files);
        },
        () => {
          setHeld(null);
          setNote('Not attached: the files cannot be read.');
        },
      )
      .finally(() => setUploads((count) => count - 1));
  }

  function attach(files: File[]): void {
    if (onAttach !== undefined && files.length > 0) attaching(onAttach(files), files.length);
  }

  function chipText(range: Range): string | null {
    const holder = document.createElement('div');
    holder.append(range.cloneContents());
    if (holder.querySelector('[data-paste]') === null) return null;
    return atomsOf(holder).map((atom) => (atom.node.nodeType === Node.TEXT_NODE ? (atom.node.textContent ?? '') : atom.node.nodeName === 'BR' ? '\n' : ((atom.node as HTMLElement).dataset.text ?? ''))).join('');
  }

  function copyOut(event: ClipboardEvent, cut: boolean): void {
    const root = editor.current;
    const selection = document.getSelection();
    if (root === null || selection === null || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const text = chipText(range);
    if (text === null) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', text);
    if (!cut) return;
    range.deleteContents();
    changed(readBox(root), false);
  }

  function dragOut(event: DragEvent): void {
    const selection = document.getSelection();
    dragged.current = null;
    if (selection === null || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const text = chipText(range);
    if (text === null || event.dataTransfer === null) return;
    event.dataTransfer.setData('text/plain', text);
    dragged.current = range.cloneRange();
  }

  function dropIn(event: DragEvent): boolean {
    const root = editor.current;
    const moved = dragged.current;
    dragged.current = null;
    if (root === null || moved === null) return false;
    event.preventDefault();
    const at = document.caretPositionFromPoint(event.clientX, event.clientY);
    if (at === null || !root.contains(at.offsetNode) || moved.isPointInRange(at.offsetNode, at.offset)) return true;
    const target = document.createRange();
    target.setStart(at.offsetNode, at.offset);
    const fragment = event.ctrlKey ? moved.cloneContents() : moved.extractContents();
    const first = fragment.firstChild;
    const last = fragment.lastChild;
    target.insertNode(fragment);
    if (first !== null && last !== null) {
      const range = document.createRange();
      range.setStartBefore(first);
      range.setEndAfter(last);
      selectRange(range);
    }
    changed(readBox(root), false);
    return true;
  }

  function expand(chip: HTMLElement): void {
    const root = editor.current;
    if (root === null) return;
    const text = document.createTextNode(chip.dataset.text ?? '');
    chip.replaceWith(text);
    const range = document.createRange();
    range.setStartAfter(text);
    range.collapse(true);
    selectRange(range);
    changed(readBox(root), false);
  }

  function send(now = false): boolean | void {
    const root = editor.current;
    if (root === null) return;
    const current = readBox(root);
    if (card && draftText(current.parts).trim() === '') return false;
    const broken = lineBreakAt(current.parts, current.cursor);
    if (broken !== null) {
      show({ parts: broken, cursor: current.cursor });
      return;
    }
    if (!canSend) return;
    if (uploads > 0) {
      setHeld({ now, text: wordsOf(current) });
      return;
    }
    if (pathMoves.holds(now)) return;
    const template = commands.find((command) => command.template !== undefined && `/${command.name}` === draftText(current.parts).trim())?.template;
    if (template !== undefined) {
      show(templated({ ...current, cursor: draftText(current.parts).length }, { mode: 'start', query: '', from: 0 }, template));
      return;
    }
    const clean = cleanHidden(current.parts);
    if (clean.removed > 0 && !cleaned.current) {
      cleaned.current = true;
      setNote(`Removed ${clean.removed} hidden character${clean.removed === 1 ? '' : 's'}`);
      show({ parts: clean.parts, cursor: current.cursor });
      return;
    }
    cleaned.current = false;
    setNote(null);
    dropSave();
    (now && onSendNow !== undefined ? onSendNow : onSend)({ parts: clean.parts, cursor: 0 });
    flushEdits(browse.current === null ? null : (browse.current.list[browse.current.index] ?? null));
    const waiting = endBrowse() ?? { parts: [], cursor: 0 };
    if (draftText(waiting.parts).trim() === '' && stash !== null && !sendKeepsStash) {
      show({ parts: [...stash], cursor: unitsOf({ parts: [...stash], cursor: 0 }).length });
      onStash(null);
    } else show(waiting);
  }

  const stashText = stash === null ? '' : draftText(stash).trim();

  const box = useKeyPart('Prompt box', {
    'prompt.send': (event) => (onButton(event) ? false : search !== null ? pickSearch(searchSelected) : menuOpen && !menuSoft ? pickRow(menuSelected, true) : touchFirst() ? false : send()),
    'prompt.menuDown': (event) =>
      onButton(event) ? false : search !== null ? moveSearch(Math.max(-1, searchSelected - 1)) : menuOpen ? selectRow(menuSelected + 1) : recall(1),
    'prompt.search': () => (search === null ? openSearch() : undefined),
    'prompt.stash': () => (search !== null ? setSearch({ ...search, scope: nextScope(search.scope, ofSession), selected: 0, row: undefined }) : putAside()),
    'prompt.complete': (event) => (menuOpen ? pickRow(menuSelected, false) : event.target === editor.current ? undefined : false),
    'prompt.slash': () => false,
    'prompt.mention': () => false,
    'prompt.pasteFiles': () => {
      if (onAttach === undefined) return false;
      void navigator.clipboard
        .read()
        .then((items) => Promise.all(items.flatMap((item) => item.types.filter((type) => type.startsWith('image/')).map(async (type) => new File([await item.getType(type)], `pasted.${type.slice(6)}`, { type })))))
        .then(attach)
        .catch(() => {});
    },
    'prompt.shell': () => false,
    'prompt.endShell': () => {
      const root = editor.current;
      if (root === null || !shellOn.current || draftText(readDraft(root).parts) !== '') return false;
      shellOn.current = false;
      setShell(false);
      changed(readBox(root), false);
    },
    'prompt.nextMode': (event) => (onRowKey === undefined || onButton(event) ? false : onRowKey('nextMode')),
    'prompt.modeMenu': () => (onRowKey === undefined ? false : onRowKey('mode')),
    'prompt.modelMenu': () => (onRowKey === undefined ? false : onRowKey('model')),
    'prompt.effortMenu': () => (onRowKey === undefined ? false : onRowKey('effort')),
    'prompt.sendNow': () => (onSendNow === undefined ? false : send(true)),
    'prompt.takeBack': (event) => {
      if (onButton(event)) return false;
      if (search !== null) return moveSearch(Math.min(searchRows.length - 1, searchSelected + 1));
      if (menuOpen) return selectRow(menuSelected - 1);
      const root = editor.current;
      if (upHint && empty && onUpToEdit !== undefined) return onUpToEdit();
      if (onTakeBack === undefined || root === null || browse.current !== null) return recall(-1);
      if (!onEdgeLine(root, true)) return false;
      onTakeBack();
    },
    'prompt.stop': () => {
      if (!running && empty && onRewindMenu !== undefined) {
        const now = Date.now();
        const second = now - lastEsc.current <= escEscMs;
        lastEsc.current = second ? 0 : now;
        if (!second) return false;
        return onRewindMenu();
      }
      lastEsc.current = 0;
      if (!running || (card && empty)) return false;
      onStopKey();
    },
    'prompt.clear': (event) => {
      if (search !== null || onButton(event)) return false;
      const selection = document.getSelection();
      if (selection !== null && !selection.isCollapsed) return false;
      const root = editor.current;
      const current = root === null ? null : readBox(root);
      const browsing = browse.current;
      if (current !== null && draftText(current.parts).trim() !== '' && (browsing === null || !sameText(current, browsing.list[browsing.index]?.parts ?? []))) onUnsent(current);
      if (browsing !== null) {
        forget();
        const waiting = endBrowse();
        if (waiting !== null) return display(waiting);
      }
      show({ parts: [], cursor: 0 });
    },
    'prompt.undo': () => (search !== null ? false : step(-1)),
    'prompt.redo': () => (search !== null ? false : step(1)),
    'prompt.pageUp': () => page(-1),
    'prompt.pageDown': () => page(1),
    'prompt.start': () => (empty ? bound?.(false) : false),
    'prompt.end': () => (empty ? bound?.(true) : false),
  });

  return (
    <div ref={box} data-testid="prompt-box" data-filled={empty ? undefined : ''} className={`relative flex flex-col gap-1.5 rounded-[3px] px-3 pt-2.5 pb-2 ${readOnly !== null ? 'border border-line2 bg-glass' : shell ? 'prompt-frame prompt-shell' : 'prompt-frame'}`} data-incognito={incognito || undefined}>
      <span aria-hidden="true" className="prompt-glow" />
      <span aria-hidden="true" className="prompt-ring" />
      <div ref={popups} className="contents">
        {search !== null && (
          <HistorySearch
            rows={searchRows}
            selected={searchSelected}
            scope={search.scope}
            query={search.query}
            draft={search.draft}
            onQuery={(value) => setSearch({ ...search, query: value, selected: 0, row: undefined })}
            onScope={(scope) => setSearch({ ...search, scope, selected: 0, row: undefined })}
            onPick={pickSearch}
            onHover={moveSearch}
            loading={searchEntries === null || searchMore}
            ofSession={ofSession}
          />
        )}
        {mentionWaits && (
          <div className="prompt-menu absolute right-0 bottom-full left-0 z-20 mb-1.5 rounded-[3px] border border-line2 bg-raised px-3 py-1.5 text-base shadow-(--shadow-float)">
            <Wait text="Reading the files and folders…" delay={0} />
          </div>
        )}
        {menuOpen && menuOn?.kind === 'mention' && <MentionMenu rows={mentionShown} selected={menuSelected} soft={menuSoft} onPick={(index) => pickRow(index, false)} onHover={selectRow} />}
        {menuOpen && menuOn?.kind === 'arg' && <ArgMenu name={menuOn.query.slot.name} rows={argShown} selected={menuSelected} soft={menuSoft} word={wordBox} onPick={(index) => pickRow(index, false)} onHover={selectRow} />}
        {menuOpen && menuOn?.kind === 'slash' && <SlashMenu rows={slashShown} selected={menuSelected} soft={menuSoft} footer={menuOn.all === true ? menuFooter : undefined} onPick={(index) => pickRow(index, false)} onHover={selectRow} {...(onDefinition === undefined ? {} : { onDefinition: definition })} />}
      </div>
      {stash !== null && (
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={unstash} title={`Put this text back in the box\n\n${stashText.slice(0, 600)}`} className="stash-chip flex max-w-full gap-1.5 self-start rounded-[3px] border border-line2 px-1.5 py-0.5 font-mono text-xs text-acc2 hover:bg-hover">
          Stashed
          <span aria-hidden="true" className="min-w-0 truncate text-faint">{stashText.slice(0, 400).replace(/\s+/g, ' ')}</span>
        </button>
      )}
      {upHint && empty && (
        <button type="button" data-testid="up-hint" onMouseDown={(event) => event.preventDefault()} onClick={() => onUpToEdit?.()} className="up-hint self-start font-mono text-xs text-faint hover:text-text">
          {phone ? 'Edit your last Prompt' : 'Press Up to edit your last Prompt'}
        </button>
      )}
      {uploads > 0 && <Wait text={held === null ? 'Attaching the files…' : 'Sends when the files are attached…'} className="font-mono text-sm" />}
      <PictureGroup>
      <FileStrip files={fileList} onRemove={removeFile} row />
      {pathPreviews && <PathStrip text={pathText} device={pathMoves.device} hot={hotPath} onHover={(key) => markPath(editor.current, key)} onPictures={showPictures} />}
      </PictureGroup>
      <div className="flex items-end gap-2">
        {shell && (
          <span data-testid="shell-label" className="self-start py-1.5 font-mono text-md font-bold text-acc">
            !
          </span>
        )}
        <div
          ref={editor}
          role="textbox"
          aria-label="Prompt"
          aria-multiline="true"
          contentEditable="plaintext-only"
          spellCheck={spellCheck}
          suppressContentEditableWarning
          onCompositionEnd={composed}
          onInput={(event) => {
            const { inputType, isComposing } = event.nativeEvent as InputEvent;
            const dropped = inputType === 'insertFromDrop';
            composing.current = isComposing === true;
            typed(dropped && draggedAway.current);
            draggedAway.current = inputType === 'deleteByDrag';
            if (dropped) pastedAt(event.currentTarget, droppedText.current, unitText(readBox(event.currentTarget)).indexOf(droppedText.current));
          }}
          onFocus={(event) => backToCursor(event.currentTarget)}
          onBlur={(event) => keepCursor(event.currentTarget)}
          onMouseMove={(event) => hoverText(event.clientX, event.clientY)}
          onMouseLeave={() => setHotPath(null)}
          onScroll={() => {
            const root = editor.current;
            const shown = root === null || root.clientHeight !== seenHeight.current ? null : caretShown(root);
            if (shown !== null) follow.current = shown;
            if (menuNow.current?.kind === 'arg') setMenu({ ...menuNow.current });
          }}
          onCopy={(event) => copyOut(event, false)}
          onCut={(event) => copyOut(event, true)}
          onPaste={(event) => {
            event.preventDefault();
            const text = lineFeeds(event.clipboardData.getData('text/plain'));
            if (text === '' || !event.clipboardData.types.includes('text/html')) attach([...event.clipboardData.files]);
            if (text !== '') pasteText(text);
          }}
          onDragOver={(event) => {
            if (onAttach !== undefined && event.dataTransfer.types.includes('Files')) event.preventDefault();
          }}
          onDragStart={(event) => dragOut(event.nativeEvent)}
          onDragEnd={() => (dragged.current = null)}
          onDrop={(event) => {
            if (dropIn(event.nativeEvent)) return;
            if (event.dataTransfer.files.length === 0) {
              droppedText.current = lineFeeds(event.dataTransfer.getData('text/plain'));
              return;
            }
            event.preventDefault();
            attach([...event.dataTransfer.files]);
          }}
          onClick={(event) => {
            const chip = (event.target as HTMLElement).closest<HTMLElement>('[data-paste]');
            if (chip !== null) expand(chip);
          }}
          data-bar={bar}
          data-section="prompt"
          data-hint={draft === null || !bare ? undefined : shell ? 'Run a command' : card === 'answer' ? 'Or answer in your own words' : phone ? 'Write a Prompt' : 'Write a Prompt  ·  / for commands  ·  @ for files'}
          style={cap === null ? undefined : { maxHeight: cap }}
          className="type-prose min-h-[44px] flex-1 overflow-y-auto px-0.5 py-1.5 whitespace-pre-wrap outline-none [overflow-wrap:anywhere]"
        />
      </div>
      <div className="@container/prompt">
      <div data-testid="prompt-line" data-two={(running && canSend && instead === undefined) || undefined} className="prompt-line">
        {phone ? (
          <AddButton onFiles={onPickFiles === undefined ? undefined : (from) => attaching(onPickFiles(from))} onMark={typeMark} onHistory={openSearch} onStash={empty ? undefined : putAside} />
        ) : onPickFiles !== undefined && (
          <button type="button" aria-label="Attach files" title="Attach files" onMouseDown={(event) => event.preventDefault()} onClick={() => attaching(onPickFiles())} className="line-button">
            <Icon name="plus" className="size-3.5" />
          </button>
        )}
        {row}
        <span className="line-space" />
        {side}
        {instead !== undefined ? (
          <button type="button" disabled={instead.off !== null} title={instead.off ?? undefined} onClick={instead.run} className="btn btn-primary">
            {instead.label}
          </button>
        ) : (
          <>
            {running && (
              <button type="button" aria-label="Stop" title={stopping ? 'Stopping…' : 'Stop'} aria-busy={stopping || undefined} onMouseDown={(event) => event.detail > 1 && event.preventDefault()} onClick={(event) => (event.detail > 1 || stopping || tooSoon() ? undefined : onStop())} className="btn btn-secondary line-end relative">
                <span className={stopping ? 'invisible' : undefined}>Stop</span>
                <Icon name="stop" className={`size-4 ${stopping ? 'invisible' : ''}`} />
                {stopping && (
                  <i className="absolute inset-0 grid place-items-center">
                    <Spinner />
                  </i>
                )}
              </button>
            )}
            {(!running || canSend) && (
              <button type="button" data-send aria-label="Send" title={sendOff ?? (sendKey === undefined ? 'Send' : `Send  ${sendKey}`)} disabled={!canSend} onMouseDown={(event) => !touchFirst() && event.preventDefault()} onClick={() => send()} className="btn btn-primary line-end">
                <span>Send</span>
                <Icon name="arrowUp" className="size-4" />
              </button>
            )}
          </>
        )}
      </div>
      </div>
      {recalled?.unsent === true && shownText.current === draftText(recalled.parts) && <span data-testid="unsent-mark" title="You wrote this Prompt and did not send it. Down goes back to the text of the box." className="font-mono text-xs text-acc2">unsent</span>}
      {entryDevice(recalled) !== null && <DeviceMark device={entryDevice(recalled) as string} />}
      {movesLate && paths !== undefined && <Wait delay={0} text={`Changing the paths for ${paths.name}…`} className="text-sm" />}
      {stays.length > 0 && paths !== undefined && <PathStays stays={stays} paths={paths} onAttach={attachStays} />}
      {(readOnly ?? note) !== null && <span className="prompt-note font-mono text-sm text-faint">{readOnly ?? note}</span>}
    </div>
  );
}
