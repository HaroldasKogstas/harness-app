import { useMemo, type ReactNode } from 'react';
import { defineUi, okAnswers, type ModuleProps, type PageProps } from '@harness/extension-api';
import { FlowView } from './flow.tsx';
import { joinBlips, joinSessions } from './join.ts';
import { RadarView } from './radar.tsx';
import { PageState, shared } from './shared.ts';

const views = [
  { id: 'flow', title: 'Flow' },
  { id: 'radar', title: 'Radar' },
] as const;

const scopes = [
  { id: 'session', title: 'This Session' },
  { id: 'all', title: 'All live' },
] as const;

export default defineUi(shared, (api) => {
  function useFlow() {
    const own = api.useData('flow');
    const answers = api.usePeerData('flow', api.usePeerDevices());
    const joined = useMemo(() => (own === undefined ? undefined : joinSessions(own.sessions, okAnswers(answers).map(({ device, value }) => ({ device, rows: value.sessions })))), [own, answers]);
    const asking = joined === undefined || (joined.rows.length === 0 && answers.some((answer) => answer.state === 'asking'));
    return { joined: asking ? undefined : joined, answers };
  }

  function useRadar() {
    const own = api.useData('radar');
    const answers = api.usePeerData('radar', api.usePeerDevices());
    const joined = useMemo(() => (own === undefined ? undefined : joinBlips(own.blips, okAnswers(answers).map(({ device, value }) => ({ device, rows: value.blips })))), [own, answers]);
    return { joined, answers };
  }

  function Flow() {
    const { joined, answers } = useFlow();
    return (
      <>
        <api.DeviceLines answers={answers} missing="Sessions" />
        {joined === undefined ? <api.Wait text="Reading the live Sessions…" /> : <FlowView api={api} sessions={joined.rows} devices={joined.devices} />}
      </>
    );
  }

  function Radar({ lines = false }: { lines?: boolean }) {
    const { joined, answers } = useRadar();
    return (
      <>
        {lines && <api.DeviceLines answers={answers} missing="Sessions" />}
        {joined === undefined ? <api.Wait text="Reading the Session states…" /> : <RadarView api={api} blips={joined.rows} devices={joined.devices} />}
      </>
    );
  }

  const RadarPart = () => <Radar />;

  function Refused() {
    const { joined } = useFlow();
    const refused = joined?.rows.flatMap((session) => (session.refused === undefined ? [] : [{ ...session.refused, sessionId: session.sessionId, name: session.name, device: joined.devices.get(session.sessionId) ?? null }])) ?? [];
    if (refused.length === 0) return null;
    return (
      <div role="status" data-testid="refused-agents" className="flex flex-none items-center gap-3 rounded-[3px] border border-acc bg-tint px-4 py-2 text-acc2">
        <span className="flex min-w-0 flex-1 flex-col">
          {refused.map((item) => (
            <span key={item.sessionId}>
              {item.device !== null && <api.DeviceIcon device={item.device} className="mr-1.5 align-[-1px]" />}
              <span className="text-text">{item.name}</span>
              {` · ${item.calls === 1 ? '1 Agent call' : `${item.calls} Agent calls`} did not start: ${item.limit === null ? 'the Engine was at its subagent limit.' : `the Engine runs at most ${item.limit} subagents at once.`}`}
            </span>
          ))}
        </span>
        {refused.some((item) => item.device === null) && (
          <button type="button" onClick={() => api.openSettings('subagents')} className="btn btn-secondary h-7">
            Change the limit
          </button>
        )}
      </div>
    );
  }

  function AgentsPage({ state, setState }: PageProps) {
    const view = PageState.safeParse(state ?? {}).data?.view ?? 'flow';
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl">Agents</h1>
          <div role="group" aria-label="View" className="flex gap-1.5">
            {views.map((item) => (
              <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => setState({ view: item.id })} className={`chip ${view === item.id ? 'text-text' : 'text-faint'}`}>
                {item.title}
              </button>
            ))}
          </div>
        </div>
        <Refused />
        {view === 'flow' ? <Flow /> : <Radar lines />}
      </div>
    );
  }

  function Framed({ tools, children }: { tools: ReactNode; children: ReactNode }) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex flex-none items-center gap-2">{tools}</div>
        {children}
      </div>
    );
  }

  function Scope({ all }: { all: boolean }) {
    return (
      <div role="group" aria-label="Show" className="flex flex-wrap gap-1">
        {scopes.map((item) => {
          const on = (item.id === 'all') === all;
          return (
            <button key={item.id} type="button" aria-pressed={on} onClick={() => api.setSetting('flowPart', item.id === 'all' ? 'all' : 'session')} className={`chip h-7 px-2 text-[11.5px] whitespace-nowrap ${on ? 'text-text' : 'text-faint'}`}>
              {item.title}
            </button>
          );
        })}
      </div>
    );
  }

  function SessionFlow({ sessionId, tools }: { sessionId: string; tools: ReactNode }) {
    const session = api.useData('session', sessionId);
    if (session === undefined) return <Framed tools={tools}><api.Wait text="Reading the Session…" /></Framed>;
    if (session === null) return <Framed tools={tools}><p className="text-[12.5px] text-faint">Nothing yet</p></Framed>;
    return <FlowView api={api} sessions={[session]} list tools={tools} />;
  }

  function AllFlow({ tools }: { tools: ReactNode }) {
    const { joined } = useFlow();
    if (joined === undefined) return <Framed tools={tools}><api.Wait text="Reading the live Sessions…" /></Framed>;
    return <FlowView api={api} sessions={joined.rows} devices={joined.devices} list tools={tools} />;
  }

  function FlowPart({ sessionId }: ModuleProps) {
    const all = api.useSetting('flowPart') !== 'session';
    const tools = <Scope all={all} />;
    if (all) return <AllFlow tools={tools} />;
    if (sessionId === null) return <Framed tools={tools}><p className="text-[12.5px] text-faint">No Session is open</p></Framed>;
    return <SessionFlow key={sessionId} sessionId={sessionId} tools={tools} />;
  }

  return {
    railParts: [
      { id: 'flow', title: 'Flow', component: FlowPart, height: { min: 200, max: 1600, initial: 440 } },
      { id: 'radar', title: 'Radar', component: RadarPart, height: { min: 200, max: 1200, initial: 360 } },
    ],
    pages: [{ id: 'main', title: 'Agents', component: AgentsPage, button: {}, label: (state) => (PageState.safeParse(state ?? {}).data?.view === 'radar' ? 'Radar' : 'Flow') }],
  };
});
