import { createContext, use, useState } from 'react';
import type { ModelChipsProps } from '@harness/extension-api';
import { effortLevels, modelName, noModels, type ModelList } from '@harness/protocol/launch';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import { Menu, ModelMenu } from './PromptRow.tsx';

type Chips = { models: ModelList; values: Pick<Settings, ModelChipsProps['setting']>; set(key: ModelChipsProps['setting'], value: Settings[ModelChipsProps['setting']] | undefined): void };

export const ModelChipsContext = createContext<Chips>({ models: noModels, values: { agentSearch: defaultSettings.agentSearch }, set: () => {} });

export function ModelChips({ setting }: ModelChipsProps) {
  const { models, values, set } = use(ModelChipsContext);
  const [open, setOpen] = useState<'model' | 'effort' | null>(null);
  const value = values[setting];
  const pick = (next: Partial<typeof value>): void => {
    const merged = { ...value, ...next };
    set(setting, JSON.stringify(merged) === JSON.stringify(defaultSettings[setting]) ? undefined : merged);
    setOpen(null);
  };
  const chip = (menu: 'model' | 'effort', label: string, shown: string) => (
    <button
      type="button"
      aria-label={`${label}: ${shown}`}
      aria-expanded={open === menu}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => setOpen(open === menu ? null : menu)}
      className="hover-lift h-6 max-w-full truncate rounded-[2px] border border-line2 px-2 font-mono text-[11px] text-muted"
    >
      {shown}
    </button>
  );
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="relative min-w-0">
        {chip('model', 'Model', modelName(value.model, models))}
        {open === 'model' && <ModelMenu models={models} current={value.model} onPick={(model) => pick({ model })} onClose={() => setOpen(null)}>{null}</ModelMenu>}
      </span>
      <span className="relative min-w-0">
        {chip('effort', 'Effort', value.effort)}
        {open === 'effort' && <Menu title="Effort" label="Effort levels" options={effortLevels} current={value.effort} onPick={(effort) => pick({ effort: effort as (typeof effortLevels)[number] })} onClose={() => setOpen(null)} />}
      </span>
    </div>
  );
}
