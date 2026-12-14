# Changelog

The changes of each release of the Harness, newest first. Settings > Updates shows the release that runs.

## 0.5.0 - 2026-12-14

### New

- Directive lines: lines of a Prompt that give Claude a role, limits, and a usage budget. Each one starts with its name, such as `/weekly 20/30`, before or after the task. `/overseer` makes Claude the overseer of the task. `/weekly` and `/weekly-fable` give an aim and a cap for the weekly limits, and `/by` gives a time to aim for. `/sub-min`, `/sub-max`, `/min-agents`, and `/max-agents` limit the subagents, and `/overseer-min` and `/overseer-max` limit a new overseer in a handoff. The Slash menu lists them, with their argument hints.
- Usage budget: the Harness follows the weekly limits of the budget, and tells Claude at each step of the spend. The `budget` tool shows the state, and the `budget` skill of the Harness plugin gives the rules.
- Prompt templates: Settings > Prompt templates holds names and texts. Type `/<name>` in the Prompt box, and the Harness puts the text in its place. Nothing is sent. The default template `/micro-manage` holds a sketch of the directive lines.

### Changed

- `/harness:overseer` is a short skill for the overseer of one task. The full batch overseer is now `/harness:harness-overseer`.
- The Agents running video shows the shapes of the clip more clearly.

## 0.4.0 - 2026-12-13

### New

- Remote Control: `/remote-control [name]` or `/rc` connects a Session to claude.ai and the Claude app, so you can read it and go on from your phone. A Remote chip in the Prompt row shows the state and the link.
- Auto-compact window: a chip in the Prompt row and a row in the Context Module show where the Session compacts by itself. Both change the value for this Session or for all Sessions, and `/autocompact [auto|size|default]` does the same. A new value holds from the next Turn. The default is Auto, as in Claude Code.
- Question box: each question that Claude asks you stays in the chat with your answers, in each view.
- A line above the Prompt box names a question that Claude asked in an earlier Turn, until your next Prompt.
- The Slash menu shows the definition of a skill or command, with its file: use the button of its row, or a right-click. A right-click on a command name or on a Skill call in the chat does the same.
- Subagent limit: a setting for the count of subagents that a Session runs at once. The Agents page says when Agent calls did not start at that limit.
- Agents running video: while a Session has running subagents, a second clip plays in code characters in place of the Thinking video. Its setting follows the Thinking video until you change it.
- A Keep going toggle in the Prompt row, next to the flame toggle, with the countdown to the next keep-going Prompt.
- Search page: "Ask an agent" finds a Session and its message from your description.
- A What's new dialog after an update.
- Ctrl+wheel zooms a picture in the Large view. A drag moves it, and a double-click fits it.
- The taskbar button shows a red badge while a Session needs you, and a count badge for unread replies.
- Sidebar: Project groups that you make, name, fold, and order. Pinned Projects have their own part.
- Side chat: chips for its model and effort. Each side question is a folded box of the chat.
- The Work line shows the tokens of the Turn and a list of its subagents.
- The arguments of a command show in their own color, with a list of their values.
- Harness plugin: the `crew` skill. Claude does a task as the lead of a crew of subagents.

### Changed

- The Engine is Claude Code 2.1.346 (Agent SDK 0.3.346). With it, the Claude app shows the earlier messages of a Remote Control Session.
- When auto mode cannot check a call, the Harness asks you with a permission card, and the Turn goes on.
- The Slash menu shows the commands and skills of the Project of the Tab.
- Git page: with a detached HEAD, the menus hide the branch actions of a commit. A jump to a branch in another worktree asks first.
- The weekly Limit cards come first, with a red "Limit reached".
- A model Limit ends when the Session goes on with another model. Its notice names the day of the reset and has a close button.
- The Prompt box keeps room for the chat: the pictures are one row that scrolls.
- The Find bar of the chat counts and steps through each place that it marks, and brings each place into view.
- A picture chip under the pointer glows. The value list marks the row under the pointer.
- The default status line has GPU before Disk. The default rail has RAM and Network at the end of its left column, and no Usage part.
- `/harness:overseer`: the default least effort is high, and the overseer puts its questions into the last message of a turn.

### Fixed

- A text that Claude writes for you between tool calls no longer hides in the folded Work line.
- The Keep warm, lock, and close buttons of a Tab stand side by side with one gap. No button covers another, and a click moves no other button.
- A Tab keeps its Unread dot through a restart of the Harness.
- The words count of the user covers the whole Session.
- Only the argument words on the line of a command show in the argument color, and Tab keeps the caret on that line.
- The Draft of a closed Tab that left its New Session page stays in the unsent drafts.

## 0.3.0 - 2026-12-08

### New

- Side chat: ask the agent of a Session a question while it works, with `/btw` or Ctrl+Shift+/. The answer comes from the Session, and the Turn does not stop.
- A preview of the picture at a file path, in the Prompt box and in a sent Prompt. The path of a picture with a preview is orange, and a hover on the path marks its picture.
- Keep warm toggles: a flame in the Prompt box and on each Tab, and a dialog for all warm Sessions.
- The Verbose view shows where Keep warm went on and where it went off, next to the ping rows.
- The slash commands of Claude Code show in the Prompt box before the first Session starts.
- Notices of the Harness show as rows of the chat.
- Git page: a label at the commit of each worktree.
- A bottom panel with 1 to 8 rows.
- A color for each system monitor Module.
- A Usage part for the Session rail. It is on in the default layout.
- A second Settings button in the top row.
- A custom color scheme.
- Each release has a number, a section in this changelog, and release notes. Settings > Updates and the update dialog show the number, with a What's new link.

### Changed

- In the Normal view, the text that Claude writes for you between tool calls stays in view under the folded Work line.
- The flame toggle flashes at a click, has an accent border while it is on, grows to the right with its countdowns, and shows the cache countdown while it is off.
- Find in the chat starts at the match nearest to the view.
- The menus of the Prompt box fit in the space above it.
- Git page: the commit graph has no empty columns, the warning of a branch name follows each key, and stash rows look as in the Fork app.
- The Usage chart and the Words chart show the same dates.

### Fixed

- A Session that enters or leaves a worktree keeps its Tab, its place, and the focus.
- The working animation of the logo shows one dot, not a second dot behind it.

## 0.2.1 - 2026-12-01

### Fixed

- The note "Harness is up to date" shows a little below the logo, where it covers no control.

## 0.2.0 - 2026-12-01

### New

- Harness commands and tools for Claude: `/harness:new-session`, `/harness:find-session`, `/harness:overseer`, and `/move`.
- Keep warm, with a countdown before the prompt cache of a Session ends.
- Automatic update checks, with an Update button on the logo.
- Drag a Session to another Project.
- The Tab list tells open Tabs from closed Tabs, and each Tab shows its worktree name.
- Smaller additions: a search of branch and tag names on the Git page, spikes on the Pulse line, numbered Activity phrases, Copy File, Words under Usage and Cost, a desktop shortcut, and a Mute button with no end.

### Fixed

- `/harness:find-session` finds a message that you sent while a Turn ran.

## 0.1.0 - 2026-12-01

The first release.

- A Windows desktop app that runs and manages Claude Code Sessions in one place.
- One Sidebar with all Sessions of your PC: from the Claude Code app, from the CLI, and from the Harness.
- Sessions in Tabs, split views, and more than one window, on your own Claude login.
- A chat view, the Session rail, Search, Forks, the Inbox, Stats, a Git page, and Terminal Tabs.
- The [README](README.md) shows each part.
