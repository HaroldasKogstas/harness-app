import fs from 'node:fs';
import path from 'node:path';

const starters = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork'];
const skipped = new Set(['node_modules', 'dist', 'tmp', 'test-results', '.git', '.claude']);

export const allowedStarts: ReadonlyArray<{ file: string; call: string; reason: string }> = [
  { file: 'host/src/host.ts', call: 'spawn(exe, [],', reason: 'Harness.exe is a GUI program: a hidden start hides its first window' },
  { file: 'tools/start.ts', call: 'spawn(exe, [],', reason: 'Harness.exe is a GUI program: a hidden start hides its first window' },
  { file: 'tools/apply.ts', call: "spawnSync('npm', ['run', 'check'],", reason: 'a command-line tool passes its own console to the child: a hidden start gives the child a new console, so Ctrl+C does not reach it' },
  { file: 'tools/check.ts', call: 'spawnSync(process.execPath, args,', reason: 'a command-line tool passes its own console to the child: a hidden start gives the child a new console, so Ctrl+C does not reach it' },
  { file: 'tools/smoke.ts', call: 'spawn(process.execPath, [cli,', reason: 'a command-line tool passes its own console to the child: a hidden start gives the child a new console, so Ctrl+C does not reach it' },
  { file: 'window/src/explorer.ts', call: 'spawn(options.explorer,', reason: 'explorer.exe is a GUI program: a hidden start opens an invisible Explorer window' },
];

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skipped.has(entry.name) ? [] : sourceFiles(full);
    return /\.(ts|tsx|mts|js|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

function argumentsAt(text: string, open: number): string {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === '(') depth++;
    if (text[index] === ')' && --depth === 0) return text.slice(open, index + 1);
  }
  return text.slice(open);
}

export function processStarts(text: string): Array<{ line: number; call: string }> {
  const names = new Set<string>();
  for (const match of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](?:node:)?child_process['"]/g)) {
    for (const part of (match[1] ?? '').split(',')) {
      const [name = '', alias] = part.trim().split(/\s+as\s+/);
      if (starters.includes(name)) names.add(alias ?? name);
    }
  }
  const spaces = [...text.matchAll(/import\s+(?:\*\s+as\s+)?(\w+)\s+from\s*['"](?:node:)?child_process['"]/g)].map((match) => match[1] ?? '');
  const callers = [...[...names].map((name) => `(?<![\\w.$])${name}`), ...spaces.map((space) => `(?<![\\w.$])${space}\\.(?:${starters.join('|')})`), `require\\(\\s*\\\\?['"](?:node:)?child_process\\\\?['"]\\s*\\)\\.(?:${starters.join('|')})`];
  const pattern = new RegExp(`(?:${callers.join('|')})\\s*\\(`, 'g');
  return [...text.matchAll(pattern)].flatMap((match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    const args = argumentsAt(text, open);
    const call = match[0].slice(0, -1).replace(/^.*\)\./, '') + args;
    const lineStart = /(?:^|\n)[ \t]*$/.test(text.slice(0, match.index));
    if (call.includes('windowsHide') || (lineStart && /^\s*[:{]/.test(text.slice(open + args.length)))) return [];
    return [{ line: text.slice(0, match.index).split('\n').length, call }];
  });
}

export function checkProcesses(root: string): string[] {
  const broken: string[] = [];
  for (const file of sourceFiles(root).sort()) {
    const name = path.relative(root, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('child_process')) continue;
    for (const start of processStarts(text)) {
      if (allowedStarts.some((shown) => shown.file === name && start.call.startsWith(shown.call))) continue;
      broken.push(`${name}:${start.line} starts a process with no windowsHide: a console program with no console of its parent opens a window on the main screen. Add windowsHide: true, or name the start in allowedStarts of tools/check-processes.ts`);
    }
  }
  return broken;
}

if (import.meta.main) {
  const broken = checkProcesses(path.join(import.meta.dirname, '..'));
  for (const line of broken) process.stderr.write(`${line}\n`);
  process.exit(broken.length > 0 ? 1 : 0);
}
