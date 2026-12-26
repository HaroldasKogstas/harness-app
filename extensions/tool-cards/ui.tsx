import { useEffect, useState } from 'react';
import { defineUi, elapsed, type ChatRendererProps } from '@harness/extension-api';
import { Admin } from './admin.tsx';
import { barWidth, cardOf, diffOf, laneText, newFileLines, sizeText, sourcesOf } from './parts.ts';
import { shared } from './shared.ts';

const foldAfter = 12;
const lineClass = { add: 'bg-green/10 text-green', remove: 'bg-red/7 text-red', same: 'text-muted' } as const;
const sign = { add: '+', remove: '−', same: ' ' } as const;

function LiveTime({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span data-testid="lane-time">{` · ${elapsed(Math.max(0, now - since))}`}</span>;
}

export default defineUi(shared, (api) => {
  function Diff({ sessionId, call, detail }: ChatRendererProps) {
    const [all, setAll] = useState(false);
    const diff = detail.error ? null : diffOf(call.name, detail);
    if (diff === null || diff.lines.length === 0) return null;
    const limit = diff.created ? newFileLines : foldAfter;
    const shown = all || diff.lines.length <= limit ? diff.lines : diff.lines.slice(0, limit);
    return (
      <div data-testid="inline-diff" className="mx-3 mb-1.5 overflow-hidden rounded-[3px] bg-well font-mono text-sm leading-[1.55]">
        <button
          type="button"
          aria-label={`Open ${diff.file} in the Turn diff`}
          onClick={() => void api.runCommand('diff-review.open-file', { sessionId, args: JSON.stringify({ toolUseId: call.id, file: diff.file }) })}
          className="block w-full text-left"
        >
          {shown.map((line, index) => (
            <span key={index} data-kind={line.kind} className={`grid grid-cols-[40px_18px_minmax(0,1fr)] pr-3 ${lineClass[line.kind]}`}>
              <span className="text-right text-faint">{line.new ?? line.old ?? ''}</span>
              <span className="pl-2">{sign[line.kind]}</span>
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span>
            </span>
          ))}
        </button>
        {shown.length < diff.lines.length && (
          <button type="button" aria-expanded={false} onClick={() => setAll(true)} className="w-full px-3 py-1.5 text-left font-sans text-sm leading-4 text-acc2 hover:underline">
            {`Show all ${diff.lines.length} lines`}
          </button>
        )}
      </div>
    );
  }

  function Images({ call, detail }: ChatRendererProps) {
    const images = (detail.result ?? []).flatMap((part, index) => (part.kind === 'image' ? [{ src: part.src, name: `${call.label} image ${index + 1}` }] : []));
    const file = call.name === 'Read' && images.length === 1 && typeof detail.input.file_path === 'string' ? detail.input.file_path : null;
    if (images.length === 0) return null;
    return (
      <div data-testid="tool-images" className="flex flex-wrap gap-2 px-3 pt-0.5 pb-2">
        {images.map((image) => (
          <api.Picture key={image.src} src={image.src} name={file === null ? image.name : (file.split(/[\\/]/).at(-1) ?? file)} height={80} {...(file === null ? {} : { path: file })} />
        ))}
      </div>
    );
  }

  function Sources({ call, detail }: ChatRendererProps) {
    const sources = sourcesOf(call.name, detail);
    if (sources.length === 0) return null;
    return (
      <ul data-testid="web-sources" className="flex flex-col gap-0.5 pr-3 pb-2 pl-9 text-sm">
        {sources.map((source) => (
          <li key={source.url} className="flex min-w-0 items-baseline gap-2">
            <a href={source.url} target="_blank" rel="noreferrer" className="truncate text-acc2 hover:underline">
              {source.title}
            </a>
            <span className="font-mono text-xs text-faint">{URL.canParse(source.url) ? new URL(source.url).hostname : ''}</span>
          </li>
        ))}
      </ul>
    );
  }

  function Files({ detail }: ChatRendererProps) {
    const opens = api.useOpensFiles();
    if (detail.files.length === 0) return null;
    return (
      <div data-testid="sent-files" className="flex flex-col gap-2 px-3 pt-0.5 pb-2">
        {detail.files.map((file) => (
          <div key={file.path} data-testid="file-card" className="flex flex-col gap-2 rounded-[3px] border border-line2 bg-field p-2">
            <div className="flex items-center gap-2.5 text-base">
              {file.mime.startsWith('image/') && <api.Picture src={file.src} name={file.name} height={48} path={file.path} />}
              <b className="min-w-0 flex-1 truncate font-semibold text-text">{file.name}</b>
              <span className="font-mono text-xs text-faint">{sizeText(file.size)}</span>
              {opens ? (
                <>
                  <button type="button" onClick={() => api.openPath(file.path)} className="btn btn-secondary">
                    Open
                  </button>
                  <button type="button" onClick={() => api.showInExplorer(file.path)} className="btn btn-secondary">
                    Show in Explorer
                  </button>
                </>
              ) : (
                <a href={file.src} download={file.name} className="btn btn-secondary">
                  Save
                </a>
              )}
            </div>
            {file.mime.startsWith('audio/') && <api.AudioPlayer src={file.src} name={file.name} />}
          </div>
        ))}
      </div>
    );
  }

  function Card({ call, detail }: ChatRendererProps) {
    const card = cardOf(call.name, detail);
    return (
      <div data-testid="tool-card" className="mx-3 mb-1.5 flex flex-col gap-1 rounded-[3px] bg-well px-3 py-2 text-base text-muted">
        <b className="font-semibold text-text">{card.title}</b>
        {card.lines.map((line, index) => (
          <span key={index} className="truncate">
            {line}
          </span>
        ))}
        {card.link !== null && (
          <a href={card.link} target="_blank" rel="noreferrer" className="truncate text-acc2 hover:underline">
            {card.link}
          </a>
        )}
      </div>
    );
  }

  function Lane({ call, open, onToggle }: ChatRendererProps) {
    const lane = call.subagent;
    if (lane === null) return null;
    const text = laneText(lane);
    return (
      <div className={`@container ${call.error || lane.ended === 'failed' ? 'text-red' : ''}`}>
        <button
          type="button"
          data-testid="subagent-lane"
          aria-expanded={open}
          onClick={onToggle}
          className="grid min-h-8 w-full grid-cols-[16px_minmax(0,1fr)] items-center gap-x-2 px-3 py-1 text-left text-base @lg:grid-cols-[16px_minmax(0,1fr)_100px_64px_minmax(180px,auto)] @lg:py-0"
        >
          <span className="grid place-items-center">
            {lane.running ? (
              <i data-testid="lane-live" className="size-2 rounded-full bg-acc" />
            ) : lane.ended !== undefined || call.error ? (
              <span data-testid="lane-ended" title={lane.ended === 'stopped' ? 'Stopped' : 'Failed'} className="text-sm">
                {lane.ended === 'stopped' ? '–' : '✕'}
              </span>
            ) : (
              <span data-testid="lane-done" className="text-sm text-green">✓</span>
            )}
          </span>
          <span title={lane.name} className="truncate font-semibold">
            {lane.name}
          </span>
          <span className="col-start-2 flex min-w-0 font-mono text-xs text-faint @lg:contents">
            <span className="order-2 min-w-0 truncate @lg:order-none @lg:max-w-[16ch]">{lane.type ?? ''}</span>
            {lane.type !== null && <span className="order-1 flex-none whitespace-pre @lg:hidden"> · </span>}
            <span className="hidden h-1.5 overflow-hidden rounded-[1px] bg-raised @lg:block">
              <i data-testid="lane-bar" className={`block h-full ${lane.running ? 'bg-acc' : 'bg-line2'}`} style={{ width: `${barWidth(lane.uses)}%` }} />
            </span>
            <span className="flex-none whitespace-nowrap @lg:text-right">
              {text.uses} ·{' '}
              <span data-testid="lane-tokens" title={text.context}>
                {text.tokens}
              </span>
              {lane.since !== undefined ? <LiveTime since={lane.since} /> : text.time === null ? '' : ` · ${text.time}`}
            </span>
          </span>
        </button>
        {lane.running && lane.now !== null && (
          <div data-testid="lane-now" className="truncate pb-1.5 pl-9 text-sm text-muted">
            {`now: ${lane.now}`}
          </div>
        )}
      </div>
    );
  }

  return {
    chatRenderers: [
      { id: 'lanes', tools: ['Agent', 'Task', 'Workflow'], when: (call) => call.subagent !== null, line: true, detail: false, component: Lane },
      { id: 'diff', tools: ['Edit', 'Write', 'MultiEdit'], component: Diff },
      { id: 'images', tools: ['*'], when: (call) => call.images > 0, component: Images },
      { id: 'sources', tools: ['WebSearch', 'WebFetch'], component: Sources },
      { id: 'files', tools: ['SendUserFile'], component: Files },
      { id: 'admin', tools: ['mcp__harness__run_as_admin'], component: Admin },
      { id: 'cards', tools: ['Artifact', 'ReportFindings', 'Workflow', 'Monitor'], component: Card },
    ],
  };
});
