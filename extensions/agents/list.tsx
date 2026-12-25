import type { UiApi } from '@harness/extension-api';
import { AgentDot, Doing, Kind, NoFlow, Strip, StripKey, countsOf, doingOf, openFrom, useNow } from './flow.tsx';
import { treeOf, type Node } from './layout.ts';
import type { FlowSession, shared } from './shared.ts';

type Api = UiApi<typeof shared>;

function AgentItem({ api, node, sessionId, device, now }: { api: Api; node: Node; sessionId: string; device: string | null; now: number }) {
  const { agent } = node;
  const sub = agent.parent !== null;
  const rests = agent.state !== 'running' && agent.state !== 'needs-you';
  return (
    <li className="tree-item">
      <button type="button" data-testid="agent-row" data-state={agent.state} className="agent-row" onClick={(event) => openFrom(api, sessionId, event, device)}>
        <span className="agent-name">
          <AgentDot api={api} agent={agent} />
          {device !== null && !sub && <api.DeviceIcon device={device} />}
          {!sub && <api.StartedMark sessionId={sessionId} device={device} />}
          <span className="line-clamp-2 min-w-0 flex-1">{agent.name}</span>
          {rests && <span className="flex-none text-sm text-faint">{doingOf(agent)}</span>}
        </span>
        {!rests && (
          <span className="agent-line">
            <Doing agent={agent} now={now} />
          </span>
        )}
        <span className="agent-line text-faint tabular-nums">
          <Kind agent={agent} />
          <span className="ml-auto flex-none pl-1.5">{countsOf(agent)}</span>
        </span>
      </button>
      {node.children.length > 0 && (
        <ul className="tree-children">
          {node.children.map((child) => (
            <AgentItem key={child.agent.id} api={api} node={child} sessionId={sessionId} device={device} now={now} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function AgentList({ api, sessions, devices, onRadar }: { api: Api; sessions: readonly FlowSession[]; devices: ReadonlyMap<string, string>; onRadar?: () => void }) {
  const now = useNow(1000);
  const shown = sessions.filter((session) => session.agents.length > 0);
  if (shown.length === 0) return <NoFlow onRadar={onRadar} className="px-3 py-2" />;
  return (
    <div className="page-list" data-testid="agents-list">
      {shown.map((session) => (
        <section key={session.sessionId} aria-label={session.name} className="tree-family">
          <ul>
            <AgentItem api={api} node={treeOf(session)} sessionId={session.sessionId} device={devices.get(session.sessionId) ?? null} now={now} />
          </ul>
          <div className="px-3 pt-1 pb-2">
            <Strip session={session} now={now} />
          </div>
        </section>
      ))}
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 pt-3 text-sm text-faint">
        <span className="basis-full">Tool calls of the last 10 minutes</span>
        <StripKey />
      </div>
    </div>
  );
}
