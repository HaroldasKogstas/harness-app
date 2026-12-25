import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { z } from 'zod';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { agentAnswer, agentNotice, agentReplyLimit, modeClass, senderName, sessionIdOf } from '@harness/protocol/agent-message';
import { agentsWindow, type PeerSession } from '@harness/protocol/devices';
import { homeOf, seenFrom, type Networks } from '@harness/protocol/network-paths';
import { folderKey, projectsOf } from '@harness/protocol/project-join';
import { showsRunning, type ListedSession, type SessionState } from '@harness/protocol/sessions';
import { bars, barText, gateText, promptGate, sentence, TurnFact, type AgentAnswer, type AgentDesk, type Caller, type SwitchInput } from './agent-desk.ts';
import { AwayFact, awayTimes, pause } from './admin-away.ts';
import type { AwayRun } from './admin-tools.ts';
import { startedText, type FindInput, type NewSessionInput, type Started } from './agent-tools.ts';
import type { Channel, Channels } from './devices/channel.ts';

export const callMs = 60_000;

const answerLimit = 1_500_000;

const reasonLimit = 500;

export const waitTimes = { grace: 60_000, doubt: 30_000, off: 120_000, again: 60_000, busy: 300_000, refused: 5_000, soon: 5_000, started: 5_000 };

export const reachTickMs = 3_000;

const shownProjects = 15;

const shownWorking = 30;

const keptHits = 2_000;

export type PeerPc = { deviceId: string; name: string; version: string | null; online: boolean; agents: boolean | undefined; sessions: readonly PeerSession[]; states: Readonly<Record<string, SessionState>> };

export type OwnFacts = { name: string | null; mode: string; admin: boolean; fromTool: boolean; parent: string | null; project: ListedSession['project'] };

export type RemoteHit = { device: string; session: PeerSession; message: { role: 'user' | 'assistant'; time: string; text: string } | null };

export type ReachOptions = {
  db: DatabaseSync;
  desk: AgentDesk;
  own(): { deviceId: string; name: string; version: string | null };
  on(): boolean;
  peers(): PeerPc[];
  call(deviceId: string, tool: string, input: unknown, caller: Caller): Promise<AgentAnswer>;
  sessions(): readonly ListedSession[];
  states(): Readonly<Record<string, SessionState>>;
  factsOf(sessionId: string): OwnFacts;
  start(input: NewSessionInput, caller: string): Promise<Started | { refused: string }>;
  transcriptOf(folder: string, sessionId: string): string;
  folderOf(value: string): { folder: string } | { error: string };
  networks(): Networks;
  openTab(device: string, sessionId: string, near: string): void;
  tell(sessionId: string, text: string): 'sent' | 'later' | 'drop';
  now?(): number;
};

export type StartInput = NewSessionInput & { device?: string; notify?: boolean };

export type AgentReach = {
  devices(): string;
  find(input: FindInput & { device?: string }, caller: string): Promise<AgentAnswer>;
  read(input: { sessionId: string; messages?: number }, caller: string): Promise<AgentAnswer>;
  send(input: { sessionId: string; prompt: string; notify?: boolean }, caller: string): Promise<AgentAnswer>;
  start(input: StartInput, caller: string): Promise<AgentAnswer>;
  there(tool: 'keep_warm' | 'keep_going' | 'move_session' | 'budget', input: { sessionId: string } & Partial<SwitchInput> & { target?: string }, caller: string): Promise<AgentAnswer> | null;
  runAsAdmin(input: AwayRun, caller: string, signal?: AbortSignal): Promise<AgentAnswer | null>;
  deviceOf(sessionId: string): string | null;
  nameOf(value: string): string | null;
  hit(sessionId: string, uuid: string | undefined): RemoteHit | null;
  tick(): Promise<void>;
};

type Outcome = TurnFact | { off: string };

type Wait = { id: string; caller: string; target: string; device: string | null; name: string | null; prompt: string };

const ok = (text: string): AgentAnswer => ({ text, error: false });

function factFrom<T>(schema: z.ZodType<T>, text: string): T | undefined {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

const no = (text: string): AgentAnswer => ({ text, error: true });

export const reachOffText = 'The setting "Agents on this PC can use my other PCs" is off, so this Session reaches only the Sessions of this PC. The user turns it on in Settings > Devices.';

export function reachRefusal(pc: Pick<PeerPc, 'name' | 'online' | 'agents'>, on: boolean): string | null {
  if (!on) return reachOffText;
  if (!pc.online) return `${pc.name} is off, or it has no connection to this PC now.`;
  if (pc.agents === undefined) return `${pc.name} runs an older Harness. Update it there.`;
  return pc.agents ? null : `${pc.name} does not share Agents with this PC. The user turns on the switch "Agents" for this PC on ${pc.name}, in Settings > Devices.`;
}

const hitRow = /^ {2}(user|assistant) (\S+): (.*)$/;

const hitHead = /^(\d{4}-\d\d-\d\d \d\d:\d\d) {2}/;

export function hitsIn(text: string): Array<{ uuid: string; role: 'user' | 'assistant'; time: string; text: string }> {
  let time = '';
  return text.split('\n').flatMap((line) => {
    time = hitHead.exec(line)?.[1] ?? time;
    const [, role, uuid = '', said = ''] = hitRow.exec(line) ?? [];
    return role === 'user' || role === 'assistant' ? [{ uuid, role, time, text: said }] : [];
  });
}

const agentWords = (outcome: Outcome): outcome is TurnFact => !('off' in outcome) && (outcome.state === 'ended' || outcome.state === 'waits' || outcome.state === 'stopped');

export function answerText(fact: TurnFact, place: string, target: string): string {
  const said = fact.reply === null || fact.reply.trim() === '' ? null : fact.reply.trim();
  const cut = said !== null && said.length > agentReplyLimit;
  const reply = said === null ? null : `${said.slice(0, agentReplyLimit)}${cut ? `…\n\n(This reply is cut at ${agentReplyLimit} characters. read_session shows the rest.)` : ''}`;
  const parts = ((): Array<string | null> => {
    if (fact.state === 'ended') return [reply ?? 'The Session ended its Turn with no text.', fact.tasks ? '(Background tasks of the Session still run, so more can come. read_session shows it later.)' : null];
    if (fact.state === 'waits') return [`${sentence(`The Session waits for the user${fact.detail === null ? '' : `: ${fact.detail}`}`)} Only the user can answer it${place}. Tell the user. The Harness sends no second message for this Prompt: when the user answered, read_session shows the reply.`];
    return [`The Session stopped before it ended its Turn.${fact.detail === null ? '' : ` ${fact.detail}`}`, reply === null ? null : `Its last text:\n\n${reply}`];
  })();
  return [...parts.filter((part) => part !== null), `[Open the Session](harness://session/${target})`].join('\n\n');
}

export function noticeText(outcome: Outcome, name: string, callerMode: string): string {
  if ('off' in outcome) return `The answer cannot come now: ${sentence(outcome.off.replace(/\s+/g, ' ').trim().slice(0, reasonLimit))} The Session can still work there. The Harness sends no second message for this Prompt: use read_session later.`;
  const { state, detail, mode } = outcome;
  const bar = bars.find((item) => item === detail) ?? 'class';
  if (state === 'refused') return `The Prompt did not start, and it is out of the queue: ${barText(bar, name, mode, callerMode)}`;
  if (state === 'gone') return 'The Session is no longer there: the user deleted it.';
  if (state === 'lost') return 'The Session did not read the Prompt. The user took it out of the queue, he went back to a point before it, or Claude Code there takes no messages of other Sessions.';
  if (state === 'waits') return 'The Session waits for the user, and only the user can answer it. Tell the user. read_session shows what it waits for.';
  return state === 'ended' ? 'The Session ended its Turn. Read its reply with read_session.' : 'The Session stopped before it ended its Turn. read_session shows its last text.';
}

export function createAgentCalls(channels: Pick<Channels, 'open'>, limitMs = callMs): { call(deviceId: string, tool: string, input: unknown, caller: Caller): Promise<AgentAnswer>; close(): void } {
  const open = new Map<string, Channel>();
  let last = 0;
  const channelOf = (deviceId: string): Channel => {
    const known = open.get(deviceId) ?? channels.open(deviceId, agentsWindow, null);
    open.set(deviceId, known);
    return known;
  };
  return {
    call(deviceId, tool, input, caller) {
      const channel = channelOf(deviceId);
      const id = (last += 1);
      return new Promise((resolve) => {
        const end = (answer: AgentAnswer): void => {
          clearTimeout(timer);
          stopMessages();
          stopStates();
          resolve(answer);
        };
        const timer = setTimeout(() => end({ ...no('The other PC did not answer in time. It may still have done this, so look there before you try again.'), lost: true }), limitMs);
        const stopMessages = channel.subscribe((message: ServerMessage) => {
          if (message.type === 'agent-call-result' && message.id === id) end(typeof message.text === 'string' ? { text: message.text.slice(0, answerLimit), error: message.error !== false, ...(channel.state() === 'failed' ? { lost: true as const } : {}) } : no('The other PC gave an answer that this Harness does not understand.'));
          else if (message.type === 'remote-refused' && message.id === id) end(no(message.text));
        });
        const stopStates = channel.onState((state, error) => {
          if (state === 'failed') end({ ...no(error ?? 'The connection to the other PC failed.'), lost: true });
        });
        const message: ClientMessage = { type: 'agent-call', id, tool, input, caller: { sessionId: caller.sessionId, name: caller.name?.slice(0, 500) ?? null, device: caller.deviceName, mode: caller.mode, admin: caller.admin, fromTool: caller.fromTool } };
        channel.send(message);
      });
    },
    close() {
      for (const channel of open.values()) channel.release();
      open.clear();
    },
  };
}

export function createAgentReach(options: ReachOptions): AgentReach {
  const now = options.now ?? Date.now;
  const { db, desk } = options;
  const gate = promptGate(db, options.now);
  const insert = db.prepare('INSERT INTO agent_waits (id, session_id, target, device_id, name, prompt_id, since) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET since = excluded.since');
  const select = db.prepare('SELECT id, session_id, target, device_id, name, prompt_id FROM agent_waits ORDER BY since');
  const remove = db.prepare('DELETE FROM agent_waits WHERE id = ?');
  const doubts = new Map<string, { state: string; since: number }>();
  const asked = new Map<string, { state: string; at: number }>();
  const ready = new Map<string, Outcome>();
  const startedAt = new Map<string, number>();
  const remoteHits = new Map<string, { role: 'user' | 'assistant'; time: string; text: string }>();
  let ticking = false;

  const callerOf = (sessionId: string): Caller => {
    const own = options.own();
    const facts = options.factsOf(sessionId);
    return { sessionId, name: facts.name, device: own.deviceId, deviceName: own.name, mode: facts.mode, admin: facts.admin, fromTool: facts.fromTool };
  };

  const peerWith = (sessionId: string): PeerPc | undefined => options.peers().find((pc) => pc.sessions.some((session) => session.sessionId === sessionId));

  const placeOf = (sessionId: string): PeerPc | 'own' | null => (desk.knows(sessionId) ? 'own' : (peerWith(sessionId) ?? null));

  function pcNamed(value: string): PeerPc | 'own' | string {
    const wanted = value.trim().toLowerCase();
    const own = options.own();
    if (wanted === 'this' || wanted === 'this pc' || wanted === own.deviceId || wanted === own.name.toLowerCase()) return 'own';
    const pcs = options.peers();
    const [first, second] = pcs.filter((pc) => pc.deviceId === wanted || pc.name.toLowerCase() === wanted);
    if (first !== undefined && second === undefined) return first;
    return `${first === undefined ? 'No PC' : 'More than one PC'} of the user has the name ${value.trim()}. The PCs: ${[`${own.name} (this)`, ...pcs.map((pc) => (second === undefined ? pc.name : `${pc.name} (${pc.deviceId})`))].join(', ')}.`;
  }

  async function there(pc: PeerPc, tool: string, input: unknown, caller: Caller): Promise<AgentAnswer> {
    const refused = reachRefusal(pc, options.on());
    if (refused !== null) return no(refused);
    const answer = await options.call(pc.deviceId, tool, input, caller);
    return answer.error && !answer.text.includes(pc.name) ? { ...answer, text: `${pc.name}: ${answer.text}` } : answer;
  }

  function devices(): string {
    const own = options.own();
    const block = (head: string, sessions: ReadonlyArray<Pick<PeerSession, 'sessionId' | 'name' | 'lastActivity'> & { project: { path: string; name: string; repo?: string | undefined } | null }>, states: Readonly<Record<string, SessionState>>): string => {
      const projects = projectsOf(sessions).sort((a, b) => b.newest - a.newest).slice(0, shownProjects);
      const working = sessions.filter((session) => showsRunning(states[session.sessionId]));
      return [
        head,
        projects.length === 0 ? '  Projects: none' : `  Newest Projects:\n${projects.map((project) => `    ${project.name} (${project.path})`).join('\n')}`,
        working.length === 0 ? '  Sessions that work now: none' : `  Sessions that work now:\n${working.slice(0, shownWorking).map((session) => `    ${session.sessionId}  "${session.name ?? 'no name yet'}"  ${session.project?.name ?? '-'}`).join('\n')}`,
      ].join('\n');
    };
    const versionText = (version: string | null): string => (version === null ? '' : `, Harness ${version}`);
    const pcs = options.peers().map((pc) => {
      const refused = reachRefusal(pc, options.on());
      return block(`${pc.name}: ${pc.online ? 'online' : 'off'}${versionText(pc.version)}. ${refused === null ? 'Its Sessions can be reached.' : `Its Sessions cannot be reached: ${refused}`}`, pc.sessions, pc.online ? pc.states : {});
    });
    return [block(`${own.name}: this PC${versionText(own.version)}.`, options.sessions(), options.states()), ...pcs, ...(pcs.length === 0 ? ['The user paired no other PC with this one.'] : [])].join('\n\n');
  }

  async function find(input: FindInput & { device?: string }, callerId: string): Promise<AgentAnswer> {
    const { device, ...query } = input.sessionId === undefined ? input : { ...input, sessionId: sessionIdOf(input.sessionId) };
    const named = device === undefined || device.trim() === '' ? null : pcNamed(device);
    if (typeof named === 'string' && named !== 'own') return no(named);
    const inside = query.sessionId === undefined || query.sessionId === '' ? null : placeOf(query.sessionId);
    const place = named ?? inside;
    const pcs = place === 'own' ? [] : place === null ? options.peers() : [place];
    const own = place === null || place === 'own';
    if (pcs.length === 0) return ok(await desk.find(query));
    const caller = callerOf(callerId);
    const [here, ...others] = await Promise.all([own ? desk.find(query) : null, ...pcs.map(async (pc) => ({ pc, answer: await there(pc, 'find_sessions', query, caller) }))]);
    const failed = others.filter((other) => other.answer.error);
    const answers = others.filter((other) => !other.answer.error);
    for (const { answer } of answers) {
      for (const { uuid, ...message } of hitsIn(answer.text)) {
        remoteHits.delete(uuid);
        remoteHits.set(uuid, message);
      }
    }
    for (const uuid of [...remoteHits.keys()].slice(0, Math.max(0, remoteHits.size - keptHits))) remoteHits.delete(uuid);
    const missing = failed.length === 0 ? [] : [`Not every PC was searched. ${[...new Set(failed.map(({ answer }) => answer.text))].join(' ')}`];
    if (here === null && answers.length === 0) return no(missing.join('\n'));
    const parts = [...(here === null ? [] : [`On ${options.own().name} (this PC): ${here}`]), ...answers.map(({ pc, answer }) => `On ${pc.name}: ${answer.text}`)];
    return ok([...missing, parts.join('\n\n')].join('\n'));
  }

  async function read(given: { sessionId: string; messages?: number }, callerId: string): Promise<AgentAnswer> {
    const input = { ...given, sessionId: sessionIdOf(given.sessionId) };
    const place = placeOf(input.sessionId);
    if (place === 'own') return desk.read(input);
    return place === null ? no(unknownText(input.sessionId)) : there(place, 'read_session', input, callerOf(callerId));
  }

  const unknownText = (sessionId: string): string => `No Session on a PC of the user has the ID ${sessionId}. find_sessions and list_devices show the IDs.`;

  const watch = (caller: string, target: string, place: PeerPc | 'own', name: string | null, prompt: string): void =>
    void insert.run(randomUUID(), caller, target, place === 'own' ? null : place.deviceId, name, prompt, now());

  const backText = 'When its Turn ends, the Harness sends you its last reply by itself. Go on with other work, or end your Turn: do not wait or ask for it.';

  async function send(asked: { sessionId: string; prompt: string; notify?: boolean }, callerId: string): Promise<AgentAnswer> {
    const input = { ...asked, sessionId: sessionIdOf(asked.sessionId) };
    const facts = options.factsOf(callerId);
    if (facts.fromTool && facts.parent !== input.sessionId) return no(`The Prompt was not sent: the new_session tool started this Session, and such a Session sends Prompts only to the Session that started it${facts.parent === null ? '' : ` (${facts.parent})`}.`);
    const place = placeOf(input.sessionId);
    if (place === null) return no(unknownText(input.sessionId));
    const caller = callerOf(callerId);
    if (!gate(callerId)) return no(gateText);
    const given = { sessionId: input.sessionId, prompt: input.prompt, id: randomUUID(), answers: input.notify !== false };
    const answer = place === 'own' ? await desk.send(given, caller) : await there(place, 'send_prompt', given, caller);
    if (answer.error || !given.answers) return answer;
    watch(callerId, input.sessionId, place, place === 'own' ? null : (place.sessions.find((session) => session.sessionId === input.sessionId)?.name ?? null), given.id);
    return ok(`${answer.text}\n${backText}`);
  }

  async function runAsAdmin({ sessionId: named, ...input }: AwayRun, callerId: string, signal?: AbortSignal): Promise<AgentAnswer | null> {
    const sessionId = sessionIdOf(named);
    const place = placeOf(sessionId);
    if (place === 'own') return null;
    if (place === null) return no(unknownText(sessionId));
    const on = (): boolean => options.factsOf(callerId).admin;
    if (!on()) return no(`Admin mode is not on for this Session, so it runs no command on ${place.name}. Only the user can turn it on, with the shield button in the Prompt row.`);
    const id = randomUUID();
    const until = now() + input.seconds * 1000 + awayTimes.spare;
    const ask = (tool: string, more: object = {}): Promise<AgentAnswer> => there(place, tool, { id, ...more }, callerOf(callerId));
    const stop = (): void => void ask('admin_stop');
    const check = `The command can have an effect on ${place.name}: check it before you try again.`;
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const first = await ask('run_as_admin', { ...input, sessionId });
      if (first.error && first.lost !== true) return first;
      for (let answer = first; ; answer = await ask('admin_result')) {
        const fact = answer.error ? null : factFrom(AwayFact, answer.text);
        if (fact?.state === 'done') return { text: `${fact.text}\n\n(This command ran on ${place.name}.)`, error: fact.error };
        if (fact === undefined || fact?.state === 'unknown') return no(`${place.name} has no result of this command: it did not start, or the Harness there restarted. ${check}`);
        if (signal?.aborted === true || !on() || now() > until || (answer.error && answer.lost !== true)) {
          stop();
          return no(`The wait for ${place.name} ended${answer.error ? `: ${sentence(answer.text)}` : '.'} The Harness told it to stop the command. ${check}`);
        }
        if (fact === null) await pause(awayTimes.again);
      }
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  const homesOf = (folder: string): PeerPc[] => {
    const name = folder.trim().toLowerCase();
    return options.peers().filter((pc) => reachRefusal(pc, options.on()) === null && pc.sessions.some(({ project }) => project.gone !== true && (project.name.toLowerCase() === name || folderKey(project.path) === folderKey(folder.trim()))));
  };

  function folderOn(pc: PeerPc, callerId: string): string | null {
    const { project } = options.factsOf(callerId);
    if (project === null) return null;
    const projects = projectsOf(pc.sessions);
    return (projects.find((item) => project.repo !== undefined && item.repo === project.repo) ?? projects.find((item) => item.name.toLowerCase() === project.name.toLowerCase()))?.path ?? null;
  }

  function folderFor(folder: string, place: PeerPc | 'own'): string {
    const networks = options.networks();
    const home = homeOf(folder, networks);
    if (home.device === null && home.path === folder) return folder;
    return seenFrom(place === 'own' ? null : place.deviceId, home, networks) ?? folder;
  }

  async function start(input: StartInput, callerId: string): Promise<AgentAnswer> {
    const { device, notify, openTab, ...given } = input;
    const folder = given.folder?.trim() === '' ? undefined : given.folder?.trim();
    const named = device === undefined || device.trim() === '' ? null : pcNamed(device);
    if (typeof named === 'string' && named !== 'own') return no(named);
    const notes: string[] = [];
    let place: PeerPc | 'own' = named ?? 'own';
    const owner = named !== null || folder === undefined ? undefined : options.peers().find((pc) => pc.deviceId === homeOf(folder, options.networks()).device);
    if (owner !== undefined && folder !== undefined) {
      const same = `${folder} is the folder ${folderFor(folder, owner)} of ${owner.name}`;
      const refused = reachRefusal(owner, options.on());
      if (refused !== null) return no(`${same}, so the Session starts there. ${refused} With device "this", it starts on ${options.own().name}.`);
      place = owner;
      notes.push(`${same}, so the Session started there.`);
    } else if (named === null && folder !== undefined && 'error' in options.folderOf(folder)) {
      const [only, more] = homesOf(folder);
      if (only !== undefined && more === undefined) {
        place = only;
        notes.push(`${options.own().name} does not know the Project ${folder}, so the Session started on ${only.name}.`);
      }
    }
    if (place === 'own') {
      const started = await options.start({ ...given, ...(folder === undefined ? {} : { folder: folderFor(folder, place) }), ...(openTab === undefined ? {} : { openTab }) }, callerId);
      if ('refused' in started) return no(started.refused);
      if (notify === true) watch(callerId, started.sessionId, 'own', started.name, '');
      return ok([startedText(started, options.transcriptOf(started.folder, started.sessionId)), ...(notify === true ? [backText] : [])].join('\n'));
    }
    const home = folder === undefined ? folderOn(place, callerId) : folderFor(folder, place);
    if (home === null) return no(`Give folder: a Project of ${place.name}, by its name or its path. This Session has no Project that ${place.name} also has. list_devices shows its Projects.`);
    const answer = await there(place, 'new_session', { ...given, folder: home }, callerOf(callerId));
    const sessionId = [...answer.text.matchAll(/^Link: harness:\/\/session\/([A-Za-z0-9_-]{1,100})$/gm)].at(-1)?.[1];
    if (answer.error || sessionId === undefined) return answer;
    if (openTab !== false) options.openTab(place.deviceId, sessionId, callerId);
    if (notify === true) watch(callerId, sessionId, place, given.name ?? null, '');
    return ok([...notes, answer.text, ...(notify === true ? [backText] : [])].join('\n'));
  }

  async function factOf(wait: Wait): Promise<Outcome | null> {
    if (wait.device === null) return desk.turn(wait.target, wait.prompt);
    const pc = options.peers().find((item) => item.deviceId === wait.device);
    if (pc === undefined) return { off: 'The other PC is no longer paired with this one.' };
    const refused = reachRefusal(pc, options.on());
    if (refused !== null) return { off: refused };
    const state = pc.states[wait.target];
    const running = state?.state === 'running';
    const seen = JSON.stringify([state?.state, state?.needs, state?.turnEnd, state?.busy]);
    const before = asked.get(wait.id);
    if (before !== undefined && now() - before.at < (doubts.has(wait.id) && !ready.has(wait.id) ? waitTimes.soon : running ? waitTimes.busy : before.state === seen ? waitTimes.again : waitTimes.soon)) return null;
    asked.set(wait.id, { state: seen, at: now() });
    const answer = await options.call(pc.deviceId, 'turn_state', { sessionId: wait.target, id: wait.prompt }, callerOf(wait.caller));
    if (answer.error) return { off: answer.text };
    return factFrom(TurnFact, answer.text) ?? { off: `${pc.name} gave an answer that this Harness does not understand.` };
  }

  function settled(wait: Wait, fact: Outcome): Outcome | null {
    const state = 'off' in fact ? 'off' : fact.state;
    if (state === 'queued' || state === 'working') {
      doubts.delete(wait.id);
      return null;
    }
    if (state === 'ended') return fact;
    const doubt = doubts.get(wait.id);
    if (doubt?.state !== state) doubts.set(wait.id, { state, since: now() });
    const since = doubt?.state === state ? doubt.since : now();
    const needed = state === 'off' ? waitTimes.off : state === 'waits' ? waitTimes.grace : state === 'refused' ? waitTimes.refused : waitTimes.doubt;
    return now() - since < needed ? null : fact;
  }

  function messageFor(wait: Wait, outcome: Outcome): string {
    const deviceName = wait.device === null ? options.own().name : (options.peers().find((pc) => pc.deviceId === wait.device)?.name ?? 'another PC');
    const callerMode = options.factsOf(wait.caller).mode;
    const mode = 'off' in outcome ? callerMode : outcome.mode;
    const sender = { sessionId: wait.target, name: ('off' in outcome ? null : outcome.name) ?? wait.name, device: wait.device ?? options.own().deviceId, deviceName, mode };
    if (agentWords(outcome) && modeClass(mode) === modeClass(callerMode)) return agentAnswer(sender, wait.id, answerText(outcome, wait.device === null ? '' : `, on ${deviceName}`, wait.target));
    return agentNotice(sender, noticeText(outcome, `"${senderName(sender)}" on ${deviceName}`, callerMode));
  }

  const forget = (id: string): void => {
    remove.run(id);
    for (const map of [doubts, asked, ready]) map.delete(id);
  };

  async function look(wait: Wait): Promise<void> {
    const kept = ready.get(wait.id);
    const fact = kept !== undefined && !('off' in kept) && kept.state === 'ended' ? null : await factOf(wait);
    const outcome = fact === null ? kept : settled(wait, fact);
    if (outcome == null) return void ready.delete(wait.id);
    ready.set(wait.id, outcome);
    if (now() - (startedAt.get(wait.caller) ?? 0) < waitTimes.started) return;
    const told = options.tell(wait.caller, messageFor(wait, outcome));
    if (told === 'later') return;
    if (told === 'sent') startedAt.set(wait.caller, now());
    forget(wait.id);
  }

  return {
    devices,
    find,
    read,
    send,
    start,
    runAsAdmin,
    there(tool, input, callerId) {
      const place = placeOf(input.sessionId);
      return place === null || place === 'own' ? null : there(place, tool, input, callerOf(callerId));
    },
    deviceOf(sessionId) {
      const place = placeOf(sessionId);
      return place === null || place === 'own' ? null : place.name;
    },
    nameOf(value) {
      const sessionId = sessionIdOf(value);
      const place = placeOf(sessionId);
      if (place === null) return null;
      const name = place === 'own' ? options.factsOf(sessionId).name : place.sessions.find((session) => session.sessionId === sessionId)?.name;
      return `${name ?? sessionId}${place === 'own' ? '' : ` on ${place.name}`}`;
    },
    hit(sessionId, uuid) {
      const pc = desk.knows(sessionId) ? undefined : peerWith(sessionId);
      const session = pc?.sessions.find((item) => item.sessionId === sessionId);
      return pc === undefined || session === undefined ? null : { device: pc.deviceId, session, message: uuid === undefined ? null : (remoteHits.get(uuid) ?? null) };
    },
    async tick() {
      if (ticking) return;
      ticking = true;
      try {
        const waits = select.all().map((row): Wait => ({ id: String(row.id), caller: String(row.session_id), target: String(row.target), device: row.device_id === null ? null : String(row.device_id), name: row.name === null ? null : String(row.name), prompt: String(row.prompt_id) }));
        await Promise.all(waits.map((wait) => look(wait).catch(() => undefined)));
      } finally {
        ticking = false;
      }
    },
  };
}
