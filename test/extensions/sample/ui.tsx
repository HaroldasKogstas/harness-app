import { defineUi, type ChatRendererProps, type ChatStripProps, type ModuleProps, type OpenSessionOptions, type PageProps } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineUi(shared, (api) => {
  function Count() {
    return <p className="type-status-value">{api.useData('count') ?? '…'}</p>;
  }

  function Counter() {
    return (
      <div className="flex items-center gap-2">
        <Count />
        <button type="button" className="btn btn-secondary" onClick={() => void api.call('bump', { by: 1 })}>
          Bump
        </button>
      </div>
    );
  }

  function Greeting({ sessionId }: ModuleProps) {
    return <p>{api.useData('greeting', sessionId)?.text}</p>;
  }

  const filterOf = (state: unknown): string => (typeof state === 'object' && state !== null && 'filter' in state && typeof state.filter === 'string' ? state.filter : '');

  function SamplePage({ state, setState }: PageProps) {
    return (
      <div className="flex flex-col gap-2 p-6">
        <h1>The sample page</h1>
        <input type="search" aria-label="Filter the sample" ref={api.useSearchBox()} value={filterOf(state)} onChange={(event) => setState({ filter: event.target.value })} className="chip" />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const field = event.currentTarget.elements.namedItem('open') as HTMLInputElement;
            const { sessionId, ...options } = JSON.parse(field.value) as { sessionId: string } & OpenSessionOptions;
            api.openSession(sessionId, options);
          }}
        >
          <input name="open" aria-label="Open a Session at" className="chip" />
        </form>
      </div>
    );
  }

  return {
    modules: [
      { id: 'counter', place: 'sidebar', title: 'Sample', component: Counter },
      { id: 'greeting', place: 'rail', title: 'Sample greeting', component: Greeting },
      { id: 'count', place: 'status-line', title: 'Sample count', component: Count },
      { id: 'summary', place: 'new-session', title: 'Sample summary', component: Count },
    ],
    railParts: [{ id: 'tab', title: 'Sample tab', component: Greeting }],
    chatRenderers: [{ id: 'echo', tools: ['SampleTool'], component: ({ call }: ChatRendererProps) => <p data-testid="sample-renderer">{`Sample view of ${call.argument}`}</p> }],
    chatStripItems: [{ id: 'strip', component: ({ tasks }: ChatStripProps) => (tasks.length === 0 ? null : <p data-testid="sample-strip">{`Sample strip of ${tasks.length} tasks`}</p>) }],
    pages: [{ id: 'main', title: 'Sample', component: SamplePage, label: (state) => filterOf(state) || null, button: { count: 'count' } }],
    commands: [
      {
        name: 'open',
        title: 'Open the sample page',
        slash: 'sample',
        sessionMenu: true,
        keys: { keys: ['Ctrl+Alt+K'], context: 'Whole window' },
        run: () => api.openPage('sample.main'),
      },
    ],
  };
});
