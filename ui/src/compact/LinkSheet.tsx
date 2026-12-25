import { useEffect, useState } from 'react';
import { copyText } from '../bridge.ts';
import { SessionMenu } from '../SessionMenu.tsx';

export function LinkSheet() {
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    const hold = (event: MouseEvent): void => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="http"]') : null;
      if (link === null || event.defaultPrevented) return;
      event.preventDefault();
      setAddress(link.href);
    };
    window.addEventListener('contextmenu', hold);
    return () => window.removeEventListener('contextmenu', hold);
  }, []);
  if (address === null) return null;
  return (
    <SessionMenu
      label="Link"
      title={address}
      at={{ x: 0, y: 0 }}
      onClose={() => setAddress(null)}
      groups={[[
        { id: 'link.open', label: 'Open the link', run: () => (window.open(address, '_blank'), null) },
        { id: 'link.copy', label: 'Copy the link', run: () => (copyText(address), null) },
      ]]}
    />
  );
}
