import { Component, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ChatToolCall, ToolDetail } from '@harness/protocol/chat';
import type { ChatRendererProps, ChatRendererSpec, ChatToolView } from '@harness/extension-api';
import { ChatContext } from './context.ts';
import { Wait } from '../Wait.tsx';

export const rendersTool = (renderer: Pick<ChatRendererSpec, 'tools'>, name: string): boolean =>
  renderer.tools.some((tool) => (tool.endsWith('*') ? name.startsWith(tool.slice(0, -1)) : tool === name));

class Quiet extends Component<{ fallback?: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}

function viewOf(call: ChatToolCall): ChatToolView {
  const lane = call.subagent === null ? null : (({ tools: _tools, ...rest }) => rest)(call.subagent);
  return { id: call.id, name: call.name, label: call.label, argument: call.argument, result: call.result, error: call.error, images: call.images ?? 0, subagent: lane };
}

type Toggle = { open: boolean; onToggle(): void };

const noDetail: ToolDetail = { input: {}, result: null, error: false, meta: null, files: [] };

export function useRenderers(call: ChatToolCall) {
  const { renderers = [], detail, known, sessionId } = useContext(ChatContext);
  const view = viewOf(call);
  const mine = renderers.filter((renderer) => rendersTool(renderer, call.name) && (renderer.when?.(view) ?? true));
  const [shown, setShown] = useState<ToolDetail | null>(() => (call.result === null ? null : (known?.detail(call.id) ?? null)));
  const [answered, setAnswered] = useState(shown !== null);
  const asked = useRef<string | null>(shown === null ? null : `${call.id}\n${call.result ?? ''}`);
  const wanted = mine.some((renderer) => renderer.detail !== false) && detail !== undefined && sessionId !== undefined;
  useEffect(() => {
    const ask = `${call.id}\n${call.result ?? ''}`;
    if (!wanted || asked.current === ask) return;
    asked.current = ask;
    setAnswered(false);
    void detail(call.id)
      .then(setShown, () => setShown(null))
      .finally(() => setAnswered(true));
  }, [wanted, detail, call.id, call.result]);
  const propsOf = (renderer: ChatRendererSpec): Omit<ChatRendererProps, keyof Toggle> | null => {
    if (sessionId === undefined) return null;
    if (renderer.detail === false) return { sessionId, call: view, detail: noDetail };
    return wanted && shown !== null ? { sessionId, call: view, detail: shown } : null;
  };
  const line = mine.find((renderer) => renderer.line === true);
  const lineProps = line === undefined ? null : propsOf(line);
  const rest = mine
    .filter((renderer) => renderer.line !== true)
    .flatMap((renderer) => {
      const props = propsOf(renderer);
      return props === null ? [] : [{ renderer, props }];
    });
  const waiting = wanted && !answered && shown === null && mine.some((renderer) => renderer.line !== true && renderer.detail !== false);
  return { line: lineProps === null ? undefined : line, lineProps, rest, waiting };
}

export function InputRenderers({ id, name, input, fallback }: { id: string; name: string; input: Record<string, unknown>; fallback: ReactNode }) {
  const { renderers = [], sessionId } = useContext(ChatContext);
  const call: ChatToolView = { id, name, label: name, argument: '', result: null, error: false, images: 0, subagent: null };
  const mine = renderers.filter((renderer) => renderer.line !== true && rendersTool(renderer, name) && (renderer.when?.(call) ?? true));
  if (sessionId === undefined || mine.length === 0) return fallback;
  return mine.map(({ id: key, component: Renderer }) => (
    <Quiet key={key} fallback={fallback}>
      <div data-renderer={key}>
        <Renderer sessionId={sessionId} call={call} detail={{ ...noDetail, input }} open onToggle={() => {}} />
      </div>
    </Quiet>
  ));
}

export function ToolLine({ renderers, fallback, ...toggle }: { renderers: ReturnType<typeof useRenderers>; fallback: ReactNode } & Toggle) {
  const { line, lineProps: props } = renderers;
  if (line === undefined || props === null) return fallback;
  const Renderer = line.component;
  return (
    <Quiet key={line.id} fallback={fallback}>
      <div data-renderer={line.id}>
        <Renderer {...props} {...toggle} />
      </div>
    </Quiet>
  );
}

export function ToolRenderers({ renderers, ...toggle }: { renderers: ReturnType<typeof useRenderers> } & Toggle) {
  const { rest, waiting } = renderers;
  return (
    <>
      {waiting && <Wait text="Reading the details of the tool call…" className="px-3 py-1.5 text-[12.5px]" />}
      {rest.map(({ renderer: { id, component: Renderer }, props }) => (
        <Quiet key={id}>
          <div data-renderer={id}>
            <Renderer {...props} {...toggle} />
          </div>
        </Quiet>
      ))}
    </>
  );
}
