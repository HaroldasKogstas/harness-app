import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRemotePath } from '@harness/protocol/executables';
import { bareRefsOf } from '@harness/protocol/file-refs';
import { isNetworkPath } from '@harness/protocol/network-paths';

export type FileRef = { key: string; via: 'link' | 'code' | 'text' | 'name' };

export type RefTarget = { path: string; line: number | null };

export type Found = { size: number; mtime: number; folder: boolean };

const markdownLink = /\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+["'(][^)]*)?\)/g;
const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\1[^\n]*(?=\n|$)|$)/gm;
const codeSpan = /(?<!`)(`+)(?!`)([\s\S]+?)(?<!`)\1(?!`)/g;
const drivePath = /^[A-Za-z]:[\\/]/;
const cacheMs = 2000;
const cacheMax = 5000;
const cache = new Map<string, { at: number; found: Found | null }>();
const repos = new Map<string, string>();

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const codeText = (raw: string): string => {
  const text = raw.replaceAll('\n', ' ');
  return text.length > 2 && text.startsWith(' ') && text.endsWith(' ') && text.trim() !== '' ? text.slice(1, -1) : text;
};

const unquoted = (text: string): string => /^(["'])(.+)\1$/.exec(text)?.[2] ?? text;

function withLine(text: string): RefTarget {
  const match = /^(.+?)(?::(\d+)(?:[:-]\d+)?|#L(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)$/.exec(text);
  return match === null || /^[A-Za-z]$/.test(match[1] ?? '') ? { path: text, line: null } : { path: match[1] ?? text, line: Number(match[2] ?? match[3]) };
}

export type Env = Readonly<Record<string, string | undefined>>;

const envPath = /^(?:%([A-Za-z_]\w*)%|\$env:([A-Za-z_]\w*)|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*))(?=[\\/]|$)(.*)$/i;
const bashPath = /^\/(?:([A-Za-z])|(tmp))(?=\/|$)(.*)$/;

function valueOf(env: Env, name: string): string | undefined {
  const upper = name.toUpperCase();
  return Object.entries(env).find(([key]) => key.toUpperCase() === upper)?.[1];
}

function expanded(body: string, home: string, env: Env): string | null | undefined {
  const named = envPath.exec(body);
  if (named !== null) {
    const bash = named[3] ?? named[4];
    const name = named[1] ?? named[2] ?? bash ?? '';
    const value = valueOf(env, name) ?? (bash !== undefined && name === 'HOME' ? home : undefined);
    return value !== undefined && drivePath.test(value) ? path.win32.join(value, named[5] ?? '') : null;
  }
  const bash = bashPath.exec(body);
  if (bash === null || (bash[1] !== undefined && bash[3] === '')) return undefined;
  const base = bash[1] !== undefined ? `${bash[1].toUpperCase()}:\\` : valueOf(env, 'TEMP');
  return base !== undefined && drivePath.test(base) ? path.win32.join(base, bash[3] ?? '') : null;
}

function pathLike(key: string): boolean {
  const body = withLine(unquoted(key.trim())).path;
  if (body.length > 400 || /[\n<>|*?"]/.test(body) || /^\.+$/.test(body) || (/:\/\//.test(body) && !/^file:\/\/\//i.test(body))) return false;
  if (drivePath.test(body) || /^file:/i.test(body) || /^~([\\/]|$)/.test(body) || envPath.test(body)) return true;
  if (/[\\/]/.test(body)) return true;
  return !/\s/.test(body) && (/\.[A-Za-z][\w-]*$/.test(body) || /^\.[\w-]+$/.test(body));
}

export function refsOf(text: string): FileRef[] {
  const plain = text.replace(fence, '');
  const refs: FileRef[] = [
    ...[...plain.matchAll(markdownLink)].map((match): FileRef => ({ key: decoded(match[1] ?? match[2] ?? ''), via: 'link' })),
    ...[...plain.matchAll(codeSpan)].flatMap((match): FileRef[] => {
      const key = codeText(match[2] ?? '');
      return pathLike(key) ? [{ key, via: 'code' }] : [];
    }),
    ...bareRefsOf(plain.replace(codeSpan, ' ').replace(markdownLink, ' ')).map((bare): FileRef => ({ key: bare.text, via: drivePath.test(bare.text) || /^(?:[%$]|\\\\)/.test(bare.text) ? 'text' : 'name' })),
  ];
  return refs.filter((ref, index) => refs.findIndex((other) => other.key === ref.key && other.via === ref.via) === index);
}

export function localPathOf(href: string, folder: string | null): string | null {
  let target = decoded(href.trim());
  if (target === '' || target.includes('\0')) return null;
  if (/^file:/i.test(target)) {
    const rest = target.slice('file:'.length);
    if (!/^\/\/\/[A-Za-z]:[\\/]/.test(rest)) return null;
    target = rest.slice(3);
  } else if (/^[A-Za-z][\w+.-]*:/.test(target) && !drivePath.test(target)) {
    return null;
  }
  if (/^[#?\\/]/.test(target)) return null;
  const absolute = drivePath.test(target);
  if (!absolute && (folder === null || !drivePath.test(folder))) return null;
  const resolved = absolute ? path.win32.normalize(target) : path.win32.resolve(folder ?? '', target);
  return isRemotePath(resolved) || !drivePath.test(resolved) ? null : resolved;
}

export function networkRefOf(key: string): RefTarget | null {
  const target = withLine(unquoted(key.trim()));
  return isNetworkPath(target.path) ? target : null;
}

export function targetsOf(key: string, folders: readonly (string | null)[], home = os.homedir(), env: Env = process.env): RefTarget[] {
  const { path: body, line } = withLine(unquoted(key.trim()));
  const fixed = /^~([\\/]|$)/.test(body) ? path.win32.join(home, body.slice(1)) : expanded(body, home, env);
  const paths = fixed === null ? [] : fixed !== undefined ? [localPathOf(fixed, null)] : drivePath.test(body) || /^file:/i.test(body) ? [localPathOf(body, null)] : (folders.length === 0 ? [null] : folders).map((folder) => localPathOf(body, folder));
  return [...new Set(paths.flatMap((item) => (item === null ? [] : [item])))].map((item) => ({ path: item, line }));
}

function bareName(key: string): RefTarget | null {
  const name = withLine(unquoted(key.trim()));
  return /[\\/:]/.test(name.path) || /^[~%$]/.test(name.path) ? null : name;
}

export function namedTarget(key: string, touched: (name: string) => readonly string[]): RefTarget | null {
  const name = bareName(key);
  if (name === null) return null;
  const matches = new Map(touched(name.path.toLowerCase()).map((file) => [file.toLowerCase(), file]));
  const [only] = matches.values();
  return matches.size === 1 && only !== undefined ? { path: only, line: name.line } : null;
}

export function heldTargets(key: string, folders: readonly string[]): RefTarget[] {
  const name = bareName(key);
  if (name === null) return [];
  return [...new Set(folders.map((folder) => path.win32.join(folder, name.path)))].map((item) => ({ path: item, line: name.line }));
}

export function repoOf(folder: string): string | null {
  const passed: string[] = [];
  for (let at = folder; ; at = path.win32.dirname(at)) {
    const key = at.toLowerCase();
    const root = repos.get(key) ?? (statOf(path.win32.join(at, '.git')) === null ? null : at);
    if (root !== null) {
      if (repos.size >= cacheMax) repos.clear();
      for (const step of [...passed, key]) repos.set(step, root);
      return root;
    }
    if (path.win32.dirname(at) === at) return null;
    passed.push(key);
  }
}

export function statOf(file: string, now = Date.now()): Found | null {
  const key = file.toLowerCase();
  const kept = cache.get(key);
  if (kept !== undefined && now - kept.at < cacheMs) return kept.found;
  let found: Found | null;
  try {
    const stat = fs.statSync(file);
    found = stat.isFile() || stat.isDirectory() ? { size: stat.size, mtime: Math.round(stat.mtimeMs), folder: stat.isDirectory() } : null;
  } catch {
    found = null;
  }
  if (cache.size >= cacheMax) cache.clear();
  cache.set(key, { at: now, found });
  return found;
}
