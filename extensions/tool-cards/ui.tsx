import { useState } from 'react';
import { defineUi, type ChatRendererProps } from '@harness/extension-api';
import { barWidth, cardOf, diffOf, laneText, newFileLines, sizeText, sourcesOf } from './parts.ts';
import { shared } from './shared.ts';

const foldAfter = 12;
const lineClass = { add: 'bg-green/10 text-green', remove: 'bg-red/7 text-red', same: 'text-muted' } as const;
const sign = { add: '+', remove: '−', same: ' ' } as const;

export default defineUi(shared, (api) => {
  function Diff({ sessionId, call, detail }: ChatRendererProps) {
    const [all, setAll] = useState(false);
    const diff = detail.error ? null : diffOf(call.name, detail);
    if (diff === null || diff.lines.length === 0) return null;
    const limit = diff.created ? newFileLines : foldAfter;
    const shown = all || diff.lines.length <= limit ? diff.lines : diff.lines.slice(0, limit);
    return (
      <div data-testid="inline-diff" className="border-t border-line bg-well font-mono text-xs leading-[1.55]">
        <button
          type="button"
          aria-label={`Open ${diff.file} in the Turn diff`}
          onClick={() => void api.runCommand('diff-review.open-file', { sessionId, args: JSON.stringify({ toolUseId: call.id, file: diff.file }) })}
          className="block w-full text-left"
        >
          {shown.map((line, index) => (
            <span key={index} data-kind={line.kind} className={`grid grid-cols-[40px_40px_14px_minmax(0,1fr)] px-2 ${lineClass[line.kind]}`}>
              <span className="text-right text-faint">{line.old ?? ''}</span>
              <span className="text-right text-faint">{line.new ?? ''}</span>
              <span className="pl-1">{sign[line.kind]}</span>
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span>
            </span>
          ))}
        </button>
        {shown.length < diff.lines.length && (
          <button type="button" onClick={() => setAll(true)} className="w-full border-t border-line px-3 py-1 text-left text-acc2 hover:underline">
            {`Show all ${diff.lines.length} lines`}
          </button>
        )}
      </div>
    );
  }

  function Images({ call, detail }: ChatRendererProps) {
    const images = (detail.result ?? []).flatMap((part, index) => (part.kind === 'image' ? [{ src: part.src, name: `${call.label} image ${index + 1}` }] : []));
    if (images.length === 0) return null;
    return (
      <div data-testid="tool-images" className="flex flex-wrap gap-2 border-t border-line px-3 py-2">
        {images.map((image, index) => (
          <button key={image.src} type="button" aria-label={`Open ${image.name}`} onClick={() => api.openImages(images, index)}>
            <img src={image.src} alt={image.name} loading="lazy" decoding="async" className="h-20 max-w-40 rounded-[3px] border border-line2 object-cover" />
          </button>
        ))}
      </div>
    );
  }

  function Sources({ call, detail }: ChatRendererProps) {
    const sources = sourcesOf(call.name, detail);
    if (sources.length === 0) return null;
    return (
      <ul data-testid="web-sources" className="flex flex-col gap-0.5 border-t border-line px-3 py-2 text-[12px]">
        {sources.map((source) => (
          <li key={source.url} className="flex min-w-0 gap-2">
            <a href={source.url} target="_blank" rel="noreferrer" className="truncate text-acc2 hover:underline">
              {source.title}
            </a>
            <span className="font-mono text-[11px] text-faint">{URL.canParse(source.url) ? new URL(source.url).hostname : ''}</span>
          </li>
        ))}
      </ul>
    );
  }

  function Files({ detail }: ChatRendererProps) {
    if (detail.files.length === 0) return null;
    return (
      <div data-testid="sent-files" className="flex flex-col gap-2 border-t border-line px-3 py-2">
        {detail.files.map((file) => (
          <div key={file.path} data-testid="file-card" className="flex flex-col gap-2 rounded-[3px] border border-line2 bg-field p-2">
            <div className="flex items-center gap-2.5 text-[12.5px]">
              {file.mime.startsWith('image/') && <img src={file.src} alt={file.name} loading="lazy" decoding="async" className="size-12 rounded-[2px] object-cover" />}
              <b className="min-w-0 flex-1 truncate font-semibold text-text">{file.name}</b>
              <span className="font-mono text-[11px] text-faint">{sizeText(file.size)}</span>
              <button type="button" onClick={() => api.openPath(file.path)} className="btn btn-secondary">
                Open
              </button>
              <button type="button" onClick={() => api.showInExplorer(file.path)} className="btn btn-secondary">
                Show in Explorer
              </button>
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
      <div data-testid="tool-card" className="flex flex-col gap-1 border-t border-line px-3 py-2 text-[12.5px] text-muted">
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
      <div className={call.error ? 'text-red' : ''}>
        <button
          type="button"
          data-testid="subagent-lane"
          aria-expanded={open}
          onClick={onToggle}
          className="grid min-h-8 w-full grid-cols-[16px_minmax(0,1fr)_auto_120px_auto] items-center gap-2.5 px-3 text-left text-[12.5px]"
        >
          <span className="grid place-items-center">
            {lane.running ? <i data-testid="lane-live" className="size-2 rounded-full bg-acc" /> : <span data-testid="lane-done" className="text-[12px] text-green">✓</span>}
          </span>
          <span className="truncate font-semibold">{lane.name}</span>
          <span className="max-w-[16ch] truncate font-mono text-[11px] text-faint">{lane.type ?? ''}</span>
          <span className="h-1.5 overflow-hidden rounded-[1px] bg-raised">
            <i data-testid="lane-bar" className={`block h-full ${lane.running ? 'bg-acc' : 'bg-line2'}`} style={{ width: `${barWidth(lane.uses)}%` }} />
          </span>
          <span className="text-right font-mono text-[11px] whitespace-nowrap text-faint">
            {text.uses} ·{' '}
            <span data-testid="lane-tokens" title={text.context}>
              {text.tokens}
            </span>
            {text.time === null ? '' : ` · ${text.time}`}
          </span>
        </button>
        {lane.running && lane.now !== null && (
          <div data-testid="lane-now" className="truncate pb-1.5 pl-[38px] font-mono text-[11.5px] text-muted">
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
      { id: 'cards', tools: ['Artifact', 'ReportFindings', 'Workflow', 'Monitor'], component: Card },
    ],
  };
});
