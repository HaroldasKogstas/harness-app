import type { TurnAgent, TurnAgentState } from '@harness/protocol/chat';
import { formatDuration, formatTokens, modelName } from './format.ts';

const dash = '—';

const states: Record<TurnAgentState, { text: string; className: string }> = {
  done: { text: 'done', className: 'text-faint' },
  failed: { text: 'failed', className: 'text-red' },
  stopped: { text: 'stopped', className: 'text-faint' },
  running: { text: 'working', className: 'text-acc2' },
};

function msOf(agent: TurnAgent, now: number): number | null {
  if (agent.state !== 'running' || agent.started === null || now === 0) return agent.ms;
  return Math.max(agent.ms ?? 0, now - Date.parse(agent.started));
}

export function TurnAgents({ agents, now }: { agents: readonly TurnAgent[]; now: number }) {
  return (
    <div data-testid="turn-agents" className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto] gap-x-4 gap-y-1 border-t border-line px-3.5 py-2 font-mono text-[11px] text-faint">
      {['Subagent', 'Model', 'Time', 'Tokens', 'Tool calls', 'State'].map((head, index) => (
        <span key={head} className={`text-[10px] tracking-wide uppercase ${index > 1 ? 'text-right' : ''}`}>
          {head}
        </span>
      ))}
      {agents.map((agent) => {
        const ms = msOf(agent, now);
        const state = states[agent.state];
        return (
          <div key={agent.id} data-testid="turn-agent" className="contents">
            <span className="min-w-0 truncate" title={agent.type === null ? agent.name : `${agent.name} · ${agent.type}`}>
              <span className="text-muted">{agent.name}</span>
              {agent.type !== null && <span> · {agent.type}</span>}
            </span>
            <span title={agent.model ?? undefined}>{agent.model === null ? dash : modelName(agent.model)}</span>
            <span className="text-right">{ms === null ? dash : formatDuration(ms)}</span>
            <span className="text-right" title={agent.context === null ? undefined : `Context at the end: ${formatTokens(agent.context)} tokens`}>
              {agent.tokens === null ? dash : formatTokens(agent.tokens)}
            </span>
            <span className="text-right">{agent.uses === null ? dash : agent.uses}</span>
            <span className={`text-right ${state.className}`}>{state.text}</span>
          </div>
        );
      })}
    </div>
  );
}
