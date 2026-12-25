import { useEffect, useRef, useState } from 'react';
import type { Ask, StartAsk } from '@harness/protocol/launch';
import { touchFirst } from './compact/mode.ts';
import { Spinner } from './Spinner.tsx';
import { BusyButton, useAnswerWait } from './Wait.tsx';

type Button = { label: string; yes: boolean; wait?: boolean; primary?: boolean };

const startTexts = (ask: StartAsk, at: string): { title: string; body: string; buttons: Button[] } =>
  ask.phase === 'running'
    ? { title: `Running the Start command${at}…`, body: ask.command, buttons: [{ label: 'Skip', yes: true }] }
    : ask.phase === 'slow'
      ? {
          title: `The Start command still runs${at}`,
          body: `${ask.command} runs for a long time. Wait for it, or start the Session now.`,
          buttons: [
            { label: 'Keep waiting', yes: false, wait: true, primary: true },
            { label: 'Start the Session anyway', yes: true },
            { label: 'Cancel', yes: false },
          ],
        }
      : ask.phase === 'blocked'
        ? {
            title: `The Start command did not run${at}`,
            body: ask.reason ?? ask.command,
            buttons: [
              { label: 'Start the Session anyway', yes: true, primary: true },
              { label: 'Cancel', yes: false },
            ],
          }
        : {
          title: `The Start command failed${at}`,
          body: `${ask.command} ${ask.code === null ? 'did not start' : `ended with code ${ask.code}`}.`,
          buttons: [
            { label: 'Start the Session anyway', yes: true, primary: true },
            { label: 'Cancel', yes: false },
          ],
        };

const texts = (ask: Ask): { title: string; body: string; buttons: Button[] } => {
  const at = ask.on === undefined ? '' : ` on ${ask.on}`;
  if (ask.kind === 'start') return startTexts(ask, at);
  if (ask.kind === 'wait') return { title: ask.text, body: '', buttons: [] };
  if (ask.kind === 'end-incognito')
    return {
      title: 'End the incognito Session?',
      body: 'Nothing of it is kept.',
      buttons: [
        { label: 'End it', yes: true, primary: true },
        { label: 'Keep it open', yes: false },
      ],
    };
  const yesNo = (yes: string): Button[] => [
    { label: yes, yes: true, primary: true },
    { label: 'Cancel', yes: false },
  ];
  return ask.kind === 'trust'
    ? { title: `Trust this folder${at}?`, body: `${ask.project} has settings or MCP servers that run code. Trust it only if you know where it comes from.`, buttons: yesNo('Trust') }
    : ask.kind === 'unity'
      ? { title: `This is a Unity Project${at}`, body: 'A new worktree makes Unity import the full Library again.', buttons: yesNo('Make the worktree') }
      : { title: `The Session did not start${at}`, body: ask.text, buttons: [{ label: 'OK', yes: false }] };
};

const tailLines = 12;

export const askLimitMs = 15_000;

const settleMs = 500;

export function AskCard({ ask, onAnswer }: { ask: Ask; onAnswer(yes: boolean, wait?: boolean): void }) {
  const text = texts(ask);
  const tail = ask.kind === 'start' ? ask.output.trimEnd().split('\n').slice(-tailLines).join('\n') : '';
  const [answered, setAnswered] = useState<string | null>(null);
  const wait = useAnswerWait(ask, askLimitMs);
  const card = useRef<HTMLElement>(null);
  const taken = useRef(0);
  const place = (): Element | null => card.current?.closest('[data-testid="new-session"], [data-testid="docked-area"]') ?? null;
  useEffect(() => {
    if (ask.kind === 'start' || ask.kind === 'wait' || touchFirst() || place()?.contains(document.activeElement) !== true) return;
    taken.current = performance.now();
    card.current?.querySelector('button')?.focus();
  }, [ask]);
  const answer = (button: Button): void => {
    setAnswered(button.label);
    wait.start();
    onAnswer(button.yes, button.wait);
    if (!button.yes && !touchFirst()) place()?.querySelector<HTMLElement>('[aria-label="Prompt"]')?.focus();
  };
  return (
    <section
      ref={card}
      role="region"
      aria-label={text.title}
      onKeyDown={(event) => {
        const presses = event.key === 'Enter' || event.key === ' ';
        const no = event.key === 'Escape' ? text.buttons.find((button) => !button.yes && button.wait !== true) : undefined;
        if (no === undefined && !(presses && (event.repeat || performance.now() - taken.current < settleMs))) return;
        event.preventDefault();
        event.stopPropagation();
        if (no !== undefined) answer(no);
      }}
      className="dock-card flex flex-col gap-3 rounded-[3px] px-4 py-3.5"
    >
      <h2 className="flex items-center gap-2 text-md font-semibold">
        {((ask.kind === 'start' && ask.phase === 'running') || ask.kind === 'wait') && <Spinner />}
        {text.title}
      </h2>
      {text.body !== '' && <p className={`[overflow-wrap:anywhere] text-base text-muted ${ask.kind === 'start' && ask.phase !== 'blocked' ? 'font-mono text-sm' : ''}`}>{text.body}</p>}
      {tail !== '' && (
        <pre data-testid="start-output" className="flex max-h-48 flex-col-reverse overflow-y-auto whitespace-pre-wrap break-all rounded-[3px] border border-line bg-field px-2.5 py-2 font-mono text-sm text-muted">
          <span>{tail}</span>
        </pre>
      )}
      {wait.late && (
        <p role="alert" className="text-base text-red">
          The Harness did not answer. Try again.
        </p>
      )}
      {text.buttons.length > 0 && <div className="flex flex-row-reverse flex-wrap gap-2">
        {text.buttons.map((button) => (
          <BusyButton
            key={button.label}
            busy={wait.busy && answered === button.label && button.yes}
            busyText={ask.kind === 'end-incognito' ? 'Ending the Session…' : 'Starting the Session…'}
            onClick={() => answer(button)}
            className={`btn ${button.primary === true ? 'btn-primary' : 'btn-secondary'}`}
          >
            {button.label}
          </BusyButton>
        ))}
      </div>}
    </section>
  );
}
