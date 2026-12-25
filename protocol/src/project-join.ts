import { z } from 'zod';

const repoForm = /^[a-z0-9][a-z0-9._-]*(?:\/[^\u0000-\u0020/@:?#\\]+)+(?:#[^\u0000-\u001f#]+)?$/;

export const RepoKey = z.string().max(600).regex(repoForm);

export const folderKey = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

const folderName = (folder: string): string => folderKey(folder).split('\\').at(-1) ?? '';

const schemes: ReadonlySet<string> = new Set(['https', 'http', 'ssh', 'git', 'git+ssh', 'ssh+git']);

const hostNames: Readonly<Record<string, string>> = { 'ssh.github.com': 'github.com', 'www.github.com': 'github.com' };

function hostAndPath(url: string): { host: string; path: string } | null {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1]?.toLowerCase();
  if (scheme === undefined) {
    const found = /^(?:[^@/:]+@)?([^@/:]{2,}):(?!:)(.+)$/.exec(url);
    return found === null ? null : { host: found[1] ?? '', path: found[2] ?? '' };
  }
  if (!schemes.has(scheme)) return null;
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname, path: parsed.pathname };
  } catch {
    return null;
  }
}

export function repoKeyOf(remoteUrl: string, inside = ''): string | null {
  const url = remoteUrl.trim();
  if (url === '' || url.length > 2000 || /[\u0000- \u007f\\]/.test(url)) return null;
  const place = hostAndPath(url);
  if (place === null) return null;
  const host = place.host.toLowerCase().replace(/\.$/, '');
  const parts = place.path.toLowerCase().split('/').filter((part) => part !== '');
  const last = parts.pop()?.replace(/\.git$/, '') ?? '';
  if (last === '' || [...parts, last].some((part) => part === '.' || part === '..')) return null;
  const sub = folderKey(inside).split('\\').filter((part) => part !== '').join('/');
  const key = `${hostNames[host] ?? host}/${[...parts, last].join('/')}${sub === '' ? '' : `#${sub}`}`;
  return RepoKey.safeParse(key).success ? key : null;
}

export type ProjectJoin = { device: string; project: string; joined: string | null };

export type OwnProject = { path: string; name: string; repo?: string | undefined; newest: number; on?: { device: string; path: string } | undefined };

export type PeerProject = OwnProject & { device: string };

export type ProjectHome = { path: string; name: string; own: boolean };

export const peerProjectKey = (device: string, project: string): string => `${device}|${folderKey(project)}`;

export const splitProjectKey = (device: string, project: string): string => `split:${device}:${project}`;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type Place = { home: ProjectHome; folders: Set<string>; repos: Set<string>; devices: Set<string>; newest: number; on: string | null };

const realFirst = (a: Place, b: Place): number => Number(a.on !== null) - Number(b.on !== null) || b.newest - a.newest;

const placeOf = (project: OwnProject, own: boolean, path = project.path): Place => ({ home: { path, name: project.name, own }, folders: new Set([folderKey(project.path)]), repos: new Set(project.repo === undefined ? [] : [project.repo]), devices: new Set(), newest: project.newest, on: project.on === undefined ? null : peerProjectKey(project.on.device, project.on.path) });

export function joinProjects(own: readonly OwnProject[], peers: readonly PeerProject[], joins: readonly ProjectJoin[], before: ReadonlyMap<string, ProjectHome> = new Map()): Map<string, ProjectHome> {
  const homes = new Map<string, ProjectHome>();
  const places = own.map((project) => placeOf(project, true));
  const put = (project: PeerProject, place: Place): void => {
    homes.set(peerProjectKey(project.device, project.path), place.home);
    place.devices.add(project.device);
  };
  const rest = peers.filter((project) => {
    const place = places.find((item) => item.folders.has(folderKey(project.path)));
    if (place !== undefined) put(project, place);
    return place === undefined;
  });
  const free = (project: PeerProject): Place[] => (project.repo === undefined ? [] : places.filter((place) => place.home.own && place.repos.has(project.repo as string) && !place.devices.has(project.device)));
  const tries: Array<(project: PeerProject) => Place | undefined> = [
    (project) => free(project).find((place) => before.get(peerProjectKey(project.device, project.path))?.path === place.home.path),
    (project) => free(project).filter((place) => folderName(place.home.path) === folderName(project.path)).sort(realFirst)[0],
    (project) => free(project).sort(realFirst)[0],
    (project) => places.find((place) => place.on === peerProjectKey(project.device, project.path)),
  ];
  let left = [...rest].sort((a, b) => b.newest - a.newest || byText(a.path, b.path));
  for (const find of tries)
    left = left.filter((project) => {
      const place = find(project);
      if (place !== undefined) put(project, place);
      return place === undefined;
    });
  const away: Place[] = [];
  const names = new Set(places.map((place) => place.home.path));
  for (const project of left.sort((a, b) => byText(a.device, b.device) || byText(a.path, b.path))) {
    const place = away.find((item) => !item.devices.has(project.device) && (item.folders.has(folderKey(project.path)) || (project.repo !== undefined && item.repos.has(project.repo))));
    if (place !== undefined) {
      place.folders.add(folderKey(project.path));
      if (project.repo !== undefined) place.repos.add(project.repo);
      put(project, place);
      continue;
    }
    const made = placeOf(project, false, names.has(project.path) ? splitProjectKey(project.device, project.path) : project.path);
    names.add(made.home.path);
    away.push(made);
    put(project, made);
  }
  const chosen = new Map(joins.map((join) => [peerProjectKey(join.device, join.project), join.joined]));
  for (const project of peers) {
    const key = peerProjectKey(project.device, project.path);
    const joined = chosen.get(key);
    const place = joined == null ? undefined : places.find((item) => item.folders.has(folderKey(joined)));
    if (joined === null) homes.set(key, { path: splitProjectKey(project.device, project.path), name: project.name, own: false });
    else if (place !== undefined) homes.set(key, place.home);
  }
  return homes;
}

export function projectsOf<S extends { project: { path: string; name: string; repo?: string | undefined } | null; lastActivity: number | null }>(sessions: Iterable<S>): OwnProject[] {
  const found = new Map<string, OwnProject>();
  for (const { project, lastActivity } of sessions) {
    if (project === null || project.path === '') continue;
    const known = found.get(project.path);
    const newest = Math.max(known?.newest ?? 0, lastActivity ?? 0);
    found.set(project.path, { path: project.path, name: project.name, repo: project.repo ?? known?.repo, newest });
  }
  return [...found.values()];
}
