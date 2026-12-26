import { createContext, useContext, type MouseEvent } from 'react';
import type { ChatFocus, OpenAt, ToolDetail } from '@harness/protocol/chat';
import type { ChatRendererSpec, MenuEntry, TurnEndItemSpec } from '@harness/extension-api';
import type { ForkStart } from '@harness/protocol/launch';
import type { TranscriptView } from '@harness/protocol/settings';
import type { MenuCommand } from '../SlashMenu.tsx';
import type { Point } from './rowMenu.ts';

export type FileActions = {
  previewHeight: number;
  pathPreviews?: boolean;
  resize(step: 'bigger' | 'smaller'): void;
  open(path: string, line?: number, folder?: boolean): void;
  program(path: string): void;
  show(path: string): void;
  save?(path: string): void;
  menu(path: string, at: { x: number; y: number }, kind: { image: boolean; preview: boolean; isFolder?: boolean; line?: number }): void;
};

export type Folds = Map<string, { view: TranscriptView; open: boolean }>;

export type SignInState = 'ready' | 'running' | 'done' | 'sent';

export type SignInActions = { state(noticeId: string): SignInState; start(noticeId: string): void; resend(): void };

export type ChatActions = {
  output(toolUseId: string): Promise<string | null>;
  known?: { output(toolUseId: string): string | undefined; detail(toolUseId: string): ToolDetail | undefined };
  openSession(sessionId: string, options?: { newTab?: boolean; at?: OpenAt }): void;
  sessionMenu?: (sessionId: string, at: { x: number; y: number }) => void;
  fork?: (start: ForkStart, newTab: boolean) => void;
  sessionId?: string;
  renderers?: readonly ChatRendererSpec[];
  turnEnds?: ReadonlyArray<TurnEndItemSpec & { extension: string }>;
  turnDiff?: (turn: string) => void;
  detail?: (toolUseId: string) => Promise<ToolDetail | null>;
  load(part: number): void;
  focus: ChatFocus | null;
  view: TranscriptView;
  prompt?: { current: (() => void) | null };
  drop?: { current: ((files: File[]) => void) | null };
  page(direction: number): void;
  bound?(end: boolean): void;
  rewind?: (promptId: string) => void;
  toPrompt?: (row: string) => void;
  openMenu?: (label: string, at: Point, groups: MenuEntry[][]) => void;
  files?: FileActions;
  folds?: Folds;
  signIn?: SignInActions;
  markRead?: { notice: string; run: (() => void) | undefined; again?: (() => Promise<void>) | undefined };
  commands?: readonly MenuCommand[];
};

export const noChat: ChatActions = { output: async () => null, openSession: () => {}, load: () => {}, focus: null, view: 'normal', page: () => {} };

export const ChatContext = createContext<ChatActions>(noChat);

export function useSessionLink(): (sessionId: string, at?: OpenAt) => { onClick(event: MouseEvent): void; onMouseDown(event: MouseEvent): void; onAuxClick(event: MouseEvent): void; onContextMenu(event: MouseEvent): void } {
  const { openSession, sessionMenu } = useContext(ChatContext);
  return (sessionId, at) => ({
    onClick: (event) => openSession(sessionId, { newTab: event.ctrlKey, ...(at === undefined ? {} : { at }) }),
    onMouseDown: (event) => {
      if (event.button === 1) event.preventDefault();
    },
    onAuxClick: (event) => {
      if (event.button === 1) openSession(sessionId, { newTab: true, ...(at === undefined ? {} : { at }) });
    },
    onContextMenu: (event) => {
      if (sessionMenu === undefined) return;
      event.preventDefault();
      sessionMenu(sessionId, { x: event.clientX, y: event.clientY });
    },
  });
}
