import { useEffect, useMemo, useRef, useState } from 'react';
import { CopyTextButton } from './chat/CopyButton.tsx';
import { Markdown } from './chat/Markdown.tsx';
import { saveFile } from './chat/thumbs.ts';
import { chatFileUrl } from './chat/TurnFiles.tsx';
import { Dialog } from './Dialog.tsx';
import { relativePath } from './fileMenu.ts';
import { PathText } from './PathText.tsx';
import { noFileText } from './remote/access.ts';
import { Wait } from './Wait.tsx';

export type ShownFile = { path: string; line: number | null; sessionId: string };

export const fileViewMax = 512 * 1024;

const waitMs = 120;

const firstLines = 1500;

const pdfMark = '%PDF-';

export const neverText = (path: string): boolean => /\.(pdf|docx?|xlsx?|pptx?|zip|7z|rar|gz|exe|dll|msi|apk|mp3|wav|mp4|mov|webm|ttf|woff2?)$/i.test(path);

export function fileText(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (new TextDecoder().decode(bytes.subarray(0, pdfMark.length)) === pdfMark) return null;
  return bytes.subarray(0, 8192).includes(0) ? null : new TextDecoder().decode(bytes);
}

export function linesOf(text: string, count: number): { text: string; left: number } {
  let end = -1;
  for (let line = 0; line < count; line += 1) {
    end = text.indexOf('\n', end + 1);
    if (end === -1 || end === text.length - 1) return { text, left: 0 };
  }
  let left = 1;
  for (let at = text.indexOf('\n', end + 1); at !== -1 && at !== text.length - 1; at = text.indexOf('\n', at + 1)) left += 1;
  return { text: text.slice(0, end), left };
}

export function asSnippet(text: string, path: string): string {
  const ext = /\.([a-z0-9]{1,10})$/i.exec(path)?.[1]?.toLowerCase() ?? '';
  if (text === '') return 'The file is empty.';
  if (ext === 'md') return text;
  let longest = 2;
  for (const [run] of text.matchAll(/`{3,}/g)) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(longest + 1);
  return `${fence}${ext === '' ? 'text' : ext}\n${text.replace(/\r\n/g, '\n').replace(/\n$/, '')}\n${fence}`;
}

type Refused = 'gone' | 'closed';

async function readFile({ path, sessionId }: ShownFile): Promise<{ text: string; size: number } | Refused | null> {
  const answer = await fetch(chatFileUrl(sessionId, path), { headers: { Range: `bytes=0-${fileViewMax - 1}` } });
  if (answer.status === 416) return { text: '', size: 0 };
  if (answer.status === 404) return 'gone';
  if (answer.status === 403) return 'closed';
  if (!answer.ok) return null;
  const bytes = new Uint8Array(await answer.arrayBuffer());
  const text = fileText(bytes);
  return text === null ? null : { text, size: Number(answer.headers.get('Content-Range')?.split('/')[1] ?? bytes.length) };
}

export async function saveChatFile(sessionId: string, path: string): Promise<string | null> {
  const src = chatFileUrl(sessionId, path);
  const answer = await fetch(src, { headers: { Range: 'bytes=0-0' } }).catch(() => null);
  if (answer?.ok === true) return saveFile(src, path), null;
  return answer === null ? 'The PC does not answer. The file is not saved.' : answer.status === 413 ? 'A file over 50 MB cannot be saved here.' : answer.status === 403 ? noFileText() : 'The file is not there, or this window may not read it.';
}

const kb = (bytes: number): string => `${Math.ceil(bytes / 1024).toLocaleString('en-US')} KB`;

export function FileView({ file, folder, onOpen, onSave, onAttach, onNone, onClose }: { file: ShownFile; folder: string | null; onOpen: (() => void) | null; onSave(): void; onAttach(): void; onNone(): void; onClose(): void }) {
  const [read, setRead] = useState<{ text: string; size: number } | null>(null);
  const [count, setCount] = useState(Math.max(firstLines, (file.line ?? 0) + 500));
  const shown = useMemo(() => (read === null ? null : linesOf(read.text, count)), [read, count]);
  const relative = relativePath(file.path, folder);
  const [late, setLate] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  useEffect(() => {
    let on = true;
    const timer = setTimeout(() => setLate(true), waitMs);
    void readFile(file)
      .catch(() => null)
      .then((found) => {
        if (!on) return;
        if (found === null) return onNone();
        setLate(true);
        if (typeof found === 'string') setRefused(found);
        else setRead(found);
      });
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [file]);
  useEffect(() => {
    if (shown === null || file.line === null) return;
    const line = body.current?.querySelectorAll<HTMLElement>('.code-line')[file.line - 1];
    line?.setAttribute('data-marked', '');
    if (!placed.current) line?.scrollIntoView({ block: 'center' });
    placed.current = true;
  }, [shown]);
  if (read === null && !late) return null;
  if (refused !== null)
    return (
      <Dialog
        title={file.path.split(/[\\/]/).at(-1) ?? file.path}
        onClose={onClose}
        footer={
          <CopyTextButton text={file.path} className="btn btn-secondary h-7 px-3">
            Copy path
          </CopyTextButton>
        }
      >
        <p className="font-mono text-sm text-faint [overflow-wrap:anywhere]">
          <PathText text={file.path} />
        </p>
        <p>{refused === 'gone' ? 'The file is not there any more.' : noFileText()}</p>
      </Dialog>
    );
  return (
    <Dialog
      wide
      title={file.path.split(/[\\/]/).at(-1) ?? file.path}
      onClose={onClose}
      footer={
        <>
          {onOpen !== null && (
            <button type="button" onClick={onOpen} className="btn btn-secondary h-7 px-3">
              Open
            </button>
          )}
          <button type="button" onClick={onSave} className="btn btn-secondary h-7 px-3">
            Save file
          </button>
          <CopyTextButton text={file.path} className="btn btn-secondary h-7 px-3">
            Copy path
          </CopyTextButton>
          <button type="button" onClick={onAttach} className="btn btn-secondary h-7 px-3">
            Attach as context
          </button>
        </>
      }
    >
      <div ref={body} data-testid="file-view" className="file-view flex min-w-0 flex-col gap-3">
        <p className="font-mono text-sm text-faint [overflow-wrap:anywhere]">
          <PathText text={relative === null || relative.startsWith('..') ? file.path : relative} />
        </p>
        {shown === null ? <Wait text="Reading the file…" /> : <Markdown text={asSnippet(shown.text, file.path)} />}
        {shown !== null && shown.left > 0 && (
          <button type="button" onClick={() => setCount(count * 2)} className="btn btn-secondary self-center px-3">
            {`Show ${Math.min(count, shown.left).toLocaleString('en-US')} more of ${shown.left.toLocaleString('en-US')} lines`}
          </button>
        )}
        {read !== null && read.size > fileViewMax && <p className="text-sm text-muted">{`The file has ${kb(read.size)}. This shows the first ${kb(fileViewMax)}.`}</p>}
      </div>
    </Dialog>
  );
}
