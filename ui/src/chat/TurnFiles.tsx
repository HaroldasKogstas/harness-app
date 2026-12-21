import { useContext, useEffect, useState, type CSSProperties } from 'react';
import type { ChatFile } from '@harness/protocol/chat';
import { bridge } from '../bridge.ts';
import { useKeyPart } from '../keys.tsx';
import { showsKind } from '../remote/access.ts';
import { ChatContext } from './context.ts';
import { openImages } from './previews.tsx';

export const chatFileUrl = (sessionId: string, file: string, mtime: number | null = null): string => `/chat-file?session=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(file)}${mtime === null ? '' : `&v=${mtime}`}`;

const boxOf = (file: ChatFile, height: number): CSSProperties =>
  file.width === undefined || file.height === undefined
    ? { maxHeight: height }
    : { maxHeight: height, width: `min(${Math.round(Math.min(file.width, (height * file.width) / file.height))}px, ${Math.round((50 * file.width) / file.height)}vh)`, aspectRatio: `${file.width} / ${file.height}` };

const thumbnailMax = 2048;
const kept = new Map<string, { width: number; url: string }>();

export const thumbnailWidth = (height: number, ratio: number): number => Math.min(thumbnailMax, Math.ceil(Math.max(800, height) * ratio));

function useThumbnail(sessionId: string, file: ChatFile, height: number): string | null {
  const full = chatFileUrl(sessionId, file.path, file.mtime);
  const key = `${file.path.toLowerCase()}|${file.mtime ?? ''}`;
  const width = thumbnailWidth(height, window.devicePixelRatio || 1);
  const shell = bridge();
  const [url, setUrl] = useState<string | null>(() => (shell?.thumbnail === undefined ? full : (kept.get(key)?.url ?? null)));
  useEffect(() => {
    if (shell?.thumbnail === undefined) return setUrl(full);
    const have = kept.get(key);
    if (have !== undefined && have.width >= width) return setUrl(have.url);
    let current = true;
    void shell.thumbnail(file.path, width).then(
      (made) => {
        if (made !== null) kept.set(key, { width, url: made });
        if (current) setUrl(made ?? full);
      },
      () => current && setUrl(full),
    );
    return () => {
      current = false;
    };
  }, [key, width, full]);
  return url;
}

function Preview({ sessionId, file, height, onOpen, onMenu, part }: { sessionId: string; file: ChatFile; height: number; onOpen(): void; onMenu(at: { x: number; y: number }): void; part: (element: Element | null) => (() => void) | undefined }) {
  const src = useThumbnail(sessionId, file, height);
  const [broken, setBroken] = useState<string | null>(null);
  if (src !== null && broken === src) {
    return (
      <span data-testid="image-broken" className="flex h-16 w-64 max-w-full items-center justify-center rounded-[3px] border border-line2 bg-field font-mono text-[11px] text-faint">
        {file.name}
      </span>
    );
  }
  return (
    <button
      ref={part}
      type="button"
      aria-label={`Show ${file.name} at full size`}
      onClick={onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      className="flex w-fit max-w-full"
    >
      {src === null ? (
        <span style={file.width === undefined ? { height: Math.min(height, 200) } : boxOf(file, height)} className="block w-64 max-w-full rounded-[3px] border border-line2 bg-field" />
      ) : (
        <img src={src} alt={file.name} loading="lazy" decoding="async" onError={() => setBroken(src)} style={boxOf(file, height)} className="max-w-full rounded-[3px] border border-line2 object-contain" />
      )}
    </button>
  );
}

function sizeText(size: number | null): string {
  if (size === null) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function TurnFiles({ files }: { files: readonly ChatFile[] }) {
  const { sessionId, files: actions } = useContext(ChatContext);
  const part = useKeyPart('Image preview', {
    'preview.bigger': () => actions?.resize('bigger'),
    'preview.smaller': () => actions?.resize('smaller'),
  });
  if (sessionId === undefined || files.length === 0) return null;
  const height = actions?.previewHeight ?? 400;
  const images = files.filter((file) => file.image && file.exists);
  const full = (file: ChatFile) => ({ src: chatFileUrl(sessionId, file.path, file.mtime), name: file.name, open: () => actions?.open(file.path), show: () => actions?.show(file.path), menu: (at: { x: number; y: number }) => actions?.menu(file.path, at, { image: true, preview: true }) });
  return (
    <div data-testid="turn-files" className="flex flex-col gap-3">
      {files.map((file) =>
        file.image && file.exists ? (
          <figure key={file.path} data-testid="image-preview" className="flex flex-col gap-1.5">
            {file.caption !== null && <figcaption className="text-[13px] text-muted">{file.caption}</figcaption>}
            <Preview sessionId={sessionId} file={file} height={height} part={part} onOpen={() => openImages(images.map(full), images.indexOf(file))} onMenu={(at) => actions?.menu(file.path, at, { image: true, preview: true })} />
            <span className="font-mono text-[11px] text-faint">{file.name}</span>
          </figure>
        ) : (
          <div key={file.path} data-testid="turn-file-card" className={`flex items-center gap-2.5 rounded-[3px] border border-line2 bg-field p-2 text-[12.5px] ${file.exists ? '' : 'opacity-50'}`}>
            <b className="min-w-0 flex-1 truncate font-semibold text-text">{file.name}</b>
            <span className="font-mono text-[11px] text-faint">{file.exists ? sizeText(file.size) : 'Not found'}</span>
            {file.exists && showsKind('path-action') && (
              <>
                <button type="button" onClick={() => actions?.open(file.path)} className="btn btn-secondary">
                  Open
                </button>
                <button type="button" onClick={() => actions?.show(file.path)} className="btn btn-secondary">
                  Show in Explorer
                </button>
              </>
            )}
          </div>
        ),
      )}
    </div>
  );
}
