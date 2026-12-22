import { memo, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import { commentsPrompt, defineUi, isOutdated, linesOfHunks, type ChatHeaderItemProps, type DiffComment, type DiffLine, type DiffSide, type DiffViewProps, type FileChange, type PaneProps, type TurnEndProps } from '@harness/extension-api';
import { collapsedAtStart, countText, paneViewOf, shared, type PaneView } from './shared.ts';

const baseName = (file: string): string => file.split(/[\\/]/).at(-1) ?? file;
const folderName = (file: string): string => file.split(/[\\/]/).slice(0, -1).join('\\');
const sizeText = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

const linesOf = (file: FileChange): DiffLine[] => linesOfHunks(file.hunks);

const numberOf = (line: DiffLine | undefined): number | null => line?.now ?? line?.old ?? null;

const sideOf = (line: DiffLine | undefined): DiffSide => (line !== undefined && line.now === null ? 'old' : 'new');

const keyOf = (side: DiffSide, number: number | null): string => `${side}:${number}`;

const inDiff = (comment: DiffComment, id: string, label: string): boolean => (comment.diffId === undefined ? comment.diff === label : comment.diffId === id);

const none: DiffComment[] = [];

type Field = { from: number | null; to: number | null; id: string | null; text: string };
type Kept = { field: Field; lines: readonly DiffLine[] };

const keptFields = new Map<string, Kept>();

export function movedLine(before: readonly DiffLine[], after: readonly DiffLine[], index: number): number {
  const line = before[index];
  if (line === undefined) return Math.min(index, after.length - 1);
  let best = -1;
  after.forEach((other, at) => {
    if (other.kind === line.kind && other.text === line.text && (best === -1 || Math.abs(at - index) < Math.abs(best - index))) best = at;
  });
  return best === -1 ? Math.max(0, Math.min(index, after.length - 1)) : best;
}

const movedField = ({ field, lines }: Kept, after: readonly DiffLine[]): Field => ({ ...field, from: field.from === null ? null : movedLine(lines, after, field.from), to: field.to === null ? null : movedLine(lines, after, field.to) });

export type CommentProps = { place: string; comments: readonly DiffComment[]; diff: string; diffId: string; save(comment: DiffComment): void; discard(id: string): void; rider(file: string): void; menu(file: string, at: { x: number; y: number }, line: number | null): void };

function CommentField({ field, onText, onSave, onClose }: { field: Field; onText(text: string): void; onSave(): void; onClose(): void }) {
  return (
    <textarea
      data-keeps-esc=""
      aria-label="Diff comment"
      autoFocus
      value={field.text}
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey) {
          event.preventDefault();
          if (field.text.trim() !== '') onSave();
        }
      }}
      className="field mx-3 my-1.5 block w-[calc(100%-1.5rem)] px-2 py-1 font-sans text-[12.5px]"
    />
  );
}

function SavedComment({ comment, outdated, onEdit, onDiscard }: { comment: DiffComment; outdated: boolean; onEdit(): void; onDiscard(): void }) {
  return (
    <div data-testid="diff-comment" className="mx-3 my-1.5 flex items-start gap-2 rounded-[3px] border border-line2 bg-raised px-2 py-1 font-sans text-[12.5px]">
      <p className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.text}</p>
      {outdated && <span className="chip">outdated</span>}
      <button type="button" onClick={onEdit} className="text-acc2 hover:underline">
        Edit
      </button>
      <button type="button" onClick={onDiscard} className="text-acc2 hover:underline">
        Discard
      </button>
    </div>
  );
}

type FileDiffProps = { file: FileChange; query: string; notes: CommentProps; View: ComponentType<DiffViewProps> };

const FileDiff = memo(function FileDiff({ file, query, notes, View }: FileDiffProps) {
  const [open, setOpen] = useState(!collapsedAtStart(file));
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
    file.outside ? 'changed outside this Session' : null,
  ].filter((mark) => mark !== null);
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
  const shown = (comment: DiffComment) => (
    <SavedComment key={comment.id} comment={comment} outdated={isOutdated(comment, refs)} onEdit={() => setField({ from: null, to: null, id: comment.id, text: comment.text })} onDiscard={() => notes.discard(comment.id)} />
  );
  const fieldHere = (id: string | null, at: number | null): boolean => field !== null && field.id === id && (id !== null || (at === null ? field.from === null : field.from !== null && Math.max(field.from, field.to ?? field.from) === at));
  const fieldOf = <CommentField field={field ?? { from: null, to: null, id: null, text: '' }} onText={(text) => setField((current) => (current === null ? null : { ...current, text }))} onSave={save} onClose={() => setField(null)} />;
  return (
    <section data-file={file.path} aria-label={file.path} className="border-b border-line">
      <div className="flex items-center bg-raised">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-[12.5px]">
          <span className="flex min-w-0 flex-1 items-baseline gap-2" title={file.path}>
            <span className="min-w-0 truncate font-semibold text-text">{baseName(file.path)}</span>
            <span className="min-w-0 flex-1 shrink-[10] truncate text-[11.5px] text-faint">{folderName(file.path)}</span>
          </span>
          {marks.map((mark) => (
            <span key={mark} className="chip">
              {mark}
            </span>
          ))}
          {(file.binary === null || file.added + file.removed > 0) && <span className="font-mono text-[11px] text-faint">{countText(file.added, file.removed)}</span>}
        </button>
        <button type="button" aria-label={`Open ${baseName(file.path)} in Rider`} onClick={() => notes.rider(file.path)} className="px-2 text-[12px] text-faint hover:text-text">
          Rider
        </button>
        <button
          type="button"
          aria-label={`Path menu of ${baseName(file.path)}`}
          onClick={(event) => notes.menu(file.path, { x: event.clientX, y: event.clientY }, lines.find((line) => line.kind === '+')?.now ?? lines[0]?.now ?? null)}
          className="px-2 text-faint hover:text-text"
        >
          ⋯
        </button>
        <button type="button" aria-label={`Comment on ${baseName(file.path)}`} onClick={() => setField({ from: null, to: null, id: null, text: '' })} className="px-2 text-faint hover:text-text">
          +
        </button>
      </div>
      {mine.filter((comment) => comment.from === null).map((comment) => (fieldHere(comment.id, null) ? <div key={comment.id}>{fieldOf}</div> : shown(comment)))}
      {fieldHere(null, null) && fieldOf}
      {file.binary !== null ? (
        <p data-testid="binary-row" className="px-3 py-1.5 font-mono text-xs text-muted">{`${file.binary.large === true ? 'Large file' : 'Binary file'}: ${sizeText(file.binary.oldSize)} → ${sizeText(file.binary.newSize)}`}</p>
      ) : (
        open && (
          <View
            file={view}
            layout="unified"
            wrap
            changeMarks
            wordMarks={false}
            query={query}
            gutter={(_, at) => (
              <button
                type="button"
                aria-label={`Comment on line ${numberOf(lines[at]) ?? ''}`}
                onPointerDown={() => setDragFrom(at)}
                onPointerUp={() => {
                  if (dragFrom !== null && dragFrom !== at) setField({ from: dragFrom, to: at, id: null, text: '' });
                  setDragFrom(null);
                }}
                onClick={() => setField({ from: at, to: at, id: null, text: '' })}
                className="w-4 text-faint opacity-0 group-hover:opacity-100 focus:opacity-100"
              >
                +
              </button>
            )}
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
}, (before, after) => before.query === after.query && before.notes === after.notes && JSON.stringify(before.file) === JSON.stringify(after.file));

export default defineUi(shared, (api) => {
  const pane = `${api.name}.diff`;
  const open = (sessionId: string, view: PaneView): void => api.openPane(sessionId, pane, { state: view, focus: true });
  const shown: { step: ((by: number) => void) | null; find: (() => void) | null; send: (() => void) | null } = { step: null, find: null, send: null };

  function DiffPane({ sessionId, state, setState, fill, onFill, onClose }: PaneProps) {
    const diffs = api.useData('diffs', sessionId);
    const git = api.useData('git', sessionId);
    const comments = api.useData('comments', sessionId) ?? none;
    const guard = api.useGuard(sessionId)('engine');
    const view = paneViewOf(state);
    const scroll = useRef<HTMLDivElement>(null);
    const findBox = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState<string | null>(null);
    const [hits, setHits] = useState({ at: 0, all: 0 });
    const [sending, setSending] = useState(false);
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
      for (const mark of marks) mark.removeAttribute('data-current');
      const mark = marks[at.current] as HTMLElement;
      mark.setAttribute('data-current', '');
      mark.scrollIntoView?.({ block: 'center' });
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
    }, [view.diff, query]);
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
        rider: (file: string) =>
          void api.call('openInRider', { sessionId, diff: view.diff, file }).then(({ error }) => {
            if (error !== null) api.notice(error);
          }),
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
        if (error === null) void api.call('removeComments', { sessionId, ids });
        else api.notice(error);
      });
    }
    const files = rewindPrompt !== null ? (preview?.prompt === rewindPrompt ? preview.files : []) : view.diff === 'session' ? (diffs?.session ?? []) : view.diff === 'uncommitted' ? (git?.uncommitted ?? []) : view.diff === 'branch' ? (git?.branch ?? []) : (turn?.files ?? []);
    const findKey = (event: KeyboardEvent<HTMLInputElement>): void => {
      if (event.key === 'Enter' || event.key === 'F3') stepThrough('[data-match]', event.shiftKey ? -1 : 1);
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
      const all = query === null || query === '' ? 0 : (scroll.current?.querySelectorAll('[data-match]').length ?? 0);
      setHits((before) => (before.at === 0 && before.all === all ? before : { at: 0, all }));
    }, [query, diffs, git, view.diff]);
    const jump = (file: string): void => [...(scroll.current?.querySelectorAll<HTMLElement>('[data-file]') ?? [])].find((item) => item.dataset.file === file)?.scrollIntoView?.({ block: 'start' });
    const loaded = diffs !== undefined;
    useEffect(() => {
      if (view.file !== undefined && loaded) jump(view.file);
    }, [view.file, view.diff, loaded]);
    const ready = loaded && (view.diff === 'uncommitted' || view.diff === 'branch' ? git !== undefined : rewindPrompt === null || preview?.prompt === rewindPrompt);
    const placed = (comment: DiffComment): boolean => {
      const found = inDiff(comment, view.diff, diffName) ? files.find((item) => item.path === comment.path) : undefined;
      if (found === undefined) return false;
      return comment.from === null || (comment.to !== null && linesOf(found).some((line) => keyOf(sideOf(line), numberOf(line)) === keyOf(comment.side?.to ?? 'new', comment.to)));
    };
    const stray = ready ? comments.filter((comment) => !placed(comment)) : none;
    return (
      <div data-testid="diff-pane" className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <api.Select
            label="Diff"
            value={view.diff}
            options={[
              { value: 'session', label: 'Session diff' },
              ...(diffs?.turns ?? []).map((item) => ({ value: item.id, label: `T${item.index} ${item.prompt} · ${plural(item.files.length, 'file')} ${countText(...sums(item.files))}` })),
              ...(git != null ? [{ value: 'uncommitted', label: 'Uncommitted' }] : []),
              ...(git?.branch != null ? [{ value: 'branch', label: 'Branch' }] : []),
              ...(rewindPrompt !== null ? [{ value: view.diff, label: 'Rewind preview' }] : []),
            ]}
            onChange={(diff) => setState({ diff })}
            className="min-w-0 flex-1"
          />
          {turn !== undefined && view.diff === turn.id && (
            <button type="button" disabled={!rewindOn.on} title={rewindOn.on ? undefined : rewindOn.reason} onClick={() => api.openRewind(sessionId, turn.id)} className="btn btn-secondary">
              Rewind to before this turn
            </button>
          )}
          <button type="button" aria-label={fill ? 'Back to the chat' : 'Fill the Tab'} aria-pressed={fill} onClick={() => onFill(!fill)} className="btn btn-secondary">
            {fill ? 'Back' : 'Fill'}
          </button>
          <button type="button" aria-label="Close the Diff pane" onClick={onClose} className="btn btn-secondary">
            Close
          </button>
        </div>
        {rewindPrompt !== null && <p className="px-3 py-1.5 text-[12.5px] text-muted">Each file from its text at that Prompt to the file now. The restore can also undo changes that commands made to these files.</p>}
        {query !== null && (
          <div className="mx-3 my-1.5 flex flex-none items-center gap-2 text-[12.5px]">
            <input ref={findBox} data-keeps-esc="" aria-label="Find in the diff" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={findKey} className="field h-7 min-w-0 flex-1 px-2" />
            <span className="flex-none text-faint tabular-nums">{query === '' ? '' : hits.all === 0 ? 'No hits' : hits.at === 0 ? `${hits.all}` : `${hits.at} of ${hits.all}`}</span>
            <button type="button" aria-label="Close the find bar" title="Close (Esc)" onClick={closeFind} className="flex-none px-1.5 text-muted hover:text-text">
              ×
            </button>
          </div>
        )}
        {stray.length > 0 && (
          <ul aria-label="Comments not in this diff" className="flex-none border-b border-line py-1">
            {stray.map((comment) => (
              <li key={comment.id} data-testid="stray-comment" className="mx-3 my-1 flex items-start gap-2 font-sans text-[12.5px]">
                <p className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <span className="text-faint">{`${baseName(comment.path)}${comment.from === null ? '' : `:${comment.from}`} · ${comment.diff} · `}</span>
                  {comment.text}
                </p>
                <button type="button" onClick={() => notes.discard(comment.id)} className="text-acc2 hover:underline">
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
              <button type="button" onClick={() => setState({ diff: 'uncommitted' })} className="text-acc2 hover:underline">
                {`Show the uncommitted changes of git: ${plural(git?.uncommitted.length ?? 0, 'file')}`}
              </button>
            )}
          </div>
        ) : (
          <>
            <ul aria-label="Files" className="max-h-48 flex-none overflow-y-auto border-b border-line py-1">
              {files.map((file) => (
                <li key={file.path}>
                  <button type="button" onClick={() => jump(file.path)} title={file.path} className="flex w-full items-center gap-2 px-3 py-0.5 text-left text-[12.5px] hover:bg-hover">
                    <span className="min-w-0 flex-1 truncate">{baseName(file.path)}</span>
                    <span className="font-mono text-[11px] text-faint">{file.binary === null || file.added + file.removed > 0 ? countText(file.added, file.removed) : 'binary'}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div ref={scroll} tabIndex={-1} data-testid="diff-scroll" className="outline-none min-h-0 flex-1 overflow-y-auto">
              {files.map((file) => (
                <FileDiff key={`${view.diff}:${file.path}`} file={file} query={query ?? ''} notes={notes} View={api.DiffView} />
              ))}
            </div>
          </>
        )}
        {comments.length > 0 && (
          <div className="flex items-center gap-2 border-t border-line px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">{guard.on ? '' : guard.reason}</span>
            <api.BusyButton busy={sending} busyText="Sending…" disabled={!guard.on} onClick={sendComments} className="btn btn-secondary">
              {`Send ${plural(comments.length, 'comment')}`}
            </api.BusyButton>
          </div>
        )}
      </div>
    );
  }

  function Chip({ sessionId }: ChatHeaderItemProps) {
    const counts = api.useData('counts', sessionId);
    const session = counts?.session;
    const none = session === undefined || session.files === 0;
    return (
      <button
        type="button"
        data-testid="diff-chip"
        title={none ? 'No changes' : session.names.join('\n')}
        onClick={() => open(sessionId, { diff: 'session' })}
        className={`flex h-7 items-center rounded-[3px] border border-line2 px-2 font-mono text-[11px] hover:text-text ${none ? 'text-faint' : 'text-muted'}`}
      >
        {counts === undefined ? <api.Wait text="Reading the changes…" /> : none ? 'No changes' : countText(session.added, session.removed)}
      </button>
    );
  }

  function TurnEnd({ sessionId, turn, changes }: TurnEndProps) {
    if (changes === null || changes.files === 0) return null;
    return (
      <button type="button" data-testid="turn-diff-link" onClick={() => open(sessionId, { diff: turn })} className="text-acc2 hover:underline">
        {`${plural(changes.files, 'file')} ${countText(changes.added, changes.removed)}`}
      </button>
    );
  }

  return {
    panes: [{ id: 'diff', title: 'Diff', component: DiffPane }],
    chatHeaderItems: [{ id: 'chip', component: Chip }],
    turnEndItems: [{ id: 'counts', component: TurnEnd }],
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
