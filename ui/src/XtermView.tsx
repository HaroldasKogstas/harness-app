import { useCallback, useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { onColors } from '@harness/protocol/color-scheme';
import { keyOf } from '@harness/protocol/keys';
import { terminalLines } from '@harness/protocol/terminal-output';
import { bridge, copyText } from './bridge.ts';
import { touchFirst, usePhone } from './compact/mode.ts';
import { controlOf, TermKeys } from './compact/TermKeys.tsx';
import { OutputSheet, PasteSheet } from './compact/TermSheets.tsx';
import { scrollByTouch, typeByTouch } from './compact/terminalTouch.ts';
import { Dialog } from './Dialog.tsx';
import { cardIsFast } from './glCanvas.ts';
import { Icon } from './icons.tsx';
import { useKeyPart, type KeyHandlers } from './keys.tsx';
import { useBarMenu } from './scrollBars.tsx';
import { SessionMenu } from './SessionMenu.tsx';
import type { TerminalOutputs } from './terminalOutputs.ts';
import { takeForTerminal } from './typeAhead.ts';
import { usePanelFactor } from './zoom.tsx';

export type XtermProps = {
  id: string;
  outputs: TerminalOutputs;
  shown: boolean;
  asleep: boolean;
  focus: number;
  handlers: KeyHandlers;
  onInput(data: string): void;
  onResize(cols: number, rows: number): void;
  onTitle(title: string): void;
  onWake(cols: number, rows: number): void;
  onAddToPrompt?(text: string): void;
};

const ansiNames = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

const readableContrast = 4.5;

function themeOf(element: HTMLElement) {
  const style = getComputedStyle(element);
  const color = (name: string): string | undefined => style.getPropertyValue(name).trim() || undefined;
  const ansi = Object.fromEntries(ansiNames.flatMap((name) => [[name, color(`--term-${name}`)], [`bright${name.charAt(0).toUpperCase()}${name.slice(1)}`, color(`--term-bright-${name}`)]]));
  return { ...ansi, background: color('--well'), foreground: color('--text'), cursor: color('--acc'), selectionBackground: color('--acc-line'), scrollbarSliderBackground: color('--scroll-thumb'), scrollbarSliderHoverBackground: color('--scroll-thumb-over'), scrollbarSliderActiveBackground: color('--scroll-thumb-held') };
}

const windowsBuild = 22631;

const openLink = (uri: string): void => void window.open(uri, '_blank');

const nativeKeys = new Set(['Ctrl+V', 'Ctrl+Shift+V']);

const programKeys: Partial<Record<string, string>> = { 'Shift+Enter': '\x1b\r', 'Ctrl+Enter': '\x1b[13;5u' };

type FindColors = { hit: string; current: string; edge: string };

function solid(colors: string[]): string {
  const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  if (paint === null) return colors.at(-1) ?? '';
  for (const color of colors) {
    paint.fillStyle = color;
    paint.fillRect(0, 0, 1, 1);
  }
  return `#${[...paint.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function findColors(element: HTMLElement): FindColors {
  const style = getComputedStyle(element);
  const color = (name: string): string => style.getPropertyValue(name).trim();
  return { hit: solid([color('--well'), color('--acc-line')]), current: solid([color('--well'), color('--acc-line'), color('--acc-line')]), edge: solid([color('--acc')]) };
}

const longestFind = 120;

const byEnter = (event: Event): boolean => event instanceof KeyboardEvent && event.key === 'Enter';

function FindBar({ search, first, colors, touch, onClose }: { search: SearchAddon; first: string; colors: FindColors; touch: boolean; onClose(): void }) {
  const [text, setText] = useState(first);
  const [found, setFound] = useState<{ index: number; count: number } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const options = { decorations: { matchBackground: colors.hit, matchOverviewRuler: colors.hit, activeMatchBackground: colors.current, activeMatchBorder: colors.edge, activeMatchColorOverviewRuler: colors.edge } };
  const step = (down: boolean): boolean => (text === '' ? false : down ? search.findNext(text, options) : search.findPrevious(text, options));
  const look = (next: string): void => {
    setText(next);
    if (next !== '') return void search.findPrevious(next, { ...options, incremental: true });
    search.clearDecorations();
    setFound(null);
  };
  const part = useKeyPart('Find bar', { 'find.next': (event) => step(!byEnter(event)), 'find.previous': (event) => step(byEnter(event)), 'find.close': () => onClose() });
  useEffect(() => {
    const results = search.onDidChangeResults(({ resultIndex, resultCount }) => setFound({ index: resultIndex, count: resultCount }));
    box.current?.focus();
    box.current?.select();
    if (first !== '') look(first);
    return () => results.dispose();
  }, []);
  const none = found === null || found.count === 0;
  const count = found === null ? '' : found.count === 0 ? 'No hits' : found.index < 0 ? `${found.count}+` : `${found.index + 1} of ${found.count}`;
  const button = `grid flex-none place-items-center rounded-[3px] text-muted enabled:hover:bg-hover enabled:hover:text-text disabled:opacity-40 ${touch ? 'size-11' : 'size-[26px]'}`;
  return (
    <div
      ref={part}
      role="search"
      aria-label="Find in the output"
      className={touch ? 'flex flex-none items-center border-b border-line2 bg-raised pl-3' : 'edge absolute top-1.5 right-4 z-20 flex h-9 max-w-[calc(100%-32px)] items-center gap-1 rounded-[3px] pr-1 pl-2.5 shadow-(--shadow-find) [--edge-fill:var(--bubble)]'}
    >
      <input
        ref={box}
        aria-label="Find in the output"
        placeholder="Find in the output"
        value={text}
        spellCheck={false}
        onChange={(event) => look(event.target.value)}
        className={`min-w-[56px] shrink bg-transparent text-text outline-none placeholder:text-faint ${touch ? 'h-11 flex-1 text-md' : 'w-[220px] text-base'}`}
      />
      <span role="status" data-testid="terminal-find-count" className="min-w-14 flex-none text-right font-mono text-sm text-faint">
        {count}
      </span>
      <button type="button" aria-label="Previous hit" title="Hit above (Enter)" disabled={none} onClick={() => step(false)} className={button}>
        <Icon name="down" className={`rotate-180 ${touch ? 'size-4.5' : 'size-3.5'}`} />
      </button>
      <button type="button" aria-label="Next hit" title="Hit below (Shift+Enter)" disabled={none} onClick={() => step(true)} className={button}>
        <Icon name="down" className={touch ? 'size-4.5' : 'size-3.5'} />
      </button>
      <button type="button" aria-label="Close the find bar" title="Close (Esc)" onClick={onClose} className={button}>
        <Icon name="x" className={touch ? 'size-4.5' : 'size-3.5'} />
      </button>
    </div>
  );
}

const linesOfPaste = (text: string): string[] => text.trimEnd().split(/\r\n|\r|\n/);

export const asksBeforePaste = (text: string, bracketed: boolean): boolean => !bracketed && linesOfPaste(text).length > 1;

const previewLines = 12;

function PasteQuestion({ text, onPaste, onClose }: { text: string; onPaste(): void; onClose(): void }) {
  const lines = linesOfPaste(text);
  const more = lines.length - previewLines;
  return (
    <Dialog
      title={`Paste ${lines.length.toLocaleString('en-US')} lines?`}
      label="Paste many lines"
      small
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="button" autoFocus onClick={onPaste} className="btn btn-primary">
            Paste
          </button>
        </>
      }
    >
      <p>This program can run each line at once.</p>
      <pre data-testid="paste-preview" className="rounded-[3px] bg-well px-3 py-2 font-mono text-sm">
        {lines.slice(0, previewLines).map((line, index) => (
          <span key={index} className="block min-h-[1lh] truncate">
            {line.slice(0, 200)}
          </span>
        ))}
        {more > 0 && <span className="block text-faint">{`and ${more.toLocaleString('en-US')} more`}</span>}
      </pre>
    </Dialog>
  );
}

export const ownAnswer = /^\x1b(?:\[(?:[IO]$|[?>=]?[\d;]*(?:[cRnt]|\$y)$)|[\]P])/;

export const pathsText = (paths: readonly string[]): string => paths.map((file) => `"${file}"`).join(' ');

export function XtermView({ id, outputs, shown, asleep, focus, handlers, onInput, onResize, onTitle, onWake, onAddToPrompt }: XtermProps) {
  const place = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; text: string } | null>(null);
  const [finding, setFinding] = useState<{ first: string; colors: FindColors } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const events = useRef({ onInput, onResize, onTitle, onWake });
  events.current = { onInput, onResize, onTitle, onWake };
  const barItem = useBarMenu('terminal');
  const byTouch = usePhone() && touchFirst();
  const held = useRef(false);
  const [control, setControl] = useState(false);
  const hold = (on: boolean): void => {
    held.current = on;
    setControl(on);
  };
  const fontSize = 13 * usePanelFactor();
  const size = useRef(fontSize);
  size.current = fontSize;

  const copy = (always: boolean): boolean => {
    const selected = term.current?.getSelection() ?? '';
    if (selected === '') return always;
    copyText(selected);
    term.current?.clearSelection();
    return true;
  };
  const find = (): void => {
    const selected = term.current?.getSelection() ?? '';
    if (place.current !== null) setFinding({ first: selected.includes('\n') || selected.length > longestFind ? '' : selected, colors: findColors(place.current) });
  };
  const openMenu = (x: number, y: number): void => setMenu({ x, y, text: term.current?.getSelection() ?? '' });
  const output = (): string => {
    term.current?.selectAll();
    const text = term.current?.getSelection() ?? '';
    term.current?.clearSelection();
    return text.trimEnd();
  };
  const pasteText = (text: string): void => {
    if (asksBeforePaste(text, term.current?.modes.bracketedPasteMode === true)) setAsking(text);
    else term.current?.paste(text);
  };
  const paste = async (): Promise<void> => {
    const text = await navigator.clipboard?.readText().catch(() => '');
    if (text) pasteText(text);
    else setPasting(true);
  };
  const arrow = (letter: string): void => term.current?.input(`\x1b${held.current ? '[1;5' : term.current.modes.applicationCursorKeysMode ? 'O' : '['}${letter}`);
  const part = useKeyPart('Terminal', {
    ...handlers,
    'terminal.copy': () => copy(false),
    'terminal.copyAlways': () => copy(true),
    'terminal.find': find,
    'terminal.menu': () => {
      const box = place.current?.getBoundingClientRect();
      openMenu(box?.left ?? 0, box?.top ?? 0);
    },
  });

  useEffect(() => {
    const element = place.current;
    if (element === null) return;
    const terminal = new Terminal({ scrollback: terminalLines, fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: size.current, allowProposedApi: true, minimumContrastRatio: readableContrast, theme: themeOf(element), windowsPty: { backend: 'conpty', buildNumber: windowsBuild }, linkHandler: { activate: (_event, uri) => openLink(uri) } });
    const fitting = new FitAddon();
    const searching = new SearchAddon();
    terminal.loadAddon(fitting);
    terminal.loadAddon(searching);
    terminal.loadAddon(new Unicode11Addon());
    terminal.unicode.activeVersion = '11';
    terminal.loadAddon(new WebLinksAddon((_event, uri) => openLink(uri)));
    terminal.open(element);
    let ended = false;
    void cardIsFast().then((fast) => {
      if (!fast || ended) return;
      try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        terminal.loadAddon(webgl);
        if (element.offsetParent !== null) fitting.fit();
      } catch {}
    });
    terminal.attachCustomKeyEventHandler((event) => {
      const key = keyOf(event);
      if (event.type !== 'keydown' || key === null) return true;
      const sent = programKeys[key];
      if (sent !== undefined) {
        events.current.onInput(sent);
        return false;
      }
      return !nativeKeys.has(key);
    });
    term.current = terminal;
    fit.current = fitting;
    search.current = searching;
    let replaying = false;
    const replay = (data: string): void => {
      replaying = true;
      terminal.write(data, () => {
        replaying = false;
      });
    };
    replay(outputs.text(id));
    const waiting = new Set<() => void>();
    const stop = outputs.subscribe(id, (data, reset, written) => {
      if (!reset) {
        waiting.add(written);
        terminal.write(data, () => {
          waiting.delete(written);
          written();
        });
        return;
      }
      terminal.reset();
      replay(data);
    });
    const input = terminal.onData((data) => {
      if (replaying && ownAnswer.test(data)) return;
      events.current.onInput(held.current ? controlOf(data) : data);
      if (!held.current) return;
      hold(false);
      if (terminal.textarea !== undefined) terminal.textarea.value = '';
    });
    const title = terminal.onTitleChange((text) => {
      if (!replaying) events.current.onTitle(text);
    });
    const resize = terminal.onResize(({ cols, rows }) => events.current.onResize(cols, rows));
    const observer = new ResizeObserver(() => {
      if (element.offsetParent !== null) fitting.fit();
    });
    observer.observe(element);
    const pasted = (event: ClipboardEvent): void => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (!asksBeforePaste(text, terminal.modes.bracketedPasteMode)) return;
      event.preventDefault();
      event.stopPropagation();
      setAsking(text);
    };
    element.addEventListener('paste', pasted, true);
    const stopTouch = scrollByTouch(element, terminal);
    const stopTyping = typeByTouch(element, terminal);
    return () => {
      observer.disconnect();
      element.removeEventListener('paste', pasted, true);
      stopTouch();
      stopTyping();
      stop();
      for (const written of waiting) written();
      input.dispose();
      title.dispose();
      resize.dispose();
      ended = true;
      terminal.dispose();
      term.current = null;
      search.current = null;
    };
  }, [id, outputs]);

  useEffect(() => {
    if (!asleep) return;
    if (place.current?.offsetParent != null) fit.current?.fit();
    events.current.onWake(term.current?.cols ?? 80, term.current?.rows ?? 24);
  }, [asleep]);

  useEffect(
    () =>
      onColors(() => {
        if (term.current !== null && place.current !== null) term.current.options.theme = themeOf(place.current);
      }),
    [],
  );

  useEffect(() => {
    if (term.current === null) return;
    term.current.options.fontSize = fontSize;
    if (place.current?.offsetParent != null) fit.current?.fit();
  }, [fontSize]);

  useEffect(() => {
    if (!shown) return;
    fit.current?.fit();
    term.current?.focus();
    const typed = takeForTerminal();
    if (typed !== '') term.current?.input(typed);
    const later = setTimeout(() => {
      if (document.activeElement === document.body || document.activeElement?.closest('[role="tab"]') != null) term.current?.focus();
    }, 0);
    return () => clearTimeout(later);
  }, [shown, focus]);

  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      place.current = element;
      return part(element);
    },
    [part],
  );

  return (
    <div className={`relative min-h-0 flex-1 flex-col bg-well ${shown ? 'flex' : 'hidden'}`}>
      {finding !== null && search.current !== null && (
        <FindBar
          search={search.current}
          first={finding.first}
          colors={finding.colors}
          touch={byTouch}
          onClose={() => {
            search.current?.clearDecorations();
            setFinding(null);
            term.current?.focus();
          }}
        />
      )}
      <div
        ref={ref}
        data-testid="terminal"
        data-terminal={id}
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu(event.clientX, event.clientY);
        }}
        onDragEnter={(event) => event.stopPropagation()}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files') || bridge() === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(event) => {
          const paths = [...event.dataTransfer.files].map((file) => bridge()?.pathOf(file)).filter((file) => typeof file === 'string' && file !== '');
          if (paths.length === 0) return;
          event.preventDefault();
          event.stopPropagation();
          term.current?.paste(pathsText(paths as string[]));
          term.current?.focus();
        }}
        className={`unzoom box-content min-h-0 flex-1 pt-2 pb-1 ${byTouch ? 'px-2' : 'pl-3'}`}
      />
      {byTouch && <TermKeys held={control} onHeld={hold} onKey={(data) => term.current?.input(data)} onArrow={arrow} />}
      {menu !== null && (
        <SessionMenu
          label="Terminal menu"
          groups={
            byTouch
              ? [
                  [
                    { id: 'paste', label: 'Paste', icon: <Icon name="term" />, run: () => (void paste(), null) },
                    { id: 'select', label: 'Select text', icon: <Icon name="file" />, run: () => (setReading(output()), null) },
                    { id: 'copy', label: 'Copy the output', icon: <Icon name="copy" />, run: () => (copyText(output()), null) },
                    { id: 'find', label: 'Find in the output', icon: <Icon name="search" />, run: () => (find(), null) },
                  ],
                ]
              : [
                  [
                    { id: 'copy', label: 'Copy', hint: 'terminal.copy', off: menu.text === '' ? 'Select text in the Terminal first' : undefined, run: () => (copyText(menu.text), null) },
                    { id: 'paste', label: 'Paste', hint: 'terminal.paste', run: () => (void navigator.clipboard.readText().then(pasteText).catch(() => {}), null) },
                    ...(onAddToPrompt === undefined ? [] : [{ id: 'add-to-prompt', label: 'Add to Prompt', off: menu.text === '' ? 'Select text in the Terminal first' : undefined, run: () => (onAddToPrompt(menu.text), null) }]),
                  ],
                  [
                    { id: 'select-all', label: 'Select all', run: () => (term.current?.selectAll(), null) },
                    { id: 'find', label: 'Find in the output', hint: 'terminal.find', run: () => (find(), null) },
                  ],
                  [barItem],
                ]
          }
          at={menu}
          onClose={() => setMenu(null)}
        />
      )}
      {pasting && (
        <PasteSheet
          onPaste={(text) => {
            setPasting(false);
            term.current?.paste(text);
          }}
          onClose={() => setPasting(false)}
        />
      )}
      {asking !== null && (
        <PasteQuestion
          text={asking}
          onPaste={() => {
            setAsking(null);
            term.current?.paste(asking);
            term.current?.focus();
          }}
          onClose={() => {
            setAsking(null);
            term.current?.focus();
          }}
        />
      )}
      {reading !== null && <OutputSheet text={reading} onClose={() => setReading(null)} />}
    </div>
  );
}
