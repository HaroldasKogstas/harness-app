import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { CommandKeys } from '@harness/extension-api';
import { keyOf, routeInTerminal, type Key, type KeyAction, type KeyContext, type KeyRow } from '@harness/protocol/keys';
import type { ScrollSection } from '@harness/protocol/scroll-bars';
import { touchFirst } from './compact/mode.ts';
import { pageAgain, usePageScroll } from './pageScroll.ts';
import { closeTopPopup, popupCount } from './popups.ts';
import { editable, heldKey, typing } from './typeAhead.ts';
import { notchesOf } from './wheel.ts';
import { Page } from './Window.tsx';

export type KeyHandlers = Partial<Record<KeyAction, (event: Event) => boolean | void>>;

type Part = { context: KeyContext; handlers: { readonly current: KeyHandlers } };
type Dispatcher = { rows: readonly KeyRow[]; parts: WeakMap<Element, Part>; alone: KeyContext | null };

const staysNowhere: ReadonlySet<Key> = new Set<Key>(['Tab', 'Shift+Tab', 'Ctrl+C', 'Ctrl+X']);
const nowhere = (): null => null;
const wheelStep = 0.99;
const wheelGapMs = 50;

const DispatcherContext = createContext<Dispatcher | null>(null);

export const keyListOf = (keys: CommandKeys | readonly CommandKeys[] | undefined): readonly CommandKeys[] => (keys === undefined ? [] : 'context' in keys ? [keys] : keys);

export function commandRows(commands: ReadonlyArray<{ name: string; title: string; extension: string; keys?: CommandKeys | readonly CommandKeys[]; when?(): boolean }>): KeyRow[] {
  return commands.flatMap(({ name, title, extension, keys, when }): KeyRow[] =>
    keyListOf(keys).map((one): KeyRow => {
      const row = { action: name, title, keys: one.keys, extension, ...(when === undefined ? {} : { when }) };
      return one.context === 'Whole window' ? { ...row, context: one.context, terminal: one.terminal ?? 'program' } : { ...row, context: one.context, ...(one.alone === true ? { alone: true } : {}) };
    }),
  );
}

export function KeyMap({
  rows,
  runCommand,
  handlers = {},
  alone = null,
  home = nowhere,
  children,
}: {
  rows: readonly KeyRow[];
  runCommand(name: string): void;
  handlers?: KeyHandlers;
  alone?: KeyContext | null;
  home?: () => HTMLElement | null;
  children: ReactNode;
}) {
  const parts = useMemo(() => new WeakMap<Element, Part>(), []);
  const windowHandlers = useRef(handlers);
  useLayoutEffect(() => {
    windowHandlers.current = handlers;
  });

  useEffect(() => {
    const windowPart: Part = { context: 'Whole window', handlers: windowHandlers };

    function runAction(action: string, chain: readonly Part[], event: Event): boolean {
      return chain.some((part) => {
        const handler = part.handlers.current[action as KeyAction];
        return handler !== undefined && handler(event) !== false;
      });
    }

    function runRow(row: KeyRow, chain: readonly Part[], event: Event): boolean {
      if (row.alone === true && row.context !== alone) return false;
      if (row.extension === undefined) return runAction(row.action, chain, event);
      if (row.when !== undefined && !row.when()) return false;
      runCommand(row.action);
      return true;
    }

    function dispatch(event: KeyboardEvent | MouseEvent): void {
      if (event instanceof KeyboardEvent && heldKey(event)) return;
      const key = keyOf(event);
      if (key === null || event.defaultPrevented || ('isComposing' in event && event.isComposing)) return;
      const closes = event.type === 'keydown' && rows.some((row) => row.action === 'menu.close' && row.keys.includes(key));
      if (closes && closeTopPopup(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const modal = document.querySelector('[aria-modal="true"]');
      if (modal !== null && !(event.target instanceof Element && (modal.contains(event.target) || event.target.closest('[role="menu"]') !== null))) return;
      const writes = event instanceof KeyboardEvent && ((typing(event) && event.key !== ' ') || key === 'Ctrl+V');
      const start = event instanceof KeyboardEvent && event.target === document.body && !staysNowhere.has(key) && modal === null && popupCount() === 0 && (writes || document.getSelection()?.isCollapsed !== false) ? home() : null;
      if (start !== null) {
        start.focus({ preventScroll: true });
        if (!start.dispatchEvent(new KeyboardEvent(event.type, event as KeyboardEvent))) event.preventDefault();
        event.stopPropagation();
        return;
      }
      const chain: Part[] = [];
      for (let node = event.target instanceof Element ? event.target : null; node !== null && !node.hasAttribute('data-own-keys'); node = node.parentElement) {
        const part = parts.get(node);
        if (part !== undefined) chain.push(part);
      }
      if (modal === null) chain.push(windowPart);
      let handled: boolean;
      if (chain.some((part) => part.context === 'Terminal')) {
        const route = routeInTerminal(rows, key);
        handled = route.to === 'kept' ? runRow(route.row, chain, event) : route.to === 'terminal' && runAction(route.action, chain, event);
      } else {
        const contexts = new Set<KeyContext>(chain.map((part) => part.context));
        const runs = (context: KeyContext, only: (row: KeyRow) => boolean): boolean => rows.some((row) => row.context === context && only(row) && row.keys.includes(key) && runRow(row, chain, event));
        handled =
          [...contexts].some((context) => context !== 'Whole window' && runs(context, () => true)) ||
          (modal === null && alone !== null && !contexts.has(alone) && runs(alone, (row) => row.alone === true)) ||
          (modal === null && runs('Whole window', () => true));
      }
      if (!handled && closes && !(event.target instanceof Element && event.target.closest('[data-own-keys]') !== null)) handled = closeTopPopup();
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    }

    let wheelSum = 0;
    let wheelWay = 0;
    let wheelAt = -Infinity;

    function wheel(event: WheelEvent): void {
      if (event.target instanceof Element && event.target.closest('[data-own-wheel]') !== null) return;
      if (!event.ctrlKey) return dispatch(event);
      if (Math.sign(event.deltaY) !== wheelWay) {
        wheelWay = Math.sign(event.deltaY);
        wheelSum = 0;
        wheelAt = -Infinity;
      }
      wheelSum += notchesOf(event);
      const now = Date.now();
      if (Math.abs(wheelSum) < wheelStep || now - wheelAt < wheelGapMs) return event.preventDefault();
      wheelSum = 0;
      wheelAt = now;
      dispatch(event);
    }

    function selectAll(event: KeyboardEvent): void {
      if (!event.defaultPrevented && keyOf(event) === 'Ctrl+A' && !(event.target instanceof Element && editable(event.target))) event.preventDefault();
    }

    const wheelOptions = { capture: true, passive: false };
    window.addEventListener('keydown', dispatch, true);
    window.addEventListener('keydown', selectAll);
    window.addEventListener('mouseup', dispatch, true);
    window.addEventListener('wheel', wheel, wheelOptions);
    return () => {
      window.removeEventListener('keydown', dispatch, true);
      window.removeEventListener('keydown', selectAll);
      window.removeEventListener('mouseup', dispatch, true);
      window.removeEventListener('wheel', wheel, wheelOptions);
    };
  }, [parts, rows, runCommand, alone, home]);

  const dispatcher = useMemo(() => ({ rows, parts, alone }), [rows, parts, alone]);
  return <DispatcherContext value={dispatcher}>{children}</DispatcherContext>;
}

export function useKeyPart(context: KeyContext, handlers: KeyHandlers = {}): (element: Element | null) => (() => void) | undefined {
  const parts = useContext(DispatcherContext)?.parts;
  const current = useRef(handlers);
  useLayoutEffect(() => {
    current.current = handlers;
  });
  return useCallback(
    (element: Element | null) => {
      if (element === null || parts === undefined) return undefined;
      parts.set(element, { context, handlers: current });
      return () => {
        parts.delete(element);
      };
    },
    [parts, context],
  );
}

function keysNow(dispatcher: Dispatcher | null, action: string): readonly Key[] {
  const rows = (dispatcher?.rows ?? []).filter((row) => row.action === action && (row.alone !== true || row.context === dispatcher?.alone));
  return (rows.find((row) => row.alone === true) ?? rows[0])?.keys ?? [];
}

export function useKeys(): (action: string) => readonly Key[] {
  const dispatcher = useContext(DispatcherContext);
  return useCallback((action: string) => keysNow(dispatcher, action), [dispatcher]);
}

export function KeyHint({ action, index = 0 }: { action: KeyAction | (string & {}); index?: number }) {
  const key = keysNow(useContext(DispatcherContext), action)[index];
  return key === undefined ? null : <kbd className="key-hint">{key}</kbd>;
}

type SearchBox = { focus(options?: FocusOptions): void; select?(): void };

const SearchBoxSlot = createContext<{ current: SearchBox | null } | null>(null);

export function useSearchBox(): (box: SearchBox | null) => void {
  const slot = useContext(SearchBoxSlot);
  return useCallback(
    (box: SearchBox | null) => {
      if (slot !== null) slot.current = box;
    },
    [slot],
  );
}

export function ContextPart({ context, children }: { context: Exclude<KeyContext, 'Whole window'>; children: ReactNode }) {
  const part = useKeyPart(context);
  return (
    <div ref={part} className="contents">
      {children}
    </div>
  );
}

const textFields = 'textarea, input:not([type]), input:is([type="text"], [type="search"], [type="number"])';

const keepsEscAsField = (target: Element): boolean => target.matches(textFields) && target.closest('[data-fields-keep-esc]') !== null;

export function PagePart({ children, section, place, onBack }: { children: ReactNode; section?: ScrollSection | undefined; place?: string | undefined; onBack?(): void }) {
  const searchBox = useRef<SearchBox | null>(null);
  const root = useRef<HTMLElement>(null);
  usePageScroll(root, place);
  const part = useKeyPart('Pages', {
    'page.back': (event) => (onBack === undefined || (event.target instanceof Element && (event.target.closest('[data-keeps-esc]') !== null || keepsEscAsField(event.target))) ? false : onBack()),
    'page.search': () => {
      if (searchBox.current === null) return false;
      searchBox.current.focus();
    },
  });
  const ref = useCallback(
    (element: HTMLElement | null) => {
      root.current = element;
      if (element !== null && !element.contains(document.activeElement)) element.focus();
      return part(element);
    },
    [part],
  );
  useEffect(() => {
    const page = root.current;
    const again = (): void => {
      const box = searchBox.current;
      if (box?.select === undefined || touchFirst()) return;
      box.focus({ preventScroll: true });
      box.select();
    };
    page?.addEventListener(pageAgain, again);
    return () => page?.removeEventListener(pageAgain, again);
  }, []);
  return (
    <Page ref={ref} tabIndex={-1} section={section}>
      <SearchBoxSlot value={searchBox}>{children}</SearchBoxSlot>
    </Page>
  );
}
