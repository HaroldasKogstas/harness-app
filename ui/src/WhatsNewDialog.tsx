import type { ChangeSection, WhatsNew } from '@harness/protocol/changelog';
import { dayWithYear } from '@harness/protocol/when';
import { Dialog } from './Dialog.tsx';

function Line({ text }: { text: string }) {
  return (
    <li className="list-disc">
      {text.split('`').map((part, index) =>
        index % 2 === 1 ? (
          <code key={index} className="rounded-[2px] bg-well px-1 font-mono text-[12px] text-text">
            {part}
          </code>
        ) : (
          part
        ),
      )}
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
          {group.name !== null && <span className="font-mono text-[11px] text-muted uppercase">{group.name}</span>}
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
  return (
    <Dialog
      title={`What's new in Harness ${whatsNew.version}`}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" autoFocus onClick={onClose}>
          Close
        </button>
      }
    >
      <div data-testid="whats-new-list" className="flex min-h-0 flex-col gap-4 overflow-y-auto">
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
