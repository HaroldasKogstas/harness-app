import { defineServer, idleAgentSearch, type AgentSearchRun } from '@harness/extension-api';
import { Choices, shared } from './shared.ts';

const page = 'search.main';

export default defineServer(shared, (api) => {
  const { search, pageStates, agentSearch } = api.core;
  let changes = 0;
  let agent: AgentSearchRun = idleAgentSearch;
  let cancel: (() => void) | null = null;
  let round = 0;
  const setAgent = (next: AgentSearchRun): void => {
    agent = next;
    api.changed('agent');
  };
  search.subscribe(() => api.changed('progress'));
  search.onChange(() => {
    changes++;
    api.changed('changes');
  });
  return {
    data: {
      progress: () => search.progress(),
      changes: () => changes,
      agent: () => agent,
      last: async () => {
        const parsed = Choices.safeParse(await pageStates.get(page));
        return parsed.success ? parsed.data : null;
      },
    },
    actions: {
      list: (request) => search.list(request),
      device: async ({ device, request }) => (await search.device?.(device, request)) ?? { state: 'off' as const },
      remember: async (choices) => {
        await pageStates.set(page, choices);
        api.changed('last');
        return {};
      },
      agentFind: ({ prompt }) => {
        cancel?.();
        const mine = ++round;
        setAgent({ state: 'running', prompt, queries: [], results: [], error: null, startedAt: Date.now() });
        const job = agentSearch.find({ prompt }, (query) => {
          if (mine === round) setAgent({ ...agent, queries: [...agent.queries, query] });
        });
        cancel = job.cancel;
        void job.done.then((answer) => {
          if (mine !== round || agent.state !== 'running') return;
          cancel = null;
          setAgent('results' in answer ? { ...agent, state: 'done', results: answer.results } : { ...agent, state: 'failed', error: answer.error });
        });
        return {};
      },
      agentStop: () => {
        if (agent.state !== 'running') return {};
        cancel?.();
        cancel = null;
        setAgent({ ...agent, state: 'stopped' });
        return {};
      },
    },
  };
});
