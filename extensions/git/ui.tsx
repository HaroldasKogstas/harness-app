import { defineUi, type PageProps } from '@harness/extension-api';
import { PageState, shared } from './shared.ts';
import { commandApplies, runRegistered, s1Commands, s2Commands, s3Commands, s4Commands } from './ui/commands.ts';
import { GitPage } from './ui/Page.tsx';
import { GitSettings, settingNames } from './ui/Settings.tsx';
import { startWaysIn } from './ui/OpenPage.tsx';

export default defineUi(shared, (api) => {
  startWaysIn(api);

  function Page(props: PageProps) {
    return <GitPage api={api} {...props} />;
  }

  function Settings() {
    return <GitSettings api={api} />;
  }

  return {
    pages: [{ id: 'main', title: 'Git', component: Page, button: {}, keyContext: 'Git page', icon: 'git', label: (state) => PageState.parse(state ?? {}).name }],
    settings: { title: 'Git', names: settingNames, component: Settings },
    commands: [...s1Commands, ...s2Commands, ...s3Commands, ...s4Commands].map((command) => ({ ...command, when: () => commandApplies(command.name), run: (input) => runRegistered(command.name, input) })),
  };
});
