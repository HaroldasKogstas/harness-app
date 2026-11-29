import type { UpdateState } from '@harness/protocol/update';

export type UpdateItem = { label: string; enabled: boolean; click?: () => void };

export function updateItems(state: UpdateState, click: () => void): UpdateItem[] {
  if (state.running) return [{ label: 'Updating…', enabled: false }];
  return state.available ? [{ label: 'Update Harness', enabled: true, click }] : [];
}
