import { useEffect, useRef, useState } from 'react';
import { defineUi, showsInExplorer, sortRows, type ModuleProps } from '@harness/extension-api';
import { shared } from './shared.ts';

const shownRows = 5;

const tokens = (count: number): string => {
  if (count < 1000) return String(Math.round(count));
  if (count < 1_000_000) return `${Number((count / 1000).toFixed(count < 10_000 ? 1 : 0))}k`;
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

function runTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Bar({ percent }: { percent: number }) {
  return (
    <span role="img" aria-label={`${Math.round(percent)}% used`} className="meter w-full">
      <span data-testid="context-fill" className="meter-fill" style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
    </span>
  );
}

const noSession = <p className="text-[12.5px] text-faint">Shows when the Session starts</p>;

export default defineUi(shared, (api) => {
  function PathButton({ path, label, faint, sessionId }: { path: string; label: string; faint?: string; sessionId: string | null }) {
    return (
      <button type="button" onClick={(event) => api.openPathMenu(path, { sessionId, at: { x: event.clientX, y: event.clientY } })} className="flex min-w-0 items-baseline gap-2 text-left hover:text-text" title={path}>
        <span className="truncate">{label}</span>
        {faint !== undefined && <span className="truncate text-faint">{faint}</span>}
      </button>
    );
  }

  function Environment({ sessionId }: ModuleProps) {
    const facts = api.useData('environment', sessionId);
    if (sessionId === null) return noSession;
    if (facts === undefined && sessionId !== null) return <api.Wait text="Reading the environment…" />;
    if (facts == null) return null;
    return (
      <div className="flex flex-col gap-1.5 text-[12.5px]">
        <span title={facts.pc}>This PC</span>
        {facts.project !== null && <PathButton path={facts.project.path} label={facts.project.name} faint={facts.project.path} sessionId={sessionId} />}
        {facts.folder !== null && facts.project !== null && facts.folder.toLowerCase() !== facts.project.path.toLowerCase() && <PathButton path={facts.folder} label={facts.folder} sessionId={sessionId} />}
        {facts.extraFolders.map((folder) => (
          <PathButton key={folder} path={folder} label={folder.split('\\').at(-1) ?? folder} faint={folder} sessionId={sessionId} />
        ))}
        {facts.branch !== null && (
          <span className="flex items-baseline gap-2">
            <span className="truncate">{facts.branch}</span>
            <span className="truncate text-faint">{facts.worktree ?? 'main'}</span>
          </span>
        )}
        {facts.engine !== null && <span className="text-faint">Engine {facts.engine}</span>}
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
          <thead className="text-left text-[11px] text-faint">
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
    if (readSummary === undefined && readDetail === undefined && sessionId !== null) return <api.Wait text="Reading the context…" />;
    if (summary === null && detail === null) return null;
    const percent = detail !== null ? (detail.totalTokens / detail.rawMaxTokens) * 100 : (summary?.percent ?? 0);
    const free = detail?.categories.find((category) => category.kind === 'free')?.tokens ?? (summary === null || summary.length === null ? null : Math.max(summary.window - summary.length, 0));
    const buffer = detail?.categories.find((category) => category.kind === 'buffer')?.tokens ?? null;
    const breakdown = detail === null ? [] : [...detail.categories.filter((category) => category.kind === 'used'), ...detail.categories.filter((category) => category.kind === 'deferred')];
    return (
      <div className="flex flex-col gap-3 text-[12.5px]">
        <div className="flex flex-col gap-1.5">
          <Bar percent={percent} />
          <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            {free !== null && <span>{`${tokens(free)} free`}</span>}
            {summary?.usable != null && <span className="text-muted">{`${summary.usable.toFixed(1)}% of usable`}</span>}
            {buffer !== null && <span className="text-muted">{`${tokens(buffer)} compact buffer`}</span>}
          </div>
        </div>
        <api.AutoCompact sessionId={sessionId} look="row" />
        {readDetail === undefined ? (
          <api.Wait text="Reading the context breakdown…" />
        ) : detail === null ? (
          <p className="text-faint">Shows when the Session runs here</p>
        ) : (
          <>
            <table className="w-full">
              <thead className="text-left text-[11px] text-faint">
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
            <List id="memory-files" title="Memory files" rows={detail.memoryFiles.map((file) => ({ key: file.path, name: file.path.split('\\').at(-1) ?? file.path, tokens: file.tokens }))} onRow={(file, event) => api.openPathMenu(file, { sessionId, at: { x: event.clientX, y: event.clientY } })} />
            <List id="skills" title="Skills" rows={detail.skills.map((skill) => ({ key: skill.name, name: skill.name, tokens: skill.tokens }))} />
            <List id="agents" title="Agents" rows={detail.agents.map((agent) => ({ key: agent.name, name: agent.name, tokens: agent.tokens }))} />
          </>
        )}
      </div>
    );
  }

  function ContextHeader({ sessionId }: ModuleProps) {
    const summary = api.useData('context', sessionId) ?? null;
    return summary === null || summary.length === null ? null : <span className="text-muted">{`${tokens(summary.length)} / ${tokens(summary.window)}`}</span>;
  }

  const dots: Record<string, string> = { connected: 'var(--green)', pending: 'var(--faint)', failed: 'var(--red)', 'needs-auth': 'var(--acc)', disabled: 'transparent' };

  function McpServers({ sessionId }: ModuleProps) {
    const servers = api.useData('mcp', sessionId);
    const [menu, setMenu] = useState<{ name: string; left: number; top: number } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
    const menuBox = useRef<HTMLDivElement>(null);
    api.usePopup(menu === null ? null : () => setMenu(null), () => [menuBox.current?.parentElement]);
    if (sessionId === null) return noSession;
    if (servers === undefined) return <api.Wait text="Reading the MCP servers…" />;
    if (servers === null) return <p className="text-[12.5px] text-faint">Shows when the Session runs here</p>;
    if (servers.length === 0) return null;
    const pick = (run: () => void): void => {
      setMenu(null);
      run();
    };
    const work = (name: string, call: Promise<unknown>): void => {
      setWorking((set) => new Set([...set, name]));
      void call
        .catch((failure: unknown) => setError(`${name}: ${failure instanceof Error ? failure.message : String(failure)}`))
        .finally(() => setWorking((set) => new Set([...set].filter((item) => item !== name))));
    };
    return (
      <div className="flex flex-col gap-2 text-[12.5px]">
        <div className="flex flex-wrap gap-1.5">
          {servers.map((server) => (
            <span key={server.name} className="relative">
              <button type="button" data-status={server.status} onClick={(event) => {
                  const at = event.currentTarget.getBoundingClientRect();
                  const zoom = (event.currentTarget.currentCSSZoom ?? 1) / (document.documentElement.currentCSSZoom ?? 1);
                  setMenu(menu?.name === server.name ? null : { name: server.name, left: at.left / zoom, top: at.bottom / zoom });
                }} aria-busy={working.has(server.name) || undefined} className="chip flex items-center gap-1.5">
                {working.has(server.name) ? <api.Spinner className="size-2" /> : <span className="inline-block size-2 rounded-full border border-faint" style={{ background: dots[server.status] }} />}
                <span>{server.name}</span>
                <span className="text-faint">{server.tools}</span>
              </button>
              {menu?.name === server.name && (
                <div ref={menuBox} role="menu" aria-label={`${server.name} menu`} style={{ left: menu.left, top: menu.top }} className="fixed z-50 flex min-w-[140px] flex-col rounded-[3px] border border-line2 bg-raised py-1">
                  <button type="button" role="menuitem" className="px-3 py-1 text-left hover:bg-tint" onClick={() => pick(() => work(server.name, api.call('reconnect', { sessionId, name: server.name })))}>
                    Reconnect
                  </button>
                  <button type="button" role="menuitem" className="px-3 py-1 text-left hover:bg-tint" onClick={() => pick(() => work(server.name, api.call('toggle', { sessionId, name: server.name, enabled: server.status === 'disabled' })))}>
                    {server.status === 'disabled' ? 'Turn on' : 'Turn off'}
                  </button>
                  {server.status === 'needs-auth' && (
                    <button type="button" role="menuitem" className="px-3 py-1 text-left hover:bg-tint" onClick={() => pick(() => api.runDialog('mcp-login', { sessionId, server: server.name }))}>
                      Sign in
                    </button>
                  )}
                  {server.status === 'failed' && (
                    <button type="button" role="menuitem" className="px-3 py-1 text-left hover:bg-tint" onClick={() => pick(() => setError(server.error ?? 'No error text.'))}>
                      Show error
                    </button>
                  )}
                </div>
              )}
            </span>
          ))}
        </div>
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
    if (text === null) return <api.Wait text="Reading the output…" />;
    return <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-[11.5px] text-muted">{text}</pre>;
  }

  function Tasks({ sessionId }: ModuleProps) {
    const tasks = api.useData('tasks', sessionId);
    const [open, setOpen] = useState<string | null>(null);
    const [finished, setFinished] = useState(false);
    if (sessionId === null) return noSession;
    if (tasks === undefined) return <api.Wait text="Reading the background tasks…" />;
    if (tasks === null) return <p className="text-[12.5px] text-faint">Shows when the Session runs here</p>;
    if (tasks.running.length === 0 && tasks.finished.length === 0) return null;
    const toggle = (id: string): void => setOpen(open === id ? null : id);
    return (
      <div className="flex flex-col gap-1 text-[12.5px]">
        <ul className="flex flex-col gap-1">
          {tasks.running.map((task) => (
            <li key={task.id} className="flex flex-col gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span data-testid="live-dot" className="inline-block size-2 shrink-0 rounded-full" style={{ background: 'var(--green)' }} />
                <button type="button" aria-label={task.name} onClick={() => toggle(task.id)} className="min-w-0 flex-1 truncate text-left hover:text-text">
                  {task.name}
                </button>
                <span className="text-faint">{runTime(Date.now() - task.startedAt)}</span>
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
                  </div>
                ))}
            </li>
          ))}
        </ul>
        {tasks.finished.length > 0 && !finished && (
          <button type="button" onClick={() => setFinished(true)} className="self-start text-muted hover:text-text">
            {tasks.finished.length} finished
          </button>
        )}
        {finished && (
          <div className="flex flex-col gap-1">
            {tasks.finished.map((task) => (
              <div key={task.id} className="flex flex-col gap-0.5">
                <div className="flex min-w-0 items-baseline gap-2">
                  <button type="button" aria-label={task.name} onClick={() => toggle(task.id)} className={`min-w-0 flex-1 truncate text-left hover:text-text ${task.status === 'completed' ? '' : 'text-faint'}`}>
                    {task.name}
                  </button>
                  {task.durationMs !== null && <span className="text-faint">{runTime(task.durationMs)}</span>}
                </div>
                <span className="truncate pl-2 text-faint">{task.summary}</span>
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
    if (read === undefined && sessionId !== null) return <api.Wait text="Reading the outputs…" />;
    if (files.length === 0) return null;
    const shown = all ? files : files.slice(0, shownRows);
    return (
      <div className="flex flex-col gap-1 text-[12.5px]">
        <ul className="flex flex-col gap-1">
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
                className="truncate text-left hover:text-text"
              >
                {file.name}
              </button>
              <span className="min-w-0 flex-1 truncate text-faint">{file.folder}</span>
              {!file.exists && <span className="chip">deleted</span>}
              {file.exists && showsInExplorer(file.path) && (
                <span className="chip" title="A program does not start from this list.">
                  shows in Explorer
                </span>
              )}
            </li>
          ))}
        </ul>
        {!all && files.length > shownRows && (
          <button type="button" onClick={() => setAll(true)} className="self-start text-muted hover:text-text">
            {files.length - shownRows} more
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
