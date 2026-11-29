import type { ReactNode } from 'react';

const tools = {
  search: (
    <>
      <circle cx="7" cy="7" r="4" />
      <path d="m10 10 3.5 3.5" />
    </>
  ),
  'stage-all': <path d="m4 3.5 4 4 4-4M4 8.5l4 4 4-4" />,
  eye: (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  'list-mode': <path d="M2.5 3.5h11v9h-11ZM2.5 6.5h11M5.5 6.5v6" />,
  up: <path d="m4 10 4-4 4 4" />,
  down: <path d="m4 6 4 4 4-4" />,
  'ignore-space': <path d="M2.5 9.5v2h11v-2M5 4.5l6 6M11 4.5l-6 6" />,
  'show-space': <path d="M9.5 13.5v-10M12 13.5v-10M13.5 3.5H7.5a2.5 2.5 0 0 0 0 5h2" />,
  wrap: <path d="M2.5 4h11M2.5 8h9a2 2 0 0 1 0 4H8m1.5-1.5L8 12l1.5 1.5M2.5 12H5" />,
  context: <path d="M2.5 3.5h11M2.5 12.5h11M5 6.5h6M5 9.5h6" />,
  entire: <path d="M8 2v12M5.5 4.5 8 2l2.5 2.5M5.5 11.5 8 14l2.5-2.5" />,
  'side-by-side': <path d="M2.5 3.5h11v9h-11ZM8 3.5v9" />,
} as const;

export type ToolIconName = keyof typeof tools;

export function ToolIcon({ name, className = 'size-3.5' }: { name: ToolIconName; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className={`flex-none ${className}`}>
      {tools[name]}
    </svg>
  );
}

type Kind = 'image' | 'code' | 'csharp' | 'data' | 'text' | 'archive' | 'audio' | 'file';

const kinds: ReadonlyArray<[RegExp, Kind]> = [
  [/\.(png|jpe?g|gif|bmp|webp|tga|ico|svg|psd|tif|tiff|exr|hdr)$/i, 'image'],
  [/\.cs$/i, 'csharp'],
  [/\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|cpp|cc|c|h|hpp|shader|hlsl|cginc|compute|lua|rb|php|swift|sh|ps1|bat|cmd)$/i, 'code'],
  [/\.(json|ya?ml|xml|toml|ini|cfg|csv|asset|prefab|unity|meta|mat|anim|controller|asmdef|uxml|uss)$/i, 'data'],
  [/\.(md|txt|rst|log)$/i, 'text'],
  [/\.(zip|7z|rar|gz|tar|unitypackage)$/i, 'archive'],
  [/\.(wav|mp3|ogg|flac|aif|aiff|bank|fspro)$/i, 'audio'],
];

export const fileKind = (path: string): Kind => kinds.find(([pattern]) => pattern.test(path))?.[1] ?? 'file';

const page = 'M4 1.5h5.5l3 3v10h-8.5Z';
const fold = 'M9.5 1.5v3h3';

const marks: Record<Kind, ReactNode> = {
  file: null,
  text: <path d="M6 8h5M6 10.5h5M6 13h3" stroke="currentColor" />,
  data: <path d="M6.5 8.5 5.5 10.5l1 2M10 8.5l1 2-1 2" stroke="currentColor" />,
  code: <path d="M7 8.5 5.5 10.5 7 12.5M10 8.5l1.5 2-1.5 2" stroke="currentColor" />,
  csharp: <text x="8.5" y="13" textAnchor="middle" fontSize="6" fontWeight="700" fill="currentColor" stroke="none" fontFamily="sans-serif">C#</text>,
  archive: <path d="M8 4.5v1M8 6.5v1M8 8.5v1M7 10.5h2v2H7Z" stroke="currentColor" />,
  audio: <path d="M7 12.5V8.5l4-1v4M7 12.5a1 1 0 1 1-1-1h1M11 11.5a1 1 0 1 1-1-1h1" stroke="currentColor" />,
  image: <path d="M5.5 13 8 10l1.5 1.5L11 10l1 3ZM7 8a.8.8 0 1 0 0-.01" stroke="currentColor" />,
};

const tones: Record<Kind, string> = { file: 'text-muted', text: 'text-muted', data: 'text-lane-3', code: 'text-lane-2', csharp: 'text-lane-6', archive: 'text-lane-4', audio: 'text-lane-5', image: 'text-lane-1' };

export function FileIcon({ path, className = 'size-4' }: { path: string; className?: string }) {
  const kind = fileKind(path);
  return (
    <svg aria-hidden="true" data-file-kind={kind} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" className={`flex-none ${tones[kind]} ${className}`}>
      <path d={page} className="text-muted" stroke="currentColor" />
      <path d={fold} className="text-muted" stroke="currentColor" />
      {marks[kind]}
    </svg>
  );
}

export function FolderIcon({ open, className = 'size-4' }: { open: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`flex-none text-lane-4 ${className}`}>
      {open ? (
        <>
          <path d="M1.5 3.5h4.2l1.4 1.4h6.4v2H4.3L1.5 12.5Z" fill="currentColor" opacity="0.75" />
          <path d="M4.3 6.9h10.4l-2.4 6H1.7Z" fill="currentColor" />
        </>
      ) : (
        <path d="M1.5 3.5h4.2l1.4 1.4h7.4v8.1h-13Z" fill="currentColor" />
      )}
    </svg>
  );
}
