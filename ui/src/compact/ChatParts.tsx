import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import { diffOfTurn, type ChatCommand, type ChatHeader, type ChatPrompt, type ChatTurn } from '@harness/protocol/chat';
import type { ForkStart } from '@harness/protocol/launch';
import { TranscriptView } from '@harness/protocol/settings';
import { stamp } from '@harness/protocol/when';
import { copyText } from '../bridge.ts';
import { ChatContext } from '../chat/context.ts';
import { formatTokens, modelName } from '../chat/format.ts';
import { ExtensionSlot } from '../extensions.tsx';
import { Icon } from '../icons.tsx';
import { PhoneMenu } from './screen.tsx';
import { Sheet, SheetRow } from './Sheet.tsx';
import './chat.css';

const copiedMs = 600;

const nameOf = (view: TranscriptView): string => view.charAt(0).toUpperCase() + view.slice(1);

export function QueueSheet({ text, onEdit, onSendNow, onRemove, onUp, onDown }: { text: string; onEdit(): void; onSendNow(): void; onRemove(): void; onUp?: (() => void) | undefined; onDown?: (() => void) | undefined }) {
  const [open, setOpen] = useState(false);
  const run = (action: () => void) => (): void => {
    setOpen(false);
    action();
  };
  return (
    <>
      <button type="button" aria-label="Actions of the queued Prompt" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="message-more">
        <Icon name="dots" />
      </button>
      {open && (
        <Sheet label="Actions of the queued Prompt" title={text} onClose={() => setOpen(false)}>
          <SheetRow icon={<Icon name="arrowUp" />} label="Send now" onSelect={run(onSendNow)} />
          <SheetRow icon={<Icon name="edit" />} label="Edit" onSelect={run(onEdit)} />
          {onUp !== undefined && <SheetRow icon={<Icon name="down" className="-scale-y-100" />} label="Move up" onSelect={run(onUp)} />}
          {onDown !== undefined && <SheetRow icon={<Icon name="down" />} label="Move down" onSelect={run(onDown)} />}
          <SheetRow icon={<Icon name="x" />} label="Remove" danger onSelect={run(onRemove)} />
        </Sheet>
      )}
    </>
  );
}

export function ActivityRow({ start, text, phrase, end }: { start: ReactNode; text: string | null; phrase: string | null; end: ReactNode }) {
  return (
    <div data-testid="activity-line" data-state="turn" {...(text === null ? {} : { title: text })} className="activity-row">
      {start}
      <span className="activity-words">
        {text !== null && <span data-testid="activity-text">{text}</span>}
        {phrase !== null && <span data-testid="activity-phrase">{`${phrase}…`}</span>}
      </span>
      {end}
    </div>
  );
}

export function ChatMenu({ header, view, onView, onFind, onBranch }: { header: ChatHeader | null; view: TranscriptView; onView(view: TranscriptView): void; onFind(): void; onBranch?: (() => void) | undefined }) {
  if (header === null) return null;
  const items: MenuEntry[] = [
    { id: 'find', label: 'Find in the chat', icon: <Icon name="search" />, run: onFind },
    { id: 'view', label: 'View', value: nameOf(view), icon: <Icon name="layers" />, items: TranscriptView.options.map((item) => ({ id: item, label: nameOf(item), checked: item === view, run: () => onView(item) })) },
    ...(onBranch === undefined || header.branch === null ? [] : [{ id: 'branch', label: 'Git', value: header.branch, icon: <Icon name="branch" />, run: onBranch }]),
  ];
  return <PhoneMenu items={items} />;
}

function CopyRow({ text, label = 'Copy', close }: { text: string; label?: string; close(): void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <SheetRow
      icon={<Icon name={copied ? 'check' : 'copy'} />}
      label={copied ? 'Copied' : label}
      onSelect={() => {
        copyText(text);
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(close, copiedMs);
      }}
    />
  );
}

function ForkRow({ start, close }: { start: ForkStart; close(): void }) {
  const { fork } = useContext(ChatContext);
  if (fork === undefined) return null;
  return (
    <SheetRow
      icon={<Icon name="branch" />}
      label="Fork from here"
      onSelect={() => {
        close();
        fork(start, false);
      }}
    />
  );
}

function Foot({ name, right = false, facts, children }: { name: string; right?: boolean; facts: readonly string[]; children(close: () => void): ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = (): void => setOpen(false);
  return (
    <div data-testid="message-foot" data-right={right || undefined} className="message-foot">
      <span className="min-w-0 truncate">{facts.join(' · ')}</span>
      <button type="button" aria-label={`Actions of the ${name}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="message-more">
        <Icon name="dots" />
      </button>
      {open && (
        <Sheet label={`Actions of the ${name}`} onClose={close}>
          {children(close)}
        </Sheet>
      )}
    </div>
  );
}

export function TurnFoot({ turn }: { turn: ChatTurn }) {
  const { turnEnds = [], sessionId, toPrompt } = useContext(ChatContext);
  const model = turn.model === null ? null : modelName(turn.model);
  const details: Array<[string, string]> = [
    ...(model === null ? [] : [['Model', [model, ...(turn.fast === true ? ['fast'] : []), ...(turn.effort === undefined ? [] : [turn.effort])].join(' · ')] as [string, string]]),
    ...(turn.outputTokens === null ? [] : [['Output', `${formatTokens(turn.outputTokens)} tokens`] as [string, string]]),
  ];
  return (
    <Foot name="reply" facts={[...(turn.replyKind === 'interim' ? ['Interim reply'] : []), ...(model === null ? [] : [model]), ...(turn.finished === null ? [] : [stamp(turn.finished)])]}>
      {(close) => (
        <>
          <div className="sheet-part">
            {turn.reply !== '' && <CopyRow text={turn.reply} close={close} />}
            {turn.endLine !== undefined && <ForkRow start={{ kind: 'turn', uuid: turn.endLine }} close={close} />}
            {toPrompt !== undefined && (
              <SheetRow
                icon={<Icon name="arrowUp" />}
                label="Go to your Prompt"
                onSelect={() => {
                  close();
                  toPrompt(turn.id);
                }}
              />
            )}
            {sessionId !== undefined && (
              <div className="contents" onClick={close}>
                {turnEnds.map((item) => (
                  <ExtensionSlot key={item.id} extension={item.extension}>
                    <item.component sessionId={sessionId} turn={diffOfTurn(turn)} changes={turn.changes ?? null} />
                  </ExtensionSlot>
                ))}
              </div>
            )}
          </div>
          {details.length > 0 && (
            <dl className="sheet-part message-details">
              {details.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </Foot>
  );
}

export function PromptFoot({ prompt }: { prompt: ChatPrompt }) {
  const { rewind } = useContext(ChatContext);
  if (prompt.sending === true) return <p className="message-foot" data-right=""><span>Sending…</span></p>;
  return (
    <Foot name="Prompt" right facts={prompt.time === null ? [] : [stamp(prompt.time)]}>
      {(close) => (
        <>
          <CopyRow text={prompt.text} close={close} />
          <ForkRow start={{ kind: 'prompt', uuid: prompt.id }} close={close} />
          {rewind !== undefined && prompt.copied !== true && (
            <SheetRow
              icon={<Icon name="rewind" />}
              label="Rewind to here"
              onSelect={() => {
                close();
                rewind(prompt.id);
              }}
            />
          )}
        </>
      )}
    </Foot>
  );
}

export function CommandFoot({ row }: { row: ChatCommand }) {
  if (row.sending === true) return <p className="message-foot" data-right=""><span>Sending…</span></p>;
  return (
    <Foot name="command" right facts={row.time === null ? [] : [stamp(row.time)]}>
      {(close) => (
        <>
          <CopyRow text={row.command} label="Copy the command" close={close} />
          {row.output !== '' && <CopyRow text={row.output} label="Copy the answer" close={close} />}
        </>
      )}
    </Foot>
  );
}
