import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { defineUi, elapsed, showsInExplorer, sortRows, took, type MenuEntry, type ModuleProps } from '@harness/extension-api';
import { shared } from './shared.ts';

const shownRows = 5;

const tokens = (count: number): string => {
  if (count < 1000) return String(Math.round(count));
  if (count < 999_500) return `${Number((count / 1000).toFixed(count < 10_000 ? 1 : 0))}k`;
  return `${Number((count / 1_000_000).toFixed(1))}M`;
};

const dotOf: Record<string, string> = {
  mcp_tools: 'var(--chart-1)',
  system_tools: 'var(--chart-2)',
  messages: 'var(--chart-3)',
  memory_files: 'var(--chart-4)',
  system_prompt: 'var(--context-system-prompt)',
  skills: 'var(--context-skills)',
  mcp_instructions: 'var(--context-mcp-instructions)',
  autocompact_buffer: 'var(--context-buffer)',
  compact_buffer: 'var(--context-buffer)',
  free_space: 'var(--context-free)',
};

function useSeconds(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

function Bar({ percent }: { percent: number }) {
  return (
    <span role="img" aria-label={`${Math.round(percent)}% used`} className="meter w-full">
      <span data-testid="context-fill" className="meter-fill" style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
    </span>
  );
}

const None = ({ children, title }: { children: string; title?: string }) => (
  <p data-none title={title}>
    {children}
  </p>
);

const noSession = <None>no Session</None>;
const notHere = <None title="It shows while the Session runs here">not running</None>;

const nameOf = (task: { id: string; name: string }): string => (task.name === task.id ? 'Background task' : task.name);

const fileNames = (paths: readonly string[]): string[] => {
  const names = paths.map((path) => path.split('\\').at(-1) ?? path);
  return names.map((name, index) => (names.indexOf(name) === names.lastIndexOf(name) ? name : (paths[index] ?? name).split('\\').slice(-2).join('\\')));
};

export default defineUi(shared, (api) => {
  function PathButton({ path, label, faint, sessionId }: { path: string; label: string; faint?: string; sessionId: string | null }) {
    return (
      <button type="button" onClick={(event) => api.openPathMenu(path, { sessionId, at: { x: event.clientX, y: event.clientY } })} className="path-row flex min-w-0 items-baseline gap-2 text-left hover:text-text" title={path}>
        <span className={`truncate ${faint === undefined ? '' : 'max-w-[70%] flex-none'}`}>{label}</span>
        {faint !== undefined && <span className="truncate text-faint">{faint}</span>}
      </button>
    );
  }

  function Environment({ sessionId }: ModuleProps) {
    const facts = api.useData('environment', sessionId);
    if (sessionId === null) return noSession;
    if (facts === undefined) return <api.Wait text="Reading the environment…" />;
    if (facts === null) return <None>none yet</None>;
    return (
      <div className="flex flex-col gap-1.5 text-base">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="flex-none">PC</span>
          <span className="truncate text-faint">{facts.pc}</span>
        </span>
        {facts.project !== null && <PathButton path={facts.project.path} label={facts.project.name} faint={facts.project.path} sessionId={sessionId} />}
        {facts.folder !== null && facts.project !== null && facts.folder.toLowerCase() !== facts.project.path.toLowerCase() && <PathButton path={facts.folder} label={facts.folder} sessionId={sessionId} />}
        {facts.extraFolders.map((folder) => (
          <PathButton key={folder} path={folder} label={folder.split('\\').at(-1) ?? folder} faint={folder} sessionId={sessionId} />
        ))}
        {facts.branch !== null && (
          <span className="flex min-w-0 items-baseline gap-2" title={facts.branch}>
            <span className="truncate">{facts.branch}</span>
            <span className="truncate text-faint">{facts.worktree === null || facts.worktree === 'main' ? 'main worktree' : `worktree ${facts.worktree}`}</span>
          </span>
        )}
        {facts.engine !== null && <span className="text-faint">Claude Code {facts.engine}</span>}
      </div>
    );
  }

  function List({ id, title, rows, onRow }: { id: string; title: string; rows: ReadonlyArray<{ name: string; tokens: number; key: string }>; onRow?: (key: string, event: { clientX: number; clientY: number }) => void }) {
    const list = `session-rail.${id}`;
    const sort = api.useListSort(list);
    if (rows.length === 0) return null;
    return (
      <details>
        <summary className="cursor-pointer text-muted">{`${title} (${rows.length})`}</summary>
        <table className="ml-3 w-[calc(100%-0.75rem)] table-fixed">
          <thead className="text-left text-xs text-faint">
            <tr>
              <api.SortHeader list={list} column="name" className="font-normal">
                Name
              </api.SortHeader>
              <api.SortHeader list={list} column="tokens" first="desc" className="w-16 text-right font-normal">
                Tokens
              </api.SortHeader>
            </tr>
          </thead>
          <tbody>
            {sortRows(rows, sort, { name: (row) => row.name, tokens: (row) => row.tokens }).map((row) => (
              <tr key={row.key}>
                <td className="truncate py-px">
                  {onRow === undefined ? (
                    row.name
                  ) : (
                    <button type="button" onClick={(event) => onRow(row.key, event)} className="max-w-full truncate text-left hover:text-text" title={row.key}>
                      {row.name}
                    </button>
                  )}
                </td>
                <td className="py-px text-right text-faint">{tokens(row.tokens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    );
  }

  function Context({ sessionId }: ModuleProps) {
    const readSummary = api.useData('context', sessionId);
    const readDetail = api.useData('contextDetail', sessionId);
    const sort = api.useListSort('session-rail.context');
    if (sessionId === null) return noSession;
    const summary = readSummary ?? null;
    const detail = readDetail ?? null;
    if (readSummary === undefined && detail === null) return <api.Wait text="Reading the context…" />;
    if (summary === null && detail === null) return <None>none yet</None>;
    const live = summary === null || summary.length === null ? null : { length: summary.length, window: summary.window };
    const buffer = detail?.categories.find((category) => category.kind === 'buffer')?.tokens ?? null;
    const percent = summary?.percent ?? (detail === null ? 0 : (detail.totalTokens / detail.rawMaxTokens) * 100);
    const free = live !== null ? Math.max(live.window - live.length - (buffer ?? 0), 0) : (detail?.categories.find((category) => category.kind === 'free')?.tokens ?? null);
    const memoryNames = fileNames(detail?.memoryFiles.map((file) => file.path) ?? []);
    const breakdown = detail === null ? [] : [...detail.categories.filter((category) => category.kind === 'used'), ...detail.categories.filter((category) => category.kind === 'deferred')];
    return (
      <div className="flex flex-col gap-2 text-base">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="flex-none font-mono text-xl leading-[24px] font-semibold text-text">{`${Math.round(percent)}%`}</span>
          <span className="text-sm text-muted">{live !== null ? `${tokens(live.length)} of ${tokens(live.window)}` : detail === null ? '' : `${tokens(detail.totalTokens)} of ${tokens(detail.rawMaxTokens)}`}</span>
        </p>
        <div className="flex flex-col gap-1.5">
          <Bar percent={percent} />
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
            {free !== null && <span>{`${tokens(free)} free`}</span>}
            {summary?.usable != null && <span className="text-muted">{`${summary.usable.toFixed(1)}% of ${summary.point === null ? '' : `${tokens(summary.point)} `}usable`}</span>}
            {buffer !== null && <span className="text-muted">{`${tokens(buffer)} compact buffer`}</span>}
          </div>
        </div>
        <api.AutoCompact sessionId={sessionId} look="row" />
        {readDetail === undefined ? (
          <api.Wait text="Reading the context breakdown…" />
        ) : detail === null ? null : (
          <>
            <table className="w-full">
              <thead className="text-left text-xs text-faint">
                <tr>
                  <api.SortHeader list="session-rail.context" column="name" className="font-normal">
                    Category
                  </api.SortHeader>
                  <api.SortHeader list="session-rail.context" column="tokens" first="desc" className="text-right font-normal">
                    Tokens
                  </api.SortHeader>
                  <api.SortHeader list="session-rail.context" column="share" first="desc" className="pl-2 text-right font-normal">
                    Share
                  </api.SortHeader>
                </tr>
              </thead>
              <tbody>
                {sortRows(breakdown, sort, { name: (category) => category.name, tokens: (category) => category.tokens, share: (category) => category.tokens }).map((category) => (
                  <tr key={`${category.kind}:${category.name}`} className={category.kind === 'deferred' ? 'text-faint' : ''}>
                    <td className="py-0.5">
                      <span className="mr-2 inline-block size-2 rounded-full" style={{ background: dotOf[category.id ?? ''] ?? 'var(--faint)' }} />
                      {category.name}
                    </td>
                    <td className="py-0.5 text-right">{tokens(category.tokens)}</td>
                    <td className="py-0.5 pl-2 text-right text-faint">{`${((category.tokens / detail.rawMaxTokens) * 100).toFixed(1)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <List id="mcp-tools" title="MCP tools" rows={detail.mcpTools.map((tool) => ({ key: `${tool.serverName}:${tool.name}`, name: `${tool.serverName} · ${tool.name}`, tokens: tool.tokens }))} />
            <List id="memory-files" title="Memory files" rows={detail.memoryFiles.map((file, index) => ({ key: file.path, name: memoryNames[index] ?? file.path, tokens: file.tokens }))} onRow={(file, event) => api.openPathMenu(file, { sessionId, at: { x: event.clientX, y: event.clientY } })} />
            <List id="skills" title="Skills" rows={detail.skills.map((skill) => ({ key: skill.name, name: skill.name, tokens: skill.tokens }))} />
            <List id="agents" title="Agents" rows={detail.agents.map((agent) => ({ key: agent.name, name: agent.name, tokens: agent.tokens }))} />
          </>
        )}
      </div>
    );
  }

  function ContextHeader({ sessionId, open }: ModuleProps) {
    const summary = api.useData('context', open === true ? null : sessionId) ?? null;
    return summary === null || summary.length === null ? null : <span className="text-muted">{`${tokens(summary.length)} / ${tokens(summary.window)}`}</span>;
  }

  const dots: Record<string, string> = { connected: 'var(--green)', pending: 'var(--faint)', failed: 'var(--red)', 'needs-auth': 'var(--acc)', disabled: 'transparent' };

  const statusWords = { connected: 'Connected', pending: 'Connecting…', failed: 'Failed', 'needs-auth': 'Needs you to sign in', disabled: 'Off' } as const;

  function McpServers({ sessionId }: ModuleProps) {
    const servers = api.useData('mcp', sessionId);
    const [error, setError] = useState<string | null>(null);
    const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
    if (sessionId === null) return noSession;
    if (servers === undefined) return <api.Wait text="Reading the MCP servers…" />;
    if (servers === null) return notHere;
    if (servers.length === 0) return <None>none</None>;
    const work = (name: string, call: Promise<unknown>): void => {
      setError(null);
      setWorking((set) => new Set([...set, name]));
      void call
        .catch((failure: unknown) => setError(`${name}: ${failure instanceof Error ? failure.message : String(failure)}`))
        .finally(() => setWorking((set) => new Set([...set].filter((item) => item !== name))));
    };
    type Server = (typeof servers)[number];
    const fix = (server: Server): void => (server.status === 'needs-auth' ? api.runDialog('mcp-login', { sessionId, server: server.name }) : work(server.name, api.call('reconnect', { sessionId, name: server.name })));
    const entries = (server: Server): MenuEntry[] => [
      ...(server.status === 'needs-auth' ? [{ id: 'sign-in', label: 'Sign in', run: () => fix(server) }] : []),
      { id: 'reconnect', label: 'Reconnect', run: () => work(server.name, api.call('reconnect', { sessionId, name: server.name })) },
      { id: 'toggle', label: server.status === 'disabled' ? 'Turn on' : 'Turn off', run: () => work(server.name, api.call('toggle', { sessionId, name: server.name, enabled: server.status === 'disabled' })) },
    ];
    const broken = servers.filter((server) => server.status === 'failed' || server.status === 'needs-auth');
    return (
      <div className="flex flex-col gap-2 text-base">
        <div className="flex flex-wrap gap-1.5">
          {servers.map((server) => (
            <button
              key={server.name}
              type="button"
              data-status={server.status}
              title={`${server.name} · ${statusWords[server.status]}`}
              onClick={(event) => {
                const at = event.currentTarget.getBoundingClientRect();
                api.openMenu({ label: `${server.name} menu`, at: { x: at.left, y: at.bottom }, groups: [entries(server)] });
              }}
              aria-busy={working.has(server.name) || undefined}
              className="chip reach flex max-w-full items-center gap-1.5"
            >
              {working.has(server.name) ? <api.Spinner className="size-2" /> : <span className="inline-block size-2 flex-none rounded-full border border-faint" style={{ background: dots[server.status] }} />}
              <span className="truncate">{server.name}</span>
              {server.status === 'connected' && <span className="flex-none text-faint">{server.tools}</span>}
            </button>
          ))}
        </div>
        {broken.map((server) => (
          <div key={server.name} className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span>{server.name}</span>
              <span className="line-clamp-3 text-faint" title={server.error ?? undefined}>
                {server.status === 'needs-auth' ? statusWords['needs-auth'] : (server.error ?? 'It did not connect, and it gave no reason')}
              </span>
            </span>
            <button type="button" aria-label={server.status === 'needs-auth' ? `Sign in to ${server.name}` : `Reconnect ${server.name}`} disabled={working.has(server.name)} className="reach flex-none text-acc2 hover:text-text disabled:opacity-40" onClick={() => fix(server)}>
              {server.status === 'needs-auth' ? 'Sign in' : 'Reconnect'}
            </button>
          </div>
        ))}
        {error !== null && <p className="whitespace-pre-wrap text-red [overflow-wrap:anywhere]">{error}</p>}
      </div>
    );
  }

  function McpCount({ sessionId }: ModuleProps) {
    const servers = api.useData('mcp', sessionId);
    if (servers == null || servers.length === 0) return null;
    const fix = servers.filter((server) => server.status === 'failed' || server.status === 'needs-auth').length;
    return <span className={fix > 0 ? 'text-acc2' : 'text-muted'}>{fix > 0 ? `${fix} to fix` : `${servers.filter((server) => server.status !== 'disabled').length} on`}</span>;
  }

  function ShellOutput({ sessionId, taskId }: { sessionId: string; taskId: string }) {
    const box = useRef<HTMLPreElement>(null);
    const atEnd = useRef(true);
    const [text, setText] = useState<string | null>(null);
    useEffect(() => {
      let live = true;
      const read = (): void => {
        api.call('output', { sessionId, taskId }).then(
          (reply) => live && setText(reply.text),
          (error: unknown) => live && setText((old) => old ?? `The output could not be read: ${error instanceof Error ? error.message : String(error)}`),
        );
      };
      read();
      const timer = setInterval(read, 1000);
      return () => {
        live = false;
        clearInterval(timer);
      };
    }, [sessionId, taskId]);
    useLayoutEffect(() => {
      if (atEnd.current && box.current !== null) box.current.scrollTop = box.current.scrollHeight;
    }, [text]);
    if (text === null) return <api.Wait text="Reading the output…" />;
    if (text.trim() === '') return <p className="text-base text-faint">No output yet</p>;
    return <pre ref={box} onScroll={(event) => (atEnd.current = event.currentTarget.scrollTop + event.currentTarget.clientHeight >= event.currentTarget.scrollHeight - 4)} className="max-h-48 overflow-auto whitespace-pre-wrap text-sm text-muted">{text}</pre>;
  }

  function Tasks({ sessionId }: ModuleProps) {
    const tasks = api.useData('tasks', sessionId);
    const [open, setOpen] = useState<string | null>(null);
    const [finished, setFinished] = useState(false);
    const now = useSeconds(tasks != null && tasks.running.length > 0);
    if (sessionId === null) return noSession;
    if (tasks === undefined) return <api.Wait text="Reading the background tasks…" />;
    if (tasks === null) return notHere;
    if (tasks.running.length === 0 && tasks.finished.length === 0) return <None>none</None>;
    const toggle = (id: string): void => setOpen(open === id ? null : id);
    return (
      <div className="flex flex-col gap-1 text-base">
        <ul className="flex flex-col gap-1">
          {tasks.running.map((task) => (
            <li key={task.id} className="flex flex-col gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span data-testid="live-dot" className="inline-block size-2 shrink-0 rounded-full" style={{ background: 'var(--green)' }} />
                <button type="button" aria-label={task.name} title={task.name} aria-expanded={open === task.id} onClick={() => toggle(task.id)} className="min-w-0 flex-1 truncate text-left hover:text-text">
                  {task.name}
                </button>
                <span className="flex-none text-faint tabular-nums">{elapsed(now - task.startedAt)}</span>
                <api.BusyButton busyText="Stopping…" className="flex items-center gap-1 text-muted hover:text-text" onClick={() => api.call('stop', { sessionId, taskId: task.id })}>
                  Stop
                </api.BusyButton>
              </div>
              {open === task.id &&
                (task.kind === 'shell' || task.kind === 'monitor' ? (
                  <ShellOutput sessionId={sessionId} taskId={task.id} />
                ) : (
                  <div className="flex flex-col pl-4 text-muted [overflow-wrap:anywhere]">
                    {task.lastTool !== null && <span>{task.lastTool}</span>}
                    {task.summary !== null && <span className="text-faint">{task.summary}</span>}
                    {task.lastTool === null && task.summary === null && <span className="text-faint">Nothing to show yet</span>}
                  </div>
                ))}
            </li>
          ))}
        </ul>
        {tasks.finished.length > 0 && (
          <button type="button" aria-expanded={finished} onClick={() => setFinished(!finished)} className="self-start text-muted hover:text-text">
            {`${tasks.finished.length} finished`}
          </button>
        )}
        {finished && (
          <div className="flex flex-col gap-1">
            {tasks.finished.map((task) => (
              <div key={task.id} className="flex flex-col gap-0.5">
                <div className="flex min-w-0 items-baseline gap-2">
                  <button type="button" aria-label={nameOf(task)} title={nameOf(task)} aria-expanded={open === task.id} onClick={() => toggle(task.id)} className={`min-w-0 flex-1 truncate text-left hover:text-text ${task.status === 'completed' ? '' : 'text-faint'}`}>
                    {nameOf(task)}
                  </button>
                  {task.status !== 'completed' && <span className={`flex-none ${task.status === 'failed' ? 'text-red' : 'text-faint'}`}>{task.status}</span>}
                  {task.durationMs !== null && <span className="flex-none text-faint">{took(task.durationMs)}</span>}
                </div>
                <span className={`pl-2 text-faint ${open === task.id ? '[overflow-wrap:anywhere]' : 'truncate'}`} title={task.summary}>
                  {task.summary}
                </span>
                {open === task.id && (
                  <button
                    type="button"
                    className="self-start pl-2 text-muted hover:text-text"
                    onClick={(event) => api.openPathMenu(task.outputFile, { sessionId, at: { x: event.clientX, y: event.clientY } })}
                  >
                    Open output file
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  function TasksCount({ sessionId }: ModuleProps) {
    const tasks = api.useData('tasks', sessionId);
    return tasks == null || tasks.running.length === 0 ? null : <span className="text-muted">{`${tasks.running.length} running`}</span>;
  }

  function Outputs({ sessionId }: ModuleProps) {
    const read = api.useData('outputs', sessionId);
    const files = read ?? [];
    const [all, setAll] = useState(false);
    if (sessionId === null) return noSession;
    if (read === undefined) return <api.Wait text="Reading the outputs…" />;
    if (files.length === 0) return <None>none</None>;
    const shown = all ? files : files.slice(0, shownRows);
    return (
      <div className="flex flex-col gap-1 text-base">
        <ul className="flex flex-col gap-1 in-data-phone:gap-0">
          {shown.map((file) => (
            <li key={file.path} className={`flex min-w-0 items-baseline gap-2 ${file.exists ? '' : 'text-faint'}`}>
              <button
                type="button"
                aria-label={file.name}
                title={file.path}
                onClick={() => file.exists && api.openPath(file.path)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  api.openPathMenu(file.path, { sessionId, at: { x: event.clientX, y: event.clientY } });
                }}
                className="phone-hit truncate text-left hover:text-text"
              >
                {file.name}
              </button>
              <span className="min-w-0 flex-1 truncate text-faint">{file.folder}</span>
              {!file.exists && <span className="flex-none text-faint">deleted</span>}
              {file.exists && showsInExplorer(file.path) && (
                <span className="flex-none text-faint" title="A program does not start from this list.">
                  shows in Explorer
                </span>
              )}
            </li>
          ))}
        </ul>
        {files.length > shownRows && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="phone-hit self-start text-muted hover:text-text">
            {all ? 'Show fewer' : `${files.length - shownRows} more`}
          </button>
        )}
      </div>
    );
  }

  function OutputsCount({ sessionId }: ModuleProps) {
    const files = api.useData('outputs', sessionId);
    return files === undefined || files.length === 0 ? null : <span className="count">{files.length}</span>;
  }

  return {
    modules: [
      { id: 'context', place: 'rail', title: 'Context', component: Context, header: ContextHeader },
      { id: 'environment', place: 'rail', title: 'Environment', component: Environment },
      { id: 'mcp', place: 'rail', title: 'MCP servers', component: McpServers, header: McpCount },
      { id: 'tasks', place: 'rail', title: 'Background tasks', component: Tasks, header: TasksCount },
      { id: 'outputs', place: 'rail', title: 'Outputs', component: Outputs, header: OutputsCount },
    ],
    commands: [{ name: 'context', title: 'Show the Context Module of the Session rail', run: () => api.showRail(`${api.name}.context`) }],
  };
});
