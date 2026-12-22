import { useCallback, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { ChatFile } from '@harness/protocol/chat';
import { useKeyPart } from '../keys.tsx';
import { showsKind } from '../remote/access.ts';
import { ChatContext } from './context.ts';
import { useGroupedPicture } from './PictureGroup.tsx';
import type { Size } from './pictureZoom.ts';
import { Thumb } from './Thumb.tsx';
import { naturalSize, watchSizes } from './thumbs.ts';

export const chatFileUrl = (sessionId: string, file: string, mtime: number | null = null): string => `/chat-file?session=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(file)}${mtime === null ? '' : `&v=${mtime}`}`;

type Anchor = { element: Element; y: number; part: number };

let anchor: Anchor | null = null;

function holdAt(event: Event): void {
  const element = event.target instanceof Element ? event.target.closest('button') : null;
  if (element === null || !(event instanceof WheelEvent)) return;
  const box = element.getBoundingClientRect();
  if (box.height > 0) anchor = { element, y: event.clientY, part: (event.clientY - box.top) / box.height };
}

function scrollerOf(element: Element): Element | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement) if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

function useHeldPicture(box: { readonly current: HTMLElement | null }, height: number): void {
  useLayoutEffect(() => {
    const held = anchor;
    if (held === null || box.current?.contains(held.element) !== true) return;
    anchor = null;
    const now = held.element.getBoundingClientRect();
    const scroller = scrollerOf(held.element);
    if (scroller !== null) scroller.scrollTop += (now.top + held.part * now.height - held.y) / (scroller.currentCSSZoom ?? 1);
  }, [height]);
}

function boxOf(file: ChatFile, height: number, natural: Size | undefined): CSSProperties {
  const width = natural?.width ?? file.width;
  const high = natural?.height ?? file.height;
  return width === undefined || high === undefined
    ? { height: Math.min(height, 200), width: 256 }
    : { maxHeight: height, width: `min(${Math.round(Math.min(width, (height * width) / high))}px, ${Math.round((50 * width) / high)}vh)`, aspectRatio: `${width} / ${high}` };
}

function Preview({ sessionId, file, height, part }: { sessionId: string; file: ChatFile; height: number; part: (element: Element | null) => (() => void) | undefined }) {
  const { files: actions } = useContext(ChatContext);
  const src = chatFileUrl(sessionId, file.path, file.mtime);
  const natural = useSyncExternalStore(watchSizes, () => naturalSize(src));
  const [broken, setBroken] = useState<string | null>(null);
  const menu = (at: { x: number; y: number }): void => actions?.menu(file.path, at, { image: true, preview: true });
  const picture = useGroupedPicture({ src, name: file.name, path: file.path, open: () => actions?.open(file.path), show: () => actions?.show(file.path), menu });
  const ref = useCallback(
    (element: HTMLButtonElement | null) => {
      picture.ref.current = element;
      return part(element);
    },
    [part],
  );
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`Show ${file.name} at full size`}
      onClick={picture.open}
      onContextMenu={(event) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY });
      }}
      className="flex w-fit max-w-full"
    >
      {broken === src ? (
        <span data-testid="image-broken" className="flex h-16 w-64 max-w-full items-center justify-center rounded-[3px] border border-line2 bg-field font-mono text-[11px] text-faint">
          {file.name}
        </span>
      ) : (
        <Thumb src={src} alt={file.name} onFail={() => setBroken(src)} style={boxOf(file, height, natural)} className="picture-ground max-w-full rounded-[3px] border border-line2" />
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
    'preview.bigger': (event) => {
      holdAt(event);
      actions?.resize('bigger');
    },
    'preview.smaller': (event) => {
      holdAt(event);
      actions?.resize('smaller');
    },
  });
  const height = actions?.previewHeight ?? 400;
  const box = useRef<HTMLDivElement>(null);
  useHeldPicture(box, height);
  if (sessionId === undefined || files.length === 0) return null;
  return (
    <div ref={box} data-testid="turn-files" className="flex flex-col gap-3">
      {files.map((file) =>
        file.image && file.exists ? (
          <figure key={file.path} data-testid="image-preview" className="flex flex-col gap-1.5">
            {file.caption !== null && <figcaption className="text-[13px] text-muted">{file.caption}</figcaption>}
            <Preview sessionId={sessionId} file={file} height={height} part={part} />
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
