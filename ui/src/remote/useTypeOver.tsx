import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { HostMessage } from '@harness/protocol/remote-frame';
import { popupCount } from '../popups.ts';
import { editable, holding, takesNoText, typing } from '../typeAhead.ts';
import { frameFocusEvent } from './framePlace.tsx';

const handMs = 1000;

const boxMs = 5000;

type Props = { on: boolean; active: boolean; ready: boolean; session: string; device: string; frame: RefObject<HTMLIFrameElement | null>; send(message: HostMessage): void };

export type TypeOver = {
  field: ReactNode;
  typed: string;
  owns(element: Element | null): boolean;
  takeFocus(): void;
  loaded(takes: boolean, places: boolean): void;
  placed(session: string): void;
  boxed(session: string | undefined): void;
  applied(session: string): void;
};

export function useTypeOver({ on, active, ready, session, device, frame, send }: Props): TypeOver {
  const [handedTo, setHandedTo] = useState<string | null>(null);
  const [boxOf, setBoxOf] = useState<string | null>(null);
  const text = useRef('');
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const frameAt = useRef<string | null>(null);
  const waiting = useRef<{ session: string; text: string }[]>([]);
  const give = useRef<(() => void) | null>(null);
  const latest = useRef({ ready, session, send });
  latest.current = { ready, session, send };
  const handed = !on || handedTo === session;
  const boxed = boxOf === session;
  const typesHere = active && !handed;
  const takesKeys = active && ready && handed;
  const clearText = (): void => {
    text.current = '';
    setTyped('');
    if (field.current !== null) field.current.value = '';
  };
  const handText = (rest: boolean, owner = session): void => {
    const typed = text.current;
    clearText();
    if (typed !== '' || !rest) latest.current.send({ type: 'harness-host-typed', text: typed, rest, session: owner });
  };
  const takeFocus = (): void => {
    if (!latest.current.ready) return;
    latest.current.send({ type: 'harness-remote-focus' });
    frame.current?.focus();
  };
  useEffect(
    () => () => {
      if (text.current === '') return;
      if (latest.current.ready) return handText(false, session);
      waiting.current.push({ session, text: text.current });
      clearText();
    },
    [session],
  );
  useEffect(() => {
    if (active || !on || !ready || !boxed) return;
    if (text.current !== '') handText(false);
    setHandedTo(session);
  }, [active, on, ready, boxed, session]);
  useEffect(() => {
    const box = field.current;
    if (!typesHere || box === null) return;
    box.setSelectionRange(box.value.length, box.value.length);
    if (!editable(document.activeElement) && popupCount() === 0) box.focus();
  }, [typesHere, session]);
  useEffect(() => {
    if (!typesHere) return;
    const typedNowhere = (event: KeyboardEvent): void => {
      if (takesNoText(event.target) && typing(event) && event.key !== ' ' && popupCount() === 0) field.current?.focus();
    };
    const focusField = (): void => field.current?.focus();
    window.addEventListener('keydown', typedNowhere, true);
    window.addEventListener(frameFocusEvent, focusField);
    return () => {
      window.removeEventListener('keydown', typedNowhere, true);
      window.removeEventListener(frameFocusEvent, focusField);
    };
  }, [typesHere]);
  useEffect(() => {
    if (!ready || handed || boxed) return;
    const timer = setTimeout(() => setBoxOf(session), boxMs);
    return () => clearTimeout(timer);
  }, [ready, handed, boxed, session]);
  useEffect(() => {
    if (!typesHere || !boxed || !ready) return;
    handText(false);
    if (document.activeElement !== field.current) return setHandedTo(session);
    const hand = (): void => {
      handText(true);
      takeFocus();
      setHandedTo(session);
    };
    give.current = hand;
    const timer = setTimeout(hand, handMs);
    return () => {
      clearTimeout(timer);
      give.current = null;
    };
  }, [typesHere, boxed, ready, session]);
  const tookBefore = useRef(false);
  useEffect(() => {
    const late = !tookBefore.current;
    tookBefore.current = ready && handed;
    if (!takesKeys) return;
    if (on && holding()) return setHandedTo(null);
    const at = document.activeElement;
    if (at !== frame.current && !(late && at !== field.current && (editable(at) || popupCount() > 0))) takeFocus();
  }, [takesKeys, ready, handed]);
  useEffect(() => {
    if (!takesKeys) return;
    const typedOutside = (event: KeyboardEvent): void => {
      const nowhere = takesNoText(event.target) && event.key !== ' ' && popupCount() === 0 && document.getSelection()?.isCollapsed !== false;
      if (event.defaultPrevented || !typing(event) || !(nowhere || event.target === frame.current)) return;
      event.preventDefault();
      latest.current.send({ type: 'harness-host-typed', text: event.key, rest: true, session: latest.current.session });
      if (nowhere) takeFocus();
    };
    window.addEventListener(frameFocusEvent, takeFocus);
    if (on) window.addEventListener('keydown', typedOutside);
    return () => {
      window.removeEventListener(frameFocusEvent, takeFocus);
      window.removeEventListener('keydown', typedOutside);
    };
  }, [takesKeys, on]);
  const leave = (): void => {
    if (!boxed || !ready) return;
    handText(true);
    setHandedTo(session);
  };
  return {
    field: typesHere && <textarea key={session} ref={field} aria-label={`Prompt for ${device}`} tabIndex={-1} className="sr-only" defaultValue={text.current} onChange={(event) => setTyped((text.current = event.target.value))} onBlur={leave} onKeyDown={(event) => event.key === 'Enter' && !event.shiftKey && event.preventDefault()} />,
    typed,
    owns: (element) => element !== null && element === field.current,
    takeFocus,
    loaded(takes, places) {
      frameAt.current = null;
      setBoxOf(null);
      setHandedTo(takes ? null : latest.current.session);
      for (const left of waiting.current.splice(0)) if (places) latest.current.send({ type: 'harness-host-typed', text: left.text, rest: false, session: left.session });
    },
    placed(next) {
      if (frameAt.current === next) return;
      frameAt.current = next;
      setBoxOf((current) => (current === next ? current : null));
      setHandedTo(null);
    },
    boxed(of) {
      const { current: at } = frameAt;
      if (of === undefined || at === null || of === at) setBoxOf(of ?? at ?? latest.current.session);
    },
    applied(of) {
      if (of === latest.current.session) give.current?.();
    },
  };
}
