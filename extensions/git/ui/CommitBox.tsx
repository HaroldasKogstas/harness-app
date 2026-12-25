import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { GitOperationView, MenuEntry } from '@harness/extension-api';
import type { RegionProps } from './Page.tsx';
import type { RepoData } from './branch/state.ts';
import { registerCommand } from './commands.ts';
import { repoOf } from './Activity.tsx';
import { SidebarIcon } from './sidebar/icons.tsx';
import { followHead } from './CommitList.tsx';
import { pushAfterCommit } from './remote/actions.tsx';
import { openFixupCommit } from './rebase/actions.tsx';
import { undoCommit } from './merge/actions.tsx';
import { useMoves, withMoves } from './changes/moves.ts';
import { ClaudeMessageButton } from './claude/actions.tsx';
import { confirm, plans } from './confirm.tsx';

type Draft = { subject: string; description: string; amend: boolean };

type Active = { focus(): void; setMessage(subject: string, description: string): void };

let active: Active | null = null;
const saving = new Map<string, Draft>();
const lastSent = new Map<string, Draft>();
let focusOnMount = false;

type Amending = { sha: string; filled: Draft; before: Draft };
const amending = new Map<string, Amending>();
const replaced = new Map<string, Draft>();

const written = (draft: Draft): boolean => draft.subject.trim() !== '' || draft.description.trim() !== '';

export function focusCommitSubject(): void {
  if (active === null) focusOnMount = true;
  else active.focus();
}

export function setCommitMessage(subject: string, description: string): boolean {
  active?.setMessage(subject, description);
  return active !== null;
}

const bullet = /^(\s*)([-*+]|\d+[.)])\s+/;
const trailer = /^[A-Za-z][A-Za-z0-9]*(-[A-Za-z0-9]+)+:\s/;
const kept = (line: string): boolean => line.trim() === '' || (!bullet.test(line) && (/^(\t| {4})/.test(line) || trailer.test(line)));
const wordsOf = (text: string): string[] => text.split(/\s+/).filter((word) => word !== '');

export function wrapAt(text: string, column: number): string {
  const out: string[] = [];
  let block: { first: string; indent: string; words: string[] } | null = null;
  const flush = (): void => {
    if (block === null) return;
    let line = block.first;
    let empty = true;
    for (const word of block.words) {
      if (!empty && line.length + 1 + word.length > column) {
        out.push(line);
        line = block.indent + word;
      } else line += (empty ? '' : ' ') + word;
      empty = false;
    }
    out.push(line);
    block = null;
  };
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const mark = bullet.exec(line);
    if (kept(line)) {
      flush();
      out.push(line.trimEnd());
    } else if (mark !== null) {
      flush();
      block = { first: mark[0], indent: ' '.repeat(mark[0].length), words: wordsOf(line.slice(mark[0].length)) };
    } else if (block !== null) block.words.push(...wordsOf(line));
    else {
      const lead = /^\s*/.exec(line)?.[0] ?? '';
      block = { first: lead, indent: lead, words: wordsOf(line) };
    }
  }
  flush();
  return out.join('\n');
}

export function coAuthorAt(text: string, caret: number): { start: number; end: number; query: string } | null {
  const start = text.lastIndexOf('\n', caret - 1) + 1;
  const next = text.indexOf('\n', caret);
  const end = next === -1 ? text.length : next;
  const match = /^co-authored-by:[ \t]*/i.exec(text.slice(start, end));
  if (match === null || caret < start + match[0].length) return null;
  return { start: start + match[0].length, end, query: text.slice(start + match[0].length, end).trim() };
}

const same = (a: Draft, b: Draft): boolean => a.subject === b.subject && a.description === b.description && a.amend === b.amend;

const saveDelay = 400;
const descriptionMax = 240;

function fitDescription(field: HTMLTextAreaElement): void {
  field.style.height = 'auto';
  field.style.height = `${Math.min(field.scrollHeight + 2, descriptionMax)}px`;
}

const shownOutput = 4000;

const stepNames = { rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert', am: 'patch series' } as const;

function stepsOf(repo: RepoData | null | undefined): string | null {
  const state = repo?.state;
  return state == null || state.edit === true || state.kind === 'merge' || state.kind === 'bisect' ? null : stepNames[state.kind];
}

function MessagesIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-[18px] flex-none">
      <path d="M2.5 4.5h9M2.5 8h9M2.5 11.5h9" />
      <path d="m14.5 7 2 2 2-2" />
    </svg>
  );
}

export function CommitBox(region: RegionProps) {
  return region.page.repo === null ? null : <Box key={region.page.repo} region={region} repo={region.page.repo} />;
}

export type LastCommit = { sha: string; subject: string; description: string; pushed: boolean; first?: boolean };
type Committed = { was: string | null; last: LastCommit };

export function freshLast(read: LastCommit | null, committed: Committed | null): LastCommit | null {
  return committed !== null && (read?.sha ?? null) === committed.was ? committed.last : read;
}

export function useCommitBox(region: RegionProps, repo: string) {
  const { api } = region;
  const box = api.useData('commitBox', repo);
  const repoData = api.useData('repo', repo);
  const status = api.useData('status', repo);
  const operations = api.useData('operations');
  const soft = api.useSetting('commitSubjectSoft');
  const hard = api.useSetting('commitSubjectHard');
  const guide = api.useSetting('commitPageGuide');
  const spellSetting = api.useSetting('commitSpellCheck');
  const pushOnCommit = api.useSetting('pushOnCommit');
  const spellCheck = api.useSpellCheck() && spellSetting;
  const [draft, setDraft] = useState<Draft>(() => lastSent.get(repo) ?? { subject: '', description: '', amend: false });
  const [noVerify, setNoVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<GitOperationView | null>(null);
  const [committed, setCommitted] = useState<Committed | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [pick, setPick] = useState(0);
  const pending = useRef(false);
  const committing = useRef(false);
  const peeked = useRef(box);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subjectField = useRef<HTMLInputElement>(null);
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (box == null || pending.current || committing.current || saving.has(repo) || (box === peeked.current && lastSent.has(repo))) return;
    const read = { subject: box.subject, description: box.description, amend: box.amend };
    lastSent.set(repo, read);
    setDraft(read);
  }, [box]);

  useEffect(() => {
    if (committed !== null && box != null && (box.last?.sha ?? null) !== committed.was) setCommitted(null);
  }, [box?.last?.sha]);

  const save = (next: Draft): void => {
    pending.current = false;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    saving.set(repo, next);
    lastSent.set(repo, next);
    void api
      .call('setDraft', { repo, ...next })
      .catch(() => null)
      .finally(() => {
        if (saving.get(repo) === next) saving.delete(repo);
      });
  };

  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  useEffect(
    () => () => {
      if (pending.current) save(latestDraft.current);
    },
    [],
  );

  const change = (patch: Partial<Draft>): void => {
    const next = { ...latestDraft.current, ...patch };
    latestDraft.current = next;
    setDraft(next);
    pending.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(latestDraft.current), saveDelay);
  };

  const replaceMessage = (subject: string, description: string): void => {
    const now = latestDraft.current;
    if (written(now) && (now.subject !== subject || now.description !== description)) replaced.set(repo, now);
    change({ subject, description });
  };

  useLayoutEffect(() => {
    if (descriptionField.current !== null) fitDescription(descriptionField.current);
  }, [draft.description]);
  useLayoutEffect(() => {
    const field = descriptionField.current;
    if (field === null || typeof ResizeObserver === 'undefined') return;
    let width = field.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (field.offsetWidth === width) return;
      width = field.offsetWidth;
      fitDescription(field);
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);

  const moves = useMoves(repo);
  const staged = withMoves({ unstaged: status?.unstaged ?? [], staged: status?.staged ?? [] }, moves).staged.length + (status?.more.staged ?? 0);
  const running = operations?.find((operation) => operation.kind === 'commit' && repoOf(operation.folder) === repo && (operation.state === 'running' || operation.state === 'waiting')) ?? null;
  const working = busy || running !== null;
  const last = freshLast(box?.last ?? null, committed);
  const merging = repoData?.state?.kind === 'merge';

  useEffect(() => {
    const started = amending.get(repo);
    if (working || started === undefined || last === null || last.sha === '' || last.sha === started.sha) return;
    const now = latestDraft.current;
    if (!now.amend) return void amending.delete(repo);
    if (now.subject === started.filled.subject && now.description === started.filled.description) {
      const filled = { subject: last.subject, description: last.description, amend: true };
      amending.set(repo, { ...started, sha: last.sha, filled });
      change(filled);
    } else {
      amending.delete(repo);
      change({ amend: false });
      api.notice('HEAD moved to another commit, so Amend is off. Your text stays in the box.');
    }
  }, [last?.sha, working]);
  const blocked =
    repoData == null
      ? 'Reading the Repo…'
      : repoData.bare
        ? 'A bare Repo has no working tree.'
        : repoData.counts.conflicted > 0
          ? 'Resolve the conflicts first.'
          : draft.subject.trim() === ''
            ? 'Write a commit subject first.'
            : staged === 0 && !draft.amend && !merging
              ? 'Stage the files to commit first.'
              : working
                ? 'A commit runs now.'
                : null;
  const fileText = staged === 1 ? '1 File' : `${staged.toLocaleString('en-US')} Files`;
  const label = draft.amend ? (staged > 0 ? `Amend with ${fileText}` : 'Amend the last commit') : staged > 0 ? `Commit ${fileText}` : 'Commit';

  async function commit(push: boolean): Promise<void> {
    if (working || committing.current) return;
    if (blocked !== null) {
      api.notice(blocked);
      return;
    }
    const sent = latestDraft.current;
    const head = repoData?.head;
    const rewrites = sent.amend && last?.pushed === true;
    if (rewrites && !(await confirm(plans.rewritePushed(repoData?.upstream?.ref ?? 'a remote', [{ sha: last.sha, subject: last.subject }], 'Amend')))) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pending.current = false;
    committing.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const { operation } = await api.call('commit', { repo, subject: sent.subject, description: sent.description, amend: sent.amend, noVerify, fixup: null, expect: sent.amend || head?.branch == null ? { head: head?.sha ?? null } : { branch: head.branch } });
      if (operation.state !== 'done') {
        setFailure(operation);
        return;
      }
      const own = sent.amend ? amending.get(repo)?.before : undefined;
      amending.delete(repo);
      followHead(repo);
      const typed = latestDraft.current;
      const next = same(typed, sent) ? { subject: own?.subject ?? '', description: own?.description ?? '', amend: false } : { ...typed, amend: false };
      latestDraft.current = next;
      setDraft(next);
      if (written(next)) save(next);
      else {
        replaced.delete(repo);
        pending.current = false;
        lastSent.set(repo, next);
      }
      setCommitted({ was: last?.sha ?? null, last: { sha: '', subject: sent.subject, description: sent.description, pushed: push || pushOnCommit } });
      if (push || pushOnCommit) await pushAfterCommit(region, rewrites);
    } catch (error) {
      api.notice(error instanceof Error ? error.message : String(error));
    } finally {
      committing.current = false;
      setBusy(false);
    }
  }

  const latest = useRef({ commit, blocked });
  latest.current = { commit, blocked };

  useEffect(() => {
    const inBox = (): boolean => root.current !== null && root.current.isConnected && root.current.offsetParent !== null;
    const self: Active = {
      focus: () => subjectField.current?.focus(),
      setMessage: (subject, description) => replaceMessage(subject, description),
    };
    active = self;
    if (focusOnMount) {
      focusOnMount = false;
      self.focus();
    }
    const offs = [
      registerCommand('commit', { when: inBox, run: () => latest.current.commit(false) }),
      registerCommand('commit-push', { when: inBox, run: () => latest.current.commit(true) }),
      registerCommand('local-changes', { when: inBox, run: () => subjectField.current?.focus() }),
    ];
    return () => {
      if (active === self) active = null;
      for (const off of offs) off();
    };
  }, []);

  const setAmend = (on: boolean): void => {
    if (on) {
      const filled = { amend: true, subject: last?.subject ?? draft.subject, description: last?.description ?? draft.description };
      amending.set(repo, { sha: last?.sha ?? '', filled, before: latestDraft.current });
      change(filled);
    } else {
      const before = amending.get(repo)?.before;
      amending.delete(repo);
      change({ amend: false, subject: before?.subject ?? '', description: before?.description ?? '' });
    }
  };

  const openMessages = (event: MouseEvent<HTMLButtonElement>, fromClaude: (() => void) | null): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const recent = box?.recent ?? [];
    const items: MenuEntry[] =
      recent.length === 0
        ? [{ id: 'none', label: 'No messages yet', off: 'This repository has no commit messages yet.' }]
        : recent.map((message, index) => ({
            id: `message-${index}`,
            label: message.subject.length > 80 ? `${message.subject.slice(0, 79)}…` : message.subject,
            run: () => replaceMessage(message.subject, message.description),
          }));
    const claude: MenuEntry = { id: 'claude', label: 'Generate Commit Message with Claude', ...(fromClaude === null ? { off: 'Open a Repo first.' } : { run: fromClaude }) };
    const old = replaced.get(repo);
    const back: MenuEntry[] = old === undefined || same({ ...old, amend: draft.amend }, draft) ? [] : [{ id: 'back', label: `Back to Your Text: ${old.subject.trim() === '' ? old.description.trim().slice(0, 60) : old.subject.slice(0, 60)}`, run: () => replaceMessage(old.subject, old.description) }];
    api.openMenu({ groups: [[claude, ...back], [{ id: 'recent', label: 'Recent Messages', heading: true }, ...items]], at: { x: rect.left, y: rect.bottom }, label: 'Commit messages' });
  };

  const openOptions = (event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    api.openMenu({
      label: 'Commit options',
      at: { x: rect.left, y: rect.bottom },
      groups: [
        [
          { id: 'commit-push', label: draft.amend ? 'Amend and Push' : 'Commit and Push', hint: `${api.name}.commit-push`, ...(blocked === null ? {} : { off: blocked }), run: () => commit(true) },
          { id: 'no-verify', label: 'Skip the Hooks', checked: noVerify, run: () => setNoVerify(!noVerify) },
        ],
        [{ id: 'fixup', label: 'Commit as a Fixup of…', ...(staged === 0 ? { off: 'Stage the files to commit first.' } : {}), run: () => openFixupCommit(region) }],
        repoData?.head.detached === true || merging ? [] : [{ id: 'undo-commit', label: 'Undo Last Commit', ...(last === null ? { off: 'The Repo has no commit yet.' } : last.first === true ? { off: 'This is the first commit of the Repo.' } : {}), run: () => undoCommit(region) }],
      ],
    });
  };

  const length = draft.subject.length;
  const countColor = length > hard ? 'text-red' : length > soft ? 'text-acc2' : 'text-faint';
  const coAuthor = caret === null ? null : coAuthorAt(draft.description, caret);
  const authors = coAuthor === null ? [] : (box?.authors ?? []).filter((author) => author !== coAuthor.query && author.toLowerCase().includes(coAuthor.query.toLowerCase())).slice(0, 8);
  const chosen = Math.min(pick, Math.max(0, authors.length - 1));

  const takeAuthor = (author: string): void => {
    if (coAuthor === null) return;
    const text = draft.description;
    const next = `${text.slice(0, coAuthor.start)}${author}${text.slice(coAuthor.end)}`;
    change({ description: next });
    const at = coAuthor.start + author.length;
    setCaret(at);
    requestAnimationFrame(() => descriptionField.current?.setSelectionRange(at, at));
  };

  const subjectKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    event.preventDefault();
    descriptionField.current?.focus();
    descriptionField.current?.setSelectionRange(0, 0);
  };

  const subjectPaste = (event: ClipboardEvent<HTMLInputElement>): void => {
    const text = event.clipboardData.getData('text/plain').replace(/\r\n/g, '\n');
    if (!text.includes('\n')) return;
    event.preventDefault();
    const field = event.currentTarget;
    const [first = '', ...rest] = text.split('\n');
    while (rest.length > 0 && rest[0]?.trim() === '') rest.shift();
    const before = draft.subject.slice(0, field.selectionStart ?? draft.subject.length);
    const after = draft.subject.slice(field.selectionEnd ?? draft.subject.length);
    const body = rest.join('\n').trimEnd();
    change({ subject: `${before}${first}${after}`, description: body === '' ? draft.description : draft.description.trim() === '' ? body : `${body}\n\n${draft.description}` });
  };

  const descriptionKey = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (authors.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setPick((chosen + (event.key === 'ArrowDown' ? 1 : authors.length - 1)) % authors.length);
    } else if (event.key === 'Enter' && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      takeAuthor(authors[chosen] ?? '');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setCaret(null);
    }
  };

  const output = (running?.output ?? '').slice(-shownOutput).trim();

  return { root, subjectField, descriptionField, box, repoData, draft, change, staged, working, last, merging, blocked, label, commit, setAmend, openMessages, openOptions, replaceMessage, noVerify, setNoVerify, failure, setFailure, soft, hard, guide, spellCheck, length, countColor, authors, chosen, takeAuthor, setCaret, setPick, subjectKey, subjectPaste, descriptionKey, output };
}

function Box({ region, repo }: { region: RegionProps; repo: string }) {
  const { api } = region;
  const { root, subjectField, descriptionField, box, repoData, draft, change, working, last, merging, blocked, label, commit, setAmend, openMessages, openOptions, replaceMessage, noVerify, failure, setFailure, soft, hard, guide, spellCheck, length, countColor, authors, chosen, takeAuthor, setCaret, setPick, subjectKey, subjectPaste, descriptionKey, output } = useCommitBox(region, repo);
  return (
    <div ref={root} data-testid="commit-box" className="flex min-h-0 flex-auto flex-col gap-1.5 bg-raised px-3 py-2">
      {stepsOf(repoData) !== null && <p className="text-sm text-faint">{`A ${stepsOf(repoData)} is in progress. "Continue" in the bar above makes the commit.`}</p>}
      {repoData?.head.detached === true && (repoData.state === null || repoData.state.kind === 'bisect') && (
        <p className="flex items-center gap-1.5 text-sm text-acc2">
          <SidebarIcon name="warning" className="size-3" />
          HEAD is detached. A commit here is on no branch.
        </p>
      )}
      <div className="flex items-center gap-1.5">
        <div className="relative flex min-w-0 flex-1">
          <input
            ref={subjectField}
            aria-label="Commit subject"
            placeholder="Commit subject"
            value={draft.subject}
            spellCheck={spellCheck}
            onChange={(event) => change({ subject: event.target.value })}
            onKeyDown={subjectKey}
            onPaste={subjectPaste}
            className="field h-7 min-w-0 flex-1 pr-11 text-base"
          />
          <span data-testid="subject-count" title={`Muted up to ${soft} characters, a warning after ${soft}, an error after ${hard}`} className={`pointer-events-none absolute inset-y-0 right-2 flex items-center font-mono text-xs tabular-nums ${countColor}`}>
            {length}
          </span>
        </div>
        <ClaudeMessageButton {...region} onMessage={({ subject, description }) => replaceMessage(subject, description)}>
          {(fromClaude) => (
            <button type="button" aria-label="Commit messages" title="Generate a commit message with Claude (it uses tokens of your plan), or pick a recent message" onClick={(event) => openMessages(event, fromClaude)} className="flex h-7 w-8 flex-none items-center justify-center gap-0.5 rounded-[3px] text-muted hover:bg-hover hover:text-text">
              <MessagesIcon />
            </button>
          )}
        </ClaudeMessageButton>
      </div>
      <div className="relative flex min-h-0 flex-auto flex-col">
        <div className="relative flex min-h-0 flex-auto flex-col overflow-hidden rounded-[3px]">
          <textarea
            ref={descriptionField}
            aria-label="Commit description"
            placeholder="Description"
            rows={3}
            value={draft.description}
            spellCheck={spellCheck}
            onChange={(event) => {
              change({ description: event.target.value });
              setCaret(event.target.selectionStart);
              setPick(0);
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart === event.currentTarget.selectionEnd ? event.currentTarget.selectionStart : null)}
            onBlur={() => setCaret(null)}
            onKeyDown={descriptionKey}
            data-keeps-esc={authors.length > 0 ? '' : undefined}
            className="field block min-h-[38px] w-full flex-auto resize-none font-mono text-sm leading-[1.45]"
          />
          <span aria-hidden="true" data-testid="page-guide" className="pointer-events-none absolute inset-y-0 w-px bg-line2 font-mono text-sm" style={{ left: `calc(${guide}ch + 10px)` }} />
        </div>
        {authors.length > 0 && (
          <ul role="listbox" aria-label="Co-authors" className="absolute inset-x-0 top-full z-20 mt-0.5 max-h-48 overflow-auto rounded-[3px] border border-line2 bg-raised py-1 shadow-lg">
            {authors.map((author, index) => (
              <li
                key={author}
                role="option"
                aria-selected={index === chosen}
                onMouseDown={(event) => {
                  event.preventDefault();
                  takeAuthor(author);
                }}
                className={`cursor-default truncate px-2 py-0.5 font-mono text-sm ${index === chosen ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}
              >
                {author}
              </li>
            ))}
          </ul>
        )}
      </div>
      {draft.amend && last?.pushed === true && (
        <p className="flex items-center gap-1.5 text-sm text-acc2">
          <SidebarIcon name="warning" className="size-3" />
          This commit is pushed. An amend needs a force push.
        </p>
      )}
      {box?.prepareHook === true && <p className="text-sm text-faint">The prepare-commit-msg hook of this Repo adds its text when you commit.</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <api.Checkbox checked={draft.amend} onChange={setAmend} disabled={last === null || working || merging} title={last === null ? 'The Repo has no commit yet.' : merging ? 'A merge is in progress.' : 'Add the staged files to the last commit, and edit its message'}>
          Amend
        </api.Checkbox>
        <button
          type="button"
          title={`Wrap the description at column ${guide}`}
          onClick={() => change({ description: wrapAt(draft.description, guide) })}
          disabled={draft.description.trim() === ''}
          className="min-w-0 truncate rounded-[3px] px-1.5 py-0.5 text-sm whitespace-nowrap text-muted hover:bg-hover hover:text-text disabled:opacity-45"
        >
          Wrap text
        </button>
        {noVerify && <span className="text-sm text-acc2">Hooks skipped</span>}
        <div className="ml-auto flex flex-none items-stretch">
          <api.BusyButton busy={working} busyText="Committing…" disabled={blocked !== null && !working} title={blocked ?? (draft.amend ? 'Ctrl+click or Alt+click: amend and push' : 'Ctrl+click or Alt+click: commit and push')} onClick={(event) => void commit(event.ctrlKey || event.altKey || event.metaKey)} className="btn btn-primary h-7 rounded-r-none px-3 text-base">
            {label}
          </api.BusyButton>
          <button type="button" aria-label="Commit options" title="Commit options" onClick={openOptions} className="btn btn-primary h-7 rounded-l-none border-l border-l-black/20 px-1.5">
            <SidebarIcon name="down" className="size-3" />
          </button>
        </div>
      </div>
      {working && output !== '' && (
        <pre aria-label="Hook output" className="max-h-32 overflow-auto rounded-[3px] bg-well px-2 py-1 font-mono text-xs whitespace-pre-wrap text-muted">
          {output}
        </pre>
      )}
      {failure !== null && !working && (
        <div role="alert" className="flex flex-col gap-1 rounded-[3px] border border-red/40 px-2 py-1.5">
          <div className="flex items-center gap-2 text-sm text-red">
            <span className="min-w-0 flex-1">The commit failed. The message stays in the box.</span>
            <button type="button" aria-label="Close the output" onClick={() => setFailure(null)} className="rounded-[3px] px-1 text-muted hover:bg-hover hover:text-text">
              ×
            </button>
          </div>
          {failure.output.trim() !== '' && <pre className="max-h-40 overflow-auto font-mono text-xs whitespace-pre-wrap text-muted">{failure.output.slice(-shownOutput).trim()}</pre>}
        </div>
      )}
    </div>
  );
}
