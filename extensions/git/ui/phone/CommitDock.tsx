import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { RegionProps } from '../Page.tsx';
import { ClaudeMessageButton } from '../claude/actions.tsx';
import { useCommitBox, wrapAt } from '../CommitBox.tsx';
import { openFixupCommit } from '../rebase/actions.tsx';
import { factsOf } from '../remote/facts.ts';
import { SidebarIcon } from '../sidebar/icons.tsx';
import { Glyph, openRows, under } from './parts.tsx';
import { useTop } from './stack.ts';

const shownOutput = 4000;

const keepFocus = (event: ReactMouseEvent): void => {
  if (event.target instanceof Element && event.target.closest('input, textarea') === null) event.preventDefault();
};

export function CommitDock({ region, repo }: { region: RegionProps; repo: string }) {
  const { api } = region;
  const box = useCommitBox(region, repo);
  const { root, subjectField, descriptionField, repoData, draft, change, staged, working, last, merging, blocked, commit, setAmend, openMessages, replaceMessage, noVerify, setNoVerify, failure, setFailure, guide, spellCheck, length, soft, countColor, authors, takeAuthor, setCaret, subjectKey, subjectPaste, descriptionKey, output } = box;
  const [open, setOpen] = useState(false);
  const top = useTop();
  api.usePopup(open && top ? () => setOpen(false) : null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent): void => {
      if (event.target instanceof Element && root.current?.contains(event.target) !== true && event.target.closest('.sheet, [role="dialog"], [role="menu"]') === null) setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open, root]);
  const send = async (push: boolean): Promise<void> => {
    if (blocked !== null) {
      const clean = repoData != null && repoData.counts.conflicted === 0 && !repoData.bare;
      if (clean && draft.subject.trim() === '' && (staged > 0 || draft.amend)) {
        setOpen(true);
        subjectField.current?.focus();
      } else api.notice(clean && staged === 0 && !draft.amend && !merging ? (repoData.counts.unstaged + repoData.counts.untracked === 0 ? 'There is nothing to commit.' : 'Stage the files to commit first.') : blocked);
      return;
    }
    setOpen(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await commit(push);
  };
  const verb = draft.amend ? 'Amend' : 'Commit';
  const options = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    const off = blocked !== null ? { off: blocked } : factsOf(repo)?.refs?.remotes.length === 0 ? { off: 'The Repo has no remote.' } : {};
    const entries: MenuEntry[][] = [
      [{ id: 'commit-push', label: `${verb} and Push`, ...off, run: () => send(true) }],
      [
        { id: 'fixup', label: 'Commit as a Fixup of…', ...(staged === 0 ? { off: 'Stage the files to commit first.' } : {}), run: () => openFixupCommit(region) },
        { id: 'no-verify', label: 'Skip the Hooks', toggle: true, checked: noVerify, run: () => setNoVerify(!noVerify) },
        { id: 'wrap', label: `Wrap the Description at Column ${guide}`, ...(draft.description.trim() === '' ? { off: 'The description is empty.' } : {}), run: () => change({ description: wrapAt(draft.description, guide) }) },
      ],
    ];
    openRows(api, 'Commit options', entries, under(event));
  };
  const amendOff = last === null ? 'The repository has no commit yet.' : merging ? 'A merge is in progress.' : null;
  const button = (
    <api.BusyButton data-testid="phone-commit" busy={working} busyText="Committing…" aria-disabled={blocked !== null} onClick={() => void send(false)} className={`btn btn-primary h-11 flex-none px-4 text-md ${blocked !== null && !working ? 'opacity-50' : ''}`}>
      {staged > 0 ? `${verb} ${staged.toLocaleString('en-US')}` : verb}
    </api.BusyButton>
  );
  return (
    <div ref={root} data-testid="phone-commit-dock" onMouseDown={keepFocus} className="git-dock keyboard-dock flex flex-none flex-col gap-2 border-t border-line p-2">
      {failure !== null && !working && (
        <div role="alert" className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm text-red">
            <span className="min-w-0 flex-1">The commit failed. Your message stays here.</span>
            <button type="button" aria-label="Close the output" onClick={() => setFailure(null)} className="-my-2 grid size-11 place-items-center text-muted">
              <Glyph name="x" className="size-4" />
            </button>
          </div>
          {failure.output.trim() !== '' && <pre className="max-h-40 overflow-auto rounded-[3px] bg-well px-2 py-1.5 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-muted">{failure.output.slice(-shownOutput).trim()}</pre>}
        </div>
      )}
      {working && output !== '' && <pre aria-label="Hook output" className="max-h-32 overflow-auto rounded-[3px] bg-well px-2 py-1.5 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-muted">{output}</pre>}
      {(open || draft.amend || staged > 0) && repoData?.head.detached === true && repoData.state?.kind !== 'rebase' && <p className="text-sm text-acc2">HEAD is detached: a commit here is on no branch.</p>}
      {draft.amend && last?.pushed === true && <p className="text-sm text-acc2">This commit is pushed. An amend needs a force push.</p>}
      {noVerify && <p className="text-sm text-acc2">The hooks are off: a commit runs without them.</p>}
      <div className="flex items-center gap-2">
        <label className="sheet-find min-w-0 flex-1 bg-field">
          <input
            ref={subjectField}
            aria-label="Commit subject"
            placeholder={draft.amend ? 'Subject of the commit' : 'Commit message'}
            enterKeyHint="next"
            autoCapitalize="sentences"
            value={draft.subject}
            spellCheck={spellCheck}
            onFocus={() => setOpen(true)}
            onChange={(event) => change({ subject: event.target.value })}
            onKeyDown={subjectKey}
            onPaste={subjectPaste}
          />
          {length > soft && <span className={`flex-none text-xs tabular-nums ${countColor}`}>{length}</span>}
        </label>
        {!open && button}
      </div>
      <div className={open ? 'flex flex-col gap-2' : 'hidden'}>
        <div className="relative">
          <textarea
            ref={descriptionField}
            aria-label="Commit description"
            placeholder="Description"
            rows={2}
            value={draft.description}
            spellCheck={spellCheck}
            onChange={(event) => {
              change({ description: event.target.value });
              setCaret(event.target.selectionStart);
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart === event.currentTarget.selectionEnd ? event.currentTarget.selectionStart : null)}
            onBlur={() => setCaret(null)}
            onKeyDown={descriptionKey}
            className="field block max-h-[24dvh] min-h-[60px] w-full resize-none rounded-[3px] px-3 py-2 text-md"
          />
          {authors.length > 0 && (
            <ul role="listbox" aria-label="Co-authors" className="absolute inset-x-0 bottom-full z-20 mb-1 max-h-48 overflow-auto rounded-[3px] border border-line2 bg-raised py-1 shadow-lg">
              {authors.map((author) => (
                <li key={author} role="option" aria-selected={false} onClick={() => takeAuthor(author)} className="flex min-h-11 items-center truncate px-3 text-sm text-text active:bg-hover">
                  {author}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" role="checkbox" aria-checked={draft.amend} aria-disabled={amendOff !== null || working} onClick={() => (amendOff !== null ? api.notice(amendOff) : working ? undefined : setAmend(!draft.amend))} className={`flex h-11 flex-none items-center gap-2 rounded-[3px] pr-2 text-md active:bg-hover ${amendOff !== null ? 'opacity-50' : ''}`}>
            <span aria-hidden="true" data-on={draft.amend || undefined} className="check-mark">
              {draft.amend && <SidebarIcon name="check" className="[stroke-width:2.5]" />}
            </span>
            Amend
          </button>
          <ClaudeMessageButton {...region} onMessage={({ subject, description }) => replaceMessage(subject, description)}>
            {(fromClaude) => (
              <button type="button" aria-label="Recent messages, or a message from Claude" onClick={(event) => openMessages(event, fromClaude)} className="grid size-11 flex-none place-items-center rounded-[3px] text-muted active:bg-hover">
                <Glyph name="star" />
              </button>
            )}
          </ClaudeMessageButton>
          <button type="button" aria-label="Commit options" onClick={options} className="grid size-11 flex-none place-items-center rounded-[3px] text-muted active:bg-hover">
            <Glyph name="dots" />
          </button>
          <span className="flex-1" />
          {open && button}
        </div>
      </div>
    </div>
  );
}
