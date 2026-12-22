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
import { copyText } from './bridge.ts';
import { cardIsFast } from './glCanvas.ts';
import { useKeyPart, type KeyHandlers } from './keys.tsx';
import { SessionMenu } from './SessionMenu.tsx';
import type { TerminalOutputs } from './terminalOutputs.ts';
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

function themeOf(element: HTMLElement) {
  const style = getComputedStyle(element);
  const color = (name: string): string | undefined => style.getPropertyValue(name).trim() || undefined;
  return { background: color('--well'), foreground: color('--text'), cursor: color('--acc'), selectionBackground: color('--acc-line') };
}

const windowsBuild = 22631;

const openLink = (uri: string): void => void window.open(uri, '_blank');

const nativeKeys = new Set(['Ctrl+V', 'Ctrl+Shift+V']);

const programKeys: Partial<Record<string, string>> = { 'Shift+Enter': '\x1b\r', 'Ctrl+Enter': '\x1b[13;5u' };

function FindBar({ search, onClose }: { search: SearchAddon; onClose(): void }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const step = (forward: boolean): boolean => (text === '' ? false : forward ? search.findNext(text) : search.findPrevious(text));
  const part = useKeyPart('Find bar', { 'find.next': () => step(true), 'find.previous': () => step(false), 'find.close': () => onClose() });
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={part} role="search" aria-label="Find in the output" className="flex flex-none items-center gap-2 border-b border-line px-2 py-1 text-[12.5px]">
      <input
        ref={box}
        aria-label="Find in the output"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          if (event.target.value === '') search.clearDecorations();
          else search.findNext(event.target.value, { incremental: true });
        }}
        className="field h-6 flex-1 px-2"
      />
      <button type="button" aria-label="Previous hit" onClick={() => step(false)} className="px-1 text-muted hover:text-text">
        ↑
      </button>
      <button type="button" aria-label="Next hit" onClick={() => step(true)} className="px-1 text-muted hover:text-text">
        ↓
      </button>
      <button type="button" aria-label="Close the find bar" onClick={onClose} className="px-1 text-muted hover:text-text">
        ×
      </button>
    </div>
  );
}

export function XtermView({ id, outputs, shown, asleep, focus, handlers, onInput, onResize, onTitle, onWake, onAddToPrompt }: XtermProps) {
  const place = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; text: string } | null>(null);
  const [finding, setFinding] = useState(false);
  const events = useRef({ onInput, onResize, onTitle, onWake });
  events.current = { onInput, onResize, onTitle, onWake };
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
  const openMenu = (x: number, y: number): void => setMenu({ x, y, text: term.current?.getSelection() ?? '' });
  const part = useKeyPart('Terminal', {
    ...handlers,
    'terminal.copy': () => copy(false),
    'terminal.copyAlways': () => copy(true),
    'terminal.find': () => setFinding(true),
    'terminal.menu': () => {
      const box = place.current?.getBoundingClientRect();
      openMenu(box?.left ?? 0, box?.top ?? 0);
    },
  });

  useEffect(() => {
    const element = place.current;
    if (element === null) return;
    const terminal = new Terminal({ scrollback: terminalLines, fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: size.current, allowProposedApi: true, theme: themeOf(element), windowsPty: { backend: 'conpty', buildNumber: windowsBuild }, linkHandler: { activate: (_event, uri) => openLink(uri) } });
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
        if (!replaying) events.current.onInput(sent);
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
      if (!replaying) events.current.onInput(data);
    });
    const title = terminal.onTitleChange((text) => {
      if (!replaying) events.current.onTitle(text);
    });
    const resize = terminal.onResize(({ cols, rows }) => events.current.onResize(cols, rows));
    const observer = new ResizeObserver(() => {
      if (element.offsetParent !== null) fitting.fit();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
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
    <div className={`min-h-0 flex-1 flex-col ${shown ? 'flex' : 'hidden'}`}>
      {finding && search.current !== null && (
        <FindBar
          search={search.current}
          onClose={() => {
            search.current?.clearDecorations();
            setFinding(false);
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
        className="unzoom box-content min-h-0 flex-1 px-2 py-1"
      />
      {menu !== null && (
        <SessionMenu
          label="Terminal menu"
          groups={[
            [
              { id: 'copy', label: 'Copy', off: menu.text === '' ? 'Select text in the Terminal first' : undefined, run: () => (copyText(menu.text), null) },
              { id: 'paste', label: 'Paste', run: () => (void navigator.clipboard.readText().then((text) => term.current?.paste(text)).catch(() => {}), null) },
              ...(onAddToPrompt === undefined ? [] : [{ id: 'add-to-prompt', label: 'Add to Prompt', off: menu.text === '' ? 'Select text in the Terminal first' : undefined, run: () => (onAddToPrompt(menu.text), null) }]),
            ],
          ]}
          at={menu}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
