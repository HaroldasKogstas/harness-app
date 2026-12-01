import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Icon } from './icons.tsx';
import { requestMute } from './extensions.tsx';
import { maxMuteHours, muteHint, muteHours, muteLeft } from './mute.ts';
import { SessionMenu } from './SessionMenu.tsx';

const times = [
  { id: 'mute-15', label: '15 minutes', minutes: 15 },
  { id: 'mute-60', label: '1 hour', minutes: 60 },
  { id: 'mute-240', label: '4 hours', minutes: 240 },
] as const;

function HoursRow({ onMute }: { onMute(hours: number): void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const submit = (): void => {
    const hours = muteHours(text);
    if (hours === null) setBad(true);
    else onMute(hours);
  };
  return (
    <div className="flex flex-none items-center gap-2 py-1 pr-1 pl-2.5 whitespace-nowrap text-text">
      <span>Mute for</span>
      <input
        aria-label="Hours"
        inputMode="decimal"
        spellCheck={false}
        placeholder="8"
        title={`A number of hours above 0, up to ${maxMuteHours}`}
        aria-invalid={bad || undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setBad(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          submit();
        }}
        className="field h-7 w-16 px-2 text-right font-mono text-[12px]"
      />
      <span className="flex-1">hours</span>
      <button type="button" className="btn btn-secondary h-7 px-2.5" onClick={submit}>
        Mute
      </button>
    </div>
  );
}

export function MuteButton({ until }: { until: number | null }) {
  const [now, setNow] = useState(Date.now);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setNow(Date.now());
    if (until === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [until]);
  const left = until === null ? null : muteLeft(until, now);
  const openMenu = (event: MouseEvent): void => {
    event.preventDefault();
    const box = button.current?.getBoundingClientRect();
    setMenuAt(event.clientX === 0 && event.clientY === 0 && box !== undefined ? { x: box.left, y: box.bottom } : { x: event.clientX, y: event.clientY });
  };
  const mute = (minutes: number | null) => () => {
    requestMute({ minutes });
    return null;
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={until === null ? 'Mute sounds' : 'Turn sounds on'}
        title={muteHint(until, now)}
        aria-pressed={until !== null}
        onClick={() => requestMute(until === null ? { minutes: null } : 'off')}
        onContextMenu={openMenu}
        className={`btn btn-plain no-drag flex-none gap-1 ${left === null ? 'w-[34px] px-0' : 'px-2'} ${until === null ? '' : 'text-acc2'}`}
      >
        <Icon name={until === null ? 'speaker' : 'speakerOff'} />
        {left !== null && <span className="font-mono text-[11px]">{left}</span>}
      </button>
      {menuAt !== null && (
        <SessionMenu
          label="Mute sounds"
          at={menuAt}
          onClose={() => setMenuAt(null)}
          groups={[
            [
              ...times.map((time) => ({ id: time.id, label: time.label, run: mute(time.minutes) })),
              {
                id: 'mute-hours',
                label: 'Mute for hours',
                run: () => null,
                row: (
                  <HoursRow
                    onMute={(hours) => {
                      requestMute({ minutes: hours * 60 });
                      setMenuAt(null);
                    }}
                  />
                ),
              },
              { id: 'mute-on', label: 'Until I turn them on', run: mute(null) },
            ],
            ...(until === null
              ? []
              : [
                  [
                    {
                      id: 'mute-off',
                      label: 'Turn sounds on',
                      run: () => {
                        requestMute('off');
                        return null;
                      },
                    },
                  ],
                ]),
          ]}
        />
      )}
    </>
  );
}
