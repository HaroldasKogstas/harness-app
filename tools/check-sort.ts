import fs from 'node:fs';
import path from 'node:path';

const listSort = 'protocol/src/list-sort.ts';
const allowed = new Set([listSort, 'protocol/src/list-sort.test.ts', 'tools/check-sort.test.ts']);
const skipped = new Set(['node_modules', 'dist', 'tmp', 'test-results', '.git', '.claude']);
const languageSort = /\.localeCompare\s*\(|\bIntl\s*\.\s*Collator\b/;

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skipped.has(entry.name) ? [] : sourceFiles(full);
    return /\.(ts|tsx|mts|js|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

export function checkSort(root: string): string[] {
  const broken: string[] = [];
  for (const file of sourceFiles(root).sort()) {
    const name = path.relative(root, file).split(path.sep).join('/');
    if (allowed.has(name)) continue;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (languageSort.test(line)) {
        broken.push(`${name}:${index + 1} sorts text by the language of the PC: use compareText, compareTextLoose, compareTextNumeric, or compareTextNatural of ${listSort} (an Extension gets them from extension-api)`);
      }
    });
  }
  return broken;
}

if (import.meta.main) {
  const broken = checkSort(path.join(import.meta.dirname, '..'));
  for (const line of broken) process.stderr.write(`${line}\n`);
  process.exit(broken.length > 0 ? 1 : 0);
}
