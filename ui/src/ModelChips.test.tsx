import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { noModels } from '@harness/protocol/launch';
import { ModelChips, ModelChipsContext } from './ModelChips.tsx';

afterEach(cleanup);

test('a pick in the model chips of agent search stays in settings.json also when it equals the default', () => {
  const set = vi.fn();
  render(
    <ModelChipsContext value={{ models: noModels, values: { agentSearch: { model: 'sonnet', effort: 'high' } }, set }}>
      <ModelChips setting="agentSearch" />
    </ModelChipsContext>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Effort: high' }));
  fireEvent.click(screen.getByRole('option', { name: 'medium' }));
  expect(set).toHaveBeenCalledWith('agentSearch', { model: 'sonnet', effort: 'medium' });
});
