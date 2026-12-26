import { useContext, useState } from 'react';
import { Icon } from '../icons.tsx';
import { Thumb } from './Thumb.tsx';
import { ChatContext } from './context.ts';
import { useGroupedPicture } from './PictureGroup.tsx';

export function ThumbButton({ picture, src, name, height, menu, className = 'border-line2' }: { picture: ReturnType<typeof useGroupedPicture>; src: string; name: string; height: number; menu?: ((at: { x: number; y: number }) => void) | undefined; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <button
      ref={picture.ref}
      type="button"
      aria-label={`Open ${name}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={picture.open}
      onContextMenu={(event) => {
        if (menu === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        menu({ x: event.clientX, y: event.clientY });
      }}
      className="flex"
    >
      {failed === src ? (
        <span data-testid="thumb-broken" title={`${name}: the picture did not load`} className="flex items-center justify-center rounded-[3px] border border-line2 bg-field text-faint" style={{ width: height, height }}>
          <Icon name="picture" className="size-4" />
        </span>
      ) : (
        <Thumb src={src} alt={name} height={height} onFail={() => setFailed(src)} className={`picture-ground rounded-[3px] border ${className}`} />
      )}
    </button>
  );
}

export function GroupedThumb({ src, name, height, path }: { src: string; name: string; height: number; path?: string }) {
  const { files } = useContext(ChatContext);
  const menu = files === undefined || path === undefined ? undefined : (at: { x: number; y: number }): void => files.menu(path, at, { image: true, preview: true });
  const picture = useGroupedPicture({ src, name, ...(path === undefined ? {} : { path }), ...(files === undefined || path === undefined ? {} : { open: () => files.program(path), show: () => files.show(path), menu }) });
  return <ThumbButton picture={picture} src={src} name={name} height={height} menu={menu} />;
}
