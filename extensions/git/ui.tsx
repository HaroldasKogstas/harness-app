import { defineUi, type PageProps } from '@harness/extension-api';
import { PageState, shared } from './shared.ts';
import { keyApplies, runRegistered, s1Commands, s2Commands, s3Commands, s4Commands } from './ui/commands.ts';
import { GitPage } from './ui/Page.tsx';
import { deskNames, GitSettings, settingNames, settingWords } from './ui/Settings.tsx';
import { claimsFailures } from './ui/failures.ts';
import { startWaysIn } from './ui/OpenPage.tsx';

export default defineUi(shared, (given) => {
  const api = claimsFailures(given);
  startWaysIn(api);

  function Page(props: PageProps) {
    return <GitPage api={api} {...props} />;
  }

  function Settings() {
    return <GitSettings api={api} />;
  }

  return {
    pages: [{ id: 'main', title: 'Git', component: Page, button: {}, keyContext: 'Git page', icon: 'git', label: (state) => PageState.parse(state ?? {}).name }],
    settings: { title: 'Git', line: 'Commits, diffs, and branches', names: settingNames, words: settingWords, deskNames, component: Settings },
    commands: [...s1Commands, ...s2Commands, ...s3Commands, ...s4Commands].map((command) => ({ ...command, when: () => keyApplies(command.name), run: (input) => runRegistered(command.name, input) })),
  };
});
