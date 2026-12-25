import { expect, test, vi } from 'vitest';
import type { NoticeAction, UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

function fakeApi(saved: string | null, canCall: (action: string) => boolean = () => true) {
  const notices: Array<{ text: string; actions?: readonly NoticeAction[]; until?: Promise<unknown> }> = [];
  const call = vi.fn(async (action: string) => (action === 'defaults' ? { menu: 'C:\\out\\Louder.md', cli: 'C:\\work\\2026-cli.md' } : action === 'text' ? { text: '# Louder' } : action === 'content' ? { name: 'Louder', data: Buffer.from('# Łouder', 'utf8').toString('base64') } : { path: 'C:\\out\\Louder.md' }));
  const api = {
    name: 'export-import',
    call,
    notice: (text: string, actions?: readonly NoticeAction[], until?: Promise<unknown>) => notices.push({ text, ...(actions === undefined ? {} : { actions }), ...(until === undefined ? {} : { until }) }),
    copy: vi.fn(),
    saveDialog: vi.fn(async () => saved),
    canCall,
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const run = (name: string, input: { sessionId?: string; args?: string }) => half.commands?.find((command) => command.name === name)?.run(input);
  return { api, call, notices, run, half };
}

test('Export as Markdown in the Session menu saves through the save dialog at the default path, and Export as bundle sits in the same submenu', async () => {
  const { api, call, run, half } = fakeApi('C:\\out\\Louder.md');
  expect(half.commands?.filter((command) => command.submenu === 'Export').map((command) => command.title)).toEqual(['Export as Markdown', 'Export as bundle']);
  await run('export-markdown', { sessionId: 's-1' });
  expect(api.saveDialog).toHaveBeenCalledWith({ defaultPath: 'C:\\out\\Louder.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
  expect(call).toHaveBeenLastCalledWith('write', { sessionId: 's-1', format: 'markdown', file: 'C:\\out\\Louder.md', from: 'menu' });
});

test('a canceled save dialog writes nothing', async () => {
  const { call, run } = fakeApi(null);
  await run('export-markdown', { sessionId: 's-1' });
  expect(call).not.toHaveBeenCalledWith('write', expect.anything());
});

test('/export with a file writes it, and /export with no file asks: clipboard or file', async () => {
  const { api, call, notices, run } = fakeApi('C:\\work\\2026-cli.md');
  await run('export', { sessionId: 's-1', args: 'notes' });
  expect(call).toHaveBeenLastCalledWith('write', { sessionId: 's-1', format: 'markdown', file: 'notes', from: 'slash' });
  await run('export', { sessionId: 's-1', args: '' });
  const ask = notices.at(-1);
  expect(ask?.actions?.map((action) => action.label)).toEqual(['Copy to the clipboard', 'Save to a file']);
  ask?.actions?.[0]?.run();
  await vi.waitFor(() => expect(api.copy).toHaveBeenCalledWith('# Louder'));
  ask?.actions?.[1]?.run();
  await vi.waitFor(() => expect(call).toHaveBeenLastCalledWith('write', { sessionId: 's-1', format: 'markdown', file: 'C:\\work\\2026-cli.md', from: 'slash-dialog' }));
  expect(api.saveDialog).toHaveBeenLastCalledWith({ defaultPath: 'C:\\work\\2026-cli.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
});

test('in a window of another device, /export copies the Markdown at once, because only the PC can write a file', async () => {
  const { api, call, notices, run, half } = fakeApi(null, (action) => action === 'content');
  await run('export', { sessionId: 's-1', args: 'notes' });
  expect(call.mock.calls).toEqual([['content', { sessionId: 's-1', format: 'markdown' }]]);
  expect(api.copy).toHaveBeenCalledExactlyOnceWith('# Łouder');
  expect(notices.at(-1)?.text).toBe('Copied the Markdown export to the clipboard. Only a window on the PC can save it to a file.');
  expect(half.commands?.map((command) => command.name)).toEqual(['export']);
});

test('the notice of a running export shows its wait until the write ends', async () => {
  const { notices, run } = fakeApi('C:\\out\\Louder.md');
  await run('export-markdown', { sessionId: 's-1' });
  const writing = notices.find((item) => item.text === 'Writing the Markdown export…');
  expect(writing?.until).toBeInstanceOf(Promise);
  expect(notices.at(-1)?.text).toBe('Saved the Markdown export to C:\\out\\Louder.md');
});
