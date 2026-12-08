import { useContext, useEffect, useState } from 'react';
import { picturePathsOf } from '@harness/protocol/file-refs';
import { ChatContext } from './context.ts';
import { LazyImage } from './LazyImage.tsx';
import { openImages } from './previews.tsx';

const waitMs = 400;
const glow = 'border-acc shadow-[var(--glow-dot-run)]';
const resolved = new Map<string, Promise<string | null>>();

const previewUrl = (key: string): string => `/path-preview?path=${encodeURIComponent(key)}`;

function fileOf(key: string): Promise<string | null> {
  let file = resolved.get(key);
  if (file === undefined) {
    file = fetch(previewUrl(key), { method: 'HEAD' }).then(
      (response) => {
        const named = response.headers.get('X-Harness-Path');
        return response.ok && named !== null ? decodeURIComponent(named) : null;
      },
      () => null,
    );
    resolved.set(key, file);
  }
  return file;
}

export function PathPreview({ path: key, look = 'thumb', hot = false, onHover, onShown }: { path: string; look?: 'thumb' | 'inline' | 'named'; hot?: boolean; onHover?(key: string | null): void; onShown?(key: string): void }) {
  const { files } = useContext(ChatContext);
  const [state, setState] = useState<'wait' | 'shown' | 'gone'>('wait');
  if (state === 'gone') return null;
  const src = previewUrl(key);
  const name = key.split(/[\\/]/).at(-1) ?? key;
  const withFile = (run: (file: string) => void) => () => void fileOf(key).then((file) => file !== null && run(file));
  const open = (): void =>
    openImages([{ src, name, ...(files === undefined ? {} : { open: withFile(files.open), show: withFile(files.show), menu: (at: { x: number; y: number }) => withFile((file) => files.menu(file, at, { image: true, preview: true }))() }) }], 0);
  return (
    <span
      data-testid="path-preview"
      data-hot={hot || undefined}
      title={key}
      {...(onHover === undefined ? {} : { onMouseEnter: () => onHover(key), onMouseLeave: () => onHover(null) })}
      onContextMenu={(event) => {
        if (files === undefined) return;
        event.preventDefault();
        const at = { x: event.clientX, y: event.clientY };
        withFile((file) => files.menu(file, at, { image: true, preview: false }))();
      }}
      className={`${look === 'named' ? `flex items-center gap-1.5 rounded-[3px] border bg-raised py-1 pr-2 pl-1 font-mono text-[11.5px] ${hot ? glow : 'border-line2'}` : look === 'inline' ? 'mx-1 inline-flex align-middle' : 'flex'} ${state === 'wait' ? 'invisible' : ''}`}
    >
      <button type="button" aria-label={`Open ${name}`} onMouseDown={(event) => event.preventDefault()} onClick={open} className="flex">
        <LazyImage
          src={src}
          alt={name}
          onLoad={() => {
            setState('shown');
            onShown?.(key);
          }}
          onError={() => setState('gone')}
          className={`${look === 'inline' ? 'size-10' : 'size-14'} rounded-[3px] border object-cover ${hot && look !== 'named' ? glow : 'border-line2'}`}
        />
      </button>
      {look === 'named' && <span className="max-w-36 truncate text-text">{name}</span>}
    </span>
  );
}

export function PathStrip({ text, hot = null, onHover, onPictures }: { text: string; hot?: string | null; onHover(key: string | null): void; onPictures?(keys: ReadonlySet<string>): void }) {
  const [shown, setShown] = useState(text);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const timer = setTimeout(() => setShown(text), text.trim() === '' ? 0 : waitMs);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => () => onHover(null), []);
  const keys = [...new Set(picturePathsOf(shown).map((item) => item.text))];
  const pictures = keys.filter((key) => loaded.has(key));
  const picturesKey = pictures.join('\n');
  useEffect(() => onPictures?.(new Set(pictures)), [picturesKey]);
  useEffect(() => () => onPictures?.(new Set()), []);
  if (keys.length === 0) return null;
  return (
    <div data-testid="path-strip" className="flex flex-wrap items-end gap-1.5 empty:hidden">
      {keys.map((key) => (
        <PathPreview key={key} path={key} look="named" hot={key === hot} onHover={onHover} onShown={(item) => setLoaded((before) => (before.has(item) ? before : new Set([...before, item])))} />
      ))}
    </div>
  );
}
