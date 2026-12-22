import { useEffect } from 'react';
import { defineUi, type PageProps } from '@harness/extension-api';
import { ImportPage } from './import-ui.tsx';
import { shared, type Format } from './shared.ts';

const formats = { markdown: { title: 'Markdown', extensions: ['md'] }, bundle: { title: 'Session bundle', extensions: ['zip'] } } as const;

export default defineUi(shared, (api) => {
  let pendingFile: string | null = null;
  const importFile = (file: string): void => {
    pendingFile = file;
    api.openPage(`${api.name}.import`);
  };

  function ImportSessionPage({ state, setState }: PageProps) {
    const file = typeof state === 'object' && state !== null && typeof (state as { file?: unknown }).file === 'string' ? (state as { file: string }).file : null;
    useEffect(() => {
      if (pendingFile === null) return;
      setState({ file: pendingFile });
      pendingFile = null;
    }, []);
    return <ImportPage api={api} file={file} />;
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

  const slash = async (sessionId: string, args: string): Promise<void> => {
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

  return {
    pages: [{ id: 'import', title: 'Import Session', component: ImportSessionPage }],
    newSessionActions: [
      {
        id: 'import',
        title: 'Import Session',
        run: () => void api.openDialog({ filters: [{ name: 'Session bundle or transcript', extensions: ['zip', 'jsonl'] }] }).then((file) => file !== null && importFile(file)),
        drop: { extensions: ['.zip', '.jsonl'], run: importFile },
      },
    ],
    commands: [
      { name: 'export', title: 'Write the Markdown export', run: ({ sessionId, args }) => (sessionId === undefined ? undefined : slash(sessionId, args ?? '')) },
      { name: 'export-markdown', title: 'Export as Markdown', sessionMenu: true, submenu: 'Export', run: ({ sessionId, device }) => (sessionId === undefined ? undefined : fromMenu(sessionId, 'markdown', device)) },
      { name: 'export-bundle', title: 'Export as bundle', sessionMenu: true, submenu: 'Export', run: ({ sessionId, device }) => (sessionId === undefined ? undefined : fromMenu(sessionId, 'bundle', device)) },
    ],
  };
});
