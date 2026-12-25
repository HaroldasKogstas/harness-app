import { choiceFits, effortLevels, modeName, modelName, permissionModes, type DefaultKey, type ModelList } from '@harness/protocol/launch';
import { Select } from './controls.tsx';

export type Choice = { value: string; name: string; line?: boolean };

const fixedValues = (key: DefaultKey, models: ModelList): Choice[] => {
  if (key === 'model') return [...models.top, ...models.more].map((row) => ({ value: row.id, name: row.name }));
  return (key === 'effort' ? effortLevels : permissionModes).map((value) => ({ value, name: modeName(value) }));
};

export function DefaultChoice({ label, which, value, specials, models, className, onPick }: { label: string; which: DefaultKey; value: string; specials: readonly Choice[]; models: ModelList; className?: string; onPick(value: string): void }) {
  const special = specials.some((choice) => choice.value === value);
  const fixed = fixedValues(which, models);
  const listed = special || fixed.some((choice) => choice.value === value);
  const choices = [...specials, ...fixed.map((choice, index) => (index === 0 ? { ...choice, line: true } : choice)), ...(listed ? [] : [{ value, name: which === 'model' ? modelName(value, models) : value }])];
  return (
    <>
      <Select label={label} listLabel={`${label} choices`} value={value} options={choices.map((choice) => ({ value: choice.value, label: choice.name, line: choice.line }))} onChange={onPick} {...(className === undefined ? {} : { className })} />
      {!special && !choiceFits(which, value, models) && (
        <span role="note" className="text-sm text-acc2">
          Not available now. New Sessions use the next level.
        </span>
      )}
    </>
  );
}
