import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ClientMessage } from '@harness/protocol';
import { isOwnFile } from '@harness/protocol/incognito-folder';

export const routePathFields: Record<string, string> = { '/attachment': 'path' };

export const routeNamedFields: Record<string, string> = { '/chat-file': 'path', '/path-preview': 'path' };

export const routeRepoFields: Record<string, string> = { '/git-blob': 'folder' };

export const routeInnerFields: Record<string, readonly string[]> = { '/git-blob': ['path', 'file'] };

export const messagePathFields: Partial<Record<ClientMessage['type'], readonly string[]>> = {
  'path-kind': ['path'],
  mentions: ['folder'],
  'command-definition': ['folder'],
  'project-settings-load': ['project'],
  'send-prompt': ['draft.parts.path'],
  'send-now': ['draft.parts.path'],
  'save-draft': ['draft.parts.path'],
  unsent: ['draft.parts.path'],
  stash: ['parts.path'],
};

export const namedPathFields: Partial<Record<ClientMessage['type'], readonly string[]>> = { 'attach-mention': ['path'] };

export const placePathFields: Partial<Record<ClientMessage['type'], readonly string[]>> = {
  'tab-new-session': ['folder', 'worktreeFolder'],
  'folder-facts': ['folder'],
  'tab-page': ['page.state.folder', 'page.state.worktreeFolder', 'page.state.extraFolders'],
  'tab-page-state': ['state.folder', 'state.worktreeFolder', 'state.extraFolders'],
  pane: ['state.value.folder', 'state.value.worktreeFolder', 'state.value.extraFolders'],
  'launch-change': ['change.additionalDirectories'],
  'add-dir': ['folder'],
  'move-check': ['folder'],
  'move-run': ['folder'],
  'project-settings-save': ['project'],
  'start-command-run': ['project'],
  'terminal-open': ['folder'],
  'recent-commands': ['folder'],
  'recent-command-remove': ['folder'],
  'prompt-history': ['project'],
  'prompt-search': ['project'],
  unsent: ['project'],
  stash: ['project'],
  'project-order': ['projects'],
  'project-view': ['project'],
  'project-join': ['path'],
};

export const extensionPathFields: Record<string, Record<string, readonly string[]>> = {
  git: {
    saveFile: ['to'],
    clone: ['folder'],
    init: ['folder'],
    trustFolder: ['path'],
    worktreeAdd: ['folder'],
    worktreeRemove: ['path'],
    worktreePlan: ['path'],
    worktreeLock: ['path'],
    worktreeUnlock: ['path'],
    worktreeMove: ['path', 'to'],
    managerEdit: ['path'],
    patchSave: ['to'],
    patchApply: ['file'],
    patchCheck: ['file'],
    setRepoSettings: ['template'],
  },
  inbox: { soundFiles: ['folder'], soundChoices: ['folder'] },
};

export const extensionRepoFields: Record<string, { every: readonly string[]; actions: Record<string, readonly string[]>; watchKey: boolean }> = {
  git: { every: ['repo'], actions: { openRepo: ['path'], closeRepos: ['repos'], workspaceSave: ['repos'] }, watchKey: true },
};

export const extensionUrlFields: Record<string, Record<string, readonly string[]>> = {
  git: { clone: ['url'], remoteSave: ['url'], remoteTest: ['url'], submoduleRun: ['url'], setMarks: ['trackers.url'] },
};

export const extensionNamedPathFields: Record<string, Record<string, readonly string[]>> = {
  inbox: { soundFiles: ['pick'], soundChoices: ['pick'] },
};

export const extensionInnerFields: Record<string, Record<string, readonly string[]>> = {
  git: {
    ignore: ['untrack'],
    fileDiff: ['path', 'oldPath'],
    tree: ['path'],
    fileText: ['path'],
    saveFile: ['path'],
    stage: ['paths'],
    unstage: ['paths'],
    discard: ['paths'],
    discardPlan: ['paths'],
    untrack: ['paths'],
    applyLines: ['path', 'oldPath'],
    linesPatch: ['path', 'oldPath'],
    stashSave: ['paths'],
    resolveWith: ['paths'],
    markResolved: ['paths'],
    patchSave: ['paths'],
    patchText: ['paths'],
    fileReset: ['paths'],
    conflict: ['path'],
    conflictSides: ['path'],
    conflictEdits: ['paths'],
    conflictSave: ['path'],
    conflictPick: ['path'],
    conflictReset: ['path'],
    blame: ['path'],
    history: ['path'],
    lfsRun: ['paths'],
    submoduleRun: ['path', 'to'],
    submoduleCommits: ['path'],
    submodulePlan: ['path'],
    explainWithClaude: ['path'],
  },
};

export const extensionTopActions: Record<string, readonly string[]> = { git: ['tree', 'history', 'submoduleRun'] };

export const deniedNames: ReadonlySet<string> = new Set(['.ssh', '.gnupg', '.aws', '.git']);

const rootsMs = 10_000;

const devices = /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\..*)?$/i;

const valuesAt = (at: unknown, parts: readonly string[]): unknown[] => {
  if (Array.isArray(at)) return at.flatMap((item) => valuesAt(item, parts));
  const [part, ...rest] = parts;
  if (part === undefined) return [at];
  return typeof at === 'object' && at !== null && Object.hasOwn(at, part) ? valuesAt((at as Record<string, unknown>)[part], rest) : [];
};

const valuesOf = (input: unknown, fields: readonly string[]): string[] => fields.flatMap((field) => valuesAt(input, field.split('.')).filter((value): value is string => typeof value === 'string'));

export type MessagePaths = { read: string[]; named: string[]; place: string[]; repos: string[]; urls: string[]; inner: string[] };

const noPaths: MessagePaths = { read: [], named: [], place: [], repos: [], urls: [], inner: [] };

export const namesPaths = (paths: MessagePaths): boolean => Object.values(paths).some((list) => list.length > 0);

const own = <T>(table: Partial<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);

const idForm = /^[A-Za-z0-9_-]{1,200}$/;

export function pathsOf(message: ClientMessage): MessagePaths {
  if (message.type === 'ext-call') {
    const repos = own(extensionRepoFields, message.extension);
    const top = own(extensionTopActions, message.extension)?.includes(message.action) === true;
    return {
      ...noPaths,
      read: [
        ...valuesOf(message.input, own(own(extensionPathFields, message.extension) ?? {}, message.action) ?? []),
        ...valuesOf(message.input, own(own(extensionNamedPathFields, message.extension) ?? {}, message.action) ?? []).filter((value) => path.win32.isAbsolute(value)),
      ],
      repos: repos === undefined ? [] : valuesOf(message.input, [...repos.every, ...(own(repos.actions, message.action) ?? [])]),
      urls: valuesOf(message.input, own(own(extensionUrlFields, message.extension) ?? {}, message.action) ?? []),
      inner: valuesOf(message.input, own(own(extensionInnerFields, message.extension) ?? {}, message.action) ?? []).filter((value) => value !== '' || !top),
    };
  }
  if (message.type === 'agent-call') return { ...noPaths, place: valuesOf(message.input, ['folder', 'project', 'target']).filter((value) => /^[A-Za-z]:|[\\/]/.test(value.trim())) };
  if (message.type === 'ext-watch') {
    const key = message.sessionId;
    const keyed = own(extensionRepoFields, message.extension)?.watchKey === true && key !== undefined && key !== '' && !idForm.test(key);
    return { ...noPaths, repos: keyed ? [key] : [] };
  }
  return { ...noPaths, read: valuesOf(message, own(messagePathFields, message.type) ?? []), named: valuesOf(message, own(namedPathFields, message.type) ?? []), place: valuesOf(message, own(placePathFields, message.type) ?? []) };
}

export function pathsOfUrl(url: string): MessagePaths {
  const parsed = new URL(url, 'http://127.0.0.1');
  const given = (table: Record<string, string>): string[] => {
    const name = own(table, parsed.pathname);
    return name === undefined ? [] : parsed.searchParams.getAll(name);
  };
  const inner = own(routeInnerFields, parsed.pathname) ?? [];
  return { ...noPaths, read: given(routePathFields), named: given(routeNamedFields), repos: given(routeRepoFields), inner: inner.flatMap((name) => parsed.searchParams.getAll(name)) };
}

type NetworkPlaces = { home(text: string): string | null; peer(text: string): { device: string } | null; there(device: string, file: string): string | null };

export function previewPaths(url: string, network: NetworkPlaces | undefined, viewer: string | null): MessagePaths {
  const paths = pathsOfUrl(url);
  const { pathname, searchParams } = new URL(url, 'http://127.0.0.1');
  if (network === undefined || pathname !== '/path-preview') return paths;
  const device = searchParams.get('device');
  const asked = device === null ? paths.named : paths.named.map((file) => network.there(device, file) ?? '');
  return { ...paths, named: asked.flatMap((file) => (viewer !== null && network.peer(file)?.device === viewer ? [] : [network.home(file) ?? file])) };
}

export function innerForm(text: string): boolean {
  if (text.length === 0 || text.length > 1000 || /[\u0000-\u001f"*<>?|:]/.test(text) || /^[\\/]/.test(text)) return false;
  return text.split(/[\\/]/).every((part) => part !== '..' && !deniedNames.has(part.toLowerCase()) && !/~\d/.test(part) && !/[. ]$/.test(part.replace(/^\.$/, '')) && !devices.test(part));
}

export function networkUrl(text: string): boolean {
  if (text.length === 0 || text.length > 2000 || /[\u0000- \u007f\\]/.test(text) || text.includes('::') || text.startsWith('-')) return false;
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(text)?.[1]?.toLowerCase();
  if (scheme === undefined) return /^[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]*:.+$/.test(text);
  if (!['https', 'http', 'ssh', 'git'].includes(scheme)) return false;
  try {
    const url = new URL(text);
    return url.hostname !== '' && !url.hostname.startsWith('-') && !decodeURIComponent(url.username).startsWith('-');
  } catch {
    return false;
  }
}

export function pathForm(text: string): string | null {
  if (text.length === 0 || text.length > 1000 || /[\u0000-\u001f"*<>?|]/.test(text)) return null;
  const slashed = text.replaceAll('/', '\\');
  if (!/^[A-Za-z]:\\/.test(slashed) || slashed.indexOf(':', 2) !== -1) return null;
  const normal = path.win32.normalize(slashed);
  const parts = normal.split('\\').slice(1).filter((part) => part !== '');
  if (parts.some((part) => /~\d/.test(part) || part.endsWith('.') || part.endsWith(' ') || devices.test(part))) return null;
  return normal;
}

const key = (file: string): string => path.win32.normalize(file).toLowerCase().replace(/\\+$/, '');

export function inside(root: string, file: string): boolean {
  const base = key(root);
  const item = key(file);
  return item === base || item.startsWith(`${base}\\`);
}

export const deniedName = (file: string): boolean => key(file).split('\\').some((part) => deniedNames.has(part));

export type FileLinks = { lstat(file: string): Promise<{ isSymbolicLink(): boolean }>; readlink(file: string): Promise<string> };

const nodeLinks: FileLinks = { lstat: (file) => fs.promises.lstat(file), readlink: (file) => fs.promises.readlink(file) };

const linkHops = 40;

export async function realOf(file: string, links: FileLinks = nodeLinks): Promise<string | null> {
  const start = pathForm(file);
  if (start === null) return null;
  let [drive = '', ...rest] = start.split('\\').filter((part) => part !== '');
  let current = `${drive}\\`;
  let hops = 0;
  while (rest.length > 0) {
    const [part = '', ...after] = rest;
    const next = path.win32.join(current, part);
    let link: boolean;
    try {
      link = (await links.lstat(next)).isSymbolicLink();
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? pathForm(path.win32.join(next, ...after)) : null;
    }
    if (!link) {
      current = next;
      rest = after;
      continue;
    }
    hops += 1;
    if (hops > linkHops) return null;
    let target: string;
    try {
      target = await links.readlink(next);
    } catch {
      return null;
    }
    const resolved = pathForm(/^[A-Za-z]:/.test(target) ? target : path.win32.isAbsolute(target) ? '' : path.win32.join(current, target));
    if (resolved === null) return null;
    [drive = '', ...rest] = [...resolved.split('\\').filter((piece) => piece !== ''), ...after];
    current = `${drive}\\`;
  }
  return pathForm(current);
}

type Roots = { lexical: string[]; open: string[]; projects: string[]; closed: string[]; home: string[]; data: string[]; claude: string[]; spare: string[]; listed: ReadonlySet<string> };

export type RepoTop = (folder: string) => Promise<string | null>;

export type PathRule = { allowed(text: string): Promise<boolean>; namedAllowed(text: string): Promise<boolean>; placeAllowed(text: string): Promise<boolean>; repoAllowed(text: string): Promise<boolean>; check(paths: MessagePaths, control: boolean): Promise<boolean> };

export function createPathRule(options: {
  dataDir: string;
  claudeFolder: string;
  folders: () => Iterable<string | null | undefined>;
  temp?: string;
  home?: string;
  links?: FileLinks;
  repoTop?: RepoTop;
  now?: () => number;
}): PathRule {
  const links = options.links ?? nodeLinks;
  const now = options.now ?? Date.now;
  let cache: { at: number; roots: Promise<Roots> } | null = null;
  const tops = new Map<string, { at: number; top: Promise<string | null | false> }>();
  const realForm = async (file: string | null | undefined): Promise<string | null> => (typeof file === 'string' ? realOf(file, links) : null);
  const present = (files: Array<string | null>): string[] => files.filter((file): file is string => file !== null);
  const broad = (home: readonly string[], root: string): boolean => /^[a-z]:\\?$/i.test(root) || home.some((folder) => inside(root, folder));
  const listedNow = (): string[] => [...new Set([...options.folders()].filter((folder): folder is string => typeof folder === 'string').map((folder) => folder.trim()))];
  async function rootsNow(): Promise<Roots> {
    const homeFolder = options.home ?? os.homedir();
    const home = present([await realForm(homeFolder)]);
    const attachments = path.join(options.dataDir, 'attachments');
    const temp = options.temp ?? path.join(os.tmpdir(), 'claude');
    const appData = path.join(homeFolder, 'AppData');
    const folders = listedNow();
    const raw = present(folders.map((folder) => pathForm(folder))).filter((folder) => !broad(home, folder));
    const projects = present(await Promise.all(raw.map((folder) => realOf(folder, links)))).filter((folder) => !broad(home, folder));
    const open = present([pathForm(attachments), await realForm(attachments), pathForm(temp), await realForm(temp)]);
    const closed = present([options.dataDir, options.claudeFolder, appData].map((folder) => pathForm(folder))).concat(present(await Promise.all([options.dataDir, options.claudeFolder, appData].map((folder) => realForm(folder)))));
    const [data, claude, spare] = (await Promise.all([options.dataDir, options.claudeFolder, path.dirname(temp)].map((folder) => realForm(folder)))).map((folder) => present([folder])) as [string[], string[], string[]];
    return { lexical: [...raw, ...projects, ...open], open, projects, closed, home, data, claude, spare, listed: new Set(folders) };
  }
  const roots = (): Promise<Roots> => {
    if (cache === null || cache.at + rootsMs <= now()) cache = { at: now(), roots: rootsNow() };
    return cache.roots;
  };
  async function allowed(text: string): Promise<boolean> {
    const form = pathForm(text);
    if (form === null || deniedName(form)) return false;
    if (isOwnFile(options.dataDir, form)) return isOwnFile((await realForm(options.dataDir)) ?? options.dataDir, (await realOf(form, links)) ?? '');
    const reading = roots();
    let known = await reading;
    if (!known.lexical.some((root) => inside(root, form)) && listedNow().some((folder) => !known.listed.has(folder))) {
      if (cache?.roots === reading) cache = { at: now(), roots: rootsNow() };
      known = await roots();
    }
    if (!known.lexical.some((root) => inside(root, form))) return false;
    const real = await realOf(form, links);
    if (real === null || deniedName(real)) return false;
    if (known.open.some((root) => inside(root, real))) return true;
    return known.projects.some((root) => inside(root, real)) && !known.closed.some((root) => inside(root, real));
  }
  async function namedAllowed(text: string): Promise<boolean> {
    if (await allowed(text)) return true;
    const form = pathForm(text);
    if (form === null || deniedName(form)) return false;
    const real = await realOf(form, links);
    if (real === null || deniedName(real)) return false;
    const known = await roots();
    const below = (folder: string): string => key(real).slice(key(folder).length + 1);
    if (known.data.some((folder) => inside(folder, real))) return false;
    const claude = known.claude.find((folder) => inside(folder, real));
    if (claude !== undefined) return below(claude).startsWith('projects\\') || /\.(?:md|txt)$/i.test(real);
    if (known.spare.some((folder) => inside(folder, real))) return true;
    return !known.closed.some((folder) => inside(folder, real)) && !known.home.some((folder) => inside(folder, real) && below(folder).startsWith('.'));
  }
  async function placeAllowed(text: string): Promise<boolean> {
    const form = pathForm(text);
    if (form === null || deniedName(form)) return false;
    const real = await realOf(form, links);
    if (real === null || deniedName(real)) return false;
    const known = await roots();
    return known.open.some((root) => inside(root, real)) || !known.closed.some((root) => inside(root, real) || inside(root, form));
  }
  const topOf = (form: string): Promise<string | null | false> => {
    const id = key(form);
    const held = tops.get(id);
    if (held !== undefined && held.at + rootsMs > now()) return held.top;
    if (tops.size >= 500) tops.clear();
    const top = (options.repoTop?.(form) ?? Promise.resolve(null)).then(
      (found) => (found === null ? null : (pathForm(found) ?? false)),
      () => false as const,
    );
    tops.set(id, { at: now(), top });
    return top;
  };
  async function repoAllowed(text: string): Promise<boolean> {
    const form = pathForm(text);
    if (form === null || deniedName(form)) return false;
    const top = await topOf(form);
    if (top === false) return false;
    if (top === null) return allowed(form);
    const known = await roots();
    const realTop = await realOf(top, links);
    if (realTop === null || deniedName(realTop) || broad(known.home, realTop) || known.closed.some((root) => inside(root, realTop))) return false;
    if (await allowed(form)) return true;
    const real = await realOf(form, links);
    return real !== null && key(real) === key(realTop) && known.projects.some((root) => inside(realTop, root));
  }
  async function every(texts: readonly string[], test: (text: string) => Promise<boolean>): Promise<boolean> {
    for (const text of texts) if (!(await test(text))) return false;
    return true;
  }
  return {
    allowed,
    namedAllowed,
    placeAllowed,
    repoAllowed,
    check: async (paths, control) =>
      paths.urls.every(networkUrl) &&
      paths.inner.every(innerForm) &&
      (await every([...paths.read, ...(control ? [] : [...paths.named, ...paths.place])], allowed)) &&
      (!control || (await every(paths.named, namedAllowed))) &&
      (!control || (await every(paths.place, placeAllowed))) &&
      (await every(paths.repos, repoAllowed)),
  };
}
