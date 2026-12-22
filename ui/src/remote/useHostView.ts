import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClientMessage, RailState } from '@harness/protocol';
import { changeMessages, checkedOwn, GitLayout, gitLayoutCalls, gitLayoutId, ownGroupsOf, ownValuesOf, type OwnValues, type OwnView } from '@harness/protocol/own-view';
import type { PageSettings } from '@harness/protocol/settings';
import type { TerminalsState } from '@harness/protocol/terminals';
import type { ExtensionLink } from '../extensions.tsx';

export type HostView = { view: OwnView; take(values: OwnValues): void };

type Source = { on: boolean; settings: PageSettings; rail: RailState; terminals: TerminalsState; issues(values: Record<string, Record<string, unknown>>): string[]; link: ExtensionLink; post(message: ClientMessage): void };

export function useHostView({ on, settings, rail, terminals: { height, fill }, issues, link, post }: Source): HostView {
  const [layout, setLayout] = useState<GitLayout | null>(null);
  useEffect(() => {
    if (!on) return;
    return link.watch('git', 'layout', undefined, (update) => {
      const parsed = GitLayout.safeParse(update.value);
      setLayout(parsed.success ? parsed.data : null);
    });
  }, [on, link]);
  const extensionSettings = useRef(settings.extensionSettings);
  useEffect(() => {
    extensionSettings.current = settings.extensionSettings;
  }, [settings.extensionSettings]);
  const view = useMemo<OwnView>(() => {
    const groups = ownGroupsOf(settings.devices.ownView);
    return { groups, values: ownValuesOf({ settings, rail, terminals: { height, fill }, layout }, groups) };
  }, [settings, rail, height, fill, layout]);
  const take = (given: OwnValues): void => {
    const values = checkedOwn(given, view.groups);
    for (const message of changeMessages(values, extensionSettings.current)) {
      if (message.type === 'settings-change' && message.key === 'extensionSettings') {
        const next = message.value as PageSettings['extensionSettings'];
        if (issues(next).length > issues(extensionSettings.current).length) continue;
        extensionSettings.current = next;
      }
      post(message);
    }
    if (values[gitLayoutId] !== undefined && layout !== null) for (const call of gitLayoutCalls(layout, values[gitLayoutId] as GitLayout)) void link.call('git', call.action, call.input).catch(() => {});
  };
  return { view, take };
}
