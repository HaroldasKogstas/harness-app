import { Fragment, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import { commentsPrompt, defineUi, isOutdated, linesOfHunks, type ChatHeaderItemProps, type DiffComment, type DiffLine, type DiffSide, type DiffViewProps, type FileChange, type IconName, type PaneProps, type TurnEndProps } from '@harness/extension-api';
import { useSteadyPlace } from './place.ts';
import { collapsedAtStart, countText, folderIn, paneViewOf, shared, type PaneView } from './shared.ts';

const baseName = (file: string): string => file.split(/[\\/]/).at(-1) ?? file;
const sizeText = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
const whole = (count: number): string => count.toLocaleString('en-US');
const plural = (count: number, word: string): string => `${whole(count)} ${word}${count === 1 ? '' : 's'}`;

const linesOf = (file: FileChange): DiffLine[] => linesOfHunks(file.hunks);

const hitsOf = (file: FileChange, needle: string): number => linesOf(file).filter((line) => line.text.toLowerCase().includes(needle)).length;

const numberOf = (line: DiffLine | undefined): number | null => line?.now ?? line?.old ?? null;

const headButton = 'grid size-7 flex-none place-items-center rounded-[3px] text-muted hover:bg-hover hover:text-text';

const sideOf = (line: DiffLine | undefined): DiffSide => (line !== undefined && line.now === null ? 'old' : 'new');

const keyOf = (side: DiffSide, number: number | null): string => `${side}:${number}`;

const inDiff = (comment: DiffComment, id: string, label: string): boolean => (comment.diffId === undefined ? comment.diff === label : comment.diffId === id);

const none: DiffComment[] = [];

const byTouch = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

const namesShown = 15;

type Field = { from: number | null; to: number | null; id: string | null; text: string };
type Kept = { field: Field; lines: Readonly<Record<number, DiffLine>>; back?: true };

const keptFields = new Map<string, Kept>();

const unkept = new Set<string>();

const keptKey = 'harness-diff-comments';

function keepFields(): void {
  const typed = [...keptFields].filter(([place, { field }]) => field.text !== '' && !unkept.has(place.slice(0, place.indexOf('|'))));
  const kept = typed.map(([place, { field, lines }]): [string, Kept] => [place, { field, lines: Object.fromEntries([field.from, field.to].flatMap((at) => (at === null || lines[at] === undefined ? [] : [[at, lines[at]]]))), back: true }]);
  try {
    sessionStorage.setItem(keptKey, JSON.stringify(kept));
  } catch {
    return;
  }
}

function giveFieldsBack(): void {
  try {
    for (const [place, kept] of JSON.parse(sessionStorage.getItem(keptKey) ?? '[]') as Array<[string, Kept]>) keptFields.set(place, kept);
    sessionStorage.removeItem(keptKey);
  } catch {
    return;
  }
}

export function movedLine(before: Readonly<Record<number, DiffLine>>, after: readonly DiffLine[], index: number): number {
  const line = before[index];
  if (line === undefined) return Math.min(index, after.length - 1);
  let best = -1;
  after.forEach((other, at) => {
    if (other.kind === line.kind && other.text === line.text && (best === -1 || Math.abs(at - index) < Math.abs(best - index))) best = at;
  });
  return best === -1 ? Math.max(0, Math.min(index, after.length - 1)) : best;
}

const movedField = ({ field, lines }: Kept, after: readonly DiffLine[]): Field => ({ ...field, from: field.from === null ? null : movedLine(lines, after, field.from), to: field.to === null ? null : movedLine(lines, after, field.to) });

export type CommentProps = { place: string; comments: readonly DiffComment[]; diff: string; diffId: string; save(comment: DiffComment): void; discard(id: string): void; rider: ((file: string) => void) | null; menu(file: string, at: { x: number; y: number }, line: number | null): void };

function CommentField({ field, hint, phone, focus, onText, onSave, onClose }: { field: Field; hint: string; phone: boolean; focus: boolean; onText(text: string): void; onSave(): void; onClose(): void }) {
  const box = (
    <textarea
      data-keeps-esc=""
      aria-label="Diff comment"
      autoFocus={focus}
      value={field.text}
      placeholder={hint}
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !byTouch()) {
          event.preventDefault();
          if (field.text.trim() !== '') onSave();
        }
      }}
      className={phone ? 'field field-sizing-content block max-h-40 resize-none min-h-16 w-full px-3 py-2 font-sans text-md' : 'field mx-3 my-1.5 block w-[calc(100%-1.5rem)] px-2 py-1 font-sans text-base'}
    />
  );
  if (!phone) return box;
  return (
    <div className="flex flex-col px-3 py-1.5 font-sans">
      {box}
      <div className="flex justify-end gap-1 pt-1">
        <button type="button" onClick={onClose} className="phone-hit px-4 text-base text-muted">
          Cancel
        </button>
        <button type="button" disabled={field.text.trim() === ''} onClick={onSave} className="phone-hit px-4 text-base font-semibold text-acc2 disabled:text-faint">
          {field.id === null ? 'Add comment' : 'Save'}
        </button>
      </div>
    </div>
  );
}

function SavedComment({ comment, outdated, phone, onEdit, onDiscard }: { comment: DiffComment; outdated: boolean; phone: boolean; onEdit(): void; onDiscard(): void }) {
  const action = phone ? 'phone-hit px-3 text-acc2' : 'text-acc2 hover:underline';
  return (
    <div data-testid="diff-comment" className={`mx-3 my-1.5 flex rounded-[3px] border border-line2 bg-raised font-sans text-base ${phone ? 'flex-wrap items-center justify-end pt-2' : 'items-start gap-2 px-2 py-1'}`}>
      <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${phone ? 'w-full px-3' : 'min-w-0 flex-1'}`}>{comment.text}</p>
      {outdated && (phone ? <span className="mr-auto pl-3 text-sm text-faint">The lines changed since</span> : <span className="chip">outdated</span>)}
      <button type="button" onClick={onEdit} className={action}>
        Edit
      </button>
      <button type="button" onClick={onDiscard} className={action}>
        Discard
      </button>
    </div>
  );
}

type FileDiffProps = { file: FileChange; open: boolean; onOpen(path: string, open: boolean): void; root: string | null; query: string; hidden: number; notes: CommentProps; phone: boolean; View: ComponentType<DiffViewProps>; Icon: ComponentType<{ name: IconName; className?: string }> };

const FileDiff = memo(function FileDiff({ file, open, onOpen, root, query, hidden, notes, phone, View, Icon }: FileDiffProps) {
  const lines = useMemo(() => linesOf(file), [file]);
  const place = `${notes.place}|${file.path}`;
  const [held, setHeld] = useState<Kept | null>(() => keptFields.get(place) ?? null);
  const field = held === null ? null : held.lines === lines ? held.field : movedField(held, lines);
  const setField = (next: Field | null | ((current: Field | null) => Field | null)): void => {
    const now = typeof next === 'function' ? next(field) : next;
    const kept = now === null ? null : { field: now, lines };
    if (kept === null) keptFields.delete(place);
    else keptFields.set(place, kept);
    setHeld(kept);
  };
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const view = useMemo(() => ({ path: file.path, hunks: file.hunks, binary: false }), [file]);
  const mine = notes.comments.filter((comment) => comment.path === file.path && inDiff(comment, notes.diffId, notes.diff));
  const lastAt = new Map(lines.map((line, at) => [keyOf(sideOf(line), numberOf(line)), at] as const));
  const refs = lines.map((line) => ({ side: sideOf(line), number: numberOf(line) ?? 0, text: line.text }));
  const marks = [
    file.created ? 'new' : null,
    file.deleted ? 'deleted' : null,
    file.partial ? 'partial' : null,
    file.subagent ? 'subagent' : null,
    file.subagentOnly ? 'Rewind does not restore' : null,
    file.outside ? 'changed outside' : null,
  ]
    .filter((mark) => mark !== null)
    .map((mark) => (
      <span key={mark} title={mark === 'changed outside' ? 'You or another program changed this file after the last edit of this Session' : undefined} className="flex-none text-sm text-muted">
        {mark}
      </span>
    ));
  const save = (): void => {
    if (field === null) return;
    const from = field.from === null ? null : Math.min(field.from, field.to ?? field.from);
    const to = field.from === null ? null : Math.max(field.from, field.to ?? field.from);
    const range = from === null || to === null ? [] : lines.slice(from, to + 1);
    const existing = notes.comments.find((comment) => comment.id === field.id);
    notes.save(
      existing !== undefined
        ? { ...existing, text: field.text }
        : { id: crypto.randomUUID(), path: file.path, from: numberOf(range[0]), to: numberOf(range.at(-1)), ...(range.length === 0 ? {} : { side: { from: sideOf(range[0]), to: sideOf(range.at(-1)) } }), diff: notes.diff, diffId: notes.diffId, quote: range.map((line) => line.text), text: field.text },
    );
    setField(null);
  };
  const section = useRef<HTMLElement>(null);
  const openField = (next: Field): void => {
    if (field !== null && field.id === next.id && field.from === next.from && field.to === next.to) return section.current?.querySelector<HTMLElement>('[aria-label="Diff comment"]')?.focus();
    if (field !== null && field.text.trim() !== '' && field.text !== notes.comments.find((comment) => comment.id === field.id)?.text) save();
    setField(next);
  };
  const shown = (comment: DiffComment) => (
    <SavedComment key={comment.id} comment={comment} outdated={isOutdated(comment, refs)} phone={phone} onEdit={() => openField({ from: null, to: null, id: comment.id, text: comment.text })} onDiscard={() => notes.discard(comment.id)} />
  );
  const fieldHere = (id: string | null, at: number | null): boolean => field !== null && field.id === id && (id !== null || (at === null ? field.from === null : field.from !== null && Math.max(field.from, field.to ?? field.from) === at));
  const hint = field === null || field.id !== null ? '' : field.from === null ? `Comment on ${baseName(file.path)}${phone ? '. Hold a line to comment on that line.' : ' (Enter adds it)'}` : `Comment on line ${numberOf(lines[field.from]) ?? ''}${phone ? '' : ' (Enter adds it)'}`;
  const fieldOf = <CommentField field={field ?? { from: null, to: null, id: null, text: '' }} hint={hint} phone={phone} focus={held?.back !== true} onText={(text) => setField((current) => (current === null ? null : { ...current, text }))} onSave={save} onClose={() => setField(null)} />;
  const folder = (
    <span className={`min-w-0 truncate text-left text-sm text-faint [direction:rtl] ${phone ? 'max-w-full' : 'flex-1 shrink-[10]'}`}>
      <bdi dir="ltr">{folderIn(file.path, root)}</bdi>
    </span>
  );
  return (
    <section ref={section} data-file={file.path} aria-label={file.path} className="border-b border-line">
      <div className={`flex items-center bg-raised ${phone ? 'sticky top-0 z-10' : ''}`}>
        <button type="button" aria-expanded={open} onClick={() => onOpen(file.path, !open)} className={`flex min-w-0 flex-1 items-center gap-2 text-left text-base ${phone ? 'min-h-11 py-1 pl-3' : 'px-3 py-1.5'}`}>
          <Icon name={open ? 'down' : 'right'} className={`flex-none text-faint ${phone ? 'size-4' : 'size-3.5'}`} />
          <span className={`flex min-w-0 flex-1 ${phone ? 'flex-col' : 'items-baseline gap-2'}`} title={file.path}>
            <span className="min-w-0 truncate font-semibold text-text">{baseName(file.path)}</span>
            {phone ? (
              <span className="flex min-w-0 flex-wrap gap-x-2">
                {folder}
                {marks}
              </span>
            ) : (
              folder
            )}
          </span>
          {!phone && marks}
          {(file.binary === null || file.added + file.removed > 0) && <span className="font-mono text-xs text-faint">{countText(file.added, file.removed)}</span>}
        </button>
        {!phone && notes.rider !== null && (
          <button type="button" aria-label={`Open ${baseName(file.path)} in Rider`} onClick={() => notes.rider?.(file.path)} className="px-2 text-sm text-faint hover:text-text">
            Rider
          </button>
        )}
        <button
          type="button"
          aria-label={`Path menu of ${baseName(file.path)}`}
          onClick={(event) => notes.menu(file.path, { x: event.clientX, y: event.clientY }, lines.find((line) => line.kind === '+')?.now ?? lines[0]?.now ?? null)}
          className="phone-hit px-2 text-faint hover:text-text"
        >
          {phone ? <Icon name="dots" className="mx-auto size-4.5" /> : '⋯'}
        </button>
        <button type="button" aria-label={`Comment on ${baseName(file.path)}`} onClick={() => openField({ from: null, to: null, id: null, text: '' })} className="phone-hit px-2 text-faint hover:text-text">
          {phone ? <Icon name="message" className="mx-auto size-4.5" /> : '+'}
        </button>
      </div>
      {mine.filter((comment) => comment.from === null).map((comment) => (fieldHere(comment.id, null) ? <div key={comment.id}>{fieldOf}</div> : shown(comment)))}
      {fieldHere(null, null) && fieldOf}
      {!open && file.binary === null && (
        <button type="button" onClick={() => onOpen(file.path, true)} className={`px-3 text-base text-acc2 ${phone ? 'phone-hit w-full' : 'py-1 hover:underline'}`}>
          {`Show ${plural(file.added + file.removed, 'changed line')}${hidden === 0 ? '' : ` · ${plural(hidden, 'hit')}`}`}
        </button>
      )}
      {file.binary !== null ? (
        <p data-testid="binary-row" className="px-3 py-1.5 font-mono text-sm leading-4 text-muted">{`${file.binary.large === true ? 'Large file' : 'Binary file'}: ${sizeText(file.binary.oldSize)} → ${sizeText(file.binary.newSize)}`}</p>
      ) : (
        open && (
          <View
            file={view}
            layout="unified"
            wrap
            changeMarks
            wordMarks={false}
            query={query}
            {...(phone
              ? {
                  oneNumber: true,
                  onLineMenu: (line: DiffLine) => {
                    const at = lines.findIndex((other) => other.old === line.old && other.now === line.now);
                    if (at !== -1) openField({ from: at, to: at, id: null, text: '' });
                  },
                }
              : {
                  gutter: (_: DiffLine, at: number) => (
                    <button
                      type="button"
                      aria-label={`Comment on line ${numberOf(lines[at]) ?? ''}`}
                      onPointerDown={() => setDragFrom(at)}
                      onPointerUp={() => {
                        if (dragFrom !== null && dragFrom !== at) openField({ from: dragFrom, to: at, id: null, text: '' });
                        setDragFrom(null);
                      }}
                      onClick={() => openField({ from: at, to: at, id: null, text: '' })}
                      className="w-4 text-faint opacity-0 group-hover:opacity-100 focus:opacity-100"
                    >
                      +
                    </button>
                  ),
                })}
            lineSlot={(_, at) => (
              <>
                {mine.filter((comment) => comment.from !== null && comment.to !== null && lastAt.get(keyOf(comment.side?.to ?? 'new', comment.to)) === at).map((comment) => (fieldHere(comment.id, at) ? <div key={comment.id}>{fieldOf}</div> : shown(comment)))}
                {fieldHere(null, at) && fieldOf}
              </>
            )}
          />
        )
      )}
    </section>
  );
}, (before, after) => before.open === after.open && before.onOpen === after.onOpen && before.root === after.root && before.query === after.query && before.hidden === after.hidden && before.phone === after.phone && before.notes === after.notes && JSON.stringify(before.file) === JSON.stringify(after.file));

export default defineUi(shared, (api) => {
  giveFieldsBack();
  window.addEventListener('pagehide', keepFields);
  const pane = `${api.name}.diff`;
  const open = (sessionId: string, view: PaneView): void => api.openPane(sessionId, pane, { state: view, focus: true });
  const shown: { step: ((by: number) => void) | null; find: (() => void) | null; send: (() => void) | null } = { step: null, find: null, send: null };

  function DiffPane({ sessionId, state, setState, fill, onFill, onClose }: PaneProps) {
    const diffs = api.useData('diffs', sessionId);
    if (diffs?.incognito === true) unkept.add(sessionId);
    const git = api.useData('git', sessionId);
    const comments = api.useData('comments', sessionId) ?? none;
    const guard = api.useGuard(sessionId)('engine');
    const phone = api.usePhone();
    const [picking, setPicking] = useState(false);
    const view = paneViewOf(state);
    const scroll = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const findBox = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState<string | null>(null);
    const needle = useDeferredValue(query ?? '').toLowerCase();
    const [hits, setHits] = useState({ at: 0, all: 0 });
    const [sending, setSending] = useState(false);
    const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({});
    const [target, setTarget] = useState<{ file: string } | null>(null);
    const setOpen = useCallback((file: string, open: boolean): void => setFolds((now) => ({ ...now, [`${view.diff}:${file}`]: open })), [view.diff]);
    const at = useRef(-1);
    const stepThrough = (selector: string, by: number): void => {
      const marks = [...(scroll.current?.querySelectorAll<HTMLElement>(selector) ?? [])];
      if (marks.length === 0) return;
      if (at.current === -1) {
        const top = scroll.current?.getBoundingClientRect().top ?? 0;
        const below = marks.findIndex((mark) => mark.getBoundingClientRect().top >= top);
        const first = below === -1 ? marks.length : below;
        at.current = by > 0 ? first % marks.length : (first - 1 + marks.length) % marks.length;
      } else at.current = (((at.current + by) % marks.length) + marks.length) % marks.length;
      if (selector === '[data-match]') setHits({ at: at.current + 1, all: marks.length });
      const reach = (tries: number): void => {
        const now = [...(scroll.current?.querySelectorAll<HTMLElement>(selector) ?? [])];
        const mark = now[at.current];
        for (const item of now) item.toggleAttribute('data-current', item === mark);
        mark?.scrollIntoView?.({ block: 'center' });
        if (mark?.dataset.far !== undefined && tries > 0) requestAnimationFrame(() => reach(tries - 1));
      };
      reach(10);
    };
    useEffect(() => {
      shown.step = (by) => stepThrough('[data-change]', by);
      shown.send = sendComments;
      shown.find = () => {
        setQuery((current) => current ?? '');
        setTimeout(() => findBox.current?.focus(), 0);
      };
      return () => {
        shown.step = null;
        shown.find = null;
        shown.send = null;
      };
    });
    useEffect(() => {
      at.current = -1;
    }, [view.diff, needle]);
    const turn = view.tool === undefined ? diffs?.turns.find((item) => item.id === view.diff) : diffs?.turns.find((item) => item.tools.includes(view.tool as string));
    useEffect(() => {
      if (view.tool !== undefined && turn !== undefined) setState({ diff: turn.id, ...(view.file === undefined ? {} : { file: view.file }) });
    }, [view.tool, view.file, turn, setState]);
    const rewindPrompt = view.diff.startsWith('rewind:') ? view.diff.slice('rewind:'.length) : null;
    const [preview, setPreview] = useState<{ prompt: string; files: FileChange[] } | null>(null);
    useEffect(() => {
      if (rewindPrompt === null) return;
      api.call('rewindPreview', { sessionId, prompt: rewindPrompt }).then(
        (files) => setPreview({ prompt: rewindPrompt, files: files ?? [] }),
        (error: unknown) => {
          setPreview({ prompt: rewindPrompt, files: [] });
          api.notice(`The rewind preview could not be read: ${error instanceof Error ? error.message : String(error)}`);
        },
      );
    }, [rewindPrompt, sessionId]);
    const rewindOn = api.useGuard(sessionId)('rewind');
    const diffName = rewindPrompt !== null ? `Rewind preview ${rewindPrompt.slice(0, 8)}` : view.diff === 'session' ? 'Session diff' : view.diff === 'uncommitted' ? 'Uncommitted' : view.diff === 'branch' ? 'Branch' : `T${turn?.index ?? '?'}`;
    const notes = useMemo(
      (): CommentProps => ({
        comments,
        diff: diffName,
        diffId: view.diff,
        place: `${sessionId}|${view.diff}`,
        save: (comment: DiffComment) => void api.call('saveComment', { sessionId, comment }),
        discard: (id: string) => void api.call('removeComments', { sessionId, ids: [id] }),
        rider: api.opensPaths()
          ? (file: string) =>
              void api.call('openInRider', { sessionId, diff: view.diff, file }).then(({ error }) => {
                if (error !== null) api.notice(error);
              })
          : null,
        menu: (file: string, at: { x: number; y: number }, line: number | null) => api.openPathMenu(file, { sessionId, at, ...(line === null ? {} : { line }) }),
      }),
      [comments, diffName, view.diff, sessionId],
    );
    function sendComments(): void {
      if (!guard.on || sending || comments.length === 0) return;
      const ids = comments.map((comment) => comment.id);
      setSending(true);
      void api.send(sessionId, commentsPrompt(comments)).then((error) => {
        setSending(false);
        if (error !== null) return api.notice(error);
        void api.call('removeComments', { sessionId, ids });
        if (phone) onClose();
      });
    }
    const files = rewindPrompt !== null ? (preview?.prompt === rewindPrompt ? preview.files : []) : view.diff === 'session' ? (diffs?.session ?? []) : view.diff === 'uncommitted' ? (git?.uncommitted ?? []) : view.diff === 'branch' ? (git?.branch ?? []) : (turn?.files ?? []);
    const isOpen = (file: FileChange): boolean => folds[`${view.diff}:${file.path}`] ?? !collapsedAtStart(file);
    const hidden = useMemo(() => new Map(needle === '' ? [] : files.filter((file) => file.binary === null && !isOpen(file)).map((file) => [file.path, hitsOf(file, needle)] as const).filter(([, count]) => count > 0)), [files, folds, view.diff, needle]);
    const hiddenHits = [...hidden.values()].reduce((sum, count) => sum + count, 0);
    const findKey = (event: KeyboardEvent<HTMLInputElement>): void => {
      const first = hits.all === 0 ? [...hidden.keys()][0] : undefined;
      if (event.key === 'Enter' && first !== undefined) show(first);
      else if (event.key === 'Enter' || event.key === 'F3') stepThrough('[data-match]', event.shiftKey ? -1 : 1);
      else if (event.key === 'Escape') closeFind();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    const closeFind = (): void => {
      setQuery(null);
      scroll.current?.focus();
    };
    useEffect(() => {
      const all = needle === '' ? 0 : (scroll.current?.querySelectorAll('[data-match]').length ?? 0);
      setHits((before) => (before.at === 0 && before.all === all ? before : { at: 0, all }));
    }, [needle, diffs, git, view.diff, folds]);
    const jump = (file: string): void => [...(scroll.current?.querySelectorAll<HTMLElement>('[data-file]') ?? [])].find((item) => item.dataset.file === file)?.scrollIntoView?.({ block: 'start' });
    const show = (file: string): void => {
      setOpen(file, true);
      setTarget({ file });
    };
    useEffect(() => {
      if (target !== null) jump(target.file);
    }, [target]);
    const loaded = diffs !== undefined;
    useEffect(() => {
      if (view.file !== undefined && loaded) show(view.file);
    }, [view.file, view.diff, loaded]);
    const ready = loaded && (view.diff === 'uncommitted' || view.diff === 'branch' ? git !== undefined : rewindPrompt === null || preview?.prompt === rewindPrompt);
    useSteadyPlace(scroll, content, ready && files.length > 0);
    const placed = (comment: DiffComment): boolean => {
      const found = inDiff(comment, view.diff, diffName) ? files.find((item) => item.path === comment.path) : undefined;
      if (found === undefined) return false;
      return comment.from === null || (comment.to !== null && linesOf(found).some((line) => keyOf(sideOf(line), numberOf(line)) === keyOf(comment.side?.to ?? 'new', comment.to)));
    };
    const stray = ready ? comments.filter((comment) => !placed(comment)) : none;
    const phoneMenu = [
      { id: 'find', label: 'Find in the diff', run: () => shown.find?.() },
      ...(turn !== undefined && view.diff === turn.id ? [{ id: 'rewind', label: 'Rewind to before this Turn', ...(rewindOn.on ? {} : { off: rewindOn.reason }), run: () => api.openRewind(sessionId, turn.id) }] : []),
    ];
    return (
      <div data-testid="diff-pane" className="flex min-h-0 flex-1 flex-col">
        <api.PhoneTitle title="Changes" sub={!ready || files.length === 0 ? null : `${plural(files.length, 'file')} · ${countText(...sums(files))}`} back={onClose} />
        <api.PhoneMenu items={phoneMenu} />
        {files.length > 1 && (
          <api.PhoneActions>
            <button type="button" aria-label="Files" aria-haspopup="dialog" onClick={() => setPicking(true)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d="M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h11" />
              </svg>
            </button>
          </api.PhoneActions>
        )}
        {picking && (
          <api.Sheet label="Files" title={plural(files.length, 'changed file')} onClose={() => setPicking(false)}>
            {files.map((file) => (
              <api.SheetRow
                key={file.path}
                label={baseName(file.path)}
                detail={folderIn(file.path, diffs?.folder ?? null) || undefined}
                value={file.binary === null || file.added + file.removed > 0 ? countText(file.added, file.removed) : 'binary'}
                onSelect={() => {
                  setPicking(false);
                  show(file.path);
                }}
              />
            ))}
          </api.Sheet>
        )}
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <api.Select
            label="Diff"
            value={view.diff}
            shown={phone && turn !== undefined ? turn.prompt || `Turn ${turn.index}` : undefined}
            options={[
              { value: 'session', label: 'Session diff' },
              ...(diffs?.turns ?? []).map((item) => {
                const counts = `${plural(item.files.length, 'file')} ${countText(...sums(item.files))}`;
                return { value: item.id, ...(phone ? { label: item.prompt || `Turn ${item.index}`, detail: `T${item.index} · ${counts}`.trim() } : { label: `T${item.index} ${item.prompt} · ${counts}`.trim() }) };
              }),
              ...(git != null ? [{ value: 'uncommitted', label: 'Uncommitted' }] : []),
              ...(git?.branch != null ? [{ value: 'branch', label: 'Branch' }] : []),
              ...(rewindPrompt !== null ? [{ value: view.diff, label: 'Rewind preview' }] : []),
            ]}
            onChange={(diff) => setState({ diff })}
            className="min-w-0 flex-1"
          />
          {!phone && turn !== undefined && view.diff === turn.id && (
            <button type="button" disabled={!rewindOn.on} title={rewindOn.on ? undefined : rewindOn.reason} onClick={() => api.openRewind(sessionId, turn.id)} className="btn btn-secondary">
              Rewind to before this Turn
            </button>
          )}
          {!phone && (
            <>
              <button type="button" aria-label={fill ? 'Back to the chat' : 'Fill the Tab'} title={fill ? 'Show the chat again' : 'Fill the Tab'} aria-pressed={fill} onClick={() => onFill(!fill)} className={headButton}>
                <api.Icon name="right" className={`size-3.5 ${fill ? '' : 'rotate-180'}`} />
              </button>
              <button type="button" aria-label="Close the Diff pane" title="Close the changes" onClick={onClose} className={headButton}>
                <api.Icon name="x" className="size-3.5" />
              </button>
            </>
          )}
        </div>
        {rewindPrompt !== null && <p className="px-3 py-1.5 text-base text-muted">Each file from its text at that Prompt to the file now. The restore can also undo changes that commands made to these files.</p>}
        {query !== null && (
          <div className={`flex flex-none items-center ${phone ? 'border-b border-line2 bg-raised pl-3' : 'mx-3 my-1.5 gap-2 text-base'}`}>
            <input
              ref={findBox}
              data-keeps-esc=""
              aria-label="Find in the diff"
              placeholder={phone ? 'Find in the diff' : undefined}
              enterKeyHint="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={findKey}
              className={phone ? 'h-11 min-w-0 flex-1 bg-transparent text-md outline-none placeholder:text-faint' : 'field h-7 min-w-0 flex-1 px-2'}
            />
            <span className="flex-none text-faint tabular-nums">{query === '' ? '' : [hits.all === 0 ? (hiddenHits === 0 ? 'No hits' : null) : hits.at === 0 ? whole(hits.all) : `${whole(hits.at)} of ${whole(hits.all)}`, hiddenHits === 0 ? null : `${whole(hiddenHits)} in folded files`].filter((part) => part !== null).join(' · ')}</span>
            {phone &&
              ([['Previous hit', -1], ['Next hit', 1]] as const).map(([label, by]) => (
                <button key={label} type="button" aria-label={label} disabled={hits.all === 0} onClick={() => stepThrough('[data-match]', by)} className="grid size-11 flex-none place-items-center text-muted disabled:opacity-40">
                  <api.Icon name="down" className={`size-4.5 ${by < 0 ? 'rotate-180' : ''}`} />
                </button>
              ))}
            <button type="button" aria-label="Close the find bar" title="Close (Esc)" onClick={closeFind} className={`flex-none text-muted ${phone ? 'grid size-11 place-items-center' : 'px-1.5 hover:text-text'}`}>
              {phone ? <api.Icon name="x" className="size-4.5" /> : '×'}
            </button>
          </div>
        )}
        {stray.length > 0 && (
          <ul aria-label="Comments not in this diff" className="flex-none border-b border-line py-1">
            {stray.map((comment) => (
              <li key={comment.id} data-testid="stray-comment" className={`mx-3 my-1 flex gap-2 font-sans text-base ${phone ? 'items-center' : 'items-start'}`}>
                <p className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <span className="text-faint">{`${baseName(comment.path)}${comment.from === null ? '' : `:${comment.from}`} · ${comment.diff} · `}</span>
                  {comment.text}
                </p>
                <button type="button" onClick={() => notes.discard(comment.id)} className={phone ? 'phone-hit px-2 text-acc2' : 'text-acc2 hover:underline'}>
                  Discard
                </button>
              </li>
            ))}
          </ul>
        )}
        {!ready ? (
          <api.Wait text={diffs === undefined ? 'Reading the diffs…' : rewindPrompt !== null ? 'Reading the rewind preview…' : 'Reading the git diff…'} className="px-3 py-2" />
        ) : files.length === 0 ? (
          <div className="flex flex-col items-start gap-2 px-3 py-2 text-muted">
            <p>{view.diff === 'session' ? 'Claude edited no file in this Session, or each file has its old text again.' : 'No changes'}</p>
            {view.diff === 'session' && (git?.uncommitted.length ?? 0) > 0 && (
              <button type="button" onClick={() => setState({ diff: 'uncommitted' })} className={phone ? 'phone-hit text-left text-acc2' : 'text-acc2 hover:underline'}>
                {`Show the uncommitted changes of git: ${plural(git?.uncommitted.length ?? 0, 'file')}`}
              </button>
            )}
          </div>
        ) : (
          <>
            <ul hidden={phone} aria-label="Files" className="max-h-48 flex-none overflow-y-auto border-b border-line py-1">
              {files.map((file) => (
                <li key={file.path}>
                  <button type="button" onClick={() => show(file.path)} title={file.path} className="flex w-full items-center gap-2 px-3 py-0.5 text-left text-base hover:bg-hover">
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="max-w-full flex-none truncate">{baseName(file.path)}</span>
                      <span className="min-w-0 truncate text-sm text-faint empty:hidden">{folderIn(file.path, diffs?.folder ?? null)}</span>
                    </span>
                    <span className="font-mono text-xs text-faint">{file.binary === null || file.added + file.removed > 0 ? countText(file.added, file.removed) : 'binary'}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div ref={scroll} tabIndex={-1} data-testid="diff-scroll" className="outline-none min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]">
              <div ref={content}>
                {files.map((file) => (
                  <FileDiff key={`${view.diff}:${file.path}`} file={file} open={isOpen(file)} onOpen={setOpen} root={diffs?.folder ?? null} query={needle} hidden={hidden.get(file.path) ?? 0} notes={notes} phone={phone} View={api.DiffView} Icon={api.Icon} />
                ))}
              </div>
            </div>
          </>
        )}
        {comments.length > 0 && !(phone && query !== null) && (
          <div className="flex items-center gap-2 border-t border-line px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-base text-muted">{guard.on ? '' : guard.reason}</span>
            <api.BusyButton busy={sending} busyText="Sending…" disabled={!guard.on} onClick={sendComments} className="btn btn-secondary">
              {`Send ${plural(comments.length, 'comment')}`}
            </api.BusyButton>
          </div>
        )}
      </div>
    );
  }

  function Chip({ sessionId }: ChatHeaderItemProps) {
    const session = api.useData('counts', sessionId)?.session;
    const none = session === undefined || session.files === 0;
    const counts = none ? '' : countText(session.added, session.removed) || plural(session.files, 'file');
    const names = none ? [] : session.names;
    return (
      <button
        type="button"
        data-testid="diff-chip"
        aria-label={session === undefined ? 'Diff' : none ? 'No changes' : `Changes ${counts}`}
        title={session === undefined ? 'Reading the changes…' : none ? 'Claude changed no file in this Session' : [`${plural(session.files, 'file')} changed in this Session`, ...names.slice(0, namesShown), ...(names.length > namesShown ? [`and ${names.length - namesShown} more`] : [])].join('\n')}
        onClick={() => open(sessionId, { diff: 'session' })}
        className="flex h-7 min-w-7 flex-none items-center justify-center gap-1.5 rounded-[3px] px-1.5 text-sm text-faint tabular-nums hover:bg-hover hover:text-text"
      >
        <api.Icon name="diff" className="size-3.5 flex-none" />
        {counts !== '' && (
          <span>
            {counts.split(' ').map((part, index) => (
              <Fragment key={part}>
                {index > 0 && ' '}
                <span className={part.startsWith('+') ? 'text-green' : part.startsWith('−') ? 'text-red' : ''}>{part}</span>
              </Fragment>
            ))}
          </span>
        )}
      </button>
    );
  }

  function TurnEnd({ sessionId, turn, changes }: TurnEndProps) {
    if (changes === null || changes.files === 0) return null;
    return (
      <button type="button" data-testid="turn-diff-link" onClick={() => open(sessionId, { diff: turn })} className="flex-none whitespace-nowrap text-acc2 hover:underline">
        {`${plural(changes.files, 'file')} ${countText(changes.added, changes.removed)}`.trim()}
      </button>
    );
  }

  function PhoneChip({ sessionId }: ChatHeaderItemProps) {
    const session = api.useData('counts', sessionId)?.session;
    const counts = session === undefined || session.files === 0 ? 'none' : countText(session.added, session.removed);
    return <api.PhoneMenu items={[{ id: 'changes', label: 'Changes', value: counts, icon: <api.Icon name="diff" />, run: () => open(sessionId, { diff: 'session' }) }]} />;
  }

  function PhoneTurnEnd({ sessionId, turn, changes }: TurnEndProps) {
    if (changes === null || changes.files === 0) return null;
    return <api.SheetRow icon={<api.Icon name="diff" />} label={plural(changes.files, 'changed file')} value={countText(changes.added, changes.removed)} onSelect={() => open(sessionId, { diff: turn })} />;
  }

  return {
    panes: [{ id: 'diff', title: 'Diff', component: DiffPane }],
    chatHeaderItems: [{ id: 'chip', component: (props) => (api.usePhone() ? <PhoneChip {...props} /> : <Chip {...props} />) }],
    turnEndItems: [{ id: 'counts', component: (props) => (api.usePhone() ? <PhoneTurnEnd {...props} /> : <TurnEnd {...props} />) }],
    commands: [
      {
        name: 'toggle',
        title: 'Open or close the Diff pane',
        keys: { keys: ['Ctrl+Shift+D'], context: 'Whole window', terminal: 'kept' },
        run: ({ sessionId }) => {
          if (sessionId === undefined) return;
          if (api.paneOf(sessionId) === pane) api.closePane(sessionId);
          else api.openPane(sessionId, pane, { focus: true });
        },
      },
      { name: 'rewind-preview', title: 'Open the Diff pane with the rewind preview of a Prompt', run: ({ sessionId, args }) => (sessionId === undefined || args === undefined ? undefined : open(sessionId, { diff: `rewind:${args}` })) },
      { name: 'uncommitted', title: 'Open the Diff pane with the Uncommitted diff', run: ({ sessionId }) => (sessionId === undefined ? undefined : open(sessionId, { diff: 'uncommitted' })) },
      { name: 'next-change', title: 'Next change. It goes on into the next file.', keys: { keys: ['F7', 'F8'], context: 'Diff pane' }, run: () => shown.step?.(1) },
      { name: 'previous-change', title: 'Previous change. It goes on into the previous file.', keys: { keys: ['Shift+F7', 'Shift+F8'], context: 'Diff pane' }, run: () => shown.step?.(-1) },
      { name: 'send-comments', title: 'Send all comments as one Prompt. While a Turn runs, it goes to the Queue.', keys: { keys: ['Ctrl+Enter'], context: 'Diff pane' }, run: () => shown.send?.() },
      { name: 'find', title: 'Find in the diff', keys: { keys: ['Ctrl+F'], context: 'Diff pane' }, run: () => shown.find?.() },
      { name: 'open', title: 'Open the Diff pane at a diff', run: ({ sessionId, args }) => (sessionId === undefined ? undefined : open(sessionId, { diff: args === undefined || args === '' ? 'session' : args })) },
      {
        name: 'open-file',
        title: 'Open the Diff pane at one file of one diff',
        run: ({ sessionId, args }) => {
          if (sessionId === undefined || args === undefined) return;
          const target = JSON.parse(args) as { diff?: string; toolUseId?: string; file?: string };
          open(sessionId, { diff: target.diff ?? 'session', ...(target.file === undefined ? {} : { file: target.file }), ...(target.toolUseId === undefined ? {} : { tool: target.toolUseId }) });
        },
      },
    ],
  };
});

function sums(files: readonly FileChange[]): [number, number] {
  return [files.reduce((sum, file) => sum + file.added, 0), files.reduce((sum, file) => sum + file.removed, 0)];
}
