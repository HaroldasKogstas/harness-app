import { common, createLowlight } from 'lowlight';
import type { DiffLine } from '@harness/extension-api';
import { longLine } from './model.ts';

export type Token = { start: number; end: number; className: string };

type Node = { type: string; value?: string; properties?: { className?: unknown }; children?: Node[] };

const lowlight = createLowlight(common);

const byExtension: Record<string, string> = {
  unity: 'yaml',
  prefab: 'yaml',
  meta: 'yaml',
  asset: 'yaml',
  mat: 'yaml',
  anim: 'yaml',
  controller: 'yaml',
  overrideController: 'yaml',
  physicMaterial: 'yaml',
  csproj: 'xml',
  props: 'xml',
  targets: 'xml',
  xaml: 'xml',
  uxml: 'xml',
  svg: 'xml',
  uss: 'css',
  shader: 'cpp',
  hlsl: 'cpp',
  cginc: 'cpp',
  compute: 'cpp',
  jsonl: 'json',
  mjs: 'javascript',
  cjs: 'javascript',
  mts: 'typescript',
  cts: 'typescript',
};

const scopes: Record<string, string> = {
  comment: 'italic text-faint',
  quote: 'italic text-faint',
  meta: 'text-faint',
  keyword: 'text-chart-7',
  'selector-tag': 'text-chart-7',
  doctag: 'text-chart-7',
  string: 'text-green',
  addition: 'text-green',
  'template-tag': 'text-green',
  number: 'text-chart-4',
  literal: 'text-chart-4',
  symbol: 'text-chart-4',
  bullet: 'text-chart-4',
  regexp: 'text-chart-4',
  title: 'text-chart-1',
  section: 'text-chart-1',
  name: 'text-chart-1',
  'selector-id': 'text-chart-1',
  'selector-class': 'text-chart-1',
  type: 'text-acc2',
  built_in: 'text-acc2',
  attr: 'text-text',
  attribute: 'text-text',
  property: 'text-text',
  variable: 'text-text',
  'template-variable': 'text-text',
  params: 'text-text',
  deletion: 'text-red',
  emphasis: 'italic',
  strong: 'font-semibold',
};

export function languageOf(path: string, language?: string): string | null {
  const extension = /\.([^.\\/]+)$/u.exec(path)?.[1] ?? '';
  for (const name of [language, byExtension[extension], extension.toLowerCase()]) {
    if (name !== undefined && name !== '' && lowlight.registered(name)) return name;
  }
  return null;
}

function classOf(node: Node): string | null {
  const names = Array.isArray(node.properties?.className) ? (node.properties.className as string[]) : [];
  if (names.includes('hljs-title') && names.includes('class_')) return 'text-acc2';
  for (const name of names) {
    const found = scopes[name.replace(/^hljs-/u, '')];
    if (found !== undefined) return found;
  }
  return null;
}

export function highlightLines(language: string, lines: readonly string[]): Token[][] {
  const out: Token[][] = lines.map(() => []);
  let row = 0;
  let column = 0;
  const walk = (nodes: readonly Node[], className: string | null): void => {
    for (const node of nodes) {
      if (node.type === 'text') {
        (node.value ?? '').split('\n').forEach((part, index) => {
          if (index > 0) {
            row++;
            column = 0;
          }
          if (part !== '' && className !== null) out[row]?.push({ start: column, end: column + part.length, className });
          column += part.length;
        });
      } else if (node.children !== undefined) walk(node.children, classOf(node) ?? className);
    }
  };
  walk((lowlight.highlight(language, lines.join('\n')) as Node).children ?? [], null);
  return out;
}

export const plainText = (text: string): string => (text.endsWith('\r') ? text.slice(0, -1) : text);

const blockSize = 2000;
const blockText = 100_000;

function blocksOf(side: readonly number[], sizeOf: (index: number) => number): number[][] {
  const blocks: number[][] = [];
  let size = blockText;
  for (const index of side) {
    const more = sizeOf(index);
    const last = blocks.at(-1);
    if (last === undefined || last.length === blockSize || size + more > blockText) {
      blocks.push([index]);
      size = more;
    } else {
      last.push(index);
      size += more;
    }
  }
  return blocks;
}

export function syntaxJobs(lines: readonly DiffLine[], language: string, into: Array<Token[] | undefined>): Array<() => void> {
  const jobs: Array<() => void> = [];
  const sides: number[][] = [];
  let old: number[] = [];
  let now: number[] = [];
  const flush = (): void => {
    sides.push(old, now);
    old = [];
    now = [];
  };
  lines.forEach((line, index) => {
    if (index > 0 && lines[index - 1]?.hunk !== line.hunk) flush();
    if (line.kind !== '+') old.push(index);
    if (line.kind !== '-') now.push(index);
  });
  flush();
  const codeOf = (index: number): string => {
    const text = plainText(lines[index]?.text ?? '');
    return text.length > longLine ? '' : text;
  };
  sides.forEach((side, at) => {
    const keep = at % 2 === 1 ? (kind: string) => kind !== '-' : (kind: string) => kind === '-';
    if (!side.some((index) => keep(lines[index]?.kind ?? ' '))) return;
    for (const block of blocksOf(side, (index) => codeOf(index).length)) {
      jobs.push(() => {
        const tokens = highlightLines(language, block.map(codeOf));
        block.forEach((index, row) => {
          if (keep(lines[index]?.kind ?? ' ')) into[index] = tokens[row];
        });
      });
    }
  });
  return jobs;
}
