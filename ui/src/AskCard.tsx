import { useState } from 'react';
import type { Ask, StartAsk } from '@harness/protocol/launch';
import { Spinner } from './Spinner.tsx';
import { BusyButton, useAnswerWait } from './Wait.tsx';

type Button = { label: string; yes: boolean; wait?: boolean; primary?: boolean };

const startTexts = (ask: StartAsk): { title: string; body: string; buttons: Button[] } =>
  ask.phase === 'running'
    ? { title: 'Running the Start command...', body: ask.command, buttons: [{ label: 'Skip', yes: true }] }
    : ask.phase === 'slow'
      ? {
          title: 'The Start command still runs',
          body: `${ask.command} runs for a long time. Wait for it, or start the Session now.`,
          buttons: [
            { label: 'Keep waiting', yes: false, wait: true, primary: true },
            { label: 'Start the Session anyway', yes: true },
            { label: 'Cancel', yes: false },
          ],
        }
      : ask.phase === 'blocked'
        ? {
            title: 'The Start command did not run',
            body: ask.reason ?? ask.command,
            buttons: [
              { label: 'Start the Session anyway', yes: true, primary: true },
              { label: 'Cancel', yes: false },
            ],
          }
        : {
          title: 'The Start command failed',
          body: `${ask.command} ${ask.code === null ? 'did not start' : `ended with code ${ask.code}`}.`,
          buttons: [
            { label: 'Start the Session anyway', yes: true, primary: true },
            { label: 'Cancel', yes: false },
          ],
        };

const texts = (ask: Ask): { title: string; body: string; buttons: Button[] } => {
  if (ask.kind === 'start') return startTexts(ask);
  if (ask.kind === 'wait') return { title: ask.text, body: '', buttons: [] };
  const yesNo = (yes: string): Button[] => [
    { label: yes, yes: true, primary: true },
    { label: 'Cancel', yes: false },
  ];
  return ask.kind === 'trust'
    ? { title: 'Trust this folder?', body: `${ask.project} has project settings or project MCP servers, and they run code. Trust it to start the Session.`, buttons: yesNo('Trust') }
    : ask.kind === 'unity'
      ? { title: 'This is a Unity Project', body: 'A new worktree makes Unity import the full Library again.', buttons: yesNo('Make the worktree') }
      : { title: 'The Session did not start', body: ask.text, buttons: [{ label: 'OK', yes: false }] };
};

const tailLines = 12;

export const askLimitMs = 15_000;

export function AskCard({ ask, onAnswer }: { ask: Ask; onAnswer(yes: boolean, wait?: boolean): void }) {
  const text = texts(ask);
  const tail = ask.kind === 'start' ? ask.output.trimEnd().split('\n').slice(-tailLines).join('\n') : '';
  const [answered, setAnswered] = useState<string | null>(null);
  const wait = useAnswerWait(ask, askLimitMs);
  return (
    <section role="region" aria-label={text.title} className="dock-card flex flex-col gap-3 rounded-[3px] px-4 py-3.5">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold">
        {((ask.kind === 'start' && ask.phase === 'running') || ask.kind === 'wait') && <Spinner />}
        {text.title}
      </h2>
      {text.body !== '' && <p className={`[overflow-wrap:anywhere] text-[13px] text-muted ${ask.kind === 'start' && ask.phase !== 'blocked' ? 'font-mono text-[12px]' : ''}`}>{text.body}</p>}
      {tail !== '' && (
        <pre data-testid="start-output" className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all rounded-[3px] border border-line bg-field px-2.5 py-2 font-mono text-[11.5px] text-muted">
          {tail}
        </pre>
      )}
      {wait.late && (
        <p role="alert" className="text-[13px] text-red">
          The Harness did not answer. Try again.
        </p>
      )}
      {text.buttons.length > 0 && <div className="flex flex-row-reverse flex-wrap gap-2">
        {text.buttons.map((button) => (
          <BusyButton
            key={button.label}
            busy={wait.busy && answered === button.label && button.yes}
            busyText="Starting the Session…"
            onClick={() => {
              setAnswered(button.label);
              wait.start();
              onAnswer(button.yes, button.wait);
            }}
            className={`btn ${button.primary === true ? 'btn-primary' : 'btn-secondary'}`}
          >
            {button.label}
          </BusyButton>
        ))}
      </div>}
    </section>
  );
}
