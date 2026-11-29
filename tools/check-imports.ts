import fs from 'node:fs';
import path from 'node:path';

const corePackages = ['protocol', 'extension-api', 'host', 'server', 'ui', 'window'];

type Unit = { kind: 'core' | 'extension' | 'package' | 'other'; name: string };

type Target = { specifier: string; unit: Unit; file: string };

type Half = 'ui' | 'server' | 'shared' | 'both';

const importPattern =
  /\b(?:import|export)\s(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|\bnew URL\(\s*['"](\.[^'"]*\.ts)['"]\s*,\s*import\.meta\.url\s*\)/g;

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'dist' ? [] : sourceFiles(full);
    return /\.(ts|tsx|mts)$/.test(entry.name) ? [full] : [];
  });
}

function unitOf(root: string, file: string): Unit {
  const [first = '', second = ''] = path.relative(root, file).split(path.sep);
  if (first === 'extensions' && second !== '') return { kind: 'extension', name: second };
  return { kind: corePackages.includes(first) ? 'core' : 'other', name: first };
}

function targetOf(root: string, file: string, specifier: string): { unit: Unit; file: string } {
  if (specifier.startsWith('@harness/')) return { unit: { kind: 'core', name: specifier.split('/')[1] ?? '' }, file: '' };
  if (!specifier.startsWith('.')) return { unit: { kind: 'package', name: specifier }, file: '' };
  const target = path.resolve(path.dirname(file), specifier);
  return { unit: unitOf(root, target), file: target };
}

function targetsOf(root: string, file: string): Target[] {
  return [...fs.readFileSync(file, 'utf8').matchAll(importPattern)].map((match) => {
    const specifier = match[1] ?? match[2] ?? match[3] ?? '';
    return { specifier, ...targetOf(root, file, specifier) };
  });
}

const isUiCode = (unit: Unit): boolean => unit.kind === 'core' && unit.name === 'ui';

const isServerCode = (unit: Unit): boolean => unit.kind === 'core' && unit.name === 'server';

const hostMayImport = (to: Unit, fromFile: string): boolean =>
  (to.kind === 'core' && to.name === 'protocol') ||
  (to.kind === 'package' && (to.name.startsWith('node:') || to.name === 'node-pty' || (to.name === 'vitest' && fromFile.endsWith('.test.ts'))));

function brokenRule(from: Unit, fromFile: string, to: Unit): string | null {
  const same = from.kind === to.kind && from.name === to.name;
  if (from.kind === 'core' && from.name === 'host' && !same && !hostMayImport(to, fromFile)) return 'host imports only protocol';
  if ((isUiCode(from) && isServerCode(to)) || (isServerCode(from) && isUiCode(to))) return 'UI code and server code never import each other';
  if (from.kind === 'core' && to.kind === 'extension') return 'the core never imports an Extension';
  if (from.kind === 'extension' && to.kind === 'package' && /^(node:)?child_process$/.test(to.name) && !/\.test\.tsx?$/.test(fromFile)) {
    return 'an Extension starts no process: git goes through the repos service';
  }
  if (from.kind === 'extension' && !same && to.kind !== 'package' && !(to.kind === 'core' && to.name === 'extension-api') && !(to.kind === 'core' && to.name === 'ui' && fromFile.endsWith('.test.tsx'))) {
    return 'an Extension imports only extension-api and its own files';
  }
  return null;
}

function halvesOf(root: string, targets: Map<string, Target[]>): Map<string, Half> {
  const halves = new Map<string, Half>();
  const extensions = new Set([...targets.keys()].map((file) => unitOf(root, file)).filter((unit) => unit.kind === 'extension').map((unit) => unit.name));
  for (const name of extensions) {
    const entry = (file: string): string => path.join(root, 'extensions', name, file);
    const reach = (start: string, stops: string[]): Set<string> => {
      const found = new Set([start]);
      for (const file of found) {
        for (const target of targets.get(file) ?? []) {
          if (target.unit.kind === 'extension' && target.unit.name === name && !stops.includes(target.file)) found.add(target.file);
        }
      }
      return found;
    };
    const ui = reach(entry('ui.tsx'), [entry('server.ts')]);
    const server = reach(entry('server.ts'), [entry('ui.tsx')]);
    for (const file of ui) halves.set(file, server.has(file) ? 'both' : 'ui');
    for (const file of server) if (!ui.has(file)) halves.set(file, 'server');
    for (const file of reach(entry('shared.ts'), [entry('ui.tsx'), entry('server.ts')])) halves.set(file, 'shared');
  }
  return halves;
}

const crossesHalves = (from: Half | undefined, to: Half | undefined): boolean =>
  from !== undefined && from !== 'both' && to !== undefined && to !== 'shared' && to !== from;

export function checkImports(root: string): string[] {
  const files = [...corePackages, 'extensions'].flatMap((dir) => sourceFiles(path.join(root, dir))).sort();
  const targets = new Map(files.map((file): [string, Target[]] => [file, targetsOf(root, file)]));
  const halves = halvesOf(root, targets);
  const broken: string[] = [];
  for (const [file, list] of targets) {
    const from = unitOf(root, file);
    for (const target of list) {
      const rule =
        brokenRule(from, file, target.unit) ??
        (crossesHalves(halves.get(file), halves.get(target.file)) ? 'UI code and server code never import each other' : null);
      if (rule !== null) broken.push(`${path.relative(root, file).split(path.sep).join('/')} imports ${target.specifier}: ${rule}`);
    }
  }
  return broken;
}

if (import.meta.main) {
  const broken = checkImports(path.join(import.meta.dirname, '..'));
  for (const line of broken) process.stderr.write(`${line}\n`);
  process.exit(broken.length > 0 ? 1 : 0);
}
