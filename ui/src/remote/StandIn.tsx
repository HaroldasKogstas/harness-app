import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ChatHeader } from '../chat/ChatView.tsx';
import { GlyphWater } from '../GlyphWater.tsx';
import { Icon } from '../icons.tsx';
import { Wait } from '../Wait.tsx';
import { useFrameNote } from './framePlace.tsx';

const nothing = (): void => {};

const terminal = (
  <span className="grid size-7 flex-none place-items-center text-faint">
    <Icon name="term" className="size-3.5" />
  </span>
);

export function StandIn({ frame = '', sessionId, name, project, sent, words: given = null, notice }: { frame?: string; sessionId: string; name: string; project: string | null; sent?: ReactNode; words?: string | null; notice?: ReactNode }) {
  const { words = given, typed = '', failed } = useFrameNote(frame) ?? {};
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = area.current?.firstElementChild;
    if (scroller instanceof HTMLElement) root.current?.style.setProperty('--chat-bar', `${scroller.offsetWidth - scroller.clientWidth}px`);
  });
  return (
    <div ref={root} data-testid="stand-in" className="relative flex min-h-0 flex-1 flex-col" onMouseDown={(event) => event.preventDefault()}>
      <div inert className="chat-top @container relative flex flex-none flex-col">
        <ChatHeader sessionId={sessionId} name={name} header={{ project: project === null ? null : { name: project, path: '', folderGone: false }, branch: null, origin: 'harness', start: null, version: null }} view="normal" onView={nothing} onFind={nothing} onMenu={nothing} items={null} end={terminal} />
      </div>
      <div ref={area} className="relative isolate flex min-h-9 flex-1 flex-col">
        {sent ?? (
          <div className="relative min-h-0 flex-1 overflow-y-auto px-6 pb-4 [scrollbar-gutter:stable]">
            <GlyphWater className="glyph-water-late" />
            <div className="relative mx-auto flex w-full max-w-[800px] flex-col pt-5">{failed ? <div className="water-veil relative self-center px-4 py-3">{failed}</div> : words !== null && <Wait delay={0} text={words} className="water-veil relative self-center px-4 py-1" />}</div>
          </div>
        )}
      </div>
      <div className="chat-foot relative flex flex-none flex-col pt-1.5 pb-3.5 pl-6">
        <div className="prose-cap mx-auto flex w-full max-w-[800px] flex-col">
          <div className="flex flex-col gap-2">
            {notice ?? (sent !== undefined && (failed || (words !== null && <Wait delay={0} text={words} className="h-8 w-full rounded-[3px] border border-line bg-field px-3 text-base leading-[18px]" />)))}
            <div inert className="prompt-frame relative flex flex-col gap-1.5 rounded-[3px] px-3 pt-2.5 pb-2">
              <div data-hint={typed === '' ? 'Write a Prompt  ·  / for commands  ·  @ for files' : undefined} className="stand-in-field type-prose min-h-[44px] px-0.5 py-1.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {typed}
              </div>
              <div className="prompt-line">
                <span className="line-button">
                  <Icon name="plus" className="size-3.5" />
                </span>
                <span className="line-space" />
                <button type="button" disabled className="btn btn-primary line-end">
                  <span>Send</span>
                  <Icon name="arrowUp" className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
