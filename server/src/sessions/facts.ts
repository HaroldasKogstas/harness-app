import type { TranscriptLine } from '@harness/extension-api';
import { withoutReminders } from '../prompts/merge.ts';
import { callsOf, isPingLine, lostParent, newestUnder, replyGroupOf, type GroupLine, type GroupLookup } from '../transcript/rules.ts';

export type Facts = {
  hasLines: boolean;
  hasPrompt: boolean;
  entrypoint: string | null;
  startCwd: string | null;
  relocatedCwd: string | null;
  customTitle: string | null;
  aiTitle: string | null;
  firstPrompt: string | null;
  firstCommand: string | null;
  firstSkill: string | null;
  created: number | null;
  lastActivity: number | null;
  length: number;
  copiedFrom: { sessionId: string; point: string } | null;
};

type Node = { parent: string | null; order: number; sidechain: boolean; weight: 'prompt' | 'reply' | null; messageId?: string; command?: string; results?: string[]; aside?: true; ping?: true };

export type Tree = {
  nodes: Map<string, Node>;
  children: Map<string, string[]>;
  order: string[];
  byMessage: Map<string, string[]>;
  callMessage: Map<string, string>;
  resultLines: Map<string, string[]>;
  leaf?: string;
};

export type Read = {
  lines: readonly Omit<TranscriptLine, 'sidePath'>[];
  customTitles: readonly string[];
  aiTitles: readonly string[];
  relocatedCwd?: string;
  leaf?: string;
};

const nameLength = 200;
const commandName = /<command-name>([\s\S]*?)<\/command-name>/;
const commandArgs = /<command-args>([\s\S]*?)<\/command-args>/;

export const emptyFacts = (): Facts => ({ hasLines: false, hasPrompt: false, entrypoint: null, startCwd: null, relocatedCwd: null, customTitle: null, aiTitle: null, firstPrompt: null, firstCommand: null, firstSkill: null, created: null, lastActivity: null, length: 0, copiedFrom: null });

export const createTree = (): Tree => ({ nodes: new Map(), children: new Map(), order: [], byMessage: new Map(), callMessage: new Map(), resultLines: new Map() });

const textBlocks = (content: TranscriptLine['content']): string[] =>
  typeof content === 'string' ? [content] : (content ?? []).flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : []));

function cut(text: string): string {
  if (text.length <= nameLength) return text;
  const high = text.charCodeAt(nameLength - 1);
  return text.slice(0, high >= 0xd800 && high <= 0xdbff ? nameLength - 1 : nameLength);
}

function promptName(line: Read['lines'][number]): string | null {
  if (line.kind !== 'prompt') return null;
  const text = withoutReminders(
    textBlocks(line.content)
      .filter((item) => item.trim() !== '')
      .join('\n')
      .trim(),
  );
  return text === '' ? null : cut(text);
}

export function commandOf(line: Read['lines'][number]): string | null {
  if (line.kind !== 'command') return null;
  const text = textBlocks(line.content)[0] ?? '';
  const name = commandName.exec(text)?.[1]?.trim();
  if (name === undefined || name === '') return null;
  const args = commandArgs.exec(text)?.[1]?.trim() ?? '';
  return args === '' ? name : `${name} ${args}`;
}

const nonBlank = (title: string | null): string | null => {
  const trimmed = title?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

const shortLength = 60;
const leadingCommand = /^\/[\w.-]+(?::[\w.-]+)?(?=\s|$)/;

export const withoutCommand = (text: string): string => text.trim().replace(leadingCommand, '').trim();

export function shortName(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const prose = withoutCommand(flat);
  const rest = prose.split(' ').length < 3 ? flat : prose;
  const chars = Array.from(rest);
  if (chars.length <= shortLength) return rest;
  const head = chars.slice(0, shortLength + 1).join('');
  const space = head.lastIndexOf(' ');
  return `${space >= shortLength / 2 ? head.slice(0, space) : chars.slice(0, shortLength).join('')}…`;
}

const titleOf = (facts: Facts): string | null => nonBlank(facts.customTitle) ?? nonBlank(facts.aiTitle);

const fallbackOf = (facts: Facts): string | null => facts.firstSkill ?? facts.firstPrompt ?? facts.firstCommand;

const fewWords = 4;

export function namelessOf(facts: Facts): boolean {
  if (titleOf(facts) !== null) return false;
  if (facts.firstSkill !== null) return true;
  if (facts.firstPrompt === null) return facts.firstCommand !== null;
  return withoutCommand(facts.firstPrompt).split(/\s+/).filter((word) => word !== '').length < fewWords;
}

export const nameOf = (facts: Facts, made: string | null = null): string | null => {
  const fallback = fallbackOf(facts);
  return titleOf(facts) ?? nonBlank(made) ?? (fallback === null ? null : shortName(fallback));
};

export function longNameOf(facts: Facts, made: string | null = null): string | null {
  const fallback = fallbackOf(facts);
  if (titleOf(facts) !== null || nonBlank(made) !== null || fallback === null) return null;
  const text = cut(fallback.trim());
  return shortName(text) === text ? null : text;
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
};

function groupLookup(tree: Tree): GroupLookup {
  return {
    line(uuid) {
      const node = tree.nodes.get(uuid);
      if (node === undefined) return undefined;
      const line: GroupLine = { aside: node.aside === true, parent: node.parent, results: node.results ?? [] };
      if (node.weight === 'reply' && node.messageId !== undefined) line.messageId = node.messageId;
      return line;
    },
    messageOfCall: (id) => tree.callMessage.get(id),
    blocks: (message) => tree.byMessage.get(message) ?? [],
    results: (message) => [...tree.callMessage].filter(([, item]) => item === message).flatMap(([id]) => tree.resultLines.get(id) ?? []),
  };
}

function tipOf(tree: Tree): string | undefined {
  if (tree.leaf !== undefined && tree.nodes.has(tree.leaf)) {
    return newestUnder(replyGroupOf(tree.leaf, groupLookup(tree)), (uuid) => tree.children.get(uuid) ?? [], (uuid) => tree.nodes.get(uuid)?.order ?? -1);
  }
  return tree.order.findLast((uuid) => tree.nodes.get(uuid)?.sidechain !== true);
}

function lengthOf(tree: Tree): number {
  const chain = new Set<string>();
  const replies = new Set<string>();
  let prompts = 0;
  for (let at = tipOf(tree); at !== undefined && !chain.has(at); ) {
    const node = tree.nodes.get(at);
    if (node === undefined) break;
    chain.add(at);
    if (node.weight === 'prompt') prompts++;
    else if (node.weight === 'reply') replies.add(node.messageId ?? at);
    at = node.parent ?? undefined;
  }
  return prompts + replies.size;
}

function add(tree: Tree, line: Read['lines'][number]): boolean {
  if (tree.nodes.has(line.uuid)) return false;
  const weight = line.kind === 'prompt' || line.kind === 'reply' ? line.kind : null;
  const parent = lostParent(line, (uuid) => tree.nodes.has(uuid)) ? (tree.order.findLast((uuid) => tree.nodes.get(uuid)?.sidechain !== true) ?? null) : line.parent;
  const node: Node = { parent, order: tree.order.length, sidechain: line.isSidechain === true, weight };
  const command = commandOf(line);
  if (command !== null) node.command = command;
  if (weight === 'reply' && line.messageId !== undefined) {
    node.messageId = line.messageId;
    push(tree.byMessage, line.messageId, line.uuid);
    for (const id of callsOf(line, 'tool_use')) tree.callMessage.set(id, line.messageId);
  }
  if (line.kind === 'tool-result') {
    node.results = callsOf(line, 'tool_result');
    for (const id of node.results) push(tree.resultLines, id, line.uuid);
  }
  if (line.kind === 'attachment' || line.kind === 'queued-prompt' || line.kind === 'meta') node.aside = true;
  if (line.kind === 'prompt' || line.kind === 'user' ? isPingLine(line) : parent !== null && tree.nodes.get(parent)?.ping === true) node.ping = true;
  tree.nodes.set(line.uuid, node);
  tree.order.push(line.uuid);
  if (parent !== null) {
    const siblings = tree.children.get(parent);
    if (siblings === undefined) tree.children.set(parent, [line.uuid]);
    else siblings.push(line.uuid);
  }
  return true;
}

function copyOf(line: Read['lines'][number], sessionId: string): Facts['copiedFrom'] {
  if (line.forkedFrom !== undefined) return { sessionId: line.forkedFrom.sessionId, point: line.forkedFrom.messageUuid ?? line.uuid };
  return line.sessionId === undefined || line.sessionId === sessionId ? null : { sessionId: line.sessionId, point: line.uuid };
}

export function fold(facts: Facts, tree: Tree, read: Read, sessionId: string): void {
  for (const line of read.lines) {
    if (!add(tree, line)) continue;
    facts.hasLines = true;
    if (line.kind === 'prompt') facts.hasPrompt = true;
    facts.copiedFrom = copyOf(line, sessionId) ?? facts.copiedFrom;
    const time = Date.parse(line.timestamp ?? '');
    if (Number.isFinite(time)) {
      facts.created ??= time;
      if (tree.nodes.get(line.uuid)?.ping !== true) facts.lastActivity = time;
    }
    facts.entrypoint ??= line.entrypoint ?? null;
    facts.startCwd ??= line.cwd ?? null;
    if (line.kind === 'meta' && facts.firstPrompt === null) facts.firstSkill ??= tree.nodes.get(line.parent ?? '')?.command ?? null;
    facts.firstPrompt ??= promptName(line);
    facts.firstCommand ??= commandOf(line);
  }
  facts.customTitle = read.customTitles.at(-1) ?? facts.customTitle;
  facts.aiTitle = read.aiTitles.at(-1) ?? facts.aiTitle;
  facts.relocatedCwd = read.relocatedCwd ?? facts.relocatedCwd;
  tree.leaf = read.leaf ?? tree.leaf;
  facts.length = lengthOf(tree);
}
