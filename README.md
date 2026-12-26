# Harness

A Windows desktop app that runs and manages [Claude Code](https://github.com/anthropics/claude-code) Sessions in one place.

![A Session that runs three Subagents](docs/media/hero.gif)

The Harness shows every Session of your PC in one Sidebar: the Sessions of the Claude Code app, of the CLI, and of the Harness itself. Each Session runs in a Tab, on the Engine of the [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript) and on your own Claude login. The Harness has no cloud server and collects nothing: its data stays on your PC and on the Devices that you pair. What Claude works with in your Sessions, such as your Prompts and the files that it reads, goes to Anthropic, the same as in Claude Code.

## What it does

| | |
|---|---|
| **Sidebar** | All Sessions by Project, with live states, sorts, a filter, pins, and Marks. |
| **Tabs** | Many Sessions at one time, in Tabs, split views, and more than one window. A button shows only the Tabs that work or are unread. |
| **Chat view** | Streamed replies, tool calls, diffs, permission prompts, questions, images, and Subagents. A file path of a picture shows a preview. Each question that Claude asks stays in the chat with your answer. |
| **Side chat** | A question to the agent while it works, answered from the Session, with no stop of the Turn. |
| **Whip** | A button turns your mouse into a whip. Each crack tells Claude to work faster, with your own list of messages. |
| **Keep warm** | A ping keeps the prompt cache of a Session warm, with a flame toggle in the Prompt box and on each Tab. |
| **Keep going** | A switch that sends a Prompt to an idle Session, so long work goes on with nobody at the PC, with a toggle in the Prompt box. |
| **Admin mode** | A shield button gives the agent of one Session administrator rights after one question of Windows, so it does not stand still at an administrator step. A shield in the top row lists the Sessions that have these rights, and a restart of the Harness keeps them. A log shows each command. |
| **Auto-compact window** | The size at which a Session compacts by itself, for one Session or for all, with a chip in the Prompt box. |
| **Remote Control** | A Session goes on in the Claude app on your phone: `/rc` connects it, and a chip shows the state and the link. |
| **Session rail** | The Map, the Timeline, and Modules for the context, the environment, MCP servers, background tasks, and outputs. |
| **Incognito** | A Session that leaves nothing on the PC: when you close its Tab, there is no transcript, no row in a list, and no search hit. |
| **Search** | A search of the names and the text of all Sessions, with a Best match order, a typo fix, and the results of your other PCs. |
| **Prompts** | One list of all your sent Prompts and Drafts of all Projects, with filters and sorts. Up on a New Session page also shows the unsent Drafts of every folder. |
| **Forks** | A Fork from any Prompt, a rewind, and a Fork tree of all Sessions. |
| **Inbox** | The events of all Sessions, with Alert sounds for a question or a finished Turn. |
| **Stats** | Tokens, cost, Limits, and disk use, for each Session and for all of them, on one PC, on some, or on all your PCs. |
| **Git page** | A full Git client next to the Sessions. |
| **Terminal Tabs** | A shell in a Tab, in the folder of the Session. |
| **Devices** | Your PCs work as one: the Sessions of all your PCs are in one Sidebar with the same menu, and the pages show them together. A repo that is on more than one PC is one Project, and a new Session starts on the PC that you pick. A file of another PC opens on the PC where you sit. The settings of your work are the same on each PC, and each Device keeps its own layout. A share switch for each kind of data. |
| **Agents on each PC** | Claude finds, reads, starts, and instructs your other Sessions, also on another PC, and the answer comes back by itself. |
| **Phone** | An Android app that shows the Harness of your PC, with a layout of its own for a narrow screen and for the inner screen of a fold phone. With no connection, your Prompts and your taps wait and go out one time when the PC is back. Your PCs open the files of the phone: copy, send, rename, and delete. |
| **Your look** | A custom color scheme, a scroll bar choice for each section, and a bottom panel of 1 to 8 rows with status line and system monitor Modules. Each Module shows the numbers of one PC, of some, or of all your PCs. |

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

The default order is Best match, with no AI: a Session that is about all your words comes first. A word in the name or in the chat counts more than a word in a tool output, a rare word counts more than a common word, and words that stand close together count more. Weak matches come last in each sort, under a line with their count. Fix typos finds a word that you typed wrong. Ask an agent gives the search to Claude at once, with the model and the effort next to the button.

### Prompts

The Prompts page lists all your Prompts and all your Drafts of all Projects, the newest first. Show only the sent Prompts, only the Drafts, or only the first Prompt of each Session. Filter by Project or by text, and sort by date, Project, Session, or length. Copy a text, use it as the Draft of a new Session, or open its Session at that Prompt. The speech bubble next to the search box and Ctrl+Alt+P open it.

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

With the tools `list_devices`, `find_sessions`, `read_session`, and `send_prompt`, Claude works with your other Sessions, on this PC and on your other PCs. Ask in plain words: "Tell the Session on the laptop that fixes the build to also run the tests, and tell me what it finds." The other chat shows the message as a message from this Session, and its last reply comes back when its Turn ends.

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

Your settings stay yours through an update. A release changes only the defaults of the settings that you did not set, and a value that you set never blocks an update.

Each release has a number, such as 0.3.0. Settings > Updates shows the number of the version that runs. [`CHANGELOG.md`](CHANGELOG.md) lists the changes of each release, and the What's new link next to a new version opens it. Each release is also on the Releases page of the repo, with the same notes.

An older install has no Updates section. Update it one time by hand, in the folder of the clone:

```powershell
git pull origin release
npm install
node node_modules/electron/install.js
npm run apply -- --no-check
```

## More than one device

Pair your PCs and your phone, and they work as one. Each PC shows the Sessions of the other PC in its Sidebar, and a remote Tab shows the Session live from its own PC. The Android app shows the Harness of a PC on your phone.

You need:

- [Tailscale](https://tailscale.com) on each device, signed in with the same account.
- HTTPS Certificates on in your tailnet (the DNS page of the Tailscale admin console).
- For the phone: Android 11 or later.

Steps:

1. On each PC, open Settings > Devices and turn on the Device link. The first time can take a minute, while Tailscale gets the certificate of the PC.
2. On one PC, open the Devices page (Ctrl+Alt+D) and click Code for a PC.
3. On the other PC, open the Devices page, find the first PC under Join a Device, type the code, and click Join.
4. For the phone, run `npm run android` on a PC (the first time: `npm run android -- --fetch-tools`). On the Devices page, click Code for a phone, and scan the QR code with the phone. The page that opens has Get the app and Open the app: install the app, then open it to pair.

How access works:

- The device listener of the Harness listens only on `127.0.0.1`. `tailscale serve` makes it reachable over HTTPS only inside your own tailnet. A request from another Tailscale user is refused.
- Each Device has its own key. Each request between two Devices carries a signature of that key, and a Device accepts only the keys of the Devices that it paired.
- A one-time code pairs two Devices. It expires after 10 minutes, and 5 wrong tries end it.
- Shares limit what another Device gets from this PC. You change the shares only on the PC itself, never from another Device.
- The share Control gives full access to the PC: an agent that gets a Prompt can read each file and run each command. Give it only to your own Devices.
- A command for a Session of another PC passes the same checks there as a remote Tab: the signature, the shares, and the paths.
- The share Agents lets the agents of another PC reach the Sessions here. A message of an agent is never your approval, and an agent gets no wider rights through another Session: a Prompt to a Session with a wider permission mode is refused, and only a Session with Admin mode can send a Prompt to another Session with Admin mode.
- You can turn on Admin mode for a Session on another PC when that PC shares Terminal with your PC. Windows still asks on the screen of that PC, and only a person there can answer. A phone cannot turn it on, but it can turn it off.
- An agent on another PC can run a command with administrator rights here only while you have Admin mode on in its Session and in a Session here, and while this PC shares Agents and Terminal with that PC. This PC checks both itself, and its log names each command and who asked.
- The phone app locks with your fingerprint or your screen lock.
- The phone opens no port for its files. It asks its paired PCs for work, checks the signature of each answer, and allows only paths in its shared storage. You turn it on for each PC in the menu of the app.
- To remove a Device, click Remove on its card on the Devices page. Its access ends at once. Turn off the Device link to close all access.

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
| The Whip | The idea of [OpenWhip](https://github.com/GitFrog1111/OpenWhip) by GitFrog1111. It uses no code of it. |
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
