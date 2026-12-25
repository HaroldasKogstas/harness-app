import { showsRunning, type ListedSession, type MarksView, type NeedsKind, type ProjectGroup, type ProjectView, type SessionMarks, type SessionState } from '@harness/protocol/sessions';
import { flairOn } from '@harness/protocol/settings';
import { day, stamp } from '@harness/protocol/when';
import { deviceRank, offWhy, type PeerPlace, type RowDevice, type SidebarDevices } from '../devices/sidebar.ts';
import { familiesOf, groupsOf, nestKey, urgentOf, type SidebarView } from '../Sidebar.tsx';
import { compareSessions, filterByState, filterSessions, originNames, type SessionKeys } from '../sidebarView.ts';
import { isLive } from '../StateDot.tsx';

export type PhoneRow = { session: ListedSession; nested: boolean; dim: boolean; members: number; open: boolean };

export type PhoneHead = { path: string; name: string; near: string | undefined; count: number; open: boolean; dim: boolean; gone: boolean; pinned: boolean; urgent: SessionState | undefined; device: RowDevice | undefined; away: readonly PeerPlace[]; newOn: PeerPlace | undefined; local: boolean };

export type PhonePart =
  | { kind: 'title'; key: string; text: string }
  | { kind: 'archive'; key: string; count: number }
  | { kind: 'group'; key: string; group: ProjectGroup; count: number; open: boolean; urgent: SessionState | undefined }
  | { kind: 'rows'; key: string; label: string; place: 'pinned' | 'archived' | 'all' | 'project' | 'device'; path: string | null; head: PhoneHead | null; rows: PhoneRow[]; hidden: number; less: boolean; fold: { count: number; open: boolean; rows: PhoneRow[] } | null };

export type PhoneListInput = {
  sessions: readonly ListedSession[];
  states: Readonly<Record<string, SessionState>>;
  held: ReadonlyMap<string, string>;
  projectViews: Readonly<Record<string, ProjectView>>;
  view: SidebarView;
  marks: MarksView;
  groups: readonly ProjectGroup[];
  devices: SidebarDevices | undefined;
  filter: string;
  keys: SessionKeys;
  keep: string | null;
};

const noMark: SessionMarks = { pinned: false, unimportant: false, archived: false };

export const allFoldKey = 'grouping:none';

export function phoneParts({ sessions, states, held, projectViews, view, marks, groups, devices, filter, keys: baseKeys, keep }: PhoneListInput): PhonePart[] {
  const keys: SessionKeys = { ...baseKeys, device: (session) => deviceRank(devices, session.sessionId) };
  const filtering = filter.trim() !== '' || view.filterActive || view.filterUnread;
  const listed = filterByState(filterSessions(sessions, filter, view.filterMode), states, view.filterActive, view.filterUnread, keep);
  const limit = view.sessionsPerProject === 'all' ? Infinity : view.sessionsPerProject;
  const compare = compareSessions(view.sessionSort, keys);
  const markOf = (session: ListedSession): SessionMarks => marks.sessions[session.sessionId] ?? noMark;
  const always = (session: ListedSession): boolean => isLive(states[session.sessionId]) || held.has(session.sessionId);
  const offline = (session: ListedSession): boolean => devices?.of(session.sessionId)?.online === false;
  const rowOf = (session: ListedSession, dim = false): PhoneRow => ({ session, nested: false, dim: dim || offline(session), members: 0, open: false });
  const rest = listed.filter((session) => !markOf(session).pinned && !markOf(session).archived);
  const sections = groupsOf(rest, view, projectViews, groups, marks, devices);
  type Section = (typeof sections.rest)[number];
  const partOf = (section: Section): PhonePart => {
    const kept = projectViews[section.path] ?? { collapsed: false, more: false };
    const projectMarks = marks.projects[section.path];
    const low = !section.flat && projectMarks?.unimportant === true;
    const open = filtering || section.flat || (low ? kept.opened === true : !kept.collapsed);
    const families = familiesOf(section.sessions);
    for (const members of families.values()) members.sort(compare);
    const membersOf = (session: ListedSession): ListedSession[] => families.get(session.sessionId) ?? [];
    const alwaysFamily = (session: ListedSession): boolean => [session, ...membersOf(session)].some(always);
    const newest = (session: ListedSession): number | null => {
      const times = [session, ...membersOf(session)].map(keys.activity).filter((time) => time !== null);
      return times.length === 0 ? null : Math.max(...times);
    };
    const dim = low || section.device?.online === false;
    const family = (session: ListedSession): PhoneRow[] => {
      const members = membersOf(session);
      const nestOpen = filtering || projectViews[nestKey(session.sessionId)]?.fold === true;
      const own = (item: ListedSession): PhoneRow => rowOf(item, dim || markOf(item).unimportant);
      return [{ ...own(session), members: members.length, open: nestOpen }, ...members.filter((member) => nestOpen || always(member)).map((member) => ({ ...own(member), nested: true }))];
    };
    const sorted = section.sessions.filter((session) => families.has(session.sessionId)).sort(compareSessions(view.sessionSort, { ...keys, activity: newest }));
    const important = sorted.filter((session) => !markOf(session).unimportant);
    const unimportant = sorted.filter((session) => markOf(session).unimportant);
    const shown = filtering || kept.more || section.flat ? important : important.filter((session, index) => index < limit || alwaysFamily(session));
    const foldOpen = filtering || projectViews[section.flat ? allFoldKey : section.path]?.fold === true;
    const places = section.device !== undefined || section.flat ? [] : (devices?.places(section.path) ?? []);
    const away = places.length > 0 && devices?.away(section.path) === true ? places : [];
    return {
      kind: 'rows',
      key: `project:${section.path}`,
      label: section.name,
      place: section.flat ? 'all' : section.device !== undefined ? 'device' : 'project',
      path: section.flat ? null : section.path,
      head: section.flat
        ? null
        : {
            path: section.path,
            name: section.name,
            near: section.near,
            count: section.sessions.length,
            open,
            dim,
            gone: section.device === undefined && section.sessions.some((session) => session.project?.folderGone === true),
            pinned: projectMarks?.pinned === true,
            urgent: open ? undefined : urgentOf(section.sessions, states),
            device: section.device,
            away,
            newOn: away.find((place) => offWhy(place.device) === undefined),
            local: section.device === undefined && away.length === 0 && section.path !== '',
          },
      rows: open ? shown.flatMap(family) : [],
      hidden: open ? important.length - shown.length : 0,
      less: open && !filtering && !section.flat && kept.more && important.length > limit,
      fold: open && unimportant.length > 0 ? { count: unimportant.length, open: foldOpen, rows: unimportant.filter((session) => foldOpen || alwaysFamily(session)).flatMap(family) } : null,
    };
  };
  const flat = (key: 'pinned' | 'archived', label: string, list: readonly ListedSession[]): PhonePart[] =>
    list.length === 0
      ? []
      : [
          { kind: 'title', key: `${key}:title`, text: label },
          { kind: 'rows', key, label, place: key, path: null, head: null, rows: list.map((session) => rowOf(session, key === 'archived')), hidden: 0, less: false, fold: null },
        ];
  const pinned = listed.filter((session) => markOf(session).pinned && !markOf(session).archived).sort((a, b) => (markOf(a).position ?? Infinity) - (markOf(b).position ?? Infinity) || compare(a, b));
  const archived = listed.filter((session) => markOf(session).archived).sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
  const own = sections.rest.map(partOf);
  const grouped = sections.groups.filter(({ projects }) => !filtering || projects.length > 0);
  const divided = own.length > 0 && view.grouping === 'project' && (pinned.length > 0 || sections.pinned.length > 0 || grouped.length > 0);
  return [
    ...flat('pinned', 'Pinned', pinned),
    ...(sections.pinned.length === 0 ? [] : [{ kind: 'title' as const, key: 'pinned-projects', text: 'Pinned Projects' }, ...sections.pinned.map(partOf)]),
    ...grouped.flatMap(({ group, projects }): PhonePart[] => {
      const open = filtering || !group.folded;
      return [{ kind: 'group', key: `group:${group.id}`, group, count: projects.length, open, urgent: open ? undefined : urgentOf(projects.flatMap((project) => project.sessions), states) }, ...(open ? projects.map(partOf) : [])];
    }),
    ...(divided ? [{ kind: 'title' as const, key: 'projects', text: 'Projects' }] : []),
    ...own,
    ...(view.showArchived ? flat('archived', 'Archived', archived) : filter.trim() !== '' && archived.length > 0 ? [{ kind: 'archive' as const, key: 'archive', count: archived.length }] : []),
  ];
}

export const phoneSessions = (parts: readonly PhonePart[]): string[] => parts.flatMap((part) => (part.kind === 'rows' ? [...part.rows, ...(part.fold?.rows ?? [])].map((row) => row.session.sessionId) : []));

const waits: Record<NeedsKind, string> = {
  permission: 'Needs your permission',
  question: 'Has a question for you',
  plan: 'Has a plan to approve',
  error: 'Stopped with an error',
  'cut-off': 'Was cut off',
};

export type DoingNow = { text: string; tone: 'needs' | 'run' | 'wait' };

export function doingNow(state: SessionState | undefined): DoingNow | null {
  if (state === undefined) return null;
  if (state.state === 'needs-you') return { text: state.needs === null ? 'Waits for you' : waits[state.needs.kind], tone: 'needs' };
  if (state.limitWait !== undefined) return { text: `Waits for the ${state.limitName ?? 'Limit'} until ${stamp(state.limitWait)}`, tone: 'wait' };
  if (state.state === 'running') return { text: 'Working', tone: 'run' };
  return showsRunning(state) ? { text: 'Background tasks run', tone: 'run' } : null;
}

const lastPart = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

export function factsOf(session: ListedSession, view: SidebarView, project: boolean): string[] {
  return [
    ...(project ? [session.project?.name ?? 'No Project'] : []),
    ...(flairOn(view, 'worktree') && session.worktree !== null ? [lastPart(session.worktree)] : []),
    ...(flairOn(view, 'origin') && session.origin !== 'harness' ? [session.origin === 'app' ? 'Claude app' : originNames[session.origin]] : []),
    ...(flairOn(view, 'imported') && session.imported != null ? ['Imported'] : []),
    ...(flairOn(view, 'created') && session.created !== null ? [`created ${day(session.created)}`] : []),
  ];
}
