import { defineUi } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineUi(shared, (api) => {
  function Fails(): never {
    throw new Error('The broken sample fails to render.');
  }

  function State() {
    return <p>{api.useData('state')}</p>;
  }

  return {
    modules: [
      { id: 'fails', place: 'sidebar', title: 'Broken', component: Fails },
      { id: 'state', place: 'status-line', title: 'Broken state', component: State },
    ],
    pages: [{ id: 'main', title: 'Broken', component: Fails, button: {} }],
    commands: [
      {
        name: 'open-sample',
        title: 'Open the sample page from another Extension',
        run: async () => {
          await api.runCommand('sample.open');
        },
      },
      {
        name: 'throw',
        title: 'Throw',
        run: () => {
          throw new Error('The broken command fails.');
        },
      },
    ],
  };
});
