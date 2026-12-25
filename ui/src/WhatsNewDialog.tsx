import { useEffect, useRef } from 'react';
import type { ChangeSection, WhatsNew } from '@harness/protocol/changelog';
import { dayWithYear } from '@harness/protocol/when';
import { Dialog } from './Dialog.tsx';

const firstSentence = /^.*?[.!?](?=\s|$)/s;

function Words({ text }: { text: string }) {
  return text.split('`').map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className="rounded-[2px] bg-well px-1 font-mono text-sm text-text">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

function Line({ text }: { text: string }) {
  const first = firstSentence.exec(text)?.[0] ?? text;
  return (
    <li className="list-disc">
      <Words text={first} />
      <span className="text-muted">
        <Words text={text.slice(first.length)} />
      </span>
    </li>
  );
}

function Section({ section, head }: { section: ChangeSection; head: boolean }) {
  return (
    <section data-testid="whats-new-section" className="flex flex-col gap-2">
      {head && (
        <h3 className="font-semibold">
          {section.version}
          {section.date !== null && <span className="font-normal text-muted"> · {dayWithYear(section.date) || section.date}</span>}
        </h3>
      )}
      {section.groups.map((group, index) => (
        <div key={index} className="flex flex-col gap-1">
          {group.name !== null && <span className="font-mono text-xs text-muted uppercase">{group.name}</span>}
          <ul className="flex flex-col gap-1 pl-5">
            {group.lines.map((line, at) => (
              <Line key={at} text={line} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function WhatsNewDialog({ whatsNew, notes, onClose }: { whatsNew: WhatsNew; notes: string | undefined; onClose(): void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => list.current?.focus(), []);
  return (
    <Dialog
      title={`What's new in Harness ${whatsNew.version}`}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div ref={list} role="region" aria-label="Changes" tabIndex={0} data-testid="whats-new-list" className="flex min-h-0 flex-col gap-4 overflow-y-auto outline-none">
        {whatsNew.sections.map((section) => (
          <Section key={section.version} section={section} head={whatsNew.sections.length > 1} />
        ))}
      </div>
      {notes !== undefined && (
        <a href={notes} target="_blank" rel="noreferrer" data-testid="whats-new-changelog" className="self-start text-acc2 hover:underline">
          Full changelog on GitHub
        </a>
      )}
    </Dialog>
  );
}
