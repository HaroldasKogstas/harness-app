import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cleanHidden, draftAtEnd, draftText, isLongPaste, isShell, lineFeeds, pasteLabel, withLineFeeds, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { FileStrip } from './chat/FileStrip.tsx';
import { PathStrip } from './chat/PathPreview.tsx';
import { picturePathsOf } from '@harness/protocol/file-refs';
import { Icon } from './icons.tsx';
import { ChatContext } from './chat/context.ts';
import { useKeyPart } from './keys.tsx';
import { usePopup } from './popups.ts';
import type { HistoryEntry, HistoryScope, SearchEntry } from '@harness/protocol/history';
import { found, HistorySearch, nextScope } from './HistorySearch.tsx';
import { commandMarks, completed, menuQuery, menuRows, SlashMenu, templated, type MenuCommand, type MenuQuery } from './SlashMenu.tsx';
import { argMarks, argQuery, argRows, argTaken, type ArgQuery } from './commandArgs.ts';
import { ArgMenu } from './ArgMenu.tsx';
import { mentioned, MentionMenu, mentionQuery, mentionRows, type MentionQuery } from './MentionMenu.tsx';
import { mentionPattern, type MentionItem } from '@harness/protocol/mentions';
import { Wait } from './Wait.tsx';
import { editorCap } from './promptHeight.ts';

const draftSaveMs = 500;

const savers = new Set<() => void>();

export function saveDrafts(): void {
  for (const save of savers) save();
}

const blank = (draft: Draft): boolean => /^!?$/.test(draftText(draft.parts).trim()) && !draft.parts.some((part) => part.kind === 'file');
const typingMs = 600;
const typedText = (draft: Draft): string => draft.parts.map((part) => (part.kind === 'text' ? part.text : '\n')).join('');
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
  chip.textContent = pasteLabel(id, text);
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
    selection.removeAllRanges();
    selection.addRange(saved);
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
  return { parts, cursor: withCursor ? cursorOf(root) : 0 };
}

function textNodes(text: string): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const found of text.matchAll(mentionPattern)) {
    const start = (found.index ?? 0) + (found[1] ?? '').length;
    const mention = found[2] ?? '';
    if (start > at) nodes.push(document.createTextNode(text.slice(at, start)));
    const pill = document.createElement('span');
    pill.dataset.mention = '';
    pill.className = 'mention-pill';
    pill.textContent = mention;
    nodes.push(pill);
    at = start + mention.length;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  return nodes;
}

export function renderDraft(root: HTMLElement, given: Draft): void {
  const draft = withLineFeeds(given);
  root.replaceChildren(...draft.parts.flatMap((part) => (part.kind === 'text' ? textNodes(part.text) : part.kind === 'paste' ? [chipOf(part.id, part.text)] : [])));
  const last = draft.parts.at(-1);
  if (last?.kind === 'text' && last.text.endsWith('\n')) {
    const end = document.createElement('br');
    end.dataset.end = '';
    root.append(end);
  }
  placeCursor(root, draft.cursor);
}

function placeCursor(root: HTMLElement, cursor: number): void {
  if (document.activeElement !== root) return;
  const selection = document.getSelection();
  if (selection === null) return;
  const range = document.createRange();
  let left = cursor;
  for (const atom of atomsOf(root)) {
    if (left <= atom.units && atom.node.nodeType === Node.TEXT_NODE) {
      range.setStart(atom.node, left);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    left -= atom.units;
    if (left <= 0) {
      range.setStartAfter(atom.node);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
  }
  range.selectNodeContents(root);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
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
  running?: boolean;
  spellCheck?: boolean;
  pathPreviews?: boolean;
  card?: boolean;
  onSend(draft: Draft): void;
  onStop?(): void;
  onStopKey?(): void;
  onSave(draft: Draft): void;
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
  onUnsent?(draft: Draft): void;
  searchEntries?: readonly SearchEntry[] | null;
  onSearch?(): void;
  stash?: readonly DraftPart[] | null;
  onStash?(parts: DraftPart[] | null): void;
  sendKeepsStash?: boolean;
  onRowKey?(key: 'nextMode' | 'mode' | 'model' | 'effort'): void;
  onAttach?(files: File[]): Promise<FilePart[]>;
  onPickFiles?(): Promise<FilePart[]>;
  mentions?: readonly MentionItem[] | null;
  onMentions?(): void;
  pasteInto?: { current: ((text: string) => void) | null };
  instead?: { label: string; off: string | null; run(): void };
  side?: ReactNode;
};

export function PromptBox({ draft, readOnly = null, running = false, spellCheck = true, pathPreviews = false, card = false, onSend, onStop = () => {}, onStopKey = onStop, onSave, onSendNow, onTakeBack, upHint = false, onUpToEdit, onRewindMenu, commands = [], menuAll = false, menuFooter, onMenuClose = () => {}, onDefinition, row, onRowKey, history: given = null, onUnsent: sendUnsent = () => {}, searchEntries = null, onSearch = () => {}, stash = null, onStash = () => {}, sendKeepsStash = false, mentions = null, onMentions = () => {}, pasteInto, instead, side, onAttach, onPickFiles }: PromptBoxProps) {
  const editor = useRef<HTMLDivElement>(null);
  const popups = useRef<HTMLDivElement>(null);
  const shellOn = useRef(false);
  const filesRef = useRef<FilePart[]>([]);
  const [fileList, setFileList] = useState<FilePart[]>([]);
  const [shell, setShell] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [pathText, setPathText] = useState('');
  const pictures = useRef<ReadonlySet<string>>(new Set());
  const [hotPath, setHotPath] = useState<string | null>(null);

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
    setFiles(all.parts.filter((part): part is FilePart => part.kind === 'file'));
    const draft = { ...all, parts: all.parts.filter((part) => part.kind !== 'file') };
    setPathText(typedText(draft));
    const first = draft.parts[0];
    const on = isShell(draft.parts);
    shellOn.current = on;
    setShell(on);
    if (!on || first?.kind !== 'text') renderDraft(root, draft);
    else renderDraft(root, { parts: first.text.length > 1 ? [{ kind: 'text', text: first.text.slice(1) }, ...draft.parts.slice(1)] : draft.parts.slice(1), cursor: Math.max(0, draft.cursor - 1) });
    paint();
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

  function typed(): void {
    const root = editor.current;
    if (root === null) return;
    const raw = readDraft(root);
    if ((!shellOn.current && draftText(raw.parts) === '!') || draftText(raw.parts).includes('\r')) renderBox(root, readBox(root));
    changed(readBox(root), true);
  }
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<{ draft: Draft; save(draft: Draft): void } | null>(null);

  function saveLater(next: Draft): void {
    const waiting = pending.current !== null;
    pending.current = { draft: next, save: onSave };
    if (!waiting) saveTimer.current = setTimeout(saveNow, draftSaveMs);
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
  const history = useRef<{ drafts: Draft[]; index: number; at: number }>({ drafts: [], index: -1, at: 0 });
  const cleaned = useRef(false);
  const loaded = useRef(false);
  const [query, setQuery] = useState<MenuQuery | null>(null);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [mention, setMention] = useState<{ query: MentionQuery; selected: number; dismissed: boolean } | null>(null);
  const [arg, setArg] = useState<{ query: ArgQuery; selected: number; dismissed: boolean } | null>(null);
  const browse = useRef<{ list: readonly HistoryEntry[]; index: number; waiting: Draft; edits: Map<number, Draft> } | null>(null);
  const [search, setSearch] = useState<{ query: string; scope: HistoryScope; selected: number; draft: string } | null>(null);
  const [recalled, setRecalled] = useState<HistoryEntry | null>(null);
  const [kept, setKept] = useState<{ from: readonly HistoryEntry[] | null; entries: HistoryEntry[] }>({ from: null, entries: [] });
  const entries = given === null && kept.entries.length === 0 ? null : [...(kept.from === given ? kept.entries : []), ...(given ?? [])];
  const onUnsent = (draft: Draft): void => {
    sendUnsent(draft);
    setKept((old) => ({ from: given, entries: [{ parts: draft.parts, sessionId: null, time: Date.now(), unsent: true }, ...(old.from === given ? old.entries : [])] }));
  };
  const [note, setNote] = useState<string | null>(null);
  const [empty, setEmpty] = useState(true);
  const lastEsc = useRef(0);
  const { prompt, drop, page } = useContext(ChatContext);
  const canSend = readOnly === null && !empty;

  function changed(next: Draft, typing: boolean): void {
    const now = Date.now();
    const record = history.current;
    if (typing && record.index >= 0 && now - record.at < typingMs) record.drafts[record.index] = next;
    else {
      record.drafts = [...record.drafts.slice(0, record.index + 1), next];
      record.index = record.drafts.length - 1;
    }
    record.at = typing ? now : 0;
    setPathText(typedText(next));
    paint();
    setEmpty(blank(next));
    const slash = menuQuery(next);
    setQuery(slash);
    setSelected(0);
    setDismissed(false);
    const asked = slash === null ? mentionQuery(next) : null;
    if (asked !== null && asked.from !== mention?.query.from) onMentions();
    setMention(asked === null ? null : { query: asked, selected: 0, dismissed: asked.from === mention?.query.from && mention.dismissed });
    const argAsked = slash === null && !shellOn.current ? argQuery(next, commands) : null;
    setArg(argAsked === null ? null : { query: argAsked, selected: 0, dismissed: argAsked.from === arg?.query.from && arg.dismissed });
    const browsing = browse.current;
    if (browsing !== null && browsing.index >= 0) {
      browsing.edits.set(browsing.index, next);
      return;
    }
    saveLater(next);
  }

  function display(next: Draft): void {
    const root = editor.current;
    if (root === null) return;
    renderBox(root, next);
    setEmpty(blank(next));
    setQuery(null);
    setMention(null);
    setArg(null);
  }

  const unitsOf = (draft: Draft): string => draft.parts.map((part) => (part.kind === 'text' ? part.text : ' ')).join('');
  const sameText = (a: Draft, b: readonly DraftPart[]): boolean => draftText(a.parts) === draftText(b);

  function recall(by: number): boolean {
    const root = editor.current;
    const list = browse.current?.list ?? entries ?? [];
    if (root === null) return false;
    if (!onEdgeLine(root, by < 0)) return false;
    const current = readBox(root);
    const state = browse.current ?? { list, index: -1, waiting: current, edits: new Map<number, Draft>() };
    if (state.index >= 0) state.edits.set(state.index, current);
    const index = state.index - by;
    if (by > 0 && browse.current === null) return false;
    if (index >= list.length) return list.length > 0;
    state.index = index;
    if (index === -1) {
      browse.current = null;
      setRecalled(null);
      display(state.waiting);
      return true;
    }
    browse.current = state;
    const entry = list[index] as HistoryEntry;
    const shown = state.edits.get(index) ?? { parts: entry.parts, cursor: 0 };
    display({ parts: shown.parts, cursor: by < 0 ? unitsOf(shown).length : 0 });
    setRecalled(entry);
    return true;
  }

  function endBrowse(sentIndex: number | null): Draft | null {
    const state = browse.current;
    if (state === null) return null;
    for (const [index, edited] of state.edits) {
      const entry = state.list[index];
      if (index !== sentIndex && entry !== undefined && !sameText(edited, entry.parts) && draftText(edited.parts).trim() !== '') onUnsent(edited);
    }
    browse.current = null;
    setRecalled(null);
    return state.waiting;
  }

  const rows = menuRows(commands, dismissed ? null : query, menuAll);
  const menuOpen = rows.length > 0 && search === null;
  const mentionShown = menuOpen || search !== null || mention === null || mention.dismissed ? [] : mentionRows(mentions ?? [], mention.query);
  const mentionOpen = mentionShown.length > 0;
  const mentionWaits = !menuOpen && search === null && mention !== null && !mention.dismissed && mentions === null;
  const mentionSelected = Math.min(mention?.selected ?? 0, mentionShown.length - 1);
  const moveMention = (by: number): void => setMention((old) => (old === null ? null : { ...old, selected: Math.max(0, Math.min(mentionShown.length - 1, mentionSelected + by)) }));
  const argShown = menuOpen || mentionOpen || mentionWaits || search !== null || arg === null || arg.dismissed ? [] : argRows(arg.query);
  const argOpen = argShown.length > 0;
  const argSelected = Math.min(arg?.selected ?? 0, argShown.length - 1);
  const moveArg = (by: number): void => setArg((old) => (old === null ? null : { ...old, selected: Math.max(0, Math.min(argShown.length - 1, argSelected + by)) }));

  function pickArg(index: number): void {
    const root = editor.current;
    const value = argShown[index];
    if (root === null || value === undefined || arg === null) return;
    show(argTaken(readBox(root), arg.query, value));
  }

  function pickMention(index: number): void {
    const root = editor.current;
    const item = mentionShown[index];
    if (root === null || item === undefined || mention === null) return;
    show(mentioned(readBox(root), mention.query, item));
  }
  const searchRows = search === null ? [] : found(searchEntries ?? [], search.scope, search.query);
  const searchSelected = search === null ? -1 : Math.min(search.selected, searchRows.length - 1);

  function openSearch(): void {
    const root = editor.current;
    onSearch();
    setSearch({ query: '', scope: 'all', selected: 0, draft: draftText((browse.current?.waiting ?? (root === null ? null : readBox(root, false)))?.parts ?? []) });
  }

  function closeSearch(): void {
    setSearch(null);
    editor.current?.focus();
  }

  usePopup(
    search !== null
      ? closeSearch
      : menuOpen
        ? () => {
            setDismissed(true);
            onMenuClose();
          }
        : mentionOpen
          ? () => setMention((old) => old && { ...old, dismissed: true })
          : argOpen
            ? () => setArg((old) => old && { ...old, dismissed: true })
            : null,
    () => (search !== null ? [popups.current] : [popups.current, editor.current, document.querySelector('[role="menu"][aria-label="Command menu"]')]),
  );

  function pickSearch(index: number): void {
    const root = editor.current;
    const entry = searchRows[index];
    closeSearch();
    if (root === null) return;
    if (entry === undefined) {
      const waiting = endBrowse(null);
      if (waiting !== null) display(waiting);
      return;
    }
    const current = readBox(root);
    const waiting = endBrowse(null) ?? current;
    browse.current = { list: searchRows, index, waiting, edits: new Map() };
    display({ parts: entry.parts, cursor: unitsOf({ parts: entry.parts, cursor: 0 }).length });
    setRecalled(entry);
  }

  function unstash(): void {
    const root = editor.current;
    if (root === null || stash === null) return;
    const current = readBox(root);
    const browsing = browse.current;
    if (browsing !== null) browsing.edits.delete(browsing.index);
    if (draftText(current.parts).trim() !== '' && (browsing === null || !sameText(current, browsing.list[browsing.index]?.parts ?? []))) onUnsent(current);
    endBrowse(null);
    show({ parts: [...stash], cursor: unitsOf({ parts: [...stash], cursor: 0 }).length });
    onStash(null);
  }

  function pick(index: number, run: boolean): void {
    const root = editor.current;
    const row = rows[index];
    if (root === null || row === undefined) return;
    const asked = query ?? { mode: 'start' as const, query: '', from: 0 };
    show(row.template === undefined ? completed(readBox(root), asked, row.name) : templated(readBox(root), asked, row.template));
    onMenuClose();
    if (run && asked.mode === 'start' && row.directive !== true && row.template === undefined) send();
  }

  function definition(index: number, at: { x: number; y: number } | null): void {
    const root = editor.current;
    const row = rows[index];
    if (root === null || row === undefined || onDefinition === undefined) return;
    const cursor = cursorOf(root);
    onDefinition(row, at, () => {
      if (!root.isConnected) return;
      root.focus();
      placeCursor(root, cursor);
      setDismissed(false);
    });
  }

  function show(next: Draft, typing = false): void {
    const root = editor.current;
    if (root === null) return;
    renderBox(root, next);
    changed(next, typing);
  }

  useLayoutEffect(() => {
    const root = editor.current;
    if (root === null) return;
    root.focus();
    if (draft === null) {
      saveNow();
      loaded.current = false;
      return;
    }
    dropSave();
    const typed = loaded.current ? [] : readBox(root, false).parts;
    loaded.current = true;
    const shown = typed.length === 0 ? draft : withTyped(draft, typed);
    renderBox(root, shown);
    history.current = { drafts: [shown], index: 0, at: 0 };
    setEmpty(blank(shown));
    if (shown !== draft) changed(shown, false);
  }, [draft]);

  const commandKey = commands.map((command) => `${command.skill ? '+' : ''}${command.name}`).join(' ');
  useEffect(paint, [commandKey]);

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
    savers.add(saveNow);
    window.addEventListener('pagehide', saveNow);
    window.addEventListener('beforeunload', saveNow);
    return () => {
      savers.delete(saveNow);
      window.removeEventListener('pagehide', saveNow);
      window.removeEventListener('beforeunload', saveNow);
      saveNow();
    };
  }, []);

  function step(by: number): void {
    const record = history.current;
    const next = record.drafts[record.index + by];
    if (next === undefined || editor.current === null) return;
    record.index += by;
    record.at = 0;
    renderBox(editor.current, next);
    setEmpty(blank(next));
    saveLater(next);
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
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
    changed(readBox(root), false);
  }

  function addFiles(added: readonly FilePart[]): void {
    const root = editor.current;
    if (root === null || added.length === 0) return;
    setFiles([...filesRef.current, ...added]);
    changed(readBox(root), false);
  }

  function removeFile(index: number): void {
    const root = editor.current;
    if (root === null) return;
    setFiles(filesRef.current.filter((_, place) => place !== index));
    changed(readBox(root), false);
  }

  function attaching(work: Promise<readonly FilePart[]>): void {
    setUploads((count) => count + 1);
    void work.then(addFiles).finally(() => setUploads((count) => count - 1));
  }

  function attach(files: File[]): void {
    if (onAttach !== undefined && files.length > 0) attaching(onAttach(files));
  }

  function expand(chip: HTMLElement): void {
    const root = editor.current;
    if (root === null) return;
    const text = document.createTextNode(chip.dataset.text ?? '');
    chip.replaceWith(text);
    const selection = document.getSelection();
    const range = document.createRange();
    range.setStartAfter(text);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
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
    const waiting = endBrowse(browse.current?.index ?? null) ?? { parts: [], cursor: 0 };
    if (draftText(waiting.parts).trim() === '' && stash !== null && !sendKeepsStash) {
      show({ parts: [...stash], cursor: unitsOf({ parts: [...stash], cursor: 0 }).length });
      onStash(null);
    } else show(waiting);
  }

  const box = useKeyPart('Prompt box', {
    'prompt.send': () => (search !== null ? pickSearch(searchSelected) : menuOpen ? pick(selected, true) : mentionOpen ? pickMention(mentionSelected) : argOpen ? pickArg(argSelected) : send()),
    'prompt.menuDown': () =>
      search !== null ? setSearch({ ...search, selected: Math.max(-1, searchSelected - 1) }) : menuOpen ? setSelected((index) => Math.min(rows.length - 1, index + 1)) : mentionOpen ? moveMention(1) : argOpen ? moveArg(1) : recall(1),
    'prompt.search': () => (search === null ? openSearch() : undefined),
    'prompt.stash': () => {
      if (search !== null) return setSearch({ ...search, scope: nextScope(search.scope), selected: 0 });
      const root = editor.current;
      if (root === null) return;
      const current = readBox(root);
      if (draftText(current.parts).trim() === '') return unstash();
      if (browse.current !== null) browse.current.edits.delete(browse.current.index);
      const waiting = endBrowse(null);
      onStash(current.parts);
      show(waiting ?? { parts: [], cursor: 0 });
    },
    'prompt.complete': () => (search === null && menuOpen ? pick(selected, false) : mentionOpen ? pickMention(mentionSelected) : argOpen ? pickArg(argSelected) : false),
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
    'prompt.nextMode': () => (onRowKey === undefined ? false : onRowKey('nextMode')),
    'prompt.modeMenu': () => (onRowKey === undefined ? false : onRowKey('mode')),
    'prompt.modelMenu': () => (onRowKey === undefined ? false : onRowKey('model')),
    'prompt.effortMenu': () => (onRowKey === undefined ? false : onRowKey('effort')),
    'prompt.sendNow': () => (onSendNow === undefined ? false : send(true)),
    'prompt.takeBack': () => {
      if (search !== null) return setSearch({ ...search, selected: Math.min(searchRows.length - 1, searchSelected + 1) });
      if (menuOpen) return setSelected((index) => Math.max(0, index - 1));
      if (mentionOpen) return moveMention(-1);
      if (argOpen) return moveArg(-1);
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
    'prompt.clear': () => {
      if (search !== null) return false;
      const selection = document.getSelection();
      if (selection !== null && !selection.isCollapsed) return false;
      const root = editor.current;
      const current = root === null ? null : readBox(root);
      const browsing = browse.current;
      if (current !== null && draftText(current.parts).trim() !== '' && (browsing === null || !sameText(current, browsing.list[browsing.index]?.parts ?? []))) onUnsent(current);
      if (browsing !== null) {
        browsing.edits.delete(browsing.index);
        const waiting = endBrowse(null);
        if (waiting !== null) return display(waiting);
      }
      show({ parts: [], cursor: 0 });
    },
    'prompt.undo': () => (search !== null ? false : step(-1)),
    'prompt.redo': () => (search !== null ? false : step(1)),
    'prompt.pageUp': () => page(-1),
    'prompt.pageDown': () => page(1),
  });

  return (
    <div ref={box} data-testid="prompt-box" data-filled={empty ? undefined : ''} className={`relative flex flex-col gap-1.5 rounded-[3px] px-3 pt-2.5 pb-2 ${readOnly !== null ? 'border border-line2 bg-glass' : shell ? 'prompt-frame prompt-shell' : 'prompt-frame'}`}>
      <span aria-hidden="true" className="prompt-glow" />
      <div ref={popups} className="contents">
        {search !== null && (
          <HistorySearch
            rows={searchRows}
            selected={searchSelected}
            scope={search.scope}
            query={search.query}
            draft={search.draft}
            onQuery={(value) => setSearch({ ...search, query: value, selected: 0 })}
            onScope={(scope) => setSearch({ ...search, scope, selected: 0 })}
            onPick={pickSearch}
            loading={searchEntries === null}
          />
        )}
        {mentionWaits && (
          <div className="absolute right-0 bottom-full left-0 mb-1.5 rounded-[3px] border border-line2 bg-raised px-3 py-1.5 text-[13px] shadow-(--shadow-float)">
            <Wait text="Reading the files and folders…" delay={0} />
          </div>
        )}
        {mentionOpen && <MentionMenu rows={mentionShown} selected={mentionSelected} onPick={pickMention} />}
        {argOpen && arg !== null && <ArgMenu name={arg.query.slot.name} rows={argShown} selected={argSelected} onPick={pickArg} onHover={(index) => setArg((old) => old && { ...old, selected: index })} />}
        {menuOpen && <SlashMenu rows={rows} selected={selected} footer={menuAll ? menuFooter : undefined} onPick={(index) => pick(index, false)} {...(onDefinition === undefined ? {} : { onDefinition: definition })} />}
      </div>
      {stash !== null && (
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={unstash} className="self-start rounded-[3px] border border-line2 px-1.5 py-0.5 font-mono text-[11px] text-acc2">
          Stashed
        </button>
      )}
      {upHint && empty && (
        <p data-testid="up-hint" className="font-mono text-[11px] text-faint">
          Up to edit
        </p>
      )}
      {uploads > 0 && <Wait text="Attaching the files…" className="font-mono text-[11.5px]" />}
      <FileStrip files={fileList} onRemove={removeFile} row />
      {pathPreviews && <PathStrip text={pathText} hot={hotPath} onHover={(key) => markPath(editor.current, key)} onPictures={showPictures} />}
      <div className="flex items-end gap-2">
        {shell && (
          <span data-testid="shell-label" className="self-start py-1.5 font-mono text-[14px] font-bold text-acc">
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
          onInput={typed}
          onMouseMove={(event) => hoverText(event.clientX, event.clientY)}
          onMouseLeave={() => setHotPath(null)}
          onBeforeInput={(event) => {
            const type = (event.nativeEvent as InputEvent).inputType;
            if (type === 'historyUndo' || type === 'historyRedo') {
              event.preventDefault();
              step(type === 'historyUndo' ? -1 : 1);
            }
          }}
          onPaste={(event) => {
            event.preventDefault();
            const text = lineFeeds(event.clipboardData.getData('text/plain'));
            if (text === '' || !event.clipboardData.types.includes('text/html')) attach([...event.clipboardData.files]);
            if (text === '') return;
            const root = editor.current;
            const same = root === null ? undefined : [...root.querySelectorAll<HTMLElement>('[data-paste]')].find((chip) => chip.dataset.text === text);
            if (same !== undefined) expand(same);
            else if (isLongPaste(text)) {
              const ids = root === null ? [] : [...root.querySelectorAll<HTMLElement>('[data-paste]')].map((chip) => Number(chip.dataset.paste));
              insert(chipOf(Math.max(0, ...ids) + 1, text));
            } else insert(document.createTextNode(text));
          }}
          onDragOver={(event) => {
            if (onAttach !== undefined && event.dataTransfer.types.includes('Files')) event.preventDefault();
          }}
          onDrop={(event) => {
            if (event.dataTransfer.files.length === 0) return;
            event.preventDefault();
            attach([...event.dataTransfer.files]);
          }}
          onClick={(event) => {
            const chip = (event.target as HTMLElement).closest<HTMLElement>('[data-paste]');
            if (chip !== null) expand(chip);
          }}
          style={cap === null ? undefined : { maxHeight: cap }}
          className="type-prose min-h-[44px] flex-1 overflow-y-auto px-0.5 py-1.5 whitespace-pre-wrap outline-none [overflow-wrap:anywhere]"
        />
      </div>
      <div className="@container/prompt flex items-center gap-2">
        {onPickFiles !== undefined && (
          <button type="button" aria-label="Attach files" title="Attach files" onMouseDown={(event) => event.preventDefault()} onClick={() => attaching(onPickFiles())} className="flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text">
            <Icon name="plus" className="size-3" />
          </button>
        )}
        {row}
        <span className="flex-1" />
        {side}
        {instead !== undefined ? (
          <button type="button" disabled={instead.off !== null} title={instead.off ?? undefined} onClick={instead.run} className="btn btn-primary">
            {instead.label}
          </button>
        ) : (
          <>
            {running && (
              <button type="button" onClick={onStop} className="btn btn-secondary">
                Stop
              </button>
            )}
            {(!running || canSend) && (
              <button type="button" data-send disabled={!canSend} onClick={() => send()} className="btn btn-primary">
                Send
              </button>
            )}
          </>
        )}
      </div>
      {recalled?.unsent === true && <span data-testid="unsent-mark" className="font-mono text-[11px] text-acc2">unsent</span>}
      {(readOnly ?? note) !== null && <span className="font-mono text-[11.5px] text-faint">{readOnly ?? note}</span>}
    </div>
  );
}
