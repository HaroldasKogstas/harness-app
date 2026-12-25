import { useEffect, useState, type ReactNode } from 'react';
import type { SelectOption } from '@harness/extension-api';
import { isRemotePath } from '@harness/protocol/executables';
import { folderLabel, scratchFolderName, type NewSessionState, type WorktreeRow } from '@harness/protocol/launch';
import { incognitoLine, incognitoOff } from '@harness/protocol/incognito';
import { noNetworks, seenFrom } from '@harness/protocol/network-paths';
import { Select, Switch } from './controls.tsx';
import { incognitoForm, IncognitoToggle } from './Incognito.tsx';
import { PathText } from './PathText.tsx';
import { Wait } from './Wait.tsx';
import { deviceOf, formFolder, homeIn, movedTo, placedAt, placedOn, rowOf, rowsOn, rowsOnlyOn, type FormPlaces, type FormRow } from './devices/formPlaces.ts';
import { useThisPc } from './devices/DeviceMark.tsx';
import { DeviceIcon } from './devices/icons.tsx';
import { peerOff } from './devices/peerMenu.ts';
import { offWhy, parsePeerKey, peerKey, type RowDevice } from './devices/sidebar.ts';

export type ProjectChoice = { path: string; name: string };

const field = 'field h-7';

const endButton = 'btn btn-secondary h-7 w-[76px] flex-none px-0';

const pathKey = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

const cleanPath = (text: string): string => text.trim().replace(/^"(.*)"$/, '$1');

const wholePath = /^([a-z]:\\|\\\\[^\\]+\\[^\\])/i;

const newWorktree = 'New worktree and branch';

const newKey = 'new';

const rowName = (row: WorktreeRow): string => (row.main ? 'Main folder' : row.name);

const rowPlace = (row: WorktreeRow): string => row.branch ?? (row.commit === null ? '' : `detached at ${row.commit}`);

const PlaceIcon = ({ device, size = 14 }: { device: RowDevice; size?: number }) => <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={size} offline={!device.online} label={device.name} />;

const Path = ({ id, path }: { id: string; path: string }) => (
  <p data-testid={id} className="font-mono text-xs text-faint [overflow-wrap:anywhere]">
    <PathText text={path} />
  </p>
);

function Row({ label, id, tall = false, wide = false, children }: { label: string; id?: string; tall?: boolean; wide?: boolean; children: ReactNode }) {
  const look = `launch-label text-muted ${tall ? 'self-start pt-1' : ''}`;
  return (
    <div data-wide={wide || undefined} className="launch-row grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-2">
      {id === undefined ? <span className={look}>{label}</span> : <label htmlFor={id} className={look}>{label}</label>}
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </div>
  );
}

function WorktreePicker({ worktree, worktreeFolder, folder, git, rows, existingOnly, newOff, device, onPick }: { worktree: boolean; worktreeFolder: string | null; folder: string; git: boolean | null; rows: readonly WorktreeRow[] | null; existingOnly: boolean; newOff: string | null; device: RowDevice | undefined; onPick(worktree: boolean, worktreeFolder: string | null): void }) {
  const fresh = worktree && !existingOnly;
  const list = rows ?? [];
  const current = worktreeFolder ?? folder;
  const picked = fresh ? undefined : (list.find((row) => pathKey(row.path) === pathKey(current)) ?? list.find((row) => row.main));
  if (git === null)
    return (
      <div aria-label="Worktree" className={`${field} flex min-w-0 items-center`}>
        <Wait text="Reading the worktrees…" />
      </div>
    );
  return (
    <>
      <Select
        label="Worktree"
        listLabel="Worktrees"
        value={fresh ? newKey : (picked?.path ?? '')}
        options={[
          ...list.map((row) => ({ value: row.path, label: rowName(row), detail: rowPlace(row), off: row.off, title: row.path })),
          ...(existingOnly ? [] : [{ value: newKey, label: newWorktree, detail: 'claude/…', line: list.length > 0, off: newOff }]),
        ]}
        onChange={(value) => onPick(value === newKey, value === newKey || value === '' ? null : value)}
        shown={
          <span className="flex items-center gap-2">
            {device !== undefined && <PlaceIcon device={device} />}
            <span className="min-w-0 flex-1 truncate">{fresh ? newWorktree : picked === undefined ? 'Main folder' : rowName(picked)}</span>
            <span className="option-detail">{fresh ? 'claude/…' : picked === undefined ? '' : rowPlace(picked)}</span>
          </span>
        }
        className="h-7 min-w-0 text-base"
      />
      {picked !== undefined && !picked.main && <Path id="worktree-path" path={picked.path} />}
    </>
  );
}

function useMissing(folder: string | null, isFolder: ((path: string) => Promise<boolean>) | undefined): boolean {
  const [missing, setMissing] = useState<string | null>(null);
  useEffect(() => {
    if (folder === null || isRemotePath(folder)) return;
    let on = true;
    const ask = (): void => void isFolder?.(folder).then((found) => on && setMissing(found ? null : folder));
    ask();
    window.addEventListener('focus', ask);
    return () => {
      on = false;
      window.removeEventListener('focus', ask);
    };
  }, [folder, isFolder]);
  return folder !== null && missing === folder;
}

function FolderCheck({ folder, isFolder, place }: { folder: string; isFolder: ((path: string) => Promise<boolean>) | undefined; place: string }) {
  return useMissing(folder, isFolder) ? <span className="flex-none text-sm text-red">Not a folder on {place}</span> : null;
}

type Choice = { value: string; text: string; icon?: ReactNode; dim?: boolean; title?: string };

function Choices({ label, choices, picked, onPick }: { label: string; choices: readonly Choice[]; picked: string | null; onPick(value: string): void }) {
  return (
    <div role="group" aria-label={label} className="segments launch-choices max-w-full min-w-0 self-start">
      {choices.map(({ value, text, icon, dim, title }) => (
        <button
          key={value}
          type="button"
          aria-pressed={picked === value}
          title={title}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(value)}
          className={`flex min-w-0 shrink items-center justify-center gap-2 px-3 text-base ${dim === true ? 'opacity-60' : ''}`}
        >
          {icon}
          <span className="truncate">{text}</span>
        </button>
      ))}
    </div>
  );
}

function RunsOn({ state, places, onChange }: { state: NewSessionState; places: FormPlaces; onChange(state: NewSessionState): void }) {
  const here = useThisPc();
  const [refused, setRefused] = useState<string | null>(null);
  const picked = deviceOf(state, places);
  const whyNot = (device: RowDevice): string | null => {
    if (offWhy(device) !== undefined) return device.online ? `${device.name} does not share Control with ${here}.` : `${device.name} is offline. Start its Harness, or wake the PC.`;
    return !device.self && state.incognito === true ? `${incognitoOff.away}.` : null;
  };
  const asked = places.devices.find((device) => device.id === refused) ?? picked;
  const line = asked === undefined ? null : whyNot(asked);
  return (
    <Row label="Runs on" tall>
      <Choices
        label="Runs on"
        picked={picked?.id ?? null}
        choices={places.devices.map((device) => ({ value: device.id, text: device.name, icon: <PlaceIcon device={device} size={15} />, dim: offWhy(device) !== undefined, title: `${device.name}${device.self && here === 'this PC' ? ', this PC' : ''}${offWhy(device) === undefined ? '' : `, ${offWhy(device)}`}` }))}
        onPick={(id) => {
          const device = places.devices.find((item) => item.id === id);
          if (device === undefined) return;
          const free = whyNot(device) === null;
          setRefused(free ? null : id);
          if (free && device !== picked) onChange(movedTo(state, device, places));
        }}
      />
      {line !== null && (
        <p role="status" className="text-sm text-acc2">
          {line}
        </p>
      )}
    </Row>
  );
}

export const continuesSession = (state: NewSessionState): boolean => state.mode === 'claude' && state.continue === true && formFolder(state) !== null;

const optionOf = (row: FormRow, off: string | null) => ({ value: row.key, label: row.name, detail: row.path, title: `${row.path} on ${row.device.name}`, icon: <PlaceIcon device={row.device} size={13} />, ...(off === null ? {} : { off }) });

export function LaunchOptions({
  state,
  projects,
  onChange,
  onBrowse,
  git = null,
  worktrees = null,
  start = null,
  isFolder,
  continueList,
  places,
  aside,
  noIncognito = null,
}: {
  state: NewSessionState;
  projects: readonly ProjectChoice[];
  onChange(state: NewSessionState): void;
  onBrowse?(start?: string | null): Promise<string | null>;
  git?: boolean | null;
  worktrees?: readonly WorktreeRow[] | null;
  start?: string | null;
  isFolder?(path: string, device?: string | null): Promise<boolean>;
  continueList?: ReactNode;
  places?: FormPlaces | undefined;
  aside?: ReactNode;
  noIncognito?: string | null;
}) {
  const [extra, setExtra] = useState('');
  const [added, setAdded] = useState<readonly ('extra' | 'name')[]>([]);
  const add = (row: 'extra' | 'name'): void => setAdded((rows) => (rows.includes(row) ? rows : [...rows, row]));
  const here = useThisPc();
  const terminal = state.mode === 'terminal';
  const continuing = continuesSession(state) && continueList !== undefined;
  const device = places === undefined ? undefined : deviceOf(state, places);
  const place = state.away ?? state;
  const put = (change: Partial<Pick<NewSessionState, 'folder' | 'worktreeFolder' | 'extraFolders'>>, more: Partial<NewSessionState> = {}): void => onChange(state.away === undefined ? { ...state, ...more, ...change } : { ...state, ...more, away: { ...state.away, ...change } });
  const picked = places === undefined ? undefined : rowOf(state, places);
  const value = picked?.key ?? formFolder(state) ?? '';
  const rowOff = (row: FormRow): string | null => offWhy(row.device) ?? (terminal && !row.device.self ? peerOff(row.device, 'terminal') : null);
  const sectionOf = (item: RowDevice) => {
    const off = offWhy(item);
    return { id: item.id, name: `On ${item.name}`, icon: <PlaceIcon device={item} size={13} />, ...(off === undefined ? {} : { note: off }) };
  };
  const listed =
    places === undefined || device === undefined
      ? projects.map((project) => ({ value: project.path, label: project.name, ...(project.name === project.path ? {} : { detail: project.path }), title: project.path }))
      : [device, ...places.devices.filter((item) => item !== device)].flatMap((item) => {
          const section = sectionOf(item);
          return (item === device ? rowsOn(places, item) : rowsOnlyOn(places, item, device)).map((row) => ({ ...optionOf(row, rowOff(row)), section }));
        });
  const own = device === undefined ? {} : { icon: <PlaceIcon device={device} size={13} />, section: sectionOf(device) };
  const options = [
    ...(place.folder === null ? (listed.some((option) => option.label === folderLabel(scratchFolderName)) ? [] : [{ value: '', label: folderLabel(scratchFolderName), ...own }]) : listed.some((option) => option.value === value) ? [] : [{ value, label: folderLabel(place.folder), detail: place.folder, title: place.folder, ...own }]),
    ...listed,
  ];
  const name = picked?.name ?? projects.find((project) => state.away === undefined && project.path === place.folder)?.name ?? (place.folder === null ? 'Pick a folder' : folderLabel(place.folder));
  const pickFolder = (next: string): void => {
    const row = places?.rows.find((item) => item.key === next);
    const typed = parsePeerKey(next);
    if (row !== undefined) onChange(placedAt(state, row));
    else onChange(placedOn(state, next === '' ? { device: state.away?.device ?? null, path: null } : { device: typed?.device ?? null, path: typed?.sessionId ?? next }));
  };
  const folderAt = async (text: string): Promise<SelectOption | null> => {
    const folder = cleanPath(text).replace(/\//g, '\\').replace(/(?<=[^:\\])\\+$/, '');
    if (isFolder === undefined || !wholePath.test(folder)) return null;
    const home = homeIn(folder, places);
    const seen = home.device !== null || home.path !== folder;
    const on = seen ? places?.devices.find((item) => (home.device === null ? item.self : item.id === home.device)) : device;
    const file = seen ? home.path : folder;
    if (places === undefined || on === undefined) {
      const known = projects.find((project) => pathKey(project.path) === pathKey(file));
      if (known !== undefined) return listed.find((option) => option.value === known.path) ?? null;
      return { value: file, label: folderLabel(file), detail: file, title: file, off: isRemotePath(file) || (await isFolder(file)) ? null : 'No such folder' };
    }
    const known = rowsOn(places, on).find((row) => pathKey(row.path) === pathKey(file));
    if (known !== undefined) return listed.find((option) => option.value === known.key) ?? { ...optionOf(known, rowOff(known)), section: sectionOf(on) };
    const there = (on.self && isRemotePath(file)) || (await isFolder(seen ? (seenFrom(null, home, networks) ?? folder) : folder, seen || on.self ? null : on.id));
    return { value: on.self ? file : peerKey(on.id, file), label: folderLabel(file), detail: file, title: file, icon: <PlaceIcon device={on} size={13} />, section: sectionOf(on), off: offWhy(on) ?? (there ? null : on.self && here === 'this PC' ? 'No such folder' : `No such folder on ${on.name}`) };
  };
  const networks = places?.networks ?? noNetworks;
  const addExtra = (text: string, picked = false): void => {
    const clean = cleanPath(text);
    const home = homeIn(clean, places);
    const seen = picked || home.device !== null || home.path !== clean;
    const folder = state.away === undefined || !seen ? clean : (seenFrom(state.away.device, home, networks) ?? clean);
    setExtra('');
    if (folder !== '' && !place.extraFolders.some((item) => pathKey(item) === pathKey(folder))) put({ extraFolders: [...place.extraFolders, folder] });
  };
  const browse = state.away === undefined || networks.pcs.some((pc) => pc.device === state.away?.device && pc.network.folders.length > 0) ? onBrowse : undefined;
  const browseFrom = state.away === undefined ? state.folder : state.away.folder === null || device?.online !== true ? null : seenFrom(null, { device: state.away.device, path: state.away.folder }, networks);
  const missing = useMissing(place.folder, isFolder);
  const canAdd = extra.trim() !== '';
  const kindNow = terminal ? 'terminal' : continuing ? 'continue' : 'new';
  const fresh = kindNow === 'new';
  const incognito = fresh && state.incognito === true;
  const incognitoWhy = noIncognito ?? (state.away === undefined ? null : `${incognitoOff.away}.`);
  const [askedIncognito, setAskedIncognito] = useState(false);
  const incognitoText = incognito ? incognitoLine : askedIncognito ? incognitoWhy : null;
  const showsExtra = fresh && (place.extraFolders.length > 0 || added.includes('extra'));
  const showsName = fresh && (state.name !== '' || added.includes('name'));
  const firstFolder = place.folder === null && listed.length === 0 && browse !== undefined;
  const pickOther = (): void => void browse?.(browseFrom).then((folder) => folder !== null && onChange(placedOn(state, homeIn(folder, places))));
  return (
    <section aria-label="Launch options" className="launch-options flex flex-col gap-2.5 text-base">
      {places !== undefined && <RunsOn state={state} places={places} onChange={onChange} />}
      <Row label="Start">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Choices
            label="New Session kind"
            choices={[{ value: 'new', text: 'New' }, ...(continueList === undefined ? [] : [{ value: 'continue', text: 'Continue' }]), { value: 'terminal', text: 'Terminal' }]}
            picked={kindNow}
            onPick={(kind) => kind !== kindNow && onChange({ ...state, incognito: undefined, mode: kind === 'terminal' ? 'terminal' : 'claude', ...(kind === 'terminal' ? {} : { continue: kind === 'continue' }) })}
          />
          {aside}
        </div>
      </Row>
      <Row label="Folder" {...(firstFolder ? {} : { id: 'launch-folder' })} tall>
        {firstFolder ? (
          <button type="button" onClick={pickOther} className="btn btn-secondary h-7 self-start">
            Choose a folder…
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <Select
              id="launch-folder"
              label="Folder"
              value={value}
              options={options}
              shown={
                <span className="flex items-center gap-2">
                  {device !== undefined && <PlaceIcon device={device} />}
                  <span className={`min-w-0 truncate ${place.folder === null ? 'text-faint' : ''}`}>{name}</span>
                </span>
              }
              onChange={pickFolder}
              optionFor={folderAt}
              findHint="Find a Project, or paste a path"
              className="h-7 min-w-0 flex-1 text-base"
            />
            {onBrowse !== undefined && (
              <button type="button" disabled={browse === undefined} title={browse === undefined ? `${device?.name ?? 'The other PC'} shares no folder with ${here}, so Browse cannot show its folders. Paste a path into the list instead.` : undefined} onClick={pickOther} className={endButton}>
                Browse
              </button>
            )}
          </div>
        )}
        {place.folder === null && fresh && <p className="text-sm text-faint">Claude works on the files in this folder. With none, it starts in an empty one.</p>}
        {place.folder !== null && <Path id="folder-path" path={place.folder} />}
        {missing && (
          <p role="status" className="text-sm text-red">
            This folder is gone.
          </p>
        )}
      </Row>
      {continuing && (
        <Row label="Session" tall wide>
          {continueList}
        </Row>
      )}
      {!continuing && place.folder !== null && git !== false && (git !== null || device === undefined || offWhy(device) === undefined) && (
        <Row label="Worktree" tall>
          <WorktreePicker worktree={state.worktree} worktreeFolder={place.worktreeFolder} folder={place.folder} git={git} rows={worktrees} existingOnly={terminal} newOff={incognito ? incognitoOff.worktree : null} device={device} onPick={(worktree, worktreeFolder) => put({ worktreeFolder }, { worktree })} />
        </Row>
      )}
      {showsExtra && (
        <Row label="Extra folders" tall>
          {place.extraFolders.map((folder) => (
            <div key={folder} className="flex items-center gap-2">
              <span title={folder} className="min-w-0 flex-1 truncate font-mono text-sm">{folder}</span>
              <FolderCheck folder={folder} isFolder={isFolder} place={device === undefined || device.self ? 'this PC' : device.name} />
              <button type="button" aria-label={`Remove ${folder}`} onClick={() => {
                add('extra');
                put({ extraFolders: place.extraFolders.filter((item) => item !== folder) });
              }} className="btn btn-plain phone-hit h-7 px-2">
                ×
              </button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <input
              aria-label="Extra folder"
              value={extra}
              placeholder="A folder path"
              spellCheck={false}
              autoFocus={added.includes('extra')}
              onChange={(event) => {
                add('extra');
                setExtra(event.target.value);
              }}
              onBlur={() => addExtra(extra)}
              onKeyDown={(event) => event.key === 'Enter' && addExtra(extra)}
              className={`${field} min-w-0 flex-1`}
            />
            {canAdd || browse === undefined ? (
              <button type="button" disabled={!canAdd} onMouseDown={(event) => event.preventDefault()} onClick={() => addExtra(extra)} className={endButton}>
                Add
              </button>
            ) : (
              <button type="button" aria-label="Browse for an extra folder" onClick={() => void browse().then((folder) => folder !== null && addExtra(folder, true))} className={endButton}>
                Browse
              </button>
            )}
          </div>
        </Row>
      )}
      {showsName && (
        <Row label="Name" id="launch-name">
          <input
            id="launch-name"
            aria-label="Name"
            value={state.name}
            placeholder="The first Prompt names it"
            autoFocus={added.includes('name')}
            onChange={(event) => {
              add('name');
              onChange({ ...state, name: event.target.value });
            }}
            className={`${field} min-w-0`}
          />
        </Row>
      )}
      {start !== null && fresh && (
        <Row label="Start command">
          <Switch label="Start command" checked={state.runStart} onChange={(runStart) => onChange({ ...state, runStart })} className="min-w-0">
            <code title={start} className={`min-w-0 truncate font-mono text-sm ${state.runStart ? 'text-text' : 'text-faint line-through'}`}>
              {start}
            </code>
          </Switch>
        </Row>
      )}
      {fresh && (
        <div className="launch-adds flex flex-wrap items-center gap-1 pl-[104px]">
          {!showsName && (
            <button type="button" onClick={() => add('name')} className="btn btn-plain -ml-2 h-7 px-2 text-muted">
              + Name
            </button>
          )}
          {!showsExtra && (
            <button type="button" onClick={() => add('extra')} className={`btn btn-plain h-7 px-2 text-muted ${showsName ? '-ml-2' : ''}`}>
              + Extra folder
            </button>
          )}
          <IncognitoToggle
            on={incognito}
            off={incognitoWhy}
            onToggle={(on) => {
              setAskedIncognito(on);
              if (!on || incognitoWhy === null) onChange(incognitoForm(state, on));
            }}
          />
          {incognitoText !== null && (
            <p role="status" data-testid="incognito-line" className="basis-full whitespace-pre-line text-sm text-muted">
              {incognitoText}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
