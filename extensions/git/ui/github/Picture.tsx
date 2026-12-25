import { useState, type ReactNode } from 'react';
import type { GitUi } from '../Page.tsx';
import { avatarBroken, useAvatar } from './avatar.ts';

export function AvatarPicture({ api, email, className, children }: { api: GitUi; email: string; className: string; children?: ReactNode }) {
  const url = useAvatar(api, email);
  const [, setFailed] = useState(0);
  if (url === null) return <>{children}</>;
  return (
    <img
      src={url}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      onError={() => {
        avatarBroken(url);
        setFailed((count) => count + 1);
      }}
      className={`flex-none rounded-[3px] object-cover ${className}`}
    />
  );
}
