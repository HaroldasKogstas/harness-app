import { useState, type KeyboardEvent } from 'react';
import type { GitPrompt } from '@harness/extension-api';
import { waitTexts } from './dialog/texts.ts';
import type { GitUi, RegionProps } from './Page.tsx';

const yesNo = /\(yes\/no/i;

const nameOf = (folder: string): string => folder.split(/[\\/]/).filter((part) => part !== '').pop() ?? folder;

function titleOf(prompt: GitPrompt): string {
  if (prompt.kind === 'editor') return 'git asks for a message';
  if (yesNo.test(prompt.text)) return 'git asks a question';
  return prompt.secret ? 'git asks for a password' : 'git asks for a user name';
}

export function Prompts({ api }: RegionProps) {
  const prompt = api.useData('prompts')?.[0];
  if (prompt === undefined) return null;
  return <PromptDialog key={prompt.id} api={api} prompt={prompt} />;
}

function PromptDialog({ api, prompt }: { api: GitUi; prompt: GitPrompt }) {
  const operation = api.useData('operations')?.find((item) => item.id === prompt.operation);
  const [text, setText] = useState(prompt.kind === 'editor' ? prompt.text : '');
  const question = prompt.kind === 'askpass' && yesNo.test(prompt.text);
  const send = (answer: { text: string } | { cancel: true }) => api.call('answerPrompt', { id: prompt.id, ...answer });
  const cancel = (): void => void send({ cancel: true });
  const submit = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || (prompt.kind === 'editor' && !event.ctrlKey)) return;
    event.preventDefault();
    void send({ text });
  };
  return (
    <div className="contents" onMouseDown={(event) => event.stopPropagation()}>
      <api.Dialog
        title={titleOf(prompt)}
        onClose={cancel}
        wide={prompt.kind === 'editor'}
        footer={
          <>
            <button type="button" onClick={cancel} className="btn btn-secondary">
              Cancel
            </button>
            {question ? (
              <>
                <api.BusyButton className="btn btn-secondary" onClick={() => send({ text: 'no' })}>
                  No
                </api.BusyButton>
                <api.BusyButton className="btn btn-primary" onClick={() => send({ text: 'yes' })}>
                  Yes
                </api.BusyButton>
              </>
            ) : (
              <api.BusyButton className="btn btn-primary" onClick={() => send({ text })}>
                OK
              </api.BusyButton>
            )}
          </>
        }
      >
        <p data-testid="git-prompt-operation" className="text-muted">
          {operation === undefined ? waitTexts.answer : `${operation.title} in ${nameOf(operation.folder)}: ${waitTexts.answer}`}
        </p>
        {prompt.kind === 'editor' ? (
          <>
            <p>git needs this message to go on. Lines that start with # are left out. Ctrl+Enter sends it.</p>
            <textarea
              aria-label="Message for git"
              autoFocus
              spellCheck
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={submit}
              className="field h-[40vh] resize-none p-2 font-mono text-[12.5px]"
            />
          </>
        ) : (
          <>
            <p data-testid="git-prompt-text" className="whitespace-pre-wrap break-words font-mono text-[12.5px]">
              {prompt.text.trim()}
            </p>
            {!question && (
              <input
                aria-label="Answer for git"
                autoFocus
                type={prompt.secret ? 'password' : 'text'}
                autoComplete="off"
                spellCheck={false}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={submit}
                className="field h-8 px-2 text-[13px]"
              />
            )}
            {prompt.secret && <p className="text-[12px] text-faint">The answer goes to git. The Harness keeps it nowhere.</p>}
          </>
        )}
      </api.Dialog>
    </div>
  );
}
