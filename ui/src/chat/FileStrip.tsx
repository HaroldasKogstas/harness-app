import { fileKind, type FilePart } from '@harness/protocol/draft';
import type { ReactNode } from 'react';
import { useHandheld } from '../compact/mode.ts';
import { Icon } from '../icons.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';
import { PictureGroup } from './PictureGroup.tsx';
import { PictureRow } from './PictureRow.tsx';
import { GroupedThumb } from './ThumbButton.tsx';

export const attachmentUrl = (file: string): string => `/attachment?path=${encodeURIComponent(file)}`;

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function FileThumb({ file, place, height, remove }: { file: FilePart; place: number; height: number; remove: ReactNode }) {
  return (
    <span data-testid="file-thumb" title={file.name} className="relative flex">
      <GroupedThumb src={attachmentUrl(file.path)} name={file.name} height={height} path={file.path} />
      <span className="absolute top-0.5 left-0.5 rounded-[2px] bg-bubble px-1 font-mono text-2xs text-muted">{place}</span>
      {remove !== null && <span className="absolute top-0.5 right-0.5 rounded-[2px] bg-bubble">{remove}</span>}
    </span>
  );
}

export function FileStrip({ files, onRemove, row = false }: { files: readonly FilePart[]; onRemove?(index: number): void; row?: boolean }) {
  const large = useHandheld() && onRemove !== undefined;
  if (files.length === 0) return null;
  const images = files.filter((file) => fileKind(file) === 'image');
  const remove = (index: number, name: string) =>
    onRemove === undefined ? null : (
      <button type="button" aria-label={`Take out ${name}`} onMouseDown={(event) => event.preventDefault()} onClick={() => onRemove(index)} className="flex size-4 items-center justify-center rounded-[2px] text-muted hover:bg-hover hover:text-text">
        <Icon name="x" className="size-2.5" />
      </button>
    );
  const chips = files.map((file, index) =>
        fileKind(file) === 'image' ? (
          <FileThumb key={file.path} file={file} place={images.indexOf(file) + 1} height={large ? 72 : 56} remove={remove(index, file.name)} />
        ) : fileKind(file) === 'audio' ? (
          <span key={file.path} className="flex items-center gap-1">
            <AudioPlayer src={attachmentUrl(file.path)} name={file.name} full={onRemove === undefined} named />
            {remove(index, file.name)}
          </span>
        ) : (
          <span key={file.path} data-testid="file-chip" title={file.path} className="flex items-center gap-1.5 rounded-[3px] border border-line2 bg-raised px-2 py-1 font-mono text-sm text-muted">
            <Icon name="file" className="size-3" />
            <span className="max-w-48 truncate text-text">{file.name}</span>
            {file.size > 0 && <span className="text-faint">{sizeText(file.size)}</span>}
            {remove(index, file.name)}
          </span>
        ),
  );
  return (
    <PictureGroup>
      {row ? (
        <PictureRow testId="file-strip" count={files.length} noun={images.length === files.length ? 'pictures' : 'files'}>
          {chips}
        </PictureRow>
      ) : (
        <div data-testid="file-strip" className="flex flex-wrap items-end justify-end gap-1.5">
          {chips}
        </div>
      )}
    </PictureGroup>
  );
}
