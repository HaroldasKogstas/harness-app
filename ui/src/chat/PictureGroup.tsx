import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { openImages, type PreviewImage } from './previews.tsx';

type Member = { element: { readonly current: Element | null }; image(): PreviewImage };
type Group = { add(member: Member): () => void; open(image: PreviewImage): boolean };

const Context = createContext<Group | null>(null);

const plainPath = (path: string | undefined): string | undefined => path?.replaceAll('/', '\\').toLowerCase();

const samePicture = (a: PreviewImage, b: PreviewImage): boolean => a.src === b.src || (a.path !== undefined && plainPath(a.path) === plainPath(b.path));

export function groupImages(members: readonly Member[]): PreviewImage[] {
  const placed = members.flatMap((member) => (member.element.current === null ? [] : [{ element: member.element.current, image: member.image() }]));
  placed.sort((a, b) => (a.element === b.element ? 0 : a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return placed.map(({ image }) => image).filter((image, index, all) => all.findIndex((other) => samePicture(other, image)) === index);
}

export function PictureGroup({ children }: { children: ReactNode }) {
  const outer = useContext(Context);
  const members = useRef(new Set<Member>());
  const own = useMemo<Group>(
    () => ({
      add: (member) => {
        members.current.add(member);
        return () => members.current.delete(member);
      },
      open: (wanted) => {
        const images = groupImages([...members.current]);
        const index = images.findIndex((image) => samePicture(image, wanted));
        if (index >= 0) openImages(images, index);
        return index >= 0;
      },
    }),
    [],
  );
  return <Context value={outer ?? own}>{children}</Context>;
}

export function useGroupedPicture(image: PreviewImage, shown = true): { ref: { current: HTMLButtonElement | null }; open(): void } {
  const group = useContext(Context);
  const ref = useRef<HTMLButtonElement | null>(null);
  const latest = useRef(image);
  latest.current = image;
  useEffect(() => (shown ? group?.add({ element: ref, image: () => latest.current }) : undefined), [group, shown]);
  return {
    ref,
    open: () => {
      if (group?.open(image) !== true) openImages([image], 0);
    },
  };
}

export const useOpenPicture = (): ((image: PreviewImage) => void) => {
  const group = useContext(Context);
  return (image) => {
    if (group?.open(image) !== true) openImages([image], 0);
  };
};
