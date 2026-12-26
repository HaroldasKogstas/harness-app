import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { ClientMessage } from '@harness/protocol';
import { accessOf, remoteAccess, remoteRoutes } from '@harness/protocol/remote-access';
import { extensionInnerFields, extensionPathFields, extensionRepoFields, extensionUrlFields, messagePathFields, namedPathFields, placePathFields, routeInnerFields, routeNamedFields, routePathFields, routeRepoFields } from '../server/src/devices/paths.ts';

const placeName = /^(paths?|files?|folders?|dirs?|to|from|target|dest|urls?|root|cwd|projects?|repos?|location)$|(Paths?|Files?|Folders?|Dirs?|Directory|Directories)$/;

type Json = {
  type?: string | string[];
  properties?: Record<string, Json>;
  items?: Json | Json[];
  prefixItems?: Json[];
  anyOf?: Json[];
  oneOf?: Json[];
  allOf?: Json[];
  additionalProperties?: Json | boolean;
  $ref?: string;
  enum?: unknown[];
  const?: unknown;
  $defs?: Record<string, Json>;
};

const takesText = (node: Json): boolean => {
  if (node.enum !== undefined || node.const !== undefined) return false;
  if (node.type === undefined) return node.properties === undefined && node.items === undefined && node.anyOf === undefined && node.oneOf === undefined && node.allOf === undefined && node.$ref === undefined;
  return node.type === 'string' || (Array.isArray(node.type) && node.type.includes('string'));
};

function placeFields(schema: z.ZodType, skip: readonly string[] = []): string[] {
  const root = z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input', cycles: 'ref' }) as Json;
  const found = new Set<string>();
  const seen = new Set<Json>();
  const walk = (node: Json, at: readonly string[], name: string | null): void => {
    if (node.$ref !== undefined) {
      const target = root.$defs?.[node.$ref.replace('#/$defs/', '')];
      if (target !== undefined && !seen.has(target)) {
        seen.add(target);
        walk(target, at, name);
      }
      return;
    }
    if (name !== null && placeName.test(name) && takesText(node)) found.add(at.join('.'));
    for (const option of [...(node.anyOf ?? []), ...(node.oneOf ?? []), ...(node.allOf ?? [])]) walk(option, at, name);
    for (const item of [...(Array.isArray(node.items) ? node.items : node.items === undefined ? [] : [node.items]), ...(node.prefixItems ?? [])]) walk(item, at, name);
    for (const [key, value] of Object.entries(node.properties ?? {})) if (at.length > 0 || !skip.includes(key)) walk(value, [...at, key], key);
    if (typeof node.additionalProperties === 'object') walk(node.additionalProperties, [...at, '*'], name);
  };
  walk(root, [], null);
  return [...found];
}

const own = <T>(table: Partial<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);

const revision = 'a revision or a branch name, which git reads as a ref';

const exempt: Record<string, string> = {
  'client:project-group:action.project': 'the key of a Project in a Project group of the side store; it opens no file',
  'client:project-join:project': 'the key of a Project of another PC in the side store; it opens no file',
  'client:set-mark:target.project': 'the key of a Project Mark in the side store; it opens no file',
  'client:chat-jump:target': 'the ID of a row of the chat view',
  'client:chat-ask-close:target': 'the ID of a question in the chat view; it opens no file',
  'client:device-ticket:folder': 'a folder of the other PC that this PC only puts into the address of the remote window; the other PC checks it when its remote window sends tab-new-session',
  'client:path-moves:from.folder': 'the start of the paths that change; each file passes the rule before a look at the disk',
  'client:path-moves:to.folder': 'the start of the paths that change; each file passes the rule before a look at the disk',
  'client:open-remote:folder': 'a folder of the other PC that this PC only keeps in the state of the remote Tab; the other PC checks it when its remote window sends tab-new-session',
  'agents:watch:session:key': 'a Session ID',
  'agents:watch:look:key': 'a Session ID',
  'inbox:watch:view:key': 'the filters, the size, and the sort of the Inbox list; its Project folders only filter the rows, and they open no file',
  'flame-chart:watch:turn:key': 'a Session and turn ID',
  'system-monitor:watch:state:key': 'the ID of a monitor Module',
  'diff-review:saveComment:comment.path': 'the name of the changed file that a comment is about; it opens no file',
  'inbox:alerted:file': 'the name of the sound file that played, only for the log',
  'search:list:filters.projects': 'Project keys that filter the rows of the search index; they open no file',
  'search:remember:filters.projects': 'Project keys that filter the rows of the search index; they open no file',
  'storage:remember:project': 'the Project key that the Storage page remembers; it opens no file',
  'git:setDialogMemory:patchFolder': 'a default folder that a dialog remembers; the action that uses it passes the rule',
  'git:setDialogMemory:cloneFolder': 'a default folder that a dialog remembers; the action that uses it passes the rule',
  'git:commandSave:command.url': 'a custom command needs the share terminal, which runs programs anyway',
  'git:commandRun:target.file': 'a custom command needs the share terminal, which runs programs anyway',
  'git:changedFiles:spec.from': revision,
  'git:changedFiles:spec.to': revision,
  'git:fileDiff:spec.from': revision,
  'git:fileDiff:spec.to': revision,
  'git:patchSave:spec.from': revision,
  'git:patchSave:spec.to': revision,
  'git:patchText:spec.from': revision,
  'git:patchText:spec.to': revision,
  'git:explainWithClaude:spec.from': revision,
  'git:explainWithClaude:spec.to': revision,
  'git:branchCreate:from': revision,
  'git:branchRename:from': revision,
  'git:branchRename:to': revision,
  'git:reset:to': revision,
  'git:resetPlan:to': revision,
  'git:resetPlan:from': revision,
  'git:checkoutLosses:to': revision,
  'git:worktreeAdd:from': revision,
  'git:rebasePlan:from': revision,
  'git:history:from': revision,
  'git:submoduleCommits:from': revision,
  'git:submoduleCommits:to': revision,
  'git:commitCount:from': revision,
  'git:commitCount:to': revision,
  'git:lean:target': revision,
};

test('the page state of a tab-page, tab-page-state, or pane message is free-form, so the place table names its three folder keys by name for each page', () => {
  for (const [kind, at] of [['tab-page', 'page.state'], ['tab-page-state', 'state'], ['pane', 'state.value']] as const) expect(own(placePathFields, kind)).toEqual(['folder', 'worktreeFolder', 'extraFolders'].map((key) => `${at}.${key}`));
});

test('each place-like field of each client message, Extension action, Extension watch, and route is in a path table or in the exemption list with its reason', async () => {
  const unlisted: string[] = [];
  const used = new Set<string>();
  const verdict = (id: string, listed: readonly string[], field: string): void => {
    if (listed.includes(field)) return;
    const name = `${id}:${field}`;
    if (Object.hasOwn(exempt, name)) used.add(name);
    else unlisted.push(name);
  };
  for (const option of ClientMessage.options) {
    const kind = (z.toJSONSchema(option, { unrepresentable: 'any', io: 'input' }) as Json).properties?.type?.const as string;
    if (own(remoteAccess, kind) === 'never') continue;
    const listed = [...(own(messagePathFields, kind) ?? []), ...(own(namedPathFields, kind) ?? []), ...(own(placePathFields, kind) ?? [])];
    for (const field of placeFields(option, ['type'])) verdict(`client:${kind}`, listed, field);
  }
  const root = path.join(import.meta.dirname, '..', 'extensions');
  for (const name of fs.readdirSync(root).filter((entry) => fs.existsSync(path.join(root, entry, 'shared.ts')))) {
    const { shared } = (await import(pathToFileURL(path.join(root, name, 'shared.ts')).href)) as { shared: { actions?: Record<string, { input: z.ZodType }>; data?: Record<string, { scope: string }> } };
    const repos = own(extensionRepoFields, name);
    for (const [action, spec] of Object.entries(shared.actions ?? {})) {
      if (accessOf({ type: 'ext-call', call: 0, extension: name, action, input: null }) === 'never') continue;
      const listed = [...(own(own(extensionInnerFields, name) ?? {}, action) ?? []), ...(own(own(extensionPathFields, name) ?? {}, action) ?? []), ...(repos?.every ?? []), ...(own(repos?.actions ?? {}, action) ?? []), ...(own(own(extensionUrlFields, name) ?? {}, action) ?? [])];
      for (const field of placeFields(spec.input)) verdict(`${name}:${action}`, listed, field);
    }
    for (const [data, spec] of Object.entries(shared.data ?? {})) if (spec.scope === 'key') verdict(`${name}:watch:${data}`, repos?.watchKey === true ? ['key'] : [], 'key');
  }
  const queries: Record<string, readonly string[]> = {
    '/attachment': ['path', 'owner'],
    '/tool-media': ['session', 'tool', 'index'],
    '/tool-file': ['session', 'tool', 'index'],
    '/prompt-media': ['session', 'line', 'index'],
    '/chat-file': ['session', 'path'],
    '/path-preview': ['path'],
    '/git-blob': ['folder', 'rev', 'path', 'lfs', 'file'],
  };
  for (const [route, access] of Object.entries(remoteRoutes)) if (access !== 'never' && access !== 'window') expect(Object.hasOwn(queries, route), route).toBe(true);
  for (const [route, names] of Object.entries(queries)) for (const query of names.filter((item) => placeName.test(item))) verdict(`route:${route}`, [own(routePathFields, route), own(routeNamedFields, route), own(routeRepoFields, route), ...(own(routeInnerFields, route) ?? [])].filter((item): item is string => item !== undefined), query);
  expect(unlisted).toEqual([]);
  expect(Object.keys(exempt).filter((name) => !used.has(name))).toEqual([]);
});
