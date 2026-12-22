import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry, z } from '@harness/extension-api';
import type { DiffSpec } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { openDialog } from '../dialog/host.tsx';
import { waitTexts } from '../dialog/texts.ts';

type Spec = z.infer<typeof DiffSpec>;

const explainWait = 'Claude reads the change…';
const canceled = 'Canceled.';

export function splitMessage(text: string): { subject: string; description: string } {
  const plain = text
    .trim()
    .replace(/^```[^\n]*\n([\s\S]*?)\n```$/, '$1')
    .trim();
  const [first = '', ...rest] = plain.split(/\r?\n/);
  return { subject: first.replace(/^subject:\s*/i, '').trim(), description: rest.join('\n').trim() };
}

function useClaudeJob(api: GitUi, job: string | null, onEnd: (answer: { text: string } | { error: string }) => void) {
  const text = api.useData('claudeText', job ?? '');
  const ended = useRef<string | null>(null);
  const latest = useRef(onEnd);
  latest.current = onEnd;
  useEffect(() => {
    if (job === null || text == null || !text.done || ended.current === job) return;
    ended.current = job;
    latest.current(text.error === null ? { text: text.text } : { error: text.error });
  }, [job, text]);
  return text;
}

type OnMessage = (message: { subject: string; description: string }) => void;

type StartMessage = (() => void) | null;

export function ClaudeMessageButton({ api, page, onMessage, children }: RegionProps & { onMessage?: OnMessage; children(start: StartMessage): ReactNode }) {
  return page.repo === null ? <>{children(null)}</> : <MessageButton api={api} repo={page.repo} {...(onMessage === undefined ? {} : { onMessage })}>{children}</MessageButton>;
}

function MessageButton({ api, repo, onMessage, children }: { api: GitUi; repo: string; onMessage?: OnMessage; children(start: StartMessage): ReactNode }) {
  const box = api.useData('commitBox', repo);
  const [job, setJob] = useState<string | null>(null);
  useClaudeJob(api, job, (answer) => {
    setJob(null);
    if ('error' in answer) {
      if (answer.error !== canceled) api.notice(`Claude could not write the message: ${answer.error}`);
      return;
    }
    const message = splitMessage(answer.text);
    if (message.subject === '') return api.notice('Claude gave an empty message.');
    if (onMessage !== undefined) onMessage(message);
    else void api.call('setDraft', { repo, ...message, amend: box?.amend ?? false });
  });
  useEffect(
    () => () => {
      if (job !== null) void api.call('cancelJob', { job });
    },
    [job],
  );
  if (job !== null) {
    return (
      <span className="flex items-center gap-2" data-testid="claude-message-wait">
        <api.Wait text={waitTexts.claude} delay={0} />
        <button type="button" className="btn btn-plain text-muted" onClick={() => void api.call('cancelJob', { job })}>
          Cancel
        </button>
      </span>
    );
  }
  return <>{children(() => void api.call('messageFromClaude', { repo }).then(({ job: started }) => setJob(started), (error: unknown) => api.notice(error instanceof Error ? error.message : String(error))))}</>;
}

function ExplainDialog({ api, repo, spec, path, title, onClose }: { api: GitUi; repo: string; spec: Spec; path?: string; title: string; onClose(): void }) {
  const [job, setJob] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    let started: string | null = null;
    api.call('explainWithClaude', { repo, spec, ...(path === undefined ? {} : { path }) }).then(
      (result) => {
        started = result.job;
        if (current) setJob(result.job);
        else void api.call('cancelJob', { job: result.job });
      },
      (error: unknown) => current && setFailed(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      current = false;
      if (started !== null) void api.call('cancelJob', { job: started });
    };
  }, []);
  useClaudeJob(api, job, (end) => ('error' in end ? setFailed(end.error) : setAnswer(end.text)));
  const running = answer === null && failed === null;
  return (
    <api.Dialog
      title={`Explain with Claude: ${title}`}
      wide
      onClose={onClose}
      footer={
        <>
          {answer === null ? null : (
            <button type="button" className="btn btn-secondary" onClick={() => api.copy(answer)}>
              Copy
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {running ? 'Cancel' : 'Close'}
          </button>
        </>
      }
    >
      <p className="text-faint">Claude reads the diff that the page shows, at most 200 KB. It uses tokens of your plan.</p>
      {running ? <api.Wait text={explainWait} delay={0} /> : null}
      {failed === null ? null : (
        <p role="alert" className="text-red">
          {failed === canceled ? 'Canceled.' : `Claude could not explain the change: ${failed}`}
        </p>
      )}
      {answer === null ? null : <div className="rounded-[3px] bg-well p-3 leading-relaxed whitespace-pre-wrap select-text">{answer}</div>}
    </api.Dialog>
  );
}

export function explainWithClaude(region: RegionProps, target: { spec: Spec; path?: string; title: string }): void {
  const repo = region.page.repo;
  if (repo === null) return;
  openDialog((close) => <ExplainDialog api={region.api} repo={repo} spec={target.spec} {...(target.path === undefined ? {} : { path: target.path })} title={target.title} onClose={close} />);
}

export async function reviewWithClaude(region: RegionProps, target: { sha: string } | { branch: string }): Promise<void> {
  const repo = region.page.repo;
  if (repo === null) return;
  const { folder, text } = await region.api.call('reviewPrompt', { repo, ...target });
  region.api.openNewSessionPage({ folder, text });
}

export function claudeCommitEntries(region: RegionProps, shas: readonly string[]): MenuEntry[] {
  const [first, second] = shas;
  if (first === undefined) return [];
  if (second !== undefined) return shas.length === 2 ? [{ id: 'claude-explain', label: 'Explain the changes with Claude…', run: () => explainWithClaude(region, { spec: { kind: 'range', from: first, to: second }, title: `${first.slice(0, 7)}..${second.slice(0, 7)}` }) }] : [];
  return [
    { id: 'claude-explain', label: 'Explain with Claude…', run: () => explainWithClaude(region, { spec: { kind: 'commit', sha: first }, title: first.slice(0, 7) }) },
    { id: 'claude-review', label: 'Code Review with Claude…', run: () => reviewWithClaude(region, { sha: first }) },
  ];
}

export function claudeBranchEntries(region: RegionProps, branch: string): MenuEntry[] {
  return [{ id: 'claude-review', label: 'Code Review with Claude…', run: () => reviewWithClaude(region, { branch }) }];
}

export function claudeFileEntries(region: RegionProps, spec: Spec, path: string, off?: string): MenuEntry[] {
  return [{ id: 'claude-explain', label: 'Explain this diff with Claude…', ...(off === undefined ? {} : { off }), run: () => explainWithClaude(region, { spec, path, title: path.split('/').at(-1) ?? path }) }];
}
