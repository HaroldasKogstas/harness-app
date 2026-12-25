import { useEffect, useRef } from 'react';
import type { RegionProps } from '../Page.tsx';
import { ToolbarButton } from '../toolbar/button.tsx';
import { registerCommand } from '../commands.ts';
import { openRepoManager } from '../manager/actions.tsx';
import { openWorkspaces, rememberWorkspaces, shortName, switchWorkspace, workspaceMenu } from './actions.tsx';

export function WorkspaceButton(region: RegionProps) {
  const { api } = region;
  const data = api.useData('workspaces');
  rememberWorkspaces(data);
  const box = useRef<HTMLSpanElement>(null);
  const live = useRef({ region, data });
  live.current = { region, data };

  const showMenu = (): void => {
    const rect = box.current?.getBoundingClientRect();
    const { region: now, data: rows } = live.current;
    api.openMenu({ label: 'Workspaces', at: { x: rect?.left ?? 0, y: rect?.bottom ?? 0 }, groups: workspaceMenu(now, rows ?? undefined) });
  };

  useEffect(() => {
    const offs = [
      registerCommand('switch-workspace', { run: showMenu }),
      registerCommand('next-workspace', { when: () => (live.current.data?.rows.length ?? 0) > 1, run: () => switchWorkspace(live.current.region, null) }),
      registerCommand('workspaces', { run: () => openWorkspaces(live.current.region) }),
      registerCommand('repository-manager', { run: () => openRepoManager(live.current.region) }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);

  return (
    <span ref={box} className="flex flex-none">
      <ToolbarButton
        label={data?.current == null ? 'Workspace' : shortName(data.current)}
        name={data?.current == null ? 'Workspace' : `Workspace: ${data.current}`}
        icon="workspace"
        hint="Ctrl+click: the next workspace"
        onClick={(event) => {
          if (event.ctrlKey) void switchWorkspace(region, null);
          else showMenu();
        }}
      />
    </span>
  );
}
