import { useContext } from 'react';
import type { TurnAgent, TurnAgentState } from '@harness/protocol/chat';
import { usePhone } from '../compact/mode.ts';
import { ChatContext } from './context.ts';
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
  const { sessionId, openSession } = useContext(ChatContext);
  const phone = usePhone();
  return (
    <div data-testid="turn-agents" className="turn-agent-list border-t border-line px-3.5 py-2 font-mono text-xs text-faint">
      <div className="turn-agent-heads">
        {['Subagent', 'Model', 'Time', 'Tokens', 'Tool calls', 'State'].map((head, index) => (
          <span key={head} className={`text-2xs tracking-wide uppercase ${index > 1 ? 'text-right' : ''}`}>
            {head}
          </span>
        ))}
      </div>
      {agents.map((agent) => {
        const ms = msOf(agent, now);
        const state = states[agent.state];
        const Row = phone && sessionId !== undefined ? 'button' : 'div';
        return (
          <Row key={agent.id} data-testid="turn-agent" {...(Row === 'button' ? { type: 'button' as const, onClick: () => openSession(sessionId ?? '', { at: { kind: 'tool', toolUseId: agent.id } }) } : {})} className="turn-agent-row text-left">
            <span className="min-w-0 truncate" title={agent.type === null ? agent.name : `${agent.name} · ${agent.type}`}>
              <span className="text-muted">{agent.name}</span>
              {agent.type !== null && <span> · {agent.type}</span>}
            </span>
            <span className="turn-agent-facts">
              <span data-none={agent.model === null || undefined} title={agent.model ?? undefined}>
                {agent.model === null ? dash : modelName(agent.model)}
              </span>
              <span data-none={ms === null || undefined} className="text-right">
                {ms === null ? dash : formatDuration(ms)}
              </span>
              <span data-none={agent.tokens === null || undefined} className="text-right" title={agent.context === null ? undefined : `Context at the end: ${formatTokens(agent.context)} tokens`}>
                {agent.tokens === null ? dash : formatTokens(agent.tokens)}
                <span className="turn-agent-unit"> tokens</span>
              </span>
              <span data-none={agent.uses === null || undefined} className="text-right">
                {agent.uses === null ? dash : agent.uses}
                <span className="turn-agent-unit">{agent.uses === 1 ? ' call' : ' calls'}</span>
              </span>
            </span>
            <span className={`text-right ${state.className}`}>{state.text}</span>
          </Row>
        );
      })}
    </div>
  );
}
