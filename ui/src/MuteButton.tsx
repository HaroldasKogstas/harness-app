import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Icon } from './icons.tsx';
import { requestMute } from './extensions.tsx';
import { muteHint, muteLeft } from './mute.ts';
import { SessionMenu } from './SessionMenu.tsx';

const times = [
  { id: 'mute-15', label: '15 minutes', minutes: 15 },
  { id: 'mute-60', label: '1 hour', minutes: 60 },
  { id: 'mute-240', label: '4 hours', minutes: 240 },
  { id: 'mute-on', label: 'Until I turn them on', minutes: null },
] as const;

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
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={until === null ? 'Mute sounds' : 'Turn sounds on'}
        title={muteHint(until, now)}
        aria-pressed={until !== null}
        onClick={() => requestMute(until === null ? { minutes: 60 } : 'off')}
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
            times.map((time) => ({
              id: time.id,
              label: time.label,
              run: () => {
                requestMute({ minutes: time.minutes });
                return null;
              },
            })),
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
