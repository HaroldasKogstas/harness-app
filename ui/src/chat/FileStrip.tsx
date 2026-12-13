import { fileKind, type FilePart } from '@harness/protocol/draft';
import { Icon } from '../icons.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';
import { LazyImage } from './LazyImage.tsx';
import { PictureRow } from './PictureRow.tsx';
import { openImages } from './previews.tsx';

export const attachmentUrl = (file: string): string => `/attachment?path=${encodeURIComponent(file)}`;

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function FileStrip({ files, onRemove, row = false }: { files: readonly FilePart[]; onRemove?(index: number): void; row?: boolean }) {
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
          <span key={file.path} data-testid="file-thumb" title={file.name} className="relative flex">
            <button type="button" aria-label={`Open ${file.name}`} onMouseDown={(event) => event.preventDefault()} onClick={() => openImages(images.map((item) => ({ src: attachmentUrl(item.path), name: item.name })), images.indexOf(file))} className="flex">
              <LazyImage src={attachmentUrl(file.path)} alt={file.name} className="size-14 rounded-[3px] border border-line2 object-cover" />
            </button>
            <span className="absolute top-0.5 left-0.5 rounded-[2px] bg-bubble px-1 font-mono text-[10px] text-muted">{images.indexOf(file) + 1}</span>
            <span className="absolute top-0.5 right-0.5 bg-bubble">{remove(index, file.name)}</span>
          </span>
        ) : fileKind(file) === 'audio' ? (
          <span key={file.path} className="flex items-center gap-1">
            <AudioPlayer src={attachmentUrl(file.path)} name={file.name} full={onRemove === undefined} />
            {remove(index, file.name)}
          </span>
        ) : (
          <span key={file.path} data-testid="file-chip" title={file.path} className="flex items-center gap-1.5 rounded-[3px] border border-line2 bg-raised px-2 py-1 font-mono text-[11.5px] text-muted">
            <Icon name="file" className="size-3" />
            <span className="max-w-48 truncate text-text">{file.name}</span>
            <span className="text-faint">{sizeText(file.size)}</span>
            {remove(index, file.name)}
          </span>
        ),
  );
  if (row) return <PictureRow testId="file-strip" count={files.length} noun={images.length === files.length ? 'pictures' : 'files'}>{chips}</PictureRow>;
  return (
    <div data-testid="file-strip" className="flex flex-wrap items-end gap-1.5">
      {chips}
    </div>
  );
}
