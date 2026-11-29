import { memo, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChatPrompt } from '@harness/protocol/chat';
import { pasteLabel } from '@harness/protocol/draft';
import { parseCommentsPrompt, type DiffComment } from '@harness/protocol/diff-comments';
import { copyText } from '../bridge.ts';
import { Icon } from '../icons.tsx';
import { useFold } from './folds.ts';
import { Stamp } from './Stamp.tsx';
import { ChatContext } from './context.ts';
import { FileStrip } from './FileStrip.tsx';
import { LazyImage } from './LazyImage.tsx';
import { openImages } from './previews.tsx';
import { ForkHere } from './rows.tsx';
import { commandMarks, MarkedText } from '../SlashMenu.tsx';

type Segment = { kind: 'text'; text: string; at: number } | { kind: 'paste'; id: number; text: string; at: number };

function segmentsOf(text: string, pastes: readonly string[]): Segment[] {
  const segments: Segment[] = [];
  let at = 0;
  for (const paste of pastes) {
    const start = text.indexOf(paste, at);
    if (start < 0 || paste === '') continue;
    if (start > at) segments.push({ kind: 'text', text: text.slice(at, start), at });
    segments.push({ kind: 'paste', id: segments.filter((segment) => segment.kind === 'paste').length + 1, text: paste, at: start });
    at = start + paste.length;
  }
  if (at < text.length) segments.push({ kind: 'text', text: text.slice(at), at });
  return segments;
}

function CommentBlocks({ comments }: { comments: readonly DiffComment[] }) {
  return (
    <div className="flex flex-col gap-2">
      {comments.map((comment) => (
        <div key={comment.id} data-testid="comment-block" className="flex flex-col gap-1">
          <p className="font-mono text-[11.5px] text-muted">{`${comment.path}${comment.from === null ? '' : `:${comment.from}${comment.to !== null && comment.to !== comment.from ? `-${comment.to}` : ''}`} · ${comment.diff}`}</p>
          {comment.quote.length > 0 && <pre className="border-l-2 border-line2 pl-2 font-mono text-[12px] whitespace-pre-wrap text-muted">{comment.quote.join('\n')}</pre>}
          <p>{comment.text}</p>
        </div>
      ))}
    </div>
  );
}

const promptImageUrl = (sessionId: string, line: string, index: number): string => `/prompt-media?session=${encodeURIComponent(sessionId)}&line=${encodeURIComponent(line)}&index=${index}`;

function PromptImages({ sessionId, prompt }: { sessionId: string; prompt: ChatPrompt }) {
  const images = Array.from({ length: prompt.images ?? 0 }, (_, index) => ({ src: promptImageUrl(sessionId, prompt.id, index), name: `Image ${index + 1}` }));
  return (
    <div data-testid="prompt-images" className="flex flex-wrap items-end gap-1.5">
      {images.map((image, index) => (
        <span key={image.src} data-testid="file-thumb" title={image.name} className="relative flex">
          <button type="button" aria-label={`Open ${image.name}`} onClick={() => openImages(images, index)} className="flex">
            <LazyImage src={image.src} alt={image.name} className="size-14 rounded-[3px] border border-line2 object-cover" />
          </button>
          <span className="absolute top-0.5 left-0.5 rounded-[2px] bg-bubble px-1 font-mono text-[10px] text-muted">{index + 1}</span>
        </span>
      ))}
    </div>
  );
}

export const Prompt = memo(function Prompt({ prompt }: { prompt: ChatPrompt }) {
  const comments = parseCommentsPrompt(prompt.text);
  const { rewind, sessionId, commands } = useContext(ChatContext);
  const marks = useMemo(() => (comments !== null || commands === undefined ? [] : commandMarks(prompt.text, commands)), [comments !== null, commands, prompt.text]);
  const [full, setFull] = useFold('long-prompt', prompt.id);
  const [folds, setFolds] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());

  useLayoutEffect(() => {
    const element = text.current;
    if (element === null || content.current === null || full) return;
    const measure = (): void => setFolds(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    observer?.observe(content.current);
    return () => observer?.disconnect();
  }, [prompt.text, full, open]);

  return (
    <div data-testid="prompt" className="group flex max-w-[76%] flex-col items-end gap-1.5 self-end">
      <div data-testid="prompt-body" className="prompt-edge flex flex-col items-end gap-1.5">
        {(prompt.files?.length ?? 0) > 0 && <FileStrip files={prompt.files ?? []} />}
        {sessionId !== undefined && (prompt.images ?? 0) > 0 && <PromptImages sessionId={sessionId} prompt={prompt} />}
        <div className={`min-w-0 rounded-[3px] border border-line2 bg-bubble px-3.5 py-2.5 ${prompt.text === '' && (prompt.images ?? 0) > 0 ? 'hidden' : ''}`}>
          <div ref={text} data-testid="prompt-text" className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${full ? '' : 'max-h-[5lh] overflow-hidden'}`}>
            <div ref={content}>
              {comments !== null ? <CommentBlocks comments={comments} /> : segmentsOf(prompt.text, prompt.pastes).map((segment, index) =>
                segment.kind === 'text' ? (
                  <span key={index}>
                    <MarkedText text={segment.text} marks={marks} at={segment.at} />
                  </span>
                ) : open.has(segment.id) ? (
                  <span key={index}>{segment.text}</span>
                ) : (
                  <button key={index} type="button" onClick={() => setOpen(new Set([...open, segment.id]))} className="paste-chip align-top leading-[18px]">
                    {pasteLabel(segment.id, segment.text)}
                  </button>
                ),
              )}
            </div>
          </div>
          {folds && !full && (
            <button type="button" onClick={() => setFull(true)} className="mt-1.5 font-mono text-[11.5px] text-acc2">
              Show the full Prompt
            </button>
          )}
        </div>
      </div>
      <div className="flex min-h-[22px] items-center gap-2 font-mono text-[11px] text-faint">
        <div data-testid="prompt-actions" className="flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <span data-testid="fork-place" className="contents">
            <ForkHere start={{ kind: 'prompt', uuid: prompt.id }} />
          </span>
          <span data-testid="rewind-place" className="contents">
            {rewind !== undefined && (
              <button
                type="button"
                aria-label="Rewind"
                title="Rewind"
                onClick={() => rewind(prompt.id)}
                className="flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text"
              >
                <Icon name="rewind" className="size-3" />
              </button>
            )}
          </span>
          <button
            type="button"
            aria-label="Copy"
            title="Copy"
            onClick={() => copyText(prompt.text)}
            className="flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text"
          >
            <Icon name="copy" className="size-3" />
          </button>
        </div>
        {prompt.time !== null && <Stamp iso={prompt.time} testId="prompt-time" />}
      </div>
    </div>
  );
});
