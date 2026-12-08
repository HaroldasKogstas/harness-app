# Changelog

The changes of each release of the Harness, newest first. Settings > Updates shows the release that runs.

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
