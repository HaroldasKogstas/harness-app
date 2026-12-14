# Harness

A Windows desktop app that runs and manages [Claude Code](https://github.com/anthropics/claude-code) Sessions in one place.

![A Session that runs three Subagents](docs/media/hero.gif)

The Harness shows every Session of your PC in one Sidebar: the Sessions of the Claude Code app, of the CLI, and of the Harness itself. Each Session runs in a Tab, on the Engine of the [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript) and on your own Claude login. All data stays on your PC.

## What it does

| | |
|---|---|
| **Sidebar** | All Sessions by Project, with live states, sorts, a filter, pins, and Marks. |
| **Tabs** | Many Sessions at one time, in Tabs, split views, and more than one window. |
| **Chat view** | Streamed replies, tool calls, diffs, permission prompts, questions, images, and Subagents. A file path of a picture shows a preview. Each question that Claude asks stays in the chat with your answer. |
| **Side chat** | A question to the agent while it works, answered from the Session, with no stop of the Turn. |
| **Keep warm** | A ping keeps the prompt cache of a Session warm, with a flame toggle in the Prompt box and on each Tab. |
| **Keep going** | A switch that sends a Prompt to an idle Session, so long work goes on with nobody at the PC, with a toggle in the Prompt box. |
| **Auto-compact window** | The size at which a Session compacts by itself, for one Session or for all, with a chip in the Prompt box. |
| **Remote Control** | A Session goes on in the Claude app on your phone: `/rc` connects it, and a chip shows the state and the link. |
| **Session rail** | The Map, the Timeline, and Modules for the context, the environment, MCP servers, background tasks, and outputs. |
| **Search** | A search of the names and the text of all Sessions. |
| **Forks** | A Fork from any Prompt, a rewind, and a Fork tree of all Sessions. |
| **Inbox** | The events of all Sessions, with Alert sounds for a question or a finished Turn. |
| **Stats** | Tokens, cost, Limits, and disk use, for each Session and for all of them. |
| **Git page** | A full Git client next to the Sessions. |
| **Terminal Tabs** | A shell in a Tab, in the folder of the Session. |
| **Your look** | A custom color scheme, and a bottom panel of 1 to 8 rows with status line and system monitor Modules. |

## A closer look

### The Map

<img src="docs/media/map.gif" alt="The Map of a Session that works with three Subagents" width="440">

The Map shows where a Session works: the model in the middle, and a station for each kind of work, such as Files, Shell, Network, and Agents. Each call lights its station, and the feed below lists the calls with their times.

The Map is a port of [lot-map](https://github.com/alexeyw/lot-map) by Aleksei Volodin.

### The Pulse

![The Pulse rail part and the Pulse line Modules of the status line](docs/media/pulse.gif)

The Pulse draws the output of a Session as tokens per second, while Claude thinks, writes, and calls tools. One line is this Session, and the other line is all Sessions.

### Subagents

![The Agents page with a live Session and its three Subagents](docs/media/agents.gif)

The Agents page shows each live Session with its tree of Subagents, and what each one does now. In the chat and on the Timeline, each Subagent has its own row.

The Agents page takes its function from [agent-flow](https://github.com/patoles/agent-flow) by patoles, and the look of its flow graph from [zoetrope](https://github.com/furkankly/zoetrope) by furkankly.

### Visuals

![The New Session page with the background animation, then the Thinking video behind the chat](docs/media/visuals.webp)

The New Session page has a field of code characters with slow waves behind it, and a click drops a ripple. When you send the Prompt, a ring spreads from the Send button. While Claude works, the Thinking video plays a clip of the film Whiplash in code characters behind the chat. While subagents run, the Agents running video plays a clip of the animation The Shoebody Bop in its place. The Visuals section of the Settings page has more looks, and turns each one off.

### Stats

![The Stats page with the tokens of each day, stacked by model](docs/media/stats.gif)

The Stats page shows the tokens or the cost of each day, stacked by model. A hover on a day shows the models of that day. The page also shows the Limits, the totals, and your activity by hour.

### The Git page

![The Git page with the commit graph and the diff of a commit](docs/media/git.gif)

The Git page is a Git client in a Tab, in the style of the Fork app: the branches, the commit graph, the files and the diff of each commit, and the local changes with a commit box.

### Search

![The Search page with a query, a Search scope, and a result that opens in the chat](docs/media/search.gif)

Search finds text in the names and the transcripts of all Sessions. The Search scope picks the kinds of text: your Prompts, Claude's replies, thinking, tool calls, tool output, or Subagents. A click on a result opens the Session at the place of the match.

### Side chat

Ask the agent of a Session a question while it works: type `/btw` and the question, or press Ctrl+Shift+/. The answer comes from the whole conversation of the Session, in a panel above the Prompt box. The question never enters the conversation, and the Turn does not stop.

### Your own layout

<img src="docs/media/layout.gif" alt="Modules of the Session rail that move to new places" width="560">

The Modules of the Session rail go where you want them. Drag a Module by its title to a side of another Module, or to an edge of the rail for a new column or a full-width row. Drag a border to set the widths. "Add module" adds a Module to a column.

### Commands for agents

The Harness gives Claude commands and tools that act on the Harness. They ship with the app.

- `/harness:new-session [Project or folder] [task]`: Claude starts a new Session with a Prompt that stands alone, and answers with its link.
- `/harness:find-session [what to find]`: Claude finds a past Session or message, and answers with a link that opens that place.
- `/harness:harness-overseer [subagent model] [minimum effort]`: Claude runs a batch of work as the overseer, with build agents in their own worktrees.
- Directive lines: lines of a Prompt that give Claude a role, limits, and a usage budget. `/overseer` makes Claude the overseer of the task. `/weekly 20/30` and `/weekly-fable 25/40` give an aim and a cap for the weekly limits, in points from now, and `/by 09:00` gives a time. `/sub-min opus high`, `/sub-max opus max`, `/min-agents 2`, and `/max-agents 6` limit the subagents. `/overseer-min` and `/overseer-max` limit a new overseer in a handoff. The Harness follows the limits and tells Claude when the usage runs ahead.
- Prompt templates: `/micro-manage` puts a sketch of these lines into the Prompt box. Settings > Prompt templates holds your own names and texts.
- `/harness:crew [subagent model] [minimum effort] [subagent count]`: Claude does a task as the lead of a crew of subagents, with the model, the least effort, and the count that you give.
- `/keep-warm`: the Harness keeps the prompt cache of the Session warm with a ping.
- `/move`: the Harness moves the Session to another Project.
- `/autocompact [auto|size|default]`: the Harness sets the Auto-compact window of the Session.
- `/remote-control [name]` or `/rc`: the Harness connects the Session to claude.ai and the Claude app, or disconnects it.

Claude also has the tools `keep_warm`, `keep_going`, and `move_session`, which do the same as `/keep-warm`, `/keep-going`, and `/move` for the Session that calls them.

Settings > Chat > "Harness commands for Claude" turns the commands and the tools of Claude off.

The Slash menu shows the definition of each skill and command: use the button of its row, or a right-click.

## Run it

You need Windows 11, [Node.js 26](https://nodejs.org), Git, and Claude Code with a sign-in to your Claude plan (`claude auth login`). The Harness runs on the plan login. It does not use an API key.

```powershell
git clone --branch release https://github.com/HaroldasKogstas/harness-app
cd harness-app
npm install
node node_modules/electron/install.js
npm run build
npm start
```

- `npm run build` makes a numbered build in `%LOCALAPPDATA%\Harness`, and `npm start` starts it. The first start adds a Start menu shortcut.
- A closed window hides to the tray. `npm run quit` stops all parts.
- Use a normal terminal: PowerShell or Windows Terminal from the Start menu. A shell of the Claude desktop app runs inside its app package, so the commands stop there.

## Update it

The Harness checks for updates by itself, at each start and every 24 hours (Settings > Updates). When a new version is ready, the logo at the top left becomes an Update button. Click it to update.

You can also open Settings > Updates and click Check for updates. When a new version is ready, click Update now. The Harness gets the new version from the `release` branch, builds it, and switches to it. Your Sessions keep working.

Each release has a number, such as 0.3.0. Settings > Updates shows the number of the version that runs. [`CHANGELOG.md`](CHANGELOG.md) lists the changes of each release, and the What's new link next to a new version opens it. Each release is also on the Releases page of the repo, with the same notes.

An older install has no Updates section. Update it one time by hand, in the folder of the clone:

```powershell
git pull origin release
npm install
node node_modules/electron/install.js
npm run apply -- --no-check
```

## Change it

The Harness is made to be changed from a Session that runs inside it.

- `npm run apply` checks the code, makes a build, and switches the running Harness to it. A bad build rolls back.
- `npm run check` runs TypeScript, the import rules, and the unit tests. `npm run smoke` runs the Playwright tests on a fake Engine.
- [`CLAUDE.md`](CLAUDE.md) has the code layout and the commands, [`GLOSSARY.md`](GLOSSARY.md) has the terms, and [`docs/spec/v1.md`](docs/spec/v1.md) is the spec.

## Credits

The Harness takes ideas from these projects, and code from two of them.

| Part of the Harness | Comes from |
|---|---|
| The Map | A port of [lot-map](https://github.com/alexeyw/lot-map) by Aleksei Volodin, with its MIT license. |
| The Agents page | The function of [agent-flow](https://github.com/patoles/agent-flow) by patoles, and the look of the flow graph of [zoetrope](https://github.com/furkankly/zoetrope) by furkankly. It uses no code of them. |
| The Glyph water | It is inspired by the digital water animation that the Claude Code desktop app had on its home screen. Its WebGL layout comes from [claude-code-water](https://github.com/traddmccorkle/claude-code-water) by Tradd McCorkle, with its MIT license. |
| The Git page | The features and the behavior of the [Fork](https://git-fork.com) Git client. |
| The status line | The widgets of [ccstatusline](https://github.com/sirmalloc/ccstatusline) by sirmalloc. |
| Split views of Tabs | The editor splits of JetBrains Rider. |
| The chat view, the Sidebar, the Session rail, and the Prompt box | The Claude Code desktop app and the Claude Code CLI of Anthropic. |
| The Side chat | The `/btw` side question of the Claude Code CLI. |
| The Thinking video | A short clip of the film Whiplash (2014). |
| The Agents running video | A clip of the animation [The Shoebody Bop](https://www.youtube.com/watch?v=mRNtw_Tc1Jc) by Drue Langlois. |
| The built-in Alert sounds | Three sounds from the game Stronghold Crusader (2002) by Firefly Studios. |

A survey of other tools gave more ideas:

- The Inbox: the agent view of Claude Code, and Warp.
- The diff review with line comments: Claude Desktop, the Codex app, Vibe Kanban, and Paradev.
- The Limits with a forecast: ccstatusline and Claude-Code-Usage-Monitor.
- A Fork into a new worktree: Agent Deck, and the checkpoints of Gemini CLI.

## Notes

- This is a personal project, and it changes often. It supports Windows only.
- The Harness is not a product of Anthropic. You use your Claude plan through it on your own responsibility, so read the terms of Anthropic first.
- The license is [MIT](LICENSE).
