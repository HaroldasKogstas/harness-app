import type { ComponentProps } from 'react';

export function LazyImage(props: Omit<ComponentProps<'img'>, 'loading'>) {
  return <img {...props} loading="lazy" decoding="async" />;
}
