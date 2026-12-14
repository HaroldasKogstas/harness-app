import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { definitionMax, frontMatter, type CommandFile } from '@harness/protocol/slash';
import { copyText } from './bridge.ts';
import { Markdown } from './chat/Markdown.tsx';
import { Snippet } from './chat/Snippet.tsx';
import { Dialog } from './Dialog.tsx';
import { SessionMenu } from './SessionMenu.tsx';
import type { MenuItem } from './sessionMenu.ts';
import type { MenuCommand } from './SlashMenu.tsx';
import { Wait } from './Wait.tsx';

export type DefinitionPlace = { sessionId: string | null; folder: string | null };

export type PathRun = (action: 'open' | 'show-in-explorer', path: string) => Promise<string | null>;

type Read = CommandFile | null | 'wait';

type Shown = { command: MenuCommand; file: Read; back(): void };

const needsFile = (command: MenuCommand): boolean => command.skill && command.builtin !== true;

export function sourceText(command: MenuCommand, file: CommandFile | null): string {
  if (command.template !== undefined) return 'Prompt template';
  if (!command.skill) return 'Built into the Harness';
  if (file === null) return command.builtin === true ? 'Built into Claude Code' : 'No file found';
  const kind = file.kind === 'skill' ? 'skill' : 'command';
  if (file.source === 'plugin') return `Plugin ${file.plugin ?? ''}`;
  if (file.source === 'user') return `Your ${kind}`;
  if (file.source === 'managed') return `Managed ${kind}`;
  if (file.source === 'added') return `Added folder ${kind}`;
  return `Project ${kind}`;
}

function noFileText(command: MenuCommand): string {
  if (command.template !== undefined) return 'It is a Prompt template of the Settings page and has no file. A pick puts this text in the Prompt box:';
  if (command.directive === true) return 'It is a directive line of the Harness and has no file. The Harness reads it when you send the Prompt.';
  if (!command.skill) return 'It is a command of the Harness and has no file.';
  if (command.builtin === true) return 'It is built into Claude Code and has no file.';
  return 'No file of this command was found on this PC. It can be a skill that is bundled with Claude Code, a prompt of an MCP server, or a skill of your claude.ai account.';
}

const kb = (bytes: number): string => `${Math.ceil(bytes / 1024).toLocaleString('en-US')} KB`;

function RawText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  return (
    <div className="markdown">
      <Snippet label="markdown" copy={text} lines={lines.length}>
        <code>
          {lines.map((line, index) => (
            <span key={index} className="code-line">
              {line}
            </span>
          ))}
        </code>
      </Snippet>
    </div>
  );
}

const switchButton = (on: boolean): string => `flex h-[24px] items-center rounded-[2px] px-2.5 text-[12px] ${on ? 'bg-raised text-text' : 'text-muted hover:text-text'}`;

export function CommandDialog({ command, file, run, onClose }: { command: MenuCommand; file: Read; run: PathRun; onClose(): void }) {
  const [raw, setRaw] = useState(false);
  const parts = file === 'wait' || file === null ? null : frontMatter(file.text);
  const fields: Array<[string, string]> = parts === null ? [] : parts.fields;
  let body: ReactNode = <Wait text="Reading the file…" />;
  if (file !== 'wait' && (file === null || parts === null)) {
    body = (
      <>
        {command.description !== '' && <p data-testid="command-description">{command.description}</p>}
        <p className="text-muted">{noFileText(command)}</p>
        {command.template !== undefined && <RawText text={command.template} />}
      </>
    );
  } else if (file !== 'wait' && file !== null && parts !== null) {
    body = (
      <>
        <div className="markdown flex min-w-0 flex-row items-center gap-1 text-[12.5px]">
          <a
            href={`#${encodeURIComponent(file.path)}`}
            data-testid="command-path"
            title={file.path}
            className="file-link min-w-0 truncate font-mono"
            onClick={(event) => {
              event.preventDefault();
              void run('open', file.path);
            }}
          >
            {file.path}
          </a>
          <span className="ml-auto flex flex-none items-center gap-1">
            <button type="button" onClick={() => void run('show-in-explorer', file.path)} className="btn btn-plain h-[24px] px-2 text-[12px] hover:text-text">
              Show in Explorer
            </button>
            <button type="button" onClick={() => copyText(file.path)} className="btn btn-plain h-[24px] px-2 text-[12px] hover:text-text">
              Copy path
            </button>
          </span>
        </div>
        {fields.length > 0 && (
          <dl data-testid="command-fields" className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 rounded-[3px] border border-line px-3 py-2 text-[12.5px]">
            {fields.map(([key, value], index) => (
              <Fragment key={`${key}-${index}`}>
                <dt className="font-mono text-muted">{key}</dt>
                <dd className="min-w-0 break-words whitespace-pre-wrap">{value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        <div className="flex items-center gap-3">
          <div role="group" aria-label="Show the text as" className="flex items-center gap-0.5 rounded-[3px] border border-line2 p-0.5">
            <button type="button" aria-pressed={!raw} onClick={() => setRaw(false)} className={switchButton(!raw)}>
              Markdown
            </button>
            <button type="button" aria-pressed={raw} onClick={() => setRaw(true)} className={switchButton(raw)}>
              Raw text
            </button>
          </div>
          {file.cut && <span className="text-[12px] text-muted">{`The file has ${kb(file.size)}. This shows the first ${kb(definitionMax)}.`}</span>}
        </div>
        <div data-testid="command-text" className="min-w-0">
          {raw ? <RawText text={file.text} /> : <Markdown text={parts.body} />}
        </div>
      </>
    );
  }
  return (
    <Dialog
      title={`/${command.name}`}
      label={`Definition of /${command.name}`}
      wide
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div data-testid="command-definition" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {command.argumentHint !== '' && <span className="font-mono text-[12px] text-faint">{command.argumentHint}</span>}
          <span data-testid="command-source" className="rounded-[3px] border border-line2 px-1.5 py-px text-[12px] text-muted">
            {file === 'wait' ? 'Reading…' : sourceText(command, file)}
          </span>
        </div>
        {body}
      </div>
    </Dialog>
  );
}

export type ChatMarks = { commands: readonly MenuCommand[]; place(target: Element): DefinitionPlace };

export function useCommandDefinitions({ post, run, chat }: { post(message: { type: 'command-definition'; id: number; name: string } & DefinitionPlace): void; run: PathRun; chat: ChatMarks }) {
  const waits = useRef(new Map<number, (file: CommandFile | null) => void>());
  const calls = useRef(0);
  const handoff = useRef(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [menu, setMenu] = useState<{ command: MenuCommand; file: CommandFile | null; at: { x: number; y: number }; back(): void } | null>(null);

  function ask(command: MenuCommand, place: DefinitionPlace): Promise<CommandFile | null> {
    if (!needsFile(command)) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = ++calls.current;
      waits.current.set(id, resolve);
      post({ type: 'command-definition', id, name: command.name, ...place });
    });
  }

  function show(command: MenuCommand, file: Read, back: () => void): void {
    setShown({ command, file, back });
  }

  function open(command: MenuCommand, at: { x: number; y: number } | null, place: DefinitionPlace, back: () => void): void {
    const asked = ask(command, place);
    if (at === null) {
      show(command, needsFile(command) ? 'wait' : null, back);
      void asked.then((file) => setShown((current) => (current?.command === command && current.file === 'wait' ? { ...current, file } : current)));
    } else void asked.then((file) => setMenu({ command, file, at, back }));
  }

  const now = useRef({ chat, open });
  now.current = { chat, open };
  useEffect(() => {
    const onMark = (event: MouseEvent): void => {
      const mark = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-testid="chat-view"] :is([data-command], [data-skill])') : null;
      const skill = mark?.dataset['skill']?.replace(/^\//, '');
      const named = mark === null ? undefined : now.current.chat.commands.find((item) => (skill === undefined ? `/${item.name}` === mark.textContent : item.name === skill));
      const command = named ?? (skill === undefined || skill === '' ? undefined : { name: skill, description: '', argumentHint: '', skill: true });
      if (mark === null || command === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      const before = document.activeElement;
      now.current.open(command, { x: event.clientX, y: event.clientY }, now.current.chat.place(mark), () => {
        if (before instanceof HTMLElement && before.isConnected) before.focus();
      });
    };
    window.addEventListener('contextmenu', onMark, true);
    return () => window.removeEventListener('contextmenu', onMark, true);
  }, []);

  function reply(id: number, file: CommandFile | null): void {
    waits.current.get(id)?.(file);
    waits.current.delete(id);
  }

  const menuItems = (target: NonNullable<typeof menu>): MenuItem[][] => {
    const { file } = target;
    return [
      [
        {
          id: 'definition',
          label: 'Show definition',
          run: () => {
            handoff.current = true;
            show(target.command, target.file, target.back);
            return null;
          },
        },
      ],
      ...(file === null
        ? []
        : [
            [
              { id: 'open', label: 'Open file', run: () => run('open', file.path) },
              { id: 'explorer', label: 'Show in Explorer', run: () => run('show-in-explorer', file.path) },
              { id: 'copy', label: 'Copy path', run: () => (copyText(file.path), null) },
            ],
          ]),
    ];
  };

  const view = (
    <>
      {menu !== null && (
        <SessionMenu
          label="Command menu"
          groups={menuItems(menu)}
          at={menu.at}
          onClose={() => {
            setMenu(null);
            if (!handoff.current) menu.back();
            handoff.current = false;
          }}
        />
      )}
      {shown !== null && (
        <CommandDialog
          command={shown.command}
          file={shown.file}
          run={run}
          onClose={() => {
            setShown(null);
            requestAnimationFrame(() => shown.back());
          }}
        />
      )}
    </>
  );

  return { open, reply, view };
}
