import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClientMessage } from '@harness/protocol';
import type { Draft, FilePart } from '@harness/protocol/draft';
import type { FormOptions } from '@harness/protocol/remote-frame';
import { newSessionStateOf } from '@harness/protocol/launch';
import { tabKind, type TabsState } from '@harness/protocol/tabs';
import { remote } from '../bridge.ts';
import type { DraftLink } from '../drafts.ts';
import { saveDrafts } from '../PromptBox.tsx';
import { createFormFrame, type FormFrame } from './formDraft.ts';
import { frameLink } from './frameLink.ts';

export type AttachFile = (owner: string, file: { name: string; mime: string; data: ArrayBuffer }) => Promise<{ part: FilePart | null; error: string | null }>;

export async function readAttachment(owner: string, file: FilePart): Promise<ArrayBuffer | null> {
  const answer = await fetch(`/attachment?${new URLSearchParams({ path: file.path, owner }).toString()}`, { signal: AbortSignal.timeout(15_000) });
  return answer.ok ? answer.arrayBuffer() : null;
}

const formId = remote?.view === 'page' && remote.page === 'new-session' ? (remote.form ?? null) : null;

function ownerOf(tabs: TabsState | null): string | null {
  const active = tabs?.tabs.find((tab) => tab.id === tabs.active);
  if (formId === null || active === undefined || tabKind(active) !== 'new-session') return null;
  return newSessionStateOf(active.page?.state).folder === null ? null : `tab:${active.id}`;
}

export function useFormFrame(tabs: TabsState | null, drafts: DraftLink, changed: { current: (owner: string) => void }, attach: AttachFile, post: (message: ClientMessage) => void): { waiting: number; sent(draft: Draft): void } {
  const [waiting, setWaiting] = useState(0);
  const owner = ownerOf(tabs);
  const latest = useRef({ owner, attach, post });
  latest.current = { owner, attach, post };
  const [options, setOptions] = useState<FormOptions | null>(null);
  const frame = useMemo<FormFrame | null>(() => {
    if (formId === null || frameLink === null) return null;
    const link = frameLink;
    const key = `harness-form-${formId}`;
    const made = createFormFrame({
      current: () => (latest.current.owner === null ? null : drafts.known(latest.current.owner)),
      set: (draft) => latest.current.owner !== null && drafts.put(latest.current.owner, draft),
      append: (files) => {
        saveDrafts();
        if (latest.current.owner !== null) drafts.append(latest.current.owner, files);
      },
      attach: (file) => (latest.current.owner === null ? Promise.resolve({ part: null, error: 'the New Session page is closed' }) : latest.current.attach(latest.current.owner, file)),
      read: (file) => (latest.current.owner === null ? Promise.resolve(null) : readAttachment(latest.current.owner, file)),
      send: (message) => link.sendForm(message),
      changed: () => setWaiting(made.waiting()),
      store: { get: () => sessionStorage.getItem(key), set: (text) => sessionStorage.setItem(key, text) },
    });
    return made;
  }, [drafts]);
  useEffect(() => {
    if (frame === null || frameLink === null) return;
    changed.current = (at) => {
      if (at !== latest.current.owner) return;
      frame.ready();
      frame.edited();
    };
    frameLink.onForm({
      take: (message) => {
        if (message.type === 'harness-host-draft' && message.options !== undefined && sessionStorage.getItem(`harness-form-${formId}`) === null) setOptions(message.options);
        saveDrafts();
        frame.take(message);
      },
      flush: () => {
        saveDrafts();
        return frame.settled();
      },
      active: frame.active,
    });
    window.addEventListener('blur', saveDrafts);
    return () => window.removeEventListener('blur', saveDrafts);
  }, [frame, changed]);
  useEffect(() => frame?.ready(), [frame, owner]);
  useEffect(() => {
    const active = tabs?.tabs.find((tab) => tab.id === tabs.active);
    if (options === null || owner === null || active === undefined) return;
    setOptions(null);
    latest.current.post({ type: 'tab-page-state', tab: active.id, state: { ...newSessionStateOf(active.page?.state), ...options } });
  }, [options, owner, tabs]);
  return { waiting, sent: (draft) => frame?.sent(draft) };
}
