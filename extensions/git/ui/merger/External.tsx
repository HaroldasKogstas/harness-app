import { useEffect, useRef, useState } from 'react';
import type { RegionProps } from '../Page.tsx';
import { errorText } from '../FileList.tsx';
import { waitTexts } from '../dialog/texts.ts';

type Ran = { code: number | null; resolved: boolean; error: string | null };

export function ExternalMerge({ region, path, tool: chosen, onClose, onEnd }: { region: RegionProps; path: string; tool?: string; onClose(): void; onEnd?(resolved: boolean): void }) {
  const { api } = region;
  const repo = region.page.repo ?? '';
  const tools = api.useSetting('externalMergeTools');
  const [tool, setTool] = useState<string | null>(chosen ?? tools[0]?.name ?? null);
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState<Ran | null>(null);
  const run = async (name: string): Promise<void> => {
    setRunning(true);
    setRan(null);
    try {
      const answer = await api.call('mergeToolRun', { repo, path, tool: name });
      setRan(answer);
      if (answer.error === null) onEnd?.(answer.resolved);
    } catch (error) {
      setRan({ code: null, resolved: false, error: errorText(error) });
    } finally {
      setRunning(false);
    }
  };
  const started = useRef(false);
  useEffect(() => {
    const first = chosen ?? (tools.length === 1 ? tools[0]?.name : undefined);
    if (started.current || first === undefined) return;
    started.current = true;
    void run(first);
  }, []);
  const outcome =
    ran === null
      ? null
      : ran.error !== null
        ? ran.error
        : ran.resolved
          ? 'The file is resolved and staged.'
          : ran.code !== 0
            ? `The tool ended with code ${ran.code ?? 'none'}. The file is still in conflict.`
            : 'The file still has conflict marks. It is still in conflict.';
  return (
    <api.Dialog
      title="Open in the external merge tool"
      onClose={onClose}
      footer={
        tools.length === 0 ? (
          <>
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                api.openSettings(api.name);
              }}
              className="btn btn-primary"
            >
              Open the Git settings
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Close
            </button>
            <api.BusyButton className="btn btn-primary" busy={running} disabled={tool === null} busyText={waitTexts.tool} onClick={() => (tool === null ? undefined : run(tool))}>
              {ran === null ? 'Run' : 'Run again'}
            </api.BusyButton>
          </>
        )
      }
    >
      <p className="font-mono">{path}</p>
      {tools.length === 0 && <p className="text-muted">No external merge tool is set. Add one in the Git settings: a name, a program, and its arguments.</p>}
      {tools.length > 1 &&
        tools.map((item) => (
          <api.Radio key={item.name} name="merge-tool" checked={tool === item.name} onChange={() => setTool(item.name)} label={item.name}>
            <span className="truncate font-mono text-[11px] text-faint">{`${item.program} ${item.args}`}</span>
          </api.Radio>
        ))}
      {running && <api.Wait text={waitTexts.tool} />}
      {outcome !== null && <p className={ran?.resolved === true ? 'text-green' : ran?.error !== null ? 'text-red' : 'text-muted'}>{outcome}</p>}
    </api.Dialog>
  );
}
