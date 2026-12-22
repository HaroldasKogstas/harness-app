const most = 40;
const values = new Map<string, unknown>();

export function keepLast<T>(name: string, key: string | null, value: T | undefined): T | undefined {
  if (key === null) return value;
  const id = `${name}:${key}`;
  if (value === undefined) return values.get(id) as T | undefined;
  if (values.get(id) === value) return value;
  values.delete(id);
  values.set(id, value);
  if (values.size > most) values.delete(values.keys().next().value ?? '');
  return value;
}
