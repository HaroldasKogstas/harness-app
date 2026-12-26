import { useContext, useEffect, useRef, useState } from 'react';
import { picturePathsOf } from '@harness/protocol/file-refs';
import { isNetworkPath } from '@harness/protocol/network-paths';
import { ChatContext } from './context.ts';
import { useGroupedPicture } from './PictureGroup.tsx';
import { PictureRow } from './PictureRow.tsx';
import { Thumb } from './Thumb.tsx';

const waitMs = 400;
const triesMs = [1000, 3000, 10_000, 30_000];
const glow = 'border-acc shadow-[var(--glow-dot-run)]';
const hoverGlow = 'border-line2 hover:border-acc hover:shadow-[var(--glow-dot-run)]';
const files = new Map<string, string>();
const lost = new Set<string>();

export const previewUrl = (key: string, device: string | null = null): string => `/path-preview?path=${encodeURIComponent(key)}${device === null || isNetworkPath(key) ? '' : `&device=${encodeURIComponent(device)}`}`;

async function fileOf(src: string): Promise<string | null> {
  const known = files.get(src);
  if (known !== undefined) return known;
  const response = await fetch(src, { method: 'HEAD' }).catch(() => null);
  const named = response?.ok === true ? response.headers.get('X-Harness-Path') : null;
  if (named === null || named === undefined) return null;
  const file = decodeURIComponent(named);
  files.set(src, file);
  return file;
}

export function PathPreview({ path: key, device = null, look = 'thumb', hot = false, onHover, onShown, onGone }: { path: string; device?: string | null; look?: 'thumb' | 'inline' | 'named'; hot?: boolean; onHover?(key: string | null): void; onShown?(key: string): void; onGone?(): void }) {
  const { files: actions } = useContext(ChatContext);
  const src = previewUrl(key, device);
  const [state, setState] = useState<'wait' | 'shown' | 'gone'>(lost.has(src) ? 'gone' : 'wait');
  const [tries, setTries] = useState(0);
  const chip = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setTries(0);
    setState((now) => (now === 'shown' ? now : lost.has(src) ? 'gone' : 'wait'));
  }, [src]);
  useEffect(() => {
    if (hot && look === 'named') chip.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [hot]);
  useEffect(() => {
    const wait = triesMs[tries];
    if (state !== 'gone' || wait === undefined) return;
    let current = true;
    const timer = setTimeout(() => {
      void fileOf(src).then((file) => {
        if (!current) return;
        setTries(tries + 1);
        if (file !== null) setState('wait');
      });
    }, wait);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [state, tries, src]);
  const name = key.split(/[\\/]/).at(-1) ?? key;
  const withFile = (run: (file: string) => void) => () => void fileOf(src).then((file) => file !== null && run(file));
  const menu = actions === undefined ? undefined : (at: { x: number; y: number }): void => withFile((file) => actions.menu(file, at, { image: true, preview: true }))();
  const picture = useGroupedPicture({ src, name, ...(actions === undefined ? {} : { open: withFile(actions.program), show: withFile(actions.show), menu }) }, state === 'shown');
  if (state === 'gone') return null;
  return (
    <span
      ref={chip}
      data-testid="path-preview"
      data-hot={hot || undefined}
      title={key}
      {...(onHover === undefined ? {} : { onMouseEnter: () => onHover(key), onMouseLeave: () => onHover(null) })}
      onContextMenu={(event) => {
        if (menu === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        menu({ x: event.clientX, y: event.clientY });
      }}
      className={`${look === 'named' ? `path-glow flex items-center gap-1.5 rounded-[3px] border bg-raised py-1 pr-2 pl-1 font-mono text-sm ${hot ? glow : hoverGlow}` : look === 'inline' ? 'mx-1 inline-flex align-middle' : 'flex'} ${state === 'wait' ? 'invisible' : ''}`}
    >
      <button ref={picture.ref} type="button" aria-label={`Open ${name}`} onMouseDown={(event) => event.preventDefault()} onClick={picture.open} className="flex">
        <Thumb
          eager={look === 'named'}
          src={src}
          alt={name}
          height={look === 'inline' ? 40 : 56}
          onShown={() => {
            lost.delete(src);
            setState('shown');
            onShown?.(key);
          }}
          onFail={() => {
            lost.add(src);
            files.delete(src);
            setState('gone');
            onGone?.();
          }}
          className={`picture-ground rounded-[3px] border ${look === 'named' ? 'border-line2' : `path-glow ${hot ? glow : hoverGlow}`}`}
        />
      </button>
      {look === 'named' && <span className="max-w-36 truncate text-text">{name}</span>}
    </span>
  );
}

export function PathStrip({ text, device = null, hot = null, onHover, onPictures }: { text: string; device?: string | null; hot?: string | null; onHover(key: string | null): void; onPictures?(keys: ReadonlySet<string>): void }) {
  const [waited, setShown] = useState({ text, device });
  const shown = device === waited.device ? waited : { text, device };
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const timer = setTimeout(() => setShown({ text, device }), text.trim() === '' || device !== waited.device ? 0 : waitMs);
    return () => clearTimeout(timer);
  }, [text, device]);
  useEffect(() => () => onHover(null), []);
  const keys = [...new Set(picturePathsOf(shown.text).map((item) => item.text))];
  const names = keys.map((key) => key.split(/[\\/]/).at(-1)).map((name, index, all) => `${all.slice(0, index).filter((other) => other === name).length} ${name}`);
  const pictures = keys.filter((_, index) => loaded.has(names[index] ?? ''));
  const picturesKey = pictures.join('\n');
  useEffect(() => onPictures?.(new Set(pictures)), [picturesKey]);
  useEffect(() => () => onPictures?.(new Set()), []);
  if (keys.length === 0) return null;
  return (
    <PictureRow testId="path-strip" count={pictures.length} noun={pictures.length === 1 ? 'picture' : 'pictures'}>
      {keys.map((key, index) => {
        const name = names[index] ?? key;
        return (
          <PathPreview
            key={name}
            path={key}
            device={shown.device}
            look="named"
            hot={key === hot}
            onHover={onHover}
            onShown={() => setLoaded((before) => (before.has(name) ? before : new Set([...before, name])))}
            onGone={() => setLoaded((before) => (before.has(name) ? new Set([...before].filter((item) => item !== name)) : before))}
          />
        );
      })}
    </PictureRow>
  );
}
