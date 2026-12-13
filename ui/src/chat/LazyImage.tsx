import type { ComponentProps } from 'react';

export function LazyImage({ eager = false, ...props }: Omit<ComponentProps<'img'>, 'loading'> & { eager?: boolean }) {
  return <img {...props} loading={eager ? 'eager' : 'lazy'} decoding="async" />;
}
