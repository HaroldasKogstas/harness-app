import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import { copyText } from '../bridge.ts';
import { Icon } from '../icons.tsx';

export type SnippetKey = 'snippetWrap' | 'snippetLineNumbers';

export type SnippetLook = { wrap: boolean; numbers: boolean; set(key: SnippetKey, on: boolean): void };

export const SnippetContext = createContext<SnippetLook>({ wrap: false, numbers: false, set: () => {} });

const headButton = 'flex h-[22px] items-center rounded-[2px] px-[7px] hover:bg-hover hover:text-text focus:opacity-100';

const hidden = 'opacity-0 transition-opacity group-hover/code:opacity-100';

const readLine = /^\s*(\d+)[\t→](.*)$/;

export function numberedLines(text: string): { start: number; lines: string[] } | null {
  const rows = text.replace(/\r?\n$/, '').split(/\r?\n/);
  const lines: string[] = [];
  let start = 0;
  for (const [index, row] of rows.entries()) {
    const match = readLine.exec(row);
    if (match === null) return null;
    const number = Number(match[1]);
    if (index === 0) start = number;
    else if (number !== start + index) return null;
    lines.push(match[2] ?? '');
  }
  return lines.length === 0 ? null : { start, lines };
}

const leadingNote = /^\s*<system-reminder>([\s\S]*?)<\/system-reminder>/;
const trailingNote = /<system-reminder>((?:(?!<system-reminder>)[\s\S])*?)<\/system-reminder>\s*$/;

export function readParts(text: string): { notes: string[]; start: number; lines: string[] } | null {
  const notes: string[] = [];
  const tail: string[] = [];
  let rest = text;
  for (let match = leadingNote.exec(rest); match !== null; match = leadingNote.exec(rest)) {
    notes.push((match[1] ?? '').trim());
    rest = rest.slice(match[0].length).replace(/^\r?\n/, '');
  }
  for (let match = trailingNote.exec(rest); match !== null; match = trailingNote.exec(rest)) {
    tail.unshift((match[1] ?? '').trim());
    rest = rest.slice(0, match.index).replace(/(\r?\n)+$/, '');
  }
  const numbered = numberedLines(rest);
  return numbered === null ? null : { notes: [...notes, ...tail], ...numbered };
}

export function Snippet({ label, copy, lines, start = 1, className = '', children }: { label: string; copy: string; lines: number; start?: number; className?: string; children: ReactNode }) {
  const look = useContext(SnippetContext);
  const gutter = String(start + Math.max(lines, 1) - 1).length;
  return (
    <div data-testid="code-block" className="code-block group/code">
      <div className="code-head">
        <span data-testid="code-language">{label}</span>
        <span className="flex items-center">
          <button type="button" aria-pressed={look.wrap} title="Wrap long lines in every snippet" onClick={() => look.set('snippetWrap', !look.wrap)} className={`${headButton} ${look.wrap ? 'text-acc2' : `text-muted ${hidden}`}`}>
            Wrap
          </button>
          <button type="button" aria-pressed={look.numbers} title="Show line numbers in every snippet" onClick={() => look.set('snippetLineNumbers', !look.numbers)} className={`${headButton} ${look.numbers ? 'text-acc2' : `text-muted ${hidden}`}`}>
            Line numbers
          </button>
          <button type="button" aria-label="Copy code" title="Copy" onClick={() => copyText(copy)} className={`${headButton} text-muted ${hidden}`}>
            <Icon name="copy" className="size-3" />
          </button>
        </span>
      </div>
      <pre data-wrap={look.wrap ? '' : undefined} data-numbers={look.numbers ? '' : undefined} className={className} style={{ '--line-start': start - 1, '--gutter': `${gutter}ch` } as CSSProperties}>
        {children}
      </pre>
    </div>
  );
}
