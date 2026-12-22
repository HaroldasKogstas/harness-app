import { useRef, useState } from 'react';
import type { ClientMessage } from '@harness/protocol';
import type { FormOptions, FrameMessage, HostMessage, LeftFile } from '@harness/protocol/remote-frame';
import type { RemoteTabState } from '@harness/protocol/tabs';
import type { DraftLink } from '../drafts.ts';
import { createFormHost, typedInto, type FormHost, type FormToHost } from './formDraft.ts';
import { readAttachment, type AttachFile } from './useFormFrame.ts';

const leaveMs = 20_000;

type Form = { host: FormHost; typed: string; send: ((message: HostMessage) => void) | null; leaving: ReturnType<typeof setTimeout> | null };

export type FormHosts = {
  ready(tab: string, state: RemoteTabState, takes: boolean, send: (message: HostMessage) => void): void;
  closed(tab: string): void;
  typed(tab: string, text: string): void;
  typedOf(tab: string): string;
  hand(tab: string): string;
  take(tab: string, message: Extract<FrameMessage, { type: 'harness-remote-draft' | 'harness-remote-file' | 'harness-remote-back' }>): void;
  back(tab: string): void;
  followed(tab: string): void;
  left(tab: string): readonly LeftFile[];
  leaving(tab: string): boolean;
  older(device: string): boolean;
};

export type FormSource = { drafts: DraftLink; attach: AttachFile; post(message: ClientMessage): void; notice(owner: string, text: string): void; options(form: string): FormOptions | undefined; nameOf(device: string): string };

const why = (file: LeftFile): string => file.why.replace(/\.$/, '');

export function useFormHosts(source: FormSource): FormHosts {
  const latest = useRef(source);
  latest.current = source;
  const forms = useRef(new Map<string, Form>());
  const states = useRef(new Map<string, RemoteTabState>());
  const [, redraw] = useState(0);
  const [olderDevices, setOlder] = useState<ReadonlySet<string>>(new Set());
  const again = (): void => redraw((count) => count + 1);

  const formOf = (tab: string): Form => {
    const known = forms.current.get(tab);
    if (known !== undefined) return known;
    const owner = `tab:${tab}`;
    const form: Form = {
      host: createFormHost({
        load: () => latest.current.drafts.load(owner),
        now: () => latest.current.drafts.known(owner),
        form: () => latest.current.options(states.current.get(tab)?.form ?? ''),
        save: (draft) => latest.current.drafts.put(owner, draft),
        attach: (file) => latest.current.attach(owner, file),
        read: (file) => readAttachment(owner, file),
        send: (message) => form.send?.(message),
        changed: again,
      }),
      typed: '',
      send: null,
      leaving: null,
    };
    forms.current.set(tab, form);
    return form;
  };

  const keepTyped = async (tab: string, form: Form): Promise<void> => {
    const { typed } = form;
    form.typed = '';
    const { drafts } = latest.current;
    if (typed !== '') drafts.put(`tab:${tab}`, typedInto(await drafts.load(`tab:${tab}`), typed));
  };

  const leave = async (tab: string): Promise<void> => {
    const form = forms.current.get(tab);
    if (form?.leaving != null) clearTimeout(form.leaving);
    if (form !== undefined) {
      await form.host.settled();
      await keepTyped(tab, form);
    }
    latest.current.post({ type: 'history', to: 'back', tab });
    const device = latest.current.nameOf(states.current.get(tab)?.device ?? '');
    for (const file of form?.host.left() ?? []) if (!file.here) latest.current.notice(`tab:${tab}`, `${file.name} stays on ${device}: ${why(file)}.`);
    forms.current.delete(tab);
    again();
  };

  return {
    ready(tab, state, takes, send) {
      const form = formOf(tab);
      states.current.set(tab, state);
      form.send = takes ? send : null;
      void (takes ? Promise.resolve() : keepTyped(tab, form)).then(() => form.host.open(takes)).then((answer) => {
        if (answer !== 'cannot') return;
        const name = latest.current.nameOf(state.device);
        forms.current.delete(tab);
        setOlder((current) => new Set([...current, state.device]));
        latest.current.notice(`tab:${tab}`, `${name} runs an older Harness that cannot take your text and your files, so they stay here. Its New Session page is open in a new Tab.`);
        latest.current.post({ type: 'history', to: 'back', tab });
        latest.current.post({ type: 'open-remote', device: state.device, view: 'page', page: 'new-session', ...(state.folder === undefined ? {} : { folder: state.folder }) });
      });
    },
    closed(tab) {
      const form = forms.current.get(tab);
      if (form !== undefined) form.send = null;
    },
    typed(tab, text) {
      formOf(tab).typed = text;
    },
    typedOf: (tab) => forms.current.get(tab)?.typed ?? '',
    hand(tab) {
      const form = forms.current.get(tab);
      const typed = form?.typed ?? '';
      if (form !== undefined) form.typed = '';
      return typed;
    },
    take(tab, message) {
      if (message.type === 'harness-remote-back') void leave(tab);
      else formOf(tab).host.take(message satisfies FormToHost);
    },
    back(tab) {
      const form = forms.current.get(tab);
      if (form?.send == null) return void leave(tab);
      if (form.leaving !== null) return;
      form.leaving = setTimeout(() => void leave(tab), leaveMs);
      form.send({ type: 'harness-host-back' });
      again();
    },
    followed(tab) {
      const form = forms.current.get(tab);
      if (form === undefined) return;
      void form.host.followed();
      forms.current.delete(tab);
    },
    left: (tab) => (forms.current.get(tab)?.host.left() ?? []).filter((file) => file.here),
    leaving: (tab) => forms.current.get(tab)?.leaving != null,
    older: (device) => olderDevices.has(device),
  };
}
