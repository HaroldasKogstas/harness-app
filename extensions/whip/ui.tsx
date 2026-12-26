import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { defineUi, type ChatHeaderItemProps } from '@harness/extension-api';
import { shared, whipMessages } from './shared.ts';
import { createCrackSound } from './sound.ts';
import { createStage, type Stage } from './stage.ts';
import type { Spot } from './whip.ts';

const wordMs = 1100;
const quickMs = 500;
const mostTurn = 7;

type Crack = Spot & { id: number; text: string | null; turn: number };

const spotOf = (event: { clientX: number; clientY: number }): Spot => ({ x: event.clientX, y: event.clientY });

const toMiddle = ({ x }: Spot): 1 | -1 => (x < window.innerWidth / 2 ? 1 : -1);

function middleOf(element: Element): Spot {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function isOver(element: Element | null, { x, y }: Spot): boolean {
  const box = element?.getBoundingClientRect();
  return box !== undefined && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

function messageAfter(messages: readonly string[], last: string | null): string | null {
  const said = messages.filter((message) => message.trim() !== '');
  const others = said.filter((message) => message !== last);
  const from = others.length > 0 ? others : said;
  return from[Math.floor(Math.random() * from.length)] ?? null;
}

function scrollBelow(event: ReactWheelEvent<HTMLElement>): void {
  if (event.ctrlKey) return;
  const { currentTarget: own, deltaX, deltaY } = event;
  const box = document.elementsFromPoint(event.clientX, event.clientY).find((part) => !own.contains(part) && part.scrollHeight > part.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(part).overflowY));
  if (box === undefined) return;
  box.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY }));
  box.scrollBy(deltaX, deltaY);
}

export default defineUi(shared, (api) => {
  function Whip({ sessionId, from, button, onClose }: { sessionId: string; from: Spot; button: RefObject<HTMLElement | null>; onClose(): void }) {
    const messages = api.useSetting('messages');
    const touch = api.useHandheld();
    const canvas = useRef<HTMLCanvasElement>(null);
    const stage = useRef<Stage | null>(null);
    const last = useRef<string | null>(null);
    const count = useRef(0);
    const pressed = useRef<{ at: number; x: number; count: number } | null>(null);
    const byMouse = useRef(true);
    const [away, setAway] = useState(false);
    const [cracks, setCracks] = useState<readonly Crack[]>([]);
    const crack = useRef<(place: Spot) => void>(() => {});
    crack.current = (place) => {
      const id = ++count.current;
      const text = messageAfter(messages, last.current);
      last.current = text;
      setCracks((now) => [...now, { ...place, id, text, turn: (Math.random() * 2 - 1) * mostTurn }]);
      window.setTimeout(() => setCracks((now) => now.filter((item) => item.id !== id)), wordMs);
      if (text === null) return;
      void api.send(sessionId, text).then((error) => {
        if (error === null) return;
        api.notice(error);
        onClose();
      });
    };
    api.usePopup(onClose);
    useLayoutEffect(() => {
      const sound = createCrackSound();
      const made = createStage(canvas.current as HTMLCanvasElement, from, (place) => {
        sound.crack(api.soundVolume());
        crack.current(place);
      });
      stage.current = made;
      return () => {
        made.stop();
        sound.close();
      };
    }, []);
    const press = (event: PointerEvent): void => {
      const spot = spotOf(event);
      byMouse.current = event.pointerType === 'mouse';
      if (event.button !== 0 || !event.isPrimary || isOver(button.current, spot)) return;
      if (event.pointerType !== 'touch') return stage.current?.lash(toMiddle(spot));
      pressed.current = { at: event.timeStamp, x: spot.x, count: count.current };
      stage.current?.enter(spot);
    };
    const release = (event: PointerEvent): void => {
      const start = pressed.current;
      pressed.current = null;
      if (start === null || event.timeStamp - start.at > quickMs || count.current !== start.count) return;
      const moved = event.clientX - start.x;
      stage.current?.lash(moved === 0 ? toMiddle(spotOf(event)) : moved > 0 ? 1 : -1);
    };
    return createPortal(
      <div
        data-testid="whip"
        className="no-drag fixed inset-0 z-[110] touch-none cursor-none overflow-hidden select-none"
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={press}
        onPointerMove={(event) => event.isPrimary && stage.current?.move(spotOf(event))}
        onPointerUp={release}
        onPointerEnter={(event) => {
          setAway(false);
          if (event.pointerType !== 'touch') stage.current?.enter(spotOf(event));
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'touch') return;
          setAway(true);
          stage.current?.leave();
        }}
        onWheel={scrollBelow}
        onClick={(event) => isOver(button.current, spotOf(event)) && onClose()}
        onContextMenu={(event) => {
          event.preventDefault();
          if (byMouse.current) onClose();
        }}
      >
        <div className="whip-bar">
          <span role="status">{touch ? 'Swipe or tap to crack the whip' : 'Flick or click to crack the whip'}</span>
          <button type="button" className="btn btn-secondary cursor-pointer" onPointerDown={(event) => event.stopPropagation()} onClick={onClose}>
            Put it away
            {!touch && <api.KeyHint action="menu.close" />}
          </button>
        </div>
        <canvas ref={canvas} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity ${away ? 'opacity-0 delay-300 duration-300' : ''}`} />
        {cracks.map(({ id, x, y, text, turn }) => (
          <span key={id} aria-hidden="true" className="whip-crack" style={{ '--x': `${x}px`, '--y': `${y}px`, '--turn': `${turn}deg` } as CSSProperties}>
            <span className="whip-flash" />
            {text !== null && (
              <span data-testid="whip-word" className="whip-word">
                {text}
              </span>
            )}
          </span>
        ))}
      </div>,
      document.body,
    );
  }

  function WhipItem({ sessionId }: ChatHeaderItemProps) {
    const phone = api.usePhone();
    const guard = api.useGuard(sessionId)('engine');
    const button = useRef<HTMLButtonElement>(null);
    const [from, setFrom] = useState<Spot | null>(null);
    const close = (): void => setFrom(null);
    useEffect(close, [sessionId, guard.on]);
    return (
      <>
        {phone ? (
          <api.PhoneMenu items={[{ id: 'whip', label: 'Whip', icon: <api.Icon name="whip" />, ...(guard.on ? {} : { off: guard.reason }), run: () => setFrom(middleOf(document.body)) }]} />
        ) : (
          <button
            ref={button}
            type="button"
            aria-label="Whip"
            aria-pressed={from !== null}
            disabled={!guard.on}
            title={guard.on ? 'Take the whip\nEach crack tells Claude to work faster' : guard.reason}
            onClick={(event) => (from === null ? setFrom(event.detail === 0 ? middleOf(event.currentTarget) : spotOf(event)) : close())}
            className="grid size-7 flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text aria-pressed:bg-raised aria-pressed:text-text"
          >
            <api.Icon name="whip" className="size-3.5" />
          </button>
        )}
        {from !== null && guard.on && <Whip key={sessionId} sessionId={sessionId} from={from} button={button} onClose={close} />}
      </>
    );
  }

  function WhipSettings() {
    const messages = api.useSetting('messages');
    const same = (list: readonly string[]): boolean => JSON.stringify(list) === JSON.stringify(whipMessages);
    return (
      <api.SettingRow
        name="Whip messages"
        setting="messages"
        changed={!same(messages)}
        onReset={() => api.setSetting('messages', undefined)}
        note="One message per line. Each crack of the whip sends one of them to Claude."
        below={<api.LineList label="Whip messages" value={messages} onChange={(next) => api.setSetting('messages', same(next) ? undefined : next)} />}
      />
    );
  }

  return {
    chatHeaderItems: [{ id: 'whip', component: WhipItem }],
    settings: { title: 'Whip', line: 'What a crack of the whip tells Claude', group: 'work', names: ['Whip messages'], words: { 'Whip messages': 'faster lash crack phrases' }, component: WhipSettings },
  };
});
