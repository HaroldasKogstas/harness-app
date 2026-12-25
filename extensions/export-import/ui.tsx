import { defineUi, type CommandInput, type PageProps } from '@harness/extension-api';
import { ImportPage, importFiles } from './import-ui.tsx';
import { shared, type Format } from './shared.ts';

const formats = { markdown: { title: 'Markdown', extensions: ['md'] }, bundle: { title: 'Session bundle', extensions: ['zip'] } } as const;

export default defineUi(shared, (api) => {
  const importFile = (file: string): void => api.openPage(`${api.name}.import`, { state: { file } });

  function ImportSessionPage({ state, setState }: PageProps) {
    const file = typeof state === 'object' && state !== null && typeof (state as { file?: unknown }).file === 'string' ? (state as { file: string }).file : null;
    return <ImportPage api={api} file={file} onFile={(picked) => setState({ file: picked })} />;
  }

  const write = async (sessionId: string, format: Format, file: string, from: 'menu' | 'slash' | 'slash-dialog'): Promise<void> => {
    const writing = api.call('write', { sessionId, format, file, from });
    api.notice(`Writing the ${formats[format].title} export…`, undefined, writing);
    try {
      const { path } = await writing;
      api.notice(`Saved the ${formats[format].title} export to ${path}`);
    } catch (error) {
      api.notice(`The export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const fromPeer = async (sessionId: string, format: Format, device: string): Promise<void> => {
    const { title, extensions } = formats[format];
    try {
      const making = api.call('content', { sessionId, format }, { device });
      api.notice(`Making the ${title} export on the other PC…`, undefined, making);
      const made = await making;
      const { file } = await api.call('place', { name: made.name, format });
      const target = await api.saveDialog({ defaultPath: file, filters: [{ name: title, extensions: [...extensions] }] });
      if (target === null) return;
      const saved = await api.call('save', { file: target, data: made.data });
      api.notice(`Saved the ${title} export to ${saved.path}`);
    } catch (error) {
      api.notice(`The export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const fromMenu = async (sessionId: string, format: Format, device: string | undefined): Promise<void> => {
    if (device !== undefined) return fromPeer(sessionId, format, device);
    const { menu } = await api.call('defaults', { sessionId, format });
    const file = await api.saveDialog({ defaultPath: menu, filters: [{ name: formats[format].title, extensions: [...formats[format].extensions] }] });
    if (file !== null) await write(sessionId, format, file, 'menu');
  };

  const copyAway = async (sessionId: string): Promise<void> => {
    try {
      const making = api.call('content', { sessionId, format: 'markdown' });
      api.notice('Making the Markdown export…', undefined, making);
      const { data } = await making;
      api.copy(new TextDecoder().decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0))));
      api.notice('Copied the Markdown export to the clipboard. Only a window on the PC can save it to a file.');
    } catch (error) {
      api.notice(`The export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const slash = async (sessionId: string, args: string): Promise<void> => {
    if (!api.canCall('write')) return copyAway(sessionId);
    if (args.trim() !== '') return write(sessionId, 'markdown', args, 'slash');
    api.notice('Export the Markdown of this Session: copy it to the clipboard, or save it to a file?', [
      {
        label: 'Copy to the clipboard',
        run: () =>
          api.call('text', { sessionId }).then(
            ({ text }) => {
              api.copy(text);
              api.notice('Copied the Markdown export to the clipboard.');
            },
            (error: unknown) => api.notice(`The export failed: ${error instanceof Error ? error.message : String(error)}`),
          ),
      },
      {
        label: 'Save to a file',
        run: () =>
          api.call('defaults', { sessionId, format: 'markdown' }).then(
            async ({ cli }) => {
              const file = await api.saveDialog({ defaultPath: cli, filters: [{ name: 'Markdown', extensions: ['md'] }] });
              if (file !== null) await write(sessionId, 'markdown', file, 'slash-dialog');
            },
            (error: unknown) => api.notice(`The export failed: ${error instanceof Error ? error.message : String(error)}`),
          ),
      },
    ]);
  };

  const imports = api.canCall('inspect');

  return {
    pages: imports ? [{ id: 'import', title: 'Import Session', component: ImportSessionPage }] : [],
    newSessionActions: imports ? [{ id: 'import', title: 'Import Session', run: () => void api.openDialog(importFiles).then((file) => file !== null && importFile(file)), drop: { extensions: ['.zip', '.jsonl'], run: importFile } }] : [],
    commands: [
      { name: 'export', title: 'Export the chat as Markdown', run: ({ sessionId, args }) => (sessionId === undefined ? undefined : slash(sessionId, args ?? '')) },
      ...(api.canCall('write')
        ? [
            { name: 'export-markdown', title: 'Export as Markdown', sessionMenu: true, submenu: 'Export', run: ({ sessionId, device }: CommandInput) => (sessionId === undefined ? undefined : fromMenu(sessionId, 'markdown', device)) },
            { name: 'export-bundle', title: 'Export as bundle', sessionMenu: true, submenu: 'Export', run: ({ sessionId, device }: CommandInput) => (sessionId === undefined ? undefined : fromMenu(sessionId, 'bundle', device)) },
          ]
        : []),
    ],
  };
});
