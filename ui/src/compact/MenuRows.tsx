import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useKeyPart } from '../keys.tsx';
import { menuKeys, subOf, type ShownItem } from '../SessionMenu.tsx';
import { Spinner } from '../Spinner.tsx';
import { useLate } from '../Wait.tsx';
import { SheetRow } from './Sheet.tsx';

const flipMs = 180;

export function MenuRows({ groups, onDone, label }: { groups: ReadonlyArray<readonly ShownItem[]>; onDone(): void; label?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const late = useLate(busy);
  const [problem, setProblem] = useState<{ key: string; text: string } | null>(null);
  const [flipped, setFlipped] = useState<{ id: string; on: boolean } | null>(null);
  const shown = useRef(true);
  const keys = useKeyPart('Menu', menuKeys);
  useEffect(() => {
    shown.current = true;
    return () => void (shown.current = false);
  }, []);

  async function pick(item: ShownItem, key: string): Promise<void> {
    if (item.off !== undefined || busy !== null || flipped !== null) return;
    const running = item.run({ ctrlKey: false });
    if (running === null) {
      if (item.toggle !== true) return onDone();
      setFlipped({ id: item.id, on: item.checked !== true });
      return void setTimeout(() => shown.current && onDone(), flipMs);
    }
    setBusy(key);
    const result = await running;
    if (!shown.current) return;
    setBusy(null);
    if (result === null) onDone();
    else setProblem({ key, text: result });
  }

  const rowsOf = (list: ReadonlyArray<readonly ShownItem[]>, path: string): ReactNode =>
    list
      .filter((group) => group.length > 0)
      .map((group, index) => (
        <Fragment key={group[0]?.id ?? index}>
          {index > 0 && <div role="separator" className="sheet-line" />}
          {group.map((item) => (
            <Fragment key={item.id}>{rowOf(item, `${path}/${item.id}`)}</Fragment>
          ))}
        </Fragment>
      ));

  const rowOf = (item: ShownItem, path: string): ReactNode => {
    if (item.row !== undefined) return <div className="sheet-own">{item.row}</div>;
    if (item.heading === true) return <p className="sheet-heading">{item.label}</p>;
    if (item.icons !== undefined)
      return (
        <div role="group" aria-label={item.label} className="sheet-icons">
          {item.icons.map((icon) => (
            <button key={icon.id} type="button" aria-label={icon.label} aria-pressed={icon.checked} aria-disabled={icon.off === undefined ? undefined : true} onClick={() => void pick(icon, `${path}/${icon.id}`)}>
              {icon.icon ?? icon.label}
            </button>
          ))}
        </div>
      );
    const sub = subOf(item);
    return (
      <>
        <SheetRow
          {...(item.icon === undefined ? {} : { icon: item.icon })}
          label={item.label}
          {...(item.off === undefined ? {} : { off: item.off })}
          {...(item.checked === undefined ? {} : { checked: flipped?.id === item.id ? flipped.on : item.checked })}
          {...(item.toggle === true ? { toggle: true } : {})}
          {...(item.danger === true ? { danger: true } : {})}
          {...(busy === path && late ? { value: <Spinner className="m-1 block size-3.5" /> } : item.value === undefined ? {} : { value: item.value })}
          role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          stay
          onSelect={() => void pick(item, path)}
        >
          {sub === undefined ? undefined : (
            <div role="menu" aria-label={item.label} className="sheet-part">
              {item.panel ?? rowsOf(sub, path)}
            </div>
          )}
        </SheetRow>
        {problem?.key === path && (
          <p role="alert" className="px-4 pb-2 text-sm text-red">
            {problem.text}
          </p>
        )}
      </>
    );
  };

  return (
    <div ref={keys} role="menu" aria-label={label} className="sheet-part">
      {rowsOf(groups, '')}
    </div>
  );
}
