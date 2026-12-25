import { useMemo, useRef, useState, type ReactNode } from 'react';
import { defineUi, okAnswers, type ModuleProps, type PageProps } from '@harness/extension-api';
import { FlowView } from './flow.tsx';
import { joinBlips, joinSessions } from './join.ts';
import { AgentList } from './list.tsx';
import { RadarView } from './radar.tsx';
import { PageState, shared, type FlowSession } from './shared.ts';

const views = [
  { value: 'flow', label: 'Flow' },
  { value: 'radar', label: 'Radar' },
] as const;

const scopes = [
  { value: 'session', label: 'This Session' },
  { value: 'all', label: 'All live' },
] as const;

const noDevices: ReadonlyMap<string, string> = new Map();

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

  function Flow({ bar, onRadar }: { bar: HTMLElement | null; onRadar(): void }) {
    const phone = api.usePhone();
    const { joined, answers } = useFlow();
    return (
      <>
        <api.DeviceLines answers={answers} missing="Sessions" className={phone ? 'px-3 py-1' : ''} />
        {joined === undefined ? (
          <api.Wait text="Reading the live Sessions…" className={phone ? 'px-3 py-2' : ''} />
        ) : phone ? (
          <AgentList api={api} sessions={joined.rows} devices={joined.devices} onRadar={onRadar} />
        ) : (
          <FlowView api={api} sessions={joined.rows} devices={joined.devices} bar={bar} onRadar={onRadar} />
        )}
      </>
    );
  }

  function Radar({ lines = false }: { lines?: boolean }) {
    const phone = api.usePhone();
    const { joined, answers } = useRadar();
    return (
      <>
        {lines && <api.DeviceLines answers={answers} missing="Sessions" className={phone ? 'px-3 py-1' : ''} />}
        {joined === undefined ? <api.Wait text="Reading the Session states…" className={phone ? 'px-3 py-2' : ''} /> : <RadarView api={api} blips={joined.rows} devices={joined.devices} />}
      </>
    );
  }

  const RadarPart = () => <Radar />;

  function Refused() {
    const { joined } = useFlow();
    const refused = joined?.rows.flatMap((session) => (session.refused === undefined ? [] : [{ ...session.refused, sessionId: session.sessionId, name: session.name, device: joined.devices.get(session.sessionId) ?? null }])) ?? [];
    if (refused.length === 0) return null;
    return (
      <div role="status" data-testid="refused-agents" className="agent-refused">
        <span className="flex min-w-0 flex-[1_1_240px] flex-col">
          {refused.map((item) => (
            <span key={item.sessionId}>
              {item.device !== null && <api.DeviceIcon device={item.device} className="mr-1.5 align-[-1px]" />}
              <span className="text-text">{item.name}</span>
              {` · ${item.calls === 1 ? '1 subagent' : `${item.calls} subagents`} did not start: ${item.limit === null ? 'the Session was at its limit.' : `a Session runs at most ${item.limit} at once.`}`}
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
    const phone = api.usePhone();
    const [bar, setBar] = useState<HTMLElement | null>(null);
    const view = PageState.safeParse(state ?? {}).data?.view ?? 'flow';
    const show = (next: 'flow' | 'radar'): void => setState({ view: next });
    return (
      <div className="page-frame">
        {phone ? (
          <>
            <api.PhoneTitle title="Agents" />
            <div role="group" aria-label="View" className="page-tools">
              {views.map((item) => (
                <button key={item.value} type="button" aria-pressed={view === item.value} onClick={() => show(item.value)} className="chip">
                  {item.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <header className="page-head">
            <h1 className="text-xl">Agents</h1>
            <api.Segments label="View" value={view} options={views} onChange={show} />
            <span ref={setBar} className="ml-auto flex" />
          </header>
        )}
        <Refused />
        {view === 'flow' ? <Flow bar={bar} onRadar={() => show('radar')} /> : <Radar lines />}
      </div>
    );
  }

  function Framed({ tools, children }: { tools: ReactNode; children: ReactNode }) {
    return (
      <div className="flow-tools flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex flex-none items-center gap-2">{tools}</div>
        {children}
      </div>
    );
  }

  function Scope({ all }: { all: boolean }) {
    const pc = api.useThisPc();
    const phone = api.usePhone();
    const value = all ? 'all' : 'session';
    const show = (next: 'all' | 'session'): void => api.setSetting('flowPart', next);
    const options = scopes.map((item) => (item.value === 'session' || pc === 'this PC' ? { ...item, title: undefined } : { ...item, label: `${item.label} on ${pc}`, title: 'The Agents page shows the live Sessions of all PCs' }));
    if (!phone) return <api.Segments label="Show" value={value} options={options} onChange={show} />;
    return (
      <div role="group" aria-label="Show" className="flex flex-wrap gap-1">
        {options.map((item) => (
          <button key={item.value} type="button" title={item.title} aria-pressed={item.value === value} onClick={() => show(item.value)} className={`chip h-7 px-2 text-sm whitespace-nowrap ${item.value === value ? 'text-text' : 'text-faint'}`}>
            {item.label}
          </button>
        ))}
      </div>
    );
  }

  function PartFlow({ sessions, devices, tools }: { sessions: readonly FlowSession[]; devices: ReadonlyMap<string, string>; tools: ReactNode }) {
    if (!api.usePhone()) return <FlowView api={api} sessions={sessions} devices={devices} list tools={tools} />;
    return <Framed tools={tools}>{sessions.length === 0 ? <p data-none>none live</p> : <AgentList api={api} sessions={sessions} devices={devices} />}</Framed>;
  }

  function SessionFlow({ sessionId, tools }: { sessionId: string; tools: ReactNode }) {
    const session = api.useData('session', sessionId);
    if (session === undefined) return <Framed tools={tools}><api.Wait text="Reading the Session…" /></Framed>;
    if (session === null) return <Framed tools={tools}><p data-none>none yet</p></Framed>;
    return <PartFlow sessions={[session]} devices={noDevices} tools={tools} />;
  }

  function AllFlow({ sessionId, tools }: { sessionId: string | null; tools: ReactNode }) {
    const { joined } = useFlow();
    const phone = api.usePhone();
    const filledIn = useRef<string | null | undefined>(undefined);
    if (joined === undefined) return <Framed tools={tools}><api.Wait text="Reading the live Sessions…" /></Framed>;
    if (joined.rows.length > 0) filledIn.current = sessionId;
    else if (!phone && filledIn.current === sessionId) return <Framed tools={tools}><p className="text-muted">No Session is live now.</p></Framed>;
    return <PartFlow sessions={joined.rows} devices={joined.devices} tools={tools} />;
  }

  function FlowPart({ sessionId }: ModuleProps) {
    const all = api.useSetting('flowPart') !== 'session';
    const tools = <Scope all={all} />;
    if (all) return <AllFlow sessionId={sessionId} tools={tools} />;
    if (sessionId === null) return <Framed tools={tools}><p data-none>no Session</p></Framed>;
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
