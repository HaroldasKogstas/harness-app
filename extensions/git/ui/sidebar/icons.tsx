import type { ReactNode } from 'react';

export type HostMark = 'github' | 'gitlab' | 'bitbucket' | 'azure' | 'remote';

export type SidebarIconName = 'branch' | 'branch-gone' |'remote' | 'tag' | 'stash' | 'folder' | 'worktree' | 'submodule' | 'check' | 'warning' | 'eye' | 'eye-off' | 'filter' | 'gear' | 'down' | 'changes' | 'commits' | 'search' | 'pin' | 'head' | Exclude<HostMark, 'remote'>;

const paths: Record<SidebarIconName, ReactNode> = {
  github: (
    <path
      fill="currentColor"
      stroke="none"
      d="M8 .8a7.2 7.2 0 0 0-2.28 14.03c.36.07.5-.16.5-.35v-1.23c-2 .44-2.43-.97-2.43-.97-.33-.83-.8-1.05-.8-1.05-.66-.45.05-.44.05-.44.72.05 1.1.74 1.1.74.65 1.1 1.69.78 2.1.6.06-.47.25-.78.46-.96-1.6-.18-3.28-.8-3.28-3.56 0-.79.28-1.43.74-1.93-.07-.18-.32-.92.07-1.91 0 0 .6-.19 1.98.74a6.8 6.8 0 0 1 3.6 0c1.37-.93 1.98-.74 1.98-.74.39.99.14 1.73.07 1.91.46.5.74 1.14.74 1.93 0 2.77-1.69 3.38-3.3 3.55.26.23.49.67.49 1.35v2c0 .19.13.42.5.35A7.2 7.2 0 0 0 8 .8Z"
    />
  ),
  gitlab: <path fill="currentColor" stroke="none" d="M8 14.6 1.1 9.5a.6.6 0 0 1-.2-.66L2.9 2.1a.3.3 0 0 1 .57 0L5.2 7.4h5.6l1.73-5.3a.3.3 0 0 1 .57 0l2 6.74a.6.6 0 0 1-.2.66Z" />,
  bitbucket: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M1.6 1.8h12.8a.5.5 0 0 1 .5.58l-1.8 11.2a.5.5 0 0 1-.5.42H3.4a.5.5 0 0 1-.5-.42L1.1 2.38a.5.5 0 0 1 .5-.58Zm4.3 4.3.55 3.6h3.1l.55-3.6Z" />,
  azure: <path fill="currentColor" stroke="none" d="M15 3.6v8.5l-3.6 3-5.6-2v2l-3.1-4.1 9.1.7V3.4ZM12 4 6.4.9v2.1L1.3 4.5 0 6.2v3.7l2.2 1V5.2Z" />,
  head: <path d="m8 2.5 5.5 5.5L8 13.5 2.5 8Z" />,
  branch: (
    <>
      <circle cx="5" cy="3.5" r="1.5" />
      <circle cx="5" cy="12.5" r="1.5" />
      <circle cx="11" cy="5" r="1.5" />
      <path d="M5 5v6M11 6.5c0 3-6 2-6 4.5" />
    </>
  ),
  'branch-gone': (
    <>
      <circle cx="5" cy="3.5" r="1.5" />
      <circle cx="5" cy="12.5" r="1.5" />
      <circle cx="11" cy="5" r="1.5" />
      <path d="M5 5v6M11 6.5c0 3-6 2-6 4.5" />
      <path stroke="var(--red)" strokeWidth="1.6" d="m10 10 4 4m0-4-4 4" />
    </>
  ),
  remote: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.5 8h11M8 2.5c2 2 2 9 0 11M8 2.5c-2 2-2 9 0 11" />
    </>
  ),
  tag: (
    <>
      <path d="M2.5 2.5h5l6 6-5 5-6-6Z" />
      <circle cx="5.5" cy="5.5" r="1" />
    </>
  ),
  stash: <path d="M2.5 4.5h11v3h-11ZM3.5 7.5v5h9v-5M6.5 10h3" />,
  folder: <path d="M2 4.5h4l1.5 1.5H14v6.5H2Z" />,
  worktree: <path d="M3 13V3h4v4h6v6ZM7 7V3" />,
  submodule: <path d="M2.5 2.5h11v11h-11ZM5.5 5.5h5v5h-5Z" />,
  check: <path d="m3 8.5 3.5 3.5L13 4.5" />,
  warning: <path d="M8 2 14.5 13.5h-13ZM8 6.5v3.5M8 12v.01" />,
  eye: (
    <>
      <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  'eye-off': <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8ZM2.5 13.5l11-11" />,
  filter: <path d="M2 3h12L9.5 8.5v4.5l-3-1.5v-3Z" />,
  gear: (
    <g transform="scale(.66667)" strokeWidth="1.8">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </g>
  ),
  down: <path d="m4 6 4 4 4-4" />,
  changes: <path d="M3.5 2.5h6l3 3v8h-9ZM6 9h4M8 7v4" />,
  commits: (
    <>
      <circle cx="8" cy="8" r="2.5" />
      <path d="M8 1.5v4M8 10.5v4" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4" />
      <path d="m10 10 3.5 3.5" />
    </>
  ),
  pin: <path d="M6 2.5h4l-.5 4 2 2v1.5h-7V8.5l2-2ZM8 10v4" />,
};

export function SidebarIcon({ name, className = 'size-3.5' }: { name: SidebarIconName; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" className={`flex-none ${className}`}>
      {paths[name]}
    </svg>
  );
}
