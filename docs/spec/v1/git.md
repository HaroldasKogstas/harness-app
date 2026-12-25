# Git page

The Git page is a git client inside the Harness. It has the features of the Fork app (git-fork.com, version 2.24.0 on this PC), in the style of the Harness. So you manage git and your Sessions in one place. This file gives the behavior of the page. The architecture is in [ADR 0012](../../adr/0012-git-page.md), and the work packages are in the [Git build plan](../../git-build-plan.md).

- The page is built in 4 slices. Each feature names its slice: **S1** (Repo tabs, graph, sidebar, commit details, diffs), **S2** (Local Changes), **S3** (branches, tags, remotes, merge, rebase, patches, worktrees), **S4** (interactive rebase, conflict resolver, blame, file history, LFS, submodules, and the rest). A slice is merged and applied when it passes.
- A control shows from the slice that builds it. Before that, it is not there.
- "The Fork app" is always the git client. A Fork, with no "app", is a Session ([Forks and rewinds](sessions.md#forks-and-rewinds)). A "Git stash" is `git stash`. The Stash of the Prompt box is another thing ([Stash](session-view.md#stash)).
- Each key and each setting here is also in [Keys](#keys) and [Settings](#settings), which are the tables of record for this page.

Sources: the request of the user of 2026-11-13 with two screenshots of the Fork app; the Fork app as installed (`%LOCALAPPDATA%\Fork`: its `settings.json` and the command names of `Fork.exe`); the [Windows release notes](https://git-fork.com/releasenoteswin) and the [shortcut list](https://github.com/fork-dev/Docs/blob/master/keyboard-shortcuts-windows.md) of the Fork app; [ADR 0012](../../adr/0012-git-page.md); [ADR 0006](../../adr/0006-core-extensions-and-builds.md).

## Place

The Git page is a page of the `git` Extension. It shows in a Tab in place of the Session, as the Inbox, Stats, and Storage pages do ([Pages](window.md#pages)).

| Way in | What opens | Slice |
|---|---|---|
| The Git button in the page buttons of the Sidebar, left of Inbox | The Git page at the Repo that it showed last. Ctrl+click and a middle-click open it in a new Tab. | S1 |
| A click on the Git Module of the status line | The Git page at the Repo and the worktree where the Session runs, in the Local Changes view | S1 |
| A click on the branch in the chat header | The same, in the All Commits view at the HEAD commit | S1 |
| "Open in Git" in the Project menu | The Git page at the main worktree of the Project | S1 |
| "Open in Git" in the Session menu | The Git page at the folder where the Session runs | S1 |
| `` Ctrl+Shift+` `` | The Git page at the Repo of the active Session. With no Session: the Repo that the page showed last. | S1 |
| Alt+3 | The same, in the Local Changes view. On the Git page: the focus goes to the commit subject. | S1 |
| `/git` | The Git page at the Repo of the Session | S1 |

- **Tab label:** "Git", and the name of the Repo under it.
- **One list of Repo tabs:** all Git pages share the open Repo tabs. Each Tab keeps the Repo and the view that its own page shows. So two Tabs can show two Repos side by side in time, and Back and Forward step through the Repos and views of a Tab.
- **A folder that is not open yet** opens as a new Repo tab. A folder that is not in a git repository shows "This folder is not in a git repository", with "Initialize a repository here" (S3).
- **Esc** closes the open menu, dialog, search bar, Quick Launch, Large view, or the find bar of a diff, and it clears a filter box that has text. With none of them, Esc does nothing, as in the Fork app. It does not go Back, so an Esc from habit never takes the Git page away.
- **Page state:** the Tab keeps the Repo, its name for the Tab label, the view (Local Changes, All Commits, or the open page), and the selected commit. As in the Fork app, each Repo tab keeps its selected commit and the scroll place of its commit list only while the app runs: a switch to another Repo tab and back shows the list as you left it. An update that loads the window again keeps both too. After a restart of the app, and when a Repo opens for the first time, the HEAD row is selected. After a checkout, after a Pull, and after a commit in the commit box, the HEAD row is selected and comes into view. When a rewrite (an amend, a rebase, a reset) takes the selected commit away, the HEAD row is selected. While the list is at its top, a new commit shows at the top; else the rows in view keep their place. While Local Changes shows, the page also reads the commit list again after a commit, so the list has the new commit when you open it. A key of the page applies while the focus is in the page.
- **While the `git` Extension is off,** the Git button, the keys, the menu items, and `/git` go. The Git Module opens the Uncommitted diff, as before.
- **Console** opens a Terminal Tab in the folder of the Repo ([Toolbar](#toolbar)).

## Layout

The layout follows the Fork app. All parts use the H12 "Graphite" style ([Style](window.md#style)): glass panes, 3 px corners, the gradient edge on the active item, mono for IDs. As in the Fork app, the Git sidebar and the ref labels show names and counts in the UI font.

| Region | Place | What it holds | Section |
|---|---|---|---|
| Toolbar | The top row of the page, 46 px | The Git sidebar button, Quick Launch, Fetch, Pull, Push, Stash, the Repo box, Branch, Open in, Console, Appearance, Workspace | [Toolbar](#toolbar) |
| Repo tab strip | Under the toolbar, 32 px | One Repo tab for each open Repo, the + button, and the ▾ list | [Repos and Repo tabs](#repos-and-repo-tabs) |
| In-progress banner | Under the Repo tab strip, only during a merge, rebase, cherry-pick, revert, bisect, or patch series | The state, its step, and Continue, Skip, Abort | [In-progress states](#in-progress-states) |
| Git sidebar | The left column, 300 px by default, at least 200 px. The first button of the toolbar hides and shows it, and the page keeps that state with the pane sizes. A hidden Git sidebar gives its width to the main view. The open page has no Git sidebar. In a page narrower than 760 px, the Git sidebar folds away, and the first button of the toolbar opens it over the main view: a click outside it, Esc, or the choice of a view closes it. | Local Changes, All Commits, the filter, and the sections of refs | [Git sidebar](#git-sidebar) |
| Main view | Right of the Git sidebar | The All Commits view (the commit list with the graph) or the Local Changes view. While the Git sidebar is hidden or folded, a row of 32 px over the view has the two views, "Local Changes (3)" and "All Commits". | [Commit list](#commit-list), [Local Changes](#local-changes) |
| Details pane | Under the commit list, or right of it in the "side by side" layout. It shows only in the All Commits view of an open Repo. Its collapse button leaves a strip of 32 px with the button that opens it again, and the page keeps that state with the pane sizes. | The tabs Commit, Changes, and File Tree | [Details pane](#details-pane) |
| Operation line | In the Repo box of the toolbar | The operation that runs, with its progress | [Git operations](#git-operations) |

- **Edges:** as in the Fork app, you drag each border between two panes. Each edge has the same look and behavior: the hit width, the hover and drag color, the resize cursor, the arrow keys on the focused edge, and a double-click that sets the default size. The edges are:

  | Edge | Default | Least sizes | Unit |
  |---|---|---|---|
  | Git sidebar and main view | 300 px | 200 px and 600 px (360 px in "side by side") | Pixels |
  | Commit list and Details pane | 320 px high, and at most 42% of the height; or 480 px wide in "side by side" | 120 px and 160 px; 280 px and 360 px | Pixels |
  | The columns of the commit list | [Commit list](#commit-list) | | Pixels |
  | Local Changes: the file lists and the diff | 340 px | 240 px and 360 px | Pixels |
  | Local Changes: the diff and the commit box (in the Combined view: the lists and the commit box) | The size of the commit box as it grows with its text | 124 px and 120 px | Pixels |
  | Local Changes: the Unstaged and the Staged list | Half each | 56 px each | Share |
  | Changes tab: the file list and the diff | 300 px | 200 px and 360 px | Pixels |
  | Large view: the file list and the diff | 320 px | 200 px and 240 px | Pixels |
  | File Tree tab: the tree and the file | 300 px | 200 px and 360 px | Pixels |
  | File history: the commits and the diff | 380 px | 240 px and 280 px | Pixels |
  | Conflict resolver, "two over one": the two sides and the result | Half each | 120 px each | Share |
  | Interactive rebase dialog: the commits and the preview | 54% | 280 px and 220 px | Share |
  | Activity log: its width | 680 px | 360 px | Pixels |

- **Sizes:** the side store keeps each size, one value for the whole Git page: the same size for all Repo tabs and all windows, after a change of the view, and after a restart. A list that sits next to a diff keeps its width in pixels, so the diff gets the room of a wider window. Two lists, one over the other, keep their share, so both grow with the window. After a drag of the commit box edge, the description field fills the box; a double-click lets the box follow its text again.
- **A small window:** no pane goes below its least size while the room is there. When the room gets smaller, the dragged pane gives way first, down to its least size: in the main row the Details pane ("side by side") before the Git sidebar, and both before the main view. When the room is less than the least sizes, each pane gets a part of the room by its least size. The saved size stays, and it comes back when the window gets larger.
- **Focus:** Tab and Shift+Tab move the focus between the Git sidebar, the main view, and the Details pane, also from a field in them. In a dialog, Tab stays in the dialog. In each region, the arrow keys move the selection.
- **Zoom:** the page is the main area panel, so the panel zoom of the Harness applies ([Zoom](window.md#zoom)).
- **Lane colors:** the graph uses 8 colors, as CSS variables `--lane-1` to `--lane-8` of the core style: `#f5733b`, `#78c18f`, `#7aa7d8`, `#d8b86a`, `#b08fd8`, `#6fc3c0`, `#e6554f`, `#f4a683`. A ref label has the color of its lane.
- **Avatars:** a square with the initials of the author, in a lane color that the name picks. Pictures from the web are off by default ([Accounts](#accounts-pull-requests-and-claude)).

## On the phone

On the phone ([Phone layout](phone-ui.md)), the page has its own layout, in `extensions/git/ui/phone/`. It uses the data, the calls, the menus, and the dialogs of the page on the PC, so each rule of this file also holds there. A window of the PC that is narrower than 600 px has the same layout. On an open fold phone, the page stands in the pane at the right.

The page is a stack of screens: the list of the Repos, one Repo, a commit, a diff. A tap opens the next screen, and Back goes one screen back. When another view opened the Repo, such as "Git: main" in the menu of a Session or "Open in Git" in the menu of a Project, Back goes to that view. When you open a worktree or a submodule from a Repo, Back goes to that Repo, at the screen where you were. Each screen stays as you left it, with its scroll place.

| Screen | Behavior |
|---|---|
| List of the Repos | The Repos that are open, with the branch, the folder, the state ("Merging", "Rebasing"), and the count of changes. Under them, the Projects with their worktrees, the Repos of the Fork app, and the Repos of the other PCs: then each row shows the icon of its PC. One tap opens a Repo. The search field finds a Repo by its name, path, or branch, and it opens the path of a folder that you type. ⋯ has Clone, Open a Folder, Initialize a Repository, Repository Manager, the workspaces, and the closed Repos, which open as a sheet with a search field. A long press on an open Repo shows its menu. |
| Bar of a Repo | The name of the Repo, and under it the branch with the commits ahead and behind, or the operation that runs. A tap on it opens a sheet with the branches to check out, New branch, and the list of the Repos. One button does the next step: a force push when the branch was rewritten here after its last push (an amend, a rebase), else Pull with its count, else Push with its count, else the first push of a branch, else Fetch. A push asks one time, and a force push names the commits that the remote loses. A Repo with no remote has no such button. While an operation runs, the button shows it, and a tap opens the Activity log. ⋯ has the commands of the toolbar and of the Repo tab menu. In a Repo with no remote, Fetch and Pull are off there and say why. |
| Changes | The files with a conflict, the unstaged files, and the staged files, as rows of two lines: the file name, then the folder. The button + stages a file, the button − unstages it, and the file changes its list at once. "Stage all" and "Unstage all" stand in the heads of the lists. From 13 files on, a filter field shows. A tap on a row shows the diff. The commit box stands at the lower edge: the message and the Commit button with the count of staged files. A tap on Commit right after a tap on + commits that file too: the commit runs after the stage. While you write, it also shows the description, Amend, the recent messages, and ⋯ with "Commit and Push" and the other options. Back then closes the box first, and the message stays. A tap on Commit with no message opens the box, with no notice. With no changes, the screen offers the next push or pull. |
| Diff | One column with one line number for each line. ↑ and ↓ in the bar go to the previous and the next file. The head of each hunk has Stage and Discard, and the bar at the lower edge has them for the file. A tap on a changed line picks it, and the bar then has the buttons for the picked lines. Lines wrap: "Wrap Long Lines" in ⋯ switches it, and then a long line scrolls sideways. ⋯ also has the white space, the whole file, and the count of lines around a change. A long press on a line shows its menu: it acts on that line, or on all picked lines when that line is one of them. After you stage or discard the last change of a file, the next file shows. When another program takes the changes away, for example a Session that makes a commit, the diff stays as you read it, and the bar at the lower edge says "Nothing is left to stage." with "Next file". When lines come in above, the line that you read stays at its place. |
| History | The commit list with rows of two lines: the subject, then the labels, the picture of the author when it has one, the author, the time, and the ID. The graph shows with narrow lanes while no search is on. The search field searches the messages, and chips under it change to the author, the ID, the path, or the diff. The button next to it opens the sheet with the filters, the sort order, and the other choices of the commit list. A long press shows the menu of the commit. |
| Commit | The message, the author, the ID, the parents, the refs, and the changed files. A tap on a file shows its diff. ⋯ has "Browse the Files" and the menu of the commit. |
| Branches | The branches, the remotes, the stashes, the tags, the worktrees, and the submodules, as parts that fold. The current branch is the first row. Tags, worktrees, and submodules start folded. The pull requests and the issues of GitHub stand at the end. A tap on a stash opens its files, and a tap on another row opens its menu. "Show Its Commits" shows only the commits of the branch in History. |
| Conflict | Each conflict of the file with its two sides. A tap picks a side, and a tap on both sides takes both, in the order of the taps. "Resolve" saves the file and goes to the next one. When you leave the file before that, your picks stay until its conflict changes. Two buttons take the whole file from one side. A picture, a binary file, or a file that one side deleted has only these two buttons. The phone has no three-way editor. During a rebase, the sides say "new base" and "your commit". |

- **First part of a Repo:** Changes when the Repo has changes, else History. After that, the page opens the part that you used last in this Repo. "Git: main" of a Session, a worktree or a submodule that you open from a Repo, and a Repo of another PC follow the same rule. A second tap on the name of a part goes to the top of its list.
- **Turned phone with the keyboard:** the names of the parts and the banner make room for the text that you type, and the commit box scrolls.
- **Fast taps:** two taps at the same place within 350 ms count as one tap. So the second tap never stages, resolves, or opens the thing that comes under the finger. The buttons that go one step take each tap: the previous and the next file, and the up and down of a commit in the rebase plan.
- **In-progress state:** the banner stands under the names of the parts, with Continue, Skip, and Abort as buttons of the full height. While files have a conflict, History and Branches show "Resolve" in place of Continue: it opens Changes with the list of the conflicts. They show it also when git has no state for the conflict, such as after a squash merge or the apply of a stash.
- **File history, blame, and the files of a commit** are screens of their own. The Activity log and the Repository Manager are sheets of the full height.
- **Interactive rebase:** the commits as rows, the newest one at the top. A tap opens a row with its six actions, one line that explains the action, the field of the message, the buttons up and down, and "Show the commit".
- **Dialogs and menus** are sheets. Each label stands over its field, a branch field opens a list with a search, and the whole git command shows. The first level of a menu has the commands that you use often, and "More" has the rest. A menu closes when its entry runs.
- **After the apply of a stash,** the page shows Changes, with the files that came back. The screen of a stash closes when the stash is gone.
- **A notice** stands at the lower edge, over the commit box or the bar with the buttons, so the names of the parts stay free, and the fields of the commit too while the keyboard is open. It has the look of the notice of the Session list: the text at the left, the button and the × at the right.
- **Pictures:** two fingers zoom a picture, one finger moves it.
- **On another device:** the entries that need the screen of the PC (Open in File Explorer, the external diff tool and merge tool, the dialogs of Windows for a folder or a file) do not show when the page runs on a phone.
- **Folders on another device:** a remote window reaches only the Projects of the PC ([Path rule](devices.md#path-rule)). A Repo outside them shows why it cannot open, with "Try again" and "All repositories", and a page that would start with such a Repo starts with the list. The dialogs that ask for a folder (Clone, Initialize, New worktree, Move the worktree) say that it must be inside a Project. A new worktree goes into `.claude\worktrees` of the Repo there, and the page adds that folder to `.git/info/exclude`.
- **Kept on each device, with no setting:** the wrap of the lines and the folded parts of Branches.

## Repos and Repo tabs

A Repo is one worktree folder of a git repository. Two worktrees of one repository are two Repos, as in the Fork app.

| Feature | Behavior | Slice |
|---|---|---|
| Open page | The + button shows the open page in place of the main view. It lists the Repos that are not open: each Project that is a git repository, each worktree of it (indented, with its branch), and the Repo tabs that the Fork app has open (from the active workspace in its `settings.json`, read each time the page opens, never written). Each row shows the name, the branch, and the path. A worktree has the mark "Worktree". A filter box filters the rows. A Project with more than five worktrees shows them as one row with the count: a click or Enter opens and closes it, and a filter shows each worktree that matches. Enter or a click opens the Repo. "Open all" opens every row of a source, and it asks before it opens more than 10 Repo tabs. With another PC paired, a group for each online PC stands below the rows: its Repo tabs and its Projects, and its worktrees while a filter is on. Then each row of the page shows the icon of its PC, and the arrow keys reach the rows of each PC. A click or Enter opens the Git page of that PC in a remote Tab ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)). | S1 |
| First open | With no Repo tab, the Git page shows the open page. | S1 |
| Open a folder | "Open folder..." on the open page shows the folder dialog. Ctrl+O does the same. A path in the filter box that is a folder opens it, also a path in quotes. A folder that you drag from Explorer and drop on the page opens as a Repo tab, as in the Fork app. | S1 |
| Repo tab | The Repo tabs share the whole width of the strip in equal parts, as in the Fork app, with the name in the middle and the dot at the left. A Repo tab is at least 110 px wide: with more Repo tabs, the strip scrolls with the mouse wheel, and the ▾ list shows all of them. The name of the main folder. A linked worktree shows `<repository>: <worktree folder>`, and a narrow Repo tab cuts the repository first. Two Repos with the same name show the first path part that differs. A dot shows while the Repo has uncommitted changes. A mark shows during an in-progress state. The tooltip is the full path and the branch. | S1 |
| Order and close | You drag a Repo tab to move it. The ×, a middle-click, and "Close" close it. The page keeps the last 20 closed Repo tabs for "Reopen closed Repo tab". A reopened Repo tab starts at its HEAD commit. | S1 |
| ▾ list | All Repo tabs in a list with a filter box, grouped by workspace. It stands in for the vertical tabs of the Fork app. | S1 |
| Repo tab menu | With the words of the Fork app: Close, Close All But This, Close All; Restore Closed Tab; Rename Repository..., Color (8 lane colors and none), and Move to Workspace (S4); Open in Terminal, Open in File Explorer, Copy Repository Path. A color shows as a bar at the top of the Repo tab. A name of a Repo tab changes only the label, not the folder. | S1, S4 |
| Restart | The open Repo tabs, their order, the active one, and the view state of each Repo come back after a restart. | S1 |
| View state of a Repo | The view (Local Changes or All Commits), the tab of the Details pane, the open folders and the scroll place of the Git sidebar, the pinned and hidden refs, the log filters, and the sort orders. A new worktree takes the view state of the Repo that made it. | S1 |
| Missing folder | A Repo tab whose folder is gone shows "The folder is gone" and its path in place of the Git sidebar, the list, and the Details pane, with "Close the Repo tab" and "Try again". | S1 |
| Bare repository | The page does not open a bare repository: it shows "The Harness does not open a bare Repo." Each git call of the page runs with `safe.bareRepository=explicit`, so a bare repository folder inside a Project cannot run its hooks or its config through the page. | S1 |
| Unsafe repository | A repository that git refuses because another Windows account owns it shows the text of git and "Trust this folder". After a question, it adds the folder to `safe.directory` of your git config. | S1 (the text), S3 (the button) |
| Clone | "Clone..." on the open page and in Quick Launch (Ctrl+N): the URL, the parent folder, the name, and "Test connection". It runs as a Git operation with its progress, and the Repo opens when it ends. S4 adds the list of your GitHub repositories. | S3 |
| Initialize | "Initialize a repository..." (Ctrl+Shift+N): a folder, then `git init`. It also shows for a folder that is not in a repository. | S3 |
| Quick Launch | Ctrl+P opens a box in the middle of the page. S1: the open Repos, the Repos of the open page, and the branches, tags, and stashes of the Repo. The match goes by words: first the exact name, then a name that starts with the text, then the words of the name in any order, then the path or the ID, and last the first letters of the words ("nb" finds "New branch"). A command comes before the other kinds at the same place. With no text, it shows the first 8 entries of each kind. Enter opens the Repo or shows the ref in the commit list. S3 adds each command of the page (Fetch, Push, New branch, Checkout a branch, Create a worktree, Create a pull request, and so on). S4 adds "File history: <file name>", "Switch workspace", and the custom commands. | S1, S3, S4 |
| Workspaces | A workspace is a named set of Repo tabs. The Workspace button of the toolbar lists them, with "Configure Workspaces...". The list of the Repos of a workspace there has a search field. A switch closes the Repo tabs of the old workspace and opens the ones of the new one. The open Repo tabs are the Repos of the current workspace. "Move to workspace" closes the Repo tab and adds the Repo to the other workspace. A name with `/` nests. The first workspaces come from the Fork app: "Home" and "Work". With no workspaces in the Fork app, the first workspace is "Default". The current workspace cannot be removed. | S4 |
| Repository manager | A dialog that lists the repositories under the source folders (the `repoSourceFolders` setting, with the scan depth), and each Repo that the page knows, with Rescan, "Folders to scan…" (it opens the Git section of the Settings page), a filter, a "Recent" part, Open, Rename (F2), and Remove from the list (Delete). A repository that is not valid shows a warning mark. Remove from the list deletes no folder. A removed repository shows again after you open it. The scan skips hidden folders, `node_modules`, `AppData`, and the Windows folders. The open page and the Workspace button open it. | S4 |
| Repository settings | A dialog for one repository: the local user name and email, the commit template, the default remote, the issue tracker rules, and the Git LFS state. All worktrees of the repository share it. The dialog also shows the user name and email of your git config for all repositories, and you can change them there. Enter saves. What you typed stays while a dialog of a remote or a question is open over it, and a rule that you typed is saved with no click on Add. A pattern that is no regular expression cannot be saved, and the dialog says why. | S4 |

## Toolbar

The order follows the Fork app: the Git sidebar button, Quick Launch, Fetch, Pull, Push, and Stash at the left; the Repo box, 300 px wide, near the middle, with Branch at its right; Open in, Console, Appearance, and Workspace at the right. The free room is at the two sides of the Repo box. A toolbar button is an icon over a label. A button is off while it cannot run, and its tooltip says why. On the open page, each button that acts on a Repo is off, also its arrow. A click on a button does not take the focus from the list or the field that has it. When the room gets small, the Repo box shrinks first, down to 140 px, and a label is never cut. When the toolbar is narrower than 940 px, the buttons show only their icons, so the name of the Repo and the branch stay readable. Under 700 px, the buttons stand closer together. Under 560 px, Quick Launch and Console go: Ctrl+P, Ctrl+Alt+T, and the Open in menu have them.

| Button | Click | Ctrl+click | Slice |
|---|---|---|---|
| Git sidebar | Hides or shows the Git sidebar. It has only an icon. | - | S1 |
| Quick Launch | Opens Quick Launch | - | S1 |
| Fetch | The Fetch dialog | Quick Fetch: fetch with the saved settings, with no dialog | S3 |
| Pull | The Pull dialog. A badge shows the commits behind. | Quick Pull | S3 |
| Push | The Push dialog. A badge shows the commits ahead. | Quick Push | S3 |
| Stash | The Save stash dialog. Its arrow lists the newest 10 Git stashes: a click applies one. | - | S2 |
| Branch | The New branch dialog. Its arrow: New tag, New worktree, and, from S4, Git flow and Lean branching. | - | S3 |
| Repo box | The middle of the toolbar: the name of the Repo and the current branch, or "HEAD detached at `<id>`". While an operation runs, it shows the Operation line. A click opens the Activity log. | - | S1 |
| Open in | The Path menu of the worktree folder ([Path menu](window.md#path-menu)), with two more items: "Open the Remote in the Browser" and "Console". | - | S1 |
| Console | A [Terminal Tab](window.md#terminal-tab) with the Default shell in the worktree folder, in a new Tab, so the Git page stays. Ctrl+Alt+T does the same. | - | S1 |
| Appearance | A menu: "Show Sidebar", "Show Commit Details", and the place of the Details pane (below or right of the commit list, the `layout` setting). Then the view menu of the commit list: "Go to HEAD" (Ctrl+0), "Sort by Date" and "Sort by Topology", "Compact Branch Labels", "Hide Remote Branches", "Hide Tags", "Hide Stashes in the Commit List", "Show Lost Commits (Reflog)", "Collapse All Merges", and "Expand All Merges". It stands right of Console, as in the Fork app. | - | S1 |
| Workspace | The list of workspaces | The next workspace | S4 |

## Git sidebar

| Row or section | Behavior | Slice |
|---|---|---|
| Look | As in the Fork app: each row is 22 px high, and each level of the tree is 10 px more to the right. The section titles are bold, in the normal color and size, with no count. Names show in the UI font. | - |
| Header | The name of the repository. Its gear opens, as in the Fork app: Rename Repository... (the name of its Repo tab), Copy Repository Path, and Settings for This Repository... (S4). Then the parts of the Harness: Refresh (F5), the sort orders, "Hide Remote Branches", "Hide Tags", "Show Worktrees", Repository Statistics... (S4), and .gitignore Templates... (S4). | S1 |
| Local Changes | It shows the count of changed files in parentheses, "Local Changes (3)". A click shows the Local Changes view. In S1 the view is read-only. | S1 |
| All Commits | A click shows the commit list. A second click, or Ctrl+0, goes to the HEAD commit. | S1 |
| Filter and search buttons | Two buttons over the filter box. The branch button filters the commit list by the current branch (the same as Ctrl+Shift+A), and shows the accent color while the filter is on. The magnifier opens the search bar of the commit list. | - |
| Filter box | It filters the rows of all sections by a part of the name. Each Repo keeps its text while the app runs. Ctrl+F focuses it while the Git sidebar has the focus. Esc clears it. | S1 |
| Worktrees | A tree: the main worktree is a row that opens, and the linked worktrees are under it. Each row shows the folder name with a folder mark, and at the right its branch (or "detached") and the short hash of its HEAD. The tooltip has the path and the branch. The Repo of this page is bold. A double-click opens the worktree as a Repo tab. | S1 |
| Pinned | The pinned branches, above Branches. The current branch shows there first when it is pinned. | S1 |
| Branches | The local branches as a tree: a `/` in a name makes a folder. A closed folder that holds the current branch is bold. The icon of a row shows its upstream state: a bright branch mark for a branch that tracks a remote branch, a faint branch mark for a branch with no upstream, and a branch mark with a red cross for a branch whose upstream is gone. The current branch is bold with a check in place of the icon; when its upstream is gone, a warning mark shows at the right. A branch that another worktree has checked out has the folder mark of the ref labels in place of the icon. A row shows `3↑` for commits ahead of its upstream and `2↓` for commits behind. | S1 |
| Remotes | Each remote as a folder, with the mark of its host (GitHub, GitLab, Bitbucket, Azure DevOps, or a globe), and its branches as a tree | S1 |
| Tags | The tags. The section shows the newest 20 and "Show all tags (N)". The tooltip of an annotated tag is its message. | S1 |
| Stashes | The Git stashes, the newest first, with the message of git, as in the Fork app: "WIP on <branch>: <id> <subject>" for a stash with no message of its own. A stash with its own message drops the "On <branch>: " part. The tooltip shows the whole message. The section shows the newest 20 and "Show all stashes (N)". | S1 |
| Submodules | The submodules with their state: in order, changed, not initialized, or in conflict | S1 |
| Click | It selects the commit of the row in the commit list and scrolls to it. A stash shows its changes in the Details pane. | S1 |
| Double-click | A local branch: check it out. A remote branch: check it out as a local branch that tracks it. A tag: check out its commit. A stash: the Apply stash dialog. A submodule: open it as a Repo tab, or get it first when it is not initialized. A worktree: open it as a Repo tab. Enter does the same on the selected row. | S2 (stash), S3, S4 (submodule) |
| Pin | "Pin" and "Unpin" in the More submenu of a branch | S1 |
| Hide and filter | The eye of a branch, a folder, or a remote hides its commits in the graph. The filter mark shows only its commits ("solo"). Ctrl+Shift+A filters by the current branch. The filter follows the current branch after a checkout. While a filter is on, or while a branch is hidden, a thin bar over the commit list names it, with "Clear" or "Show all". | S1 |
| Sort orders | Branches and remote branches: by name (the default) or by the date of the newest commit. Tags: newest first (the default), or by name. | S1 |
| Section menus | As in the Fork app. Branches: New Branch..., Select Stale Local Branches; Sort Branches (Alphabetically, By Date). Tags: New Tag...; Sort Tags (Alphabetically, Newest First). Submodules: Add New Submodule..., Update Submodules. A worktree and a submodule have Copy Path; a worktree has Open in File Explorer and Open in Terminal. | S1 |
| Open and closed folders | The page keeps them for each Repo. | S1 |
| Select more than one ref | Ctrl+click adds a ref to the selection or takes it away, and Shift+click selects the refs between the last clicked ref and this one. The menu and the Delete key then act on all selected branches, tags, or stashes: Fast-Forward, Push, Delete, and Copy for branches; Push, Delete, and Copy for tags; Delete for stashes. When exactly two refs are selected, the Details pane shows the diff between the two, the older one first. While Local Changes is open, a selected ref is gray, not in the accent color, so only one row says what the page shows. | S1 |
| Delete key, F2 | Delete asks and deletes the selected branches, tags, or stashes. F2 renames the selected local branch or stash. | S2 (stash), S3 |
| Drag and drop | A branch on a branch opens a menu: "Merge `a` into `b`" and "Rebase `a` on `b`". A branch on a folder moves it there, which renames it. The row that takes the drop has an orange border while you drag. | S3 |
| "Select Stale Local Branches" | It selects each local branch whose upstream is gone or that is merged into the current branch. It skips the current branch, a branch that a worktree has checked out, `main`, `master`, `develop`, `dev`, `trunk`, and the default branch of each remote. Delete then asks one time. | S3 |
| Menus | [Branches, tags, and remotes](#branches-tags-and-remotes), [Git stashes](#git-stashes), [Worktrees](#worktrees), [Submodules and Git LFS](#submodules-and-git-lfs) | S2 to S4 |

## Commit list

The commit list is a virtual list: it holds only the rows that show. It loads up to the `maxCommits` setting (50,000). At the end, "Show more" loads the next 50,000.

| Feature | Behavior | Slice |
|---|---|---|
| Columns | The graph with the ref labels and the subject, the author with the avatar, the short ID (7 characters), and the date. The list has no header row and no bar above it, as in the Fork app: it starts right under the Repo tabs. You drag the border between two columns in the rows to set a width. A subject with a description shows "↩" after it. Author names follow `.mailmap`. The Subject column keeps at least 560 px, as in the Fork app: in a narrow list the Date column goes first, then the ID, then the Author, and a column edge cannot take that width from the Subject column. A narrow list shows only the graph, the ref labels, and the subject. | S1 |
| Graph | One lane for each line of history. A merge commit joins lanes, and a branch point splits them. As in the Fork app, the lanes of a row sit side by side with no empty column between them: when a lane ends, each lane right of it moves one column to the left with a curve, in the lower half of that row. The lanes keep their order and their colors when they move. No column is kept for HEAD: the HEAD commit takes its column as each other commit does. Its lane has the first color (orange) from the HEAD commit down. The colors of the lanes are the colors of the Fork app: orange, yellow, red, brown, green, teal, blue, and purple. A commit is a small dot. A merge commit is a round handle with a chevron: a click on it collapses the merge or opens it again. The HEAD commit has no ring; its row is bold in all columns. | S1 |
| Ref labels | A label for each branch, remote branch, tag, and Git stash of the commit, as in the Fork app: a border and a fill in the color of the lane, white text, and a mark cell at the left for its kind. A local branch has no mark. A remote branch has the mark of its host (GitHub, GitLab, Bitbucket, Azure DevOps, or a globe for other remotes) and its full name. A branch that another worktree has checked out has a folder mark. A tag has a tag mark, a Git stash a stash mark, and a detached HEAD a diamond. Each other worktree of the repository has a place label at the commit of its HEAD: a round label with a dashed border, a worktree mark, and the short name of the worktree (the folder name with a start that repeats the name of the main folder dropped, such as `worktree-02`; the main worktree shows its folder name). It sits right after the label of the branch that the worktree has checked out, or at the start of the row when its HEAD is detached. The open worktree has no place label: its branch has the check. The hover shows the path, the branch, and the short hash. A click opens the worktree as a Repo tab, and its menu is the menu of the worktree. The place labels change when the refs of the Repo are read again: a change of a ref, a switch to the Repo tab, or Refresh. A checkout in another worktree that changes no ref shows within 15 s. The current branch is bold with a check. With `compactBranchLabels` on (the default), the upstream of a local branch on the same commit shows as a small box with only the host mark, right before the label of the local branch. A label never shrinks under its text: the row shows the labels that fit whole and "+N" for the rest, and the hover on "+N" names them. The first label always shows, and it cuts its name with an ellipsis only when it alone is wider than the row. The subject gets the rest of the row and is cut with an ellipsis. The ID and Date cells cut their text the same way in a narrow column. | S1 |
| To push and to pull | Three levels, as in the Fork app: the HEAD commit is bold and bright, the commits in the history of HEAD are bright with normal weight, and the commits that are not on the current branch show muted. The commits that are ahead of the upstream show in the text color, and the commits that are only on the upstream show faint, with a dashed node in the graph. A merge commit has a hollow node. | S1 |
| Stash rows | Each Git stash shows as a row right above its base commit, as in the Fork app: a normal node, a quiet label with a stash mark and `stash@{n}`, then its message in the muted color. "Hide Stashes in the Commit List" in the Appearance menu hides them. Its menu, as in the Fork app: Apply..., Rename..., Save as Patch...; Delete...; Compare to Local Changes; Copy Commit SHA, Copy Commit Info; then the parts of the Harness. | S1 |
| Order | By date (the default) or by topology (the `commitOrder` setting) | S1 |
| Layouts | "Top and bottom" (the default): the list is above the Details pane. "Side by side": the list is left of it, with the subject over the author and the date. | S1 |
| Selection | A click or the arrow keys select a commit. Shift and Ctrl select more. Ctrl+click on the only selected commit keeps it. Two selected commits show their diff in the Details pane, the older one first. More than two show their count, for the actions on many commits. | S1 |
| Space | It opens the Large view of the selected commit: the diff of its files, side by side, over the page. Space or Esc closes it. On a file of a file list, Space opens the large diff of that file ([Diff view](#diff-view)). | S1 |
| Reveal HEAD | Ctrl+0, and "Go to HEAD" in the Appearance menu of the toolbar | S1 |
| Search | Ctrl+F opens the search bar over the list. Kinds: message or ref, author, and commit ID in S1; file path and diff content in S4. A search of the kind "Message or ref" finds a commit when its message or the name of one of its ref labels (a local branch, a remote branch, or a tag) has the text, in any case, as in the Fork app. The ref label of a hit marks the text that it found. The scope "Current branch" keeps only the hits on the current branch. Scope: all commits or the current branch. Enter runs the search for a new text. Then F3 and Enter go to the next hit, Shift+F3 and Shift+Enter to the previous one. The bar shows "3 of 41", the place of the selected commit in the hits. While the text is not the searched one, it says "Enter searches". It keeps the last 10 queries, and Delete removes one from that list. With the focus in the commit list on a hit, Delete takes that hit out of the hits and goes to the next one, so the hits work as a to-do list, as in the Fork app. A new search brings all hits back. A search in diffs is slow (27 s for one query on the reference Repo of [Limits](#limits)), so it shows its hits as they come, its time, and Cancel. The list goes to the first hit while git still searches. Cancel stops git at once and keeps the hits that it found. A search by path finds the commits that change a file whose path has the text, in any case. A search in diffs finds the commits with an added or removed line that has the text, in any case (`git log -i -G`). For a search by path or in diffs, the Details pane marks the files that match. | S1, S4 |
| Copy | Ctrl+C copies the full ID of the selected commit. Ctrl+Shift+C copies its info: the ID, the author, the date, and the message. | S1 |
| Double-click on a ref label | Check out that branch | S3 |
| Commit menu | [Commit actions](#commit-actions) | S3 |
| Collapse | A click on the handle of a merge commit, or Left, hides the commits of its merged branch; a second click, or Right, shows them. The chevron points down on an open merge and right on a collapsed one. A commit that a shown commit also reaches stays, and the HEAD commit never hides. The More submenu of the commit menu has "Collapse All Merges" and "Expand All". A collapsed merge shows "+N", the count of its hidden commits. A hover on "+N" shows its small graph, and a click opens the merge again. The merge also opens when you go to a commit that it hides: with a click on a branch, a tag, or a link, with Quick Launch, or in a bisect. | S4 |
| Lost commits | "Show Lost Commits (Reflog)" in the Appearance menu adds the commits that only the reflog of HEAD reaches, with a "lost" label and a dashed node. It is off while a branch filter is on. | S4 |
| Drag and drop | A commit of the current branch on another one of it: "Move Here" or "Squash into". It runs an interactive rebase. The row under the drag has an orange border. | S4 |
| Highlights | A color for one author ("Highlight This Author" in the More submenu of the commit menu, or a color in the menu of the email in the Details pane), with a frame of that color around the name in the Author column, as in the Fork app (while the Author column is hidden, the subject has the color), links for issue IDs by the issue tracker rules, and a muted prefix such as `feat:` or `fix(ui):`. An issue tracker rule is a regular expression and a URL: `$1` in the URL is the first group of the match, and `$0` is the whole match. All worktrees of a repository share the highlights and the rules. | S4 |
| Ref label menus | A right-click on a ref label opens the menu of that ref, as in the Git sidebar. A double-click checks it out. The Fork app has no menu of its own on a ref label: the refs of a commit are the first rows of the commit menu. | S3 |
| View menu | The Appearance button of the toolbar ([Toolbar](#toolbar)). The commit count of the old bar is gone; while the commits load, the small box at the top right of the list shows the count so far. | S1 |

## Details pane

The Details pane shows the selected commit, Git stash, or pair of commits. A button collapses it, and a button opens it in the Large view. While the next commit loads, the pane keeps the last one, for 250 ms at most. While the selection moves fast, as with a held arrow key, the pane waits until it rests.

| Tab | Behavior | Slice |
|---|---|---|
| Commit | The author with the avatar, the email, and the date with the time zone; the ⌄ after an email opens the colors of the author highlight, as in the Fork app (a click on the color in use removes it), then Copy Name, Copy Email, and Copy Name and Email; the committer when it differs; the ref labels, as in the Fork app: gray labels with the mark cells of the commit list, each ref in its own label (no compact upstream box), and as many lines as they need; the full ID with Copy; the parents as links, under the label "Parents" also for one parent, as in the Fork app; and the message. A URL, a commit ID, and an issue ID in the message are links (issue IDs from S4). A hover on a commit ID link shows that commit (S4). Under the message: the changed files, with "Expand All", as in the Fork app. | S1 |
| Changes | The changed files and the diff of the selected file. In a pane that is narrower than 560 px and taller than wide ("side by side"), the files stand over the diff, 35% of the height by default, with an edge to drag; the tree of the File Tree tab stands over its file in the same way. File list modes: "List" (the default), "Tree", and "Combined" (one list where each file opens its diff in place). A filter box filters the files. A file shows its change kind (added, changed, deleted, renamed, copied, type changed) and then the icon of its file type, and a renamed file shows the old and the new name. A folder of the tree has a yellow folder icon, and each folder has its own row, also a folder with only one folder in it, as in the Fork app. An untracked file has a green "+". | S1 |
| File Tree | All files of the commit as a tree. A click shows the file: text with syntax colors and line numbers, an image, or the size of a binary file. A Git LFS file shows its real content when the object is on this PC. A file over 2 MB shows its size and "Show anyway". The selection stays when you pick another commit. | S1 |

The file menu of the Commit and Changes tabs has the entries, the order, the groups, and the words of the Fork app: Open, External Diff, Show in File Explorer; Reset File to; Blame/Timeline..., History...; Show in File Tree, Save as...; Copy Path, Copy Full Path. Then the parts of the Harness: Claude, Git LFS (in a Repo that uses it), the custom commands, and [More](#the-more-submenu) with Open This Version, Open in Editor; Save as Patch..., Copy as Patch. The menu of a file in the File Tree tab: Open, Show in File Explorer; Blame/Timeline..., History...; Save as...; Copy Path, Copy Full Path; then Open in Editor and the custom commands. The menu of a folder (in the Changes tab and the File Tree tab): Show in File Explorer; Blame/Timeline... (gray), History... (the history of the folder); Copy Path, Copy Full Path.

| File menu (in the Commit and Changes tabs) | Behavior | Slice |
|---|---|---|
| Open, Show in File Explorer | Open opens the file of the working tree with its program of Windows (Ctrl+O). In the File Tree tab, Open opens a temp copy of the file as it is at that commit, as in the Fork app. | S1 |
| Copy Path, Copy Full Path | Copy Path copies the path in the Repo. Copy Full Path copies the full path of Windows, as Ctrl+C does in a file list. | S1 |
| Show in File Tree | Goes to the File Tree tab at that file | S1 |
| Save as..., Open This Version | Saves the file as it is at this commit. "Open This Version" opens a temp copy of it. | S1 |
| External Diff | A submenu with each external diff tool; the first one is Ctrl+D ([Diff view](#diff-view)) | S4 |
| Reset File to | A submenu: State At Commit... and State Before Commit.... Asks, then puts that content into the working tree (`git restore --worktree`). The staged change of the file stays. A file that is not in that commit goes from the working tree. | S3 |
| Save as Patch..., Copy as Patch | The patch of this file in this commit | S3 |
| Blame/Timeline..., History... | [Blame and file history](#blame-and-file-history) | S4 |
| Open in Editor | Opens the file of the working tree in the editor of the Harness (Rider) | S1 |
| Custom commands | The custom commands for files | S4 |

- **A commit with many files:** the list is virtual. The largest commit of the reference Repo has about 3,500 files.
- **Counts:** the added and removed lines of a file show when its diff loads, not in the list of a big commit.
- **A submodule change** shows the old and the new commit, and from S4 the commits between them.
- **Open on the web:** a button next to the ID opens the commit on the site of the remote, for GitHub, GitLab, Bitbucket, Gitea, and Azure DevOps addresses (S3).

## Diff view

One diff view serves the Details pane, the Local Changes view, the Large view, the file history, and the Diff pane of the `diff-review` Extension. It is the diff rendering of the Diff pane, moved into the core and extended.

| Feature | Behavior | Slice |
|---|---|---|
| Header | As in the Fork app: at the left, the buttons for the previous and the next change; in the middle, the icon of the file type and the file name in bold, with its folder; at the right, icon buttons: Ignore white space, Show white space, Wrap lines, the context lines (a menu), Show the entire file, and Side by side. Each button has its name as a tooltip. | S1 |
| Layouts | "Unified" and "Side by side" (the Side by side button). Each place keeps its own layout (the `diffLayout` setting): the Details pane, the Local Changes view, the Large view (side by side by default), and the file history. In "Side by side", a line that only one side has leaves a gap with a hatch pattern on the other side, and long lines always wrap, so the two sides stay in view. | S1 |
| Large diff | Space on a file of a file list opens the diff of that file over the page, side by side by default, as in the Fork app. In Local Changes it shows the local file: the working tree for an unstaged file, the index for a staged file. Space or Esc closes it. In the commit list, Space opens the Large view of the commit. | S1 |
| Whole file | "Show the entire file" shows all lines, with the changes in place. | S1 |
| Context | The lines around a change: 3 by default (`diffContext`), from a menu with 1, 3, 6, 12, and 25 | S1 |
| White space | "Ignore white space" hides changes of white space only. "Show white space" draws spaces, tabs, and line ends. A file with only changes of white space says so while "Ignore white space" is on. A line whose only change is its line end always says "CRLF line end" or "LF line end", and a last line with no line end says "No newline at the end of the file". A line that is not UTF-8 reads as Windows-1252. | S1 |
| Word marks | In a changed line, the changed words have a stronger fill, in both layouts. | S1 |
| Syntax colors | By the file name, with the colors of the code blocks of the chat. The `syntaxColors` setting turns them off. A file over 20,000 lines shows no colors. | S1 |
| Change marks | With `diffChangeMarks` on, each changed line shows `+` or `−`, for color blindness. | S1 |
| Lines | Line numbers of both sides. "Wrap lines" (`diffWordWrap`). With no wrap, a long line scrolls sideways: the line numbers stay at the left, and the scroll bar stays at the lower edge of the pane. A line with more than 10,000 characters, such as minified code, shows only the text around its changes, or its first 4,000 characters, and it says how many characters it does not show. A tab is 4 columns wide (`diffTabWidth`). | S1 |
| Move | F7 and Ctrl+Down go to the next change, Shift+F7 and Ctrl+Up to the previous one. Buttons do the same. | S1 |
| Find | Ctrl+F in a diff opens its find bar. | S1 |
| Marks on the scroll bar | The changes of the file show as marks next to the scroll bar. They hide when the file fits. | S1 |
| File mode | A change of the file mode shows as a line that says what it means: "The file is executable now (100644 → 100755)." | S1 |
| Images | PNG, JPEG, GIF, BMP, WebP, TGA, and ICO. Modes: "Side by side", "Swipe", "Onion skin", and "Difference" (the changed pixels, `imageDiffHighlightPixels`). The sizes in pixels and in bytes show under each image, over a checkerboard. Ctrl+wheel zooms the images by the setting "Picture zoom speed", the wheel scrolls a zoomed image, both sides move together, and "Fit" shows the whole image again. | S1 |
| Binary files | The old and the new size in bytes | S1 |
| Git LFS files | The diff reads with the LFS filters off, so the page starts no `git-lfs`. The row shows "Git LFS", the old and the new size, and the short object IDs. An image shows as an image when its objects are on this PC. An object that is not here shows "Not downloaded", and from S4 "Download". | S1, S4 |
| Large diffs | A diff over 4 MiB shows its first part and "The diff is cut". A file with more than 500 changed lines, and each `.meta`, `.unity`, and `.prefab` file, starts closed in the combined list. | S1 |
| Copy | Ctrl+C or a right-click copies the selected lines, else the line under the pointer, with no line numbers and no signs. The menu of a line also has Copy as patch (S3). In Local Changes, "Copy the selected lines as a patch" copies a patch of only the selected changed lines: against the index for an unstaged file, and against HEAD for a staged file. | S1, S3 |
| Reveal in editor | "Open in Editor at This Line" in the menu of a line. The menu of a line in Local Changes starts with Stage, Unstage, and Discard for the selected lines. On a line that is not selected, they act on that line. | S1 |
| Hunk and line actions | Stage, Unstage, and Discard for a change or for selected lines. They float next to what they act on ([Local Changes](#local-changes)). | S2 |
| History of lines | "History of the selected lines" in the menu of a selection | S4 |
| External diff tool | Ctrl+D opens the file in the external diff tool. Rider is the first tool. The `externalDiffTools` setting adds more: a name, a program, and its arguments. It also works for untracked and deleted files. | S4 |

## Local Changes

The Local Changes view shows the working tree and the index of the Repo. S1 shows it read-only: the two lists and the diff. S2 adds every action.

| Part | Behavior | Slice |
|---|---|---|
| Unstaged list | The changed, deleted, and untracked files of the working tree, with the count | S1 |
| Staged list | The files of the index that differ from HEAD, with the count | S1 |
| Layout | As in the Fork app: the file lists at the left, the diff of the selected file at the right, and the commit box under the diff. In the Combined view, the commit box is under the lists. Over the lists: the filter box with a magnifier, and three icon buttons: Stage all, Show the diff in a large view (Space), and the file list settings. The header of each list has only its name and one button. When the view is narrower than 580 px, the file lists stand over the diff, 45% of the height by default, with an edge to drag. | S1 |
| No changes | With no changed file, the place of the diff says "No local changes" and the next step: "2 commits to push to origin/main" with "Push…", "3 commits to pull from origin/main" with "Pull…", "`<branch>` is not on a remote yet." with "Push…", or that the branch is up to date. After an amend or a rebase of pushed commits, it says that the branch was rewritten here, with "Force push…" and no "Pull…". During an in-progress state it names no next step. | S1 |
| No commits yet | In a repository with no commit, the commit list says "No commits yet" with "Make the first commit", which opens Local Changes, and the Details pane does not show. Push is off. | S1 |
| List modes | Tree (the default, as in the Fork app of the user), List, and Combined. The file list settings button sets them (View as Tree, View as List, View as Combined List). Local Changes keeps its own mode (`localChangesListMode`), apart from the mode of the Details pane. A filter box filters both lists (Ctrl+F). | S1 |
| Its place | While the app runs, each Repo keeps the selected files, the filter, and the closed folders of Local Changes: a switch to All Commits or to another Repo tab, and back, shows the lists as you left them. | S1 |
| Diff | The diff of the selected file: working tree against index for an unstaged file, index against HEAD for a staged file. An untracked file shows its whole text. | S1 |
| Refresh | The lists and the open diff follow the working tree by themselves ([Refresh](#refresh)), also when a file that has changes changes again. F5 reads them now. A read that takes longer than 0.3 s shows "Reading the changes..." in the list header, and the lists stay usable. | S1 |
| Many files | Each list shows at most 5,000 files, then "and N more". | S1 |
| Stage and unstage | Enter, Ctrl+Shift+S, a double-click, or a drag to the other list moves the selected files. The files show in the other list at once, before git ends, and they go back when git refuses. The next file is then selected, so Enter again and again stages file by file. When the last file leaves a list, the focus and the selection go to the other list. Ctrl+click, Shift+click, Shift+arrow keys, and Ctrl+A select more than one file. The header of each list has one button at its right end, in the style of the Fork app. While you selected files in that list, it says "Stage" (in the Staged list: "Unstage") and moves the selected files. In the Tree view, a click on a folder selects all files under it, and the chevron opens or closes it. With no selection in that list, the button says "Stage all" (or "Unstage all") and moves all files. It is the same in the List, Tree, and Combined views. "Stage all" is also the first icon button over the lists and in the menu of a right-click on the Unstaged header, and Ctrl+Alt+Shift+S does it. With a filter, "Stage all" and "Unstage all" move only the files that the filter shows. "Stage all" never stages a conflict, a hidden untracked file, or a folder that is a repository of its own (such as a worktree or a clone in this folder: git can add only a link to it), and "Unstage all" keeps a merge in progress. An arrow key that reaches a folder selects all files under it. After a move, the selection goes to the next file of the same list, so one more click moves the next file. A double-click on the header of a file in the Combined view moves it too. | S2 |
| Stage a hunk or lines | As in the Fork app, a change under the pointer gets a frame, and "Stage" and "Discard…" float at its top right ("Unstage" in a staged file). With lines selected, the frame and the buttons go to the selected lines, and the buttons act only on them. In a long change, the buttons follow the top of the view down to the end of the change, so they are always in view. After a click on a button, the lines are pale until the new diff shows. A click selects a changed line, Shift+click selects a range, Ctrl+click adds or removes a line, and a drag selects the lines under it. Ctrl+Shift+S does it for the selection. A change elsewhere in the file does not stop the stage. If the selected lines are no longer in the file, the page reads the diff again and says "The file changed. Select again." With "Ignore white space" on, a failed stage offers to turn it off. | S2 |
| Discard | Backspace or Ctrl+Alt+Z on files, a hunk, or lines. It asks first ([Destructive actions](#destructive-actions)). An untracked file goes to the Recycle Bin. A changed file gets the content of the index again. In the staged list, the file gets the content of HEAD, and a file that HEAD does not have goes to the Recycle Bin. "Discard All Changes..." in the menu of a right-click on the unstaged list header discards each unstaged file. The discard touches only the files that the dialog names. It skips a conflict, a submodule, and a folder that is a repository of its own (such as a worktree or a clone in this folder), and it says so. It also skips the files behind a link to another folder ([Links](#destructive-actions)). A discard of all the lines of an untracked file discards the file, so it goes to the Recycle Bin too. | S2 |
| File menu | The entries, the order, the groups, and the words of the Fork app. An unstaged or untracked file: Open, External Diff, Show in File Explorer; Blame/Timeline..., History...; Stage, Discard changes...; Stage All; Ignore (Ignore '`<name>`', Ignore All `<.ext>` Files, Ignore Folder '`<folder>/`', Custom Pattern..., in `.gitignore` or in `.git/info/exclude`); Stash 1 File..., Save as Patch...; Copy Path, Copy Full Path. A staged file: Open, External Diff, Show in File Explorer; Blame/Timeline..., History...; Unstage; Unstage All; Stash 1 File..., Save as Patch...; Copy Path, Copy Full Path. Then the parts of the Harness: "Discard the Changes and the Staged Changes..." (staged), Track with Git LFS... (a new file over 10 MB), Reset to the Conflict...; Claude, Git LFS (in a Repo that uses it), the custom commands, and [More](#the-more-submenu) with Open in Editor, Copy as Patch; Stop Tracking, Track with Git LFS.... With more than one selected file, the entries for one file show gray, and "Stash 3 Files..." and the copy entries act on all of them. A right-click on a folder of the tree selects its files and shows the same menu for them: Open and Show in File Explorer open the folder, History... shows the history of the folder, and the copy entries copy the folder path. Blame/Timeline... is gray for an untracked or a new file. A file that you ignore and that git tracks stops being tracked: only the selected files, also for a pattern of an extension or a folder. | S2 |
| Untracked and ignored files | "Hide Untracked Files" and "Show Ignored Files" in the file list settings, as in the Fork app. While untracked files are hidden, the Unstaged header says "Untracked files hidden (N)". Ignored files show muted. A folder that git ignores as a whole shows as one row. | S2 |
| Ignore templates | "Add a .gitignore template..." in the gear of the Git sidebar: a list of templates by language and tool. The pick goes to the end of `.gitignore`. | S4 |
| Large file warning | A new file over 10 MB that Git LFS does not track shows a warning mark, with "Track with Git LFS" (S4). | S2, S4 |
| Pane sizes | You drag the border between the file lists and the diff, between the Unstaged and the Staged list, and between the lists and the commit box ([Layout](#layout)). The Combined view has the same edges, except the one to the diff. | S1 |
| Commit box | Under the diff (in the Combined view: under the lists): the subject and the description. The subject counts its characters: muted up to 50, a warning color after 50, the error color after 70 (`commitSubjectSoft`, `commitSubjectHard`). The description uses the mono font and shows a guide line at column 72 (`commitPageGuide`), with "Wrap text": it fills each paragraph and each list item to the guide, and keeps blank lines, indented code lines, and trailers such as `Co-authored-by:`. The description grows as you type. Enter in the subject goes to the description. A paste of many lines into the subject puts the first line in the subject and the rest in the description. | S2 |
| Commit | Ctrl+Enter, or the Commit button. It is off with no staged file, unless Amend is on. The button says "Commit 3 Files", as in the Fork app. After a commit, the box is empty. A commit that takes time shows "Committing..." and the output of the hooks. | S2 |
| Amend | A check box. It fills the box with the last message and adds the staged files to the last commit. Your own message comes back when you turn Amend off, and after the amend. When HEAD moves to another commit while Amend is on, the box takes the message of the new commit, or, when you changed the text, Amend goes off and the text stays. If that commit is on the upstream, a warning says "This commit is pushed. An amend needs a force push." "Amend and push" of such a commit then does a force push, which asks first and names the commits that the remote loses. | S2 |
| Commit and push | Ctrl+Shift+Enter or Ctrl+Alt+Enter, Ctrl+click or Alt+click on the Commit button, as in the Fork app, and the arrow of the Commit button. With `pushOnCommit` on, each commit pushes. | S3 |
| Recent messages | One ≡▾ button right of the subject, as in the Fork app, opens "Generate Commit Message with Claude" and then the last 20 messages of the repository: the messages that you committed on the Git page first, then the messages of the last commits. A click puts the subject and the description in the box. When that replaces a text that you typed, the menu then has "Back to Your Text". | S2 |
| Draft message | The page keeps the text of the box for each Repo until the commit. Text that you type while a commit runs stays in the box. | S2 |
| Templates and hooks | The box starts with the `commit.template` of git, with no comment lines. A read runs no hook, so the box does not show the text of the `prepare-commit-msg` hook before the commit. When the Repo has that hook, the box says "The prepare-commit-msg hook of this Repo adds its text when you commit.", and git runs it at the commit. "Skip the Hooks" in the arrow of the Commit button adds `--no-verify`. A failed hook shows its output under the box, and the message stays. | S2 |
| Co-authors | A line that starts with `Co-authored-by:` completes from the authors of the repository. | S2 |
| Spell check | The fields follow the Spell check setting of the Harness and `commitSpellCheck`. | S2 |
| Signing | git signs the commit when its config says so (`commit.gpgsign`). The page adds no flag. A prompt of the signing program reaches you as a git prompt ([Credentials and prompts](#credentials-and-prompts)). | S2 |
| Detached HEAD | The box shows "HEAD is detached. A commit here is on no branch." During a rebase, a cherry-pick, a revert, or a patch series, it says that "Continue" in the banner makes the commit. | S2 |
| Conflicted files | During a merge, rebase, cherry-pick, or revert, as in the Fork app: each conflicted file is in the Unstaged list with a yellow warning mark. A double-click opens the conflict resolver. Stage, a drag, and Discard skip a conflicted file. Its menu, as in the Fork app: Open, External Merge..., Show in File Explorer; Blame/Timeline..., History...; Resolve Using '`<this branch>`', Resolve Using '`<the other branch>`' (also for many files); Mark as Resolved; Copy Path, Copy Full Path. Then, for one file, the parts of the Harness: "Open in the Conflict Resolver", "Reset to the Conflict..." (S4), and "Open in Editor". A file that you resolved in an editor shows its diff. | S3 |

## Git stashes

| Action | Behavior | Slice |
|---|---|---|
| Save stash | Ctrl+Shift+H or the Stash button: a message, "Stage new files" (it takes the untracked files too, `stashStageNewFiles`), and "Keep the staged files in the working tree". | S2 |
| Stash some files | "Stash 1 File..." (or "Stash 3 Files...") in the file menu of Local Changes | S2 |
| Save snapshot | "Save Snapshot..." in the menu of the Stash arrow. It makes a Git stash of the changes and keeps the working tree as it is. Without new files, git does not touch the working tree (`git stash create` and `git stash store`). With new files, git stashes them and applies the stash again. | S2 |
| Show | A click on a Git stash in the Git sidebar or in the commit list shows its files and diffs in the Details pane, the untracked files too. | S1 |
| Apply | The Apply stash dialog, with "Delete the stash after the apply" (`applyStashDelete`). The apply tries to bring the staged state back. When git cannot bring it back, the apply runs again without it. A conflict shows in Local Changes, and the stash stays. "Apply and Delete the Stash" in the menu of a stash and a stash in the list of the Stash arrow apply with no dialog. | S2 |
| Rename | F2 or "Rename...": a new message. The stash keeps its place in the list. | S2 |
| Drop | Delete or "Delete...". It asks first. It works for many stashes. git finds each stash by its ID when the operation runs, so a change of the stash list before that takes no other stash. | S2 |
| Save as patch | "Save as patch..." in the menu of a stash | S3 |
| New branch from a stash | "New Branch from This Stash..." | S3 |

## Branches, tags, and remotes

Each dialog shows the git command that it runs, as one line. A commit ID has 7 characters there and in each view. Enter runs the dialog, as in the Fork app. The focus starts in its name or message field, else on its confirm button, and it goes back to the page when the dialog closes. Each dialog keeps its last choices, with the defaults of [Settings](#settings). A list of refs with one choice (the remote branch of Pull, the branch and the remote branch of Push, the start point of New branch and of New worktree, the commit of New tag, the branch of Track and of New worktree, the branches of Git flow and Lean branching) is a field with a list, as the dropdowns of the Fork app with their filter: you type in the field to filter the list (after a click in the field, the typed text replaces the name), Up and Down move, Enter or a click picks, and Esc closes the list. Names that start with the text come first. All of this section is S3, unless a row says S4.

| Action | Where | Dialog and behavior |
|---|---|---|
| New branch | Ctrl+Shift+B, the Branch button, the commit menu, the menu of a ref | The name, the start point, and "Check out after create" (`createBranchCheckout`). As in the Fork app, Ctrl+Shift+B, the Branch button, and the menus of the Branch button and of the Branches section start at HEAD: the current branch, or the HEAD commit when HEAD is detached. The selected commit is not the start point. The menu of a commit starts at that commit, and the menu of a ref at that ref. Under the start point, the dialog says "HEAD:" or "Not HEAD:" with the short ID and the subject of the start commit, and the list marks the current branch with "(HEAD)". A space in the name becomes `-` (`branchSpaceCharacter`). The name completes folder names with Tab, and it keeps the last prefix. With uncommitted changes: "Stash and reapply", "Don't change", or "Discard changes", in this order, as in the Fork app. "Stash and reapply" gives back only the stash that it made, also when the checkout fails. A name that git refuses shows why. The warning follows the text at each key, and the kept prefix alone shows no warning: the rules of the name show at once, and a check of the server that answers for an older text does not show. The rename and the New tag dialogs use the same check. |
| Check out a branch | A double-click, Enter, the menu | It checks out. With changes that block it: stash and reapply (`checkoutStashAndReapply`), or discard. When "Don't change" fails because local changes are in the way, the dialog has a "Stash and reapply" button that does it at once. When the stash comes back with a conflict, the dialog closes, and a notice says that the checkout is done and where to resolve the conflict. The New branch dialog and "Checkout Commit..." do the same. When a checkout leaves commits of a detached HEAD on no branch, a notice names the newest one, and "New Branch…" in it keeps them. A branch that another worktree has checked out asks first, as in the Fork app: "Do you want to open the worktree?", with the text "Branch '`<branch>`' is checked out in another worktree." and the buttons Open Worktree and Cancel. Open Worktree opens that worktree as a Repo tab. This is the same for a double-click on its label in the commit list, for a remote branch whose local branch another worktree has, and for Checkout... and Quick Launch. Submodules update when `updateSubmodulesOnCheckout` is on, but a submodule with changes stays as it is. A long checkout shows its progress. |
| Check out a remote branch | A double-click, the menu | It makes a local branch that tracks it. If the local branch exists and is behind, it offers a fast-forward, a merge, a rebase, or a reset to the remote. The reset (`git reset --keep`) names the commits that leave the branch, and it never takes your uncommitted changes: when they are in the way, git stops, and the dialog offers "Stash and reapply". |
| Checkout and sync | "Checkout and fast-forward" in the menu of a branch that is behind | Check out, then fast-forward to the upstream (`checkoutAndSyncStashAndReapply`) |
| Quick checkout | Ctrl+B | A Quick Launch box with only branches |
| Fast-forward | The menu of a branch that is behind | It moves the branch to its upstream, also when the branch is not checked out, and for many branches at a time. |
| Pull | Ctrl+Shift+L, the Pull button, "Pull" in the menu of a branch | One list of the remote branches of all remotes ("origin/main"), the branch that it goes into, "Rebase instead of merge" (`pullRebase`), and "Stash and reapply local changes" (`pullStashAndReapply`), with the words of the Fork app. A branch that is not checked out pulls with a fetch into it, and only a fast-forward works there. When such a branch has commits that the remote does not have, the Pull button is off and the dialog says to check out the branch first. When local changes stop a pull, "Stash and Pull" turns "Stash and reapply local changes" on and pulls again. Quick Pull has no dialog, so it asks a question with the names of the files and the same button. It shows the LFS progress. A pull fetches the branch first and then runs `git pull`, so the page sees each new commit before git writes, and it stops when a link or an ignored file is in the way ([Destructive actions](#destructive-actions)). A pull with merge makes the merge message of git, "Merge branch 'a' of <URL of the remote> into b", as the Pull dialog and Quick Pull of the Fork app do, because they also run `git pull`. |
| Push | Ctrl+Shift+P, the Push button, "Push" in the menu of a branch | The branch (a list of the local branches; many branches of the menu show as text), the remote, the remote branch (a list of the branches of the remote, and you can type a new name), "Push all tags" (`pushAllTags`), "Force push" (it asks first and names the commits that the remote loses; the lease is the remote branch that the question showed, so a remote branch that moved after it stops the push, also when a fetch brought the new commits in the meantime), and "Track this remote branch". "Force push" starts on when the current branch was rewritten here: the last commit of its upstream was the last commit of the branch before (the reflog of the branch), so a pull would bring the old commits back. When the remote has commits that the branch does not have, before the push or after the remote refused it, "Pull first…" opens the Pull dialog, and the Push dialog comes back after the pull. For a branch that is not checked out and has its own commits, the dialog says to check out the branch and pull first, with no button. A repository with no remote offers to add one. A warning shows when a submodule has commits that are not pushed. Many selected branches push in one command with `--atomic`. A custom refspec is in the arrow of the dialog. |
| Fetch | Ctrl+Alt+Shift+F for Quick Fetch, the Fetch button | The remote, "Fetch all remotes" (`fetchAllRemotes`), "Prune" (on), and "Fetch all tags" (`fetchAllTags`) |
| Automatic fetch | By itself | With `autoFetch` on, the page fetches the Repo that shows every 10 minutes, with prune, and never while another fetch, pull, or push runs. A timer checks each minute. The 10 minutes count from the last fetch of the Repo (the time of `FETCH_HEAD`) or the last try. A Repo with no remote is not fetched. `fetchAllRemotes` and `fetchAllTags` apply. It shows no window and no dialog. Its entries go to their own part of the Activity log. |
| Merge | The menu of a branch or a commit, a drag | "Merge `a` into `b`". Kinds (`mergeType`): the default of git, "Always make a merge commit" (`--no-ff`), "Squash", and "Fast-forward only". "Do not commit" (`--no-commit`) and "Allow unrelated histories" are check boxes. The dialog says whether the merge has conflicts, before it runs. With "Do not commit", the merge never fast-forwards. A drop on a branch that is not checked out checks that branch out first. A merge of a tag works the same. The page gives git no message, as the Fork app: git writes "Merge branch 'a' into b", "Merge remote-tracking branch 'origin/a' into b", or "Merge tag 'v1' into b" (with no "into" part for `main` and `master`). After "Squash", the commit box shows the message that git prepared (`SQUASH_MSG`), as in the Fork app. "Merge into" in the menu of a commit merges its local branch, else its tag, else its remote branch. |
| Rebase | The menu of a branch or a commit, a drag | "Rebase `a` on `b`", with "Stash and reapply" (`rebaseAutostash`) and "Update the branches on the way" (`rebaseUpdateRefs`). When local changes stop it, "Stash and Rebase" turns the first choice on and rebases again. The dialog says whether the rebase has conflicts: it replays each commit, up to 100. With more commits, it shows no forecast. |
| Interactive rebase | The menu of a branch or a commit | [Interactive rebase](#interactive-rebase) (S4) |
| Rename | F2, the menu | A local branch. A remote branch renames with a push of the new name and a delete of the old one, and it asks first. |
| Delete | Delete, the menu | It asks first, and it names each branch. A branch that is not merged says so, with the count of commits that only it has. "Delete the remote branch too" is a check box when the branch has an upstream. It works for many branches. git does not delete a branch that a worktree has checked out: for one such branch, the page offers to remove the worktree first, with the question of [Worktrees](#worktrees), and then asks about the branch. Of many branches, such a branch stays, and a notice names it. |
| Track | "Track..." in the menu of a local branch | It sets or removes the upstream. |
| Compare | "Compare with the current branch", and Ctrl+click on two refs | The diff of the two in the Details pane |
| Copy name | The menu of each ref, Ctrl+C in the Git sidebar | It copies the name: Copy Branch Name or Copy Tag Name. With many selected refs, it copies all names. |
| Menu of a branch | A right-click in the Git sidebar | The words and the order of the Fork app. A local branch: Checkout..., "Checkout and Fast-Forward" (when it is behind), Checkout as Worktree...; Fast-Forward to '`<upstream>`', Pull '`<upstream>`'..., Push to '`<remote>`'..., Push and Create Pull Request on '`<remote>`'; Merge into '`<branch>`'..., Rebase '`<branch>`' on '`<name>`'..., Interactively Rebase '`<branch>`' on '`<name>`'...; New Branch..., New Tag...; Tracking (a submenu: Remove Tracking Reference, and Track a Remote Branch...), Rename... (F2), Delete... (Delete); Claude (Code Review with Claude...); Copy Branch Name (Ctrl+C); then the custom commands and [More](#the-more-submenu) with Pin or Unpin, Compare with '`<branch>`', and "Rebase Interactively from the First Commit...". A remote branch has Checkout..., Checkout as Worktree..., Merge, Rebase, Interactively Rebase, New Branch..., New Tag..., Rename..., Delete..., Claude, Copy Branch Name, Create Pull Request..., and More with Pin and Compare. An entry that cannot run now is gray. Hide and the filter are the eye and the filter mark of the row. |
| Create a pull request | The menu of a branch, Quick Launch | It opens the page of the site of the remote that starts a pull request for the branch: GitHub, GitLab, Bitbucket, Gitea, or Azure DevOps. A branch that is not pushed pushes first, after a question. |
| New tag | Ctrl+Shift+G, the commit menu | The name, the commit (HEAD from Ctrl+Shift+G and the menus, as for New branch), a message (with a message the tag is annotated), and "Push the tag" (`createTagPush`) |
| Tag actions | The menu of a tag | Checkout..., Show Tag Details... (the tagger, the date, the message); Push to '`<remote>`'...; Merge into '`<branch>`'..., Rebase '`<branch>`' on '`<tag>`'..., Interactively Rebase '`<branch>`' on '`<tag>`'...; New Branch..., New Tag...; Delete... (with "Delete on the remote too", it asks first); Copy Tag Name; and Compare with '`<branch>`'. Push and delete work for many tags: "Push 3 Tags to 'origin'..." and "Delete 3 Tags...". |
| Remotes | The menu of the Remotes section and of a remote | The menu of a remote, as in the Fork app: Fetch '`<remote>`'... (the Fetch dialog); Edit '`<remote>`'..., Delete '`<remote>`'... (it asks first); Add New Remote...; Copy Remote Address. Then the parts of the Harness: Fetch '`<remote>`' Now (no dialog) and Open in the Browser, and the entries of a folder. The menu of the Remotes section: Add New Remote... and Fetch All Remotes. The Add and Edit dialog has a name, a URL, and "Test connection". "Fetch '`<remote>`' Automatically" of the Fork app is not built: the automatic fetch is one setting for all remotes (`autoFetch`). |
| Verbose output | The `verboseGitOutput` setting | Network commands run with `--verbose`. |
| Git flow | The Branch button | Initialize, Start and Finish a feature, a release, and a hotfix, with the settings of the Fork app, and "Remove Git Flow" (S4). The page runs plain git commands, not the `git flow` program, and it keeps the names in the `gitflow.*` config values, as `git flow` does. Finish of a feature: an optional rebase on the development branch, a merge into it (with `--no-ff`, unless the branch has one commit and "No fast-forward" is off, as `git flow` in the Fork app), and a delete of the branch. Finish of a release or a hotfix: a merge with `--no-ff` into the production branch, a tag (annotated when the dialog has a message), a merge with `--no-ff` of the tag (or of the branch, with "Back merge" off) into the development branch, as `git flow` does, and a delete of the branch. The delete runs only after all merges worked. |
| Lean branching | The Branch button | Start a branch from the main branch, Sync (rebase on the main branch, with stash and reapply), and Finish (merge into the main branch and delete the branch). As in the Fork app, the merge fast-forwards only when the branch has one commit and "No fast-forward" is off. The main branch is a choice for each repository. (S4) |

## Commit actions

The menu of a commit has the entries, the order, the groups, and the words of the Fork app. An entry that cannot run now shows gray, with its reason as a tooltip. The parts of the Harness that the Fork app does not have come after the entries of Fork. All rows are S3, unless a row says another slice.

| Group | Entries | Behavior |
|---|---|---|
| Refs | One row for each branch, remote branch, and tag of the commit, in the order of its ref labels. With more than five, they are in one submenu, "7 Branches and Tags" | A submenu: the name as a title, a row of three icon buttons for a branch (Pin, "Show only the commits of", and "Hide in the commit list"), then the menu of that ref in the commit list (see below) |
| New | New Branch... (Ctrl+Shift+B), New Tag... (Ctrl+Shift+G) | The dialogs of [Branches, tags, and remotes](#branches-tags-and-remotes), at this commit |
| Merge and rebase, on a commit that is not on the current branch | Merge into '`<branch>`'..., Rebase '`<branch>`' to Here..., Interactively Rebase '`<branch>`' to Here... | The merge and rebase dialogs. The interactive rebase is gray: the page rebases interactively only the commits of the current branch. |
| Interactive Rebase, on a commit of the current branch | A submenu: Interactively Rebase '`<branch>`' to Here..., then the title "Quick Actions" with Reword..., Edit..., Squash into Parent..., Fixup into Parent..., and Drop... | [Interactive rebase](#interactive-rebase) of the commits after this one (gray on the last commit). A quick action runs the interactive rebase with one changed row: Reword asks for the message, and Edit stops at the commit (S4). |
| Reset | Reset '`<branch>`' to Here... | Soft (keep the changes staged), Mixed (keep them in the working tree), or Hard (discard them). Hard asks first and names what is lost. |
| Commit | Checkout Commit..., Cherry-pick Commit..., Revert Commit..., Save as Patch... | Checkout detaches HEAD, with the choices for uncommitted changes. Cherry-pick has "Add the origin line" (`-x`) and "Do not commit", and it is gray on a commit of the current branch. Revert has "Do not commit". For a merge commit, both ask for the parent, and both say whether they have conflicts. Save as Patch saves the commit as a patch file. |
| Compare | Compare to Local Changes | The diff from this commit to the working tree, in the Details pane. "Show the commit" or a click on another commit ends it. |
| Copy | Copy Commit SHA (Ctrl+C), Copy Commit Info (Ctrl+Shift+C) | S1 |
| Harness | Undo Last Commit | On the HEAD commit, a soft reset to its parent: its changes are staged again. Its message goes back into the commit box when the box is empty, and it is the first of the recent messages. The entry is also in the arrow menu of the Commit button. |
| Harness | Claude, the custom commands, More | Submenus. Claude: "Explain with Claude..." and "Code Review with Claude..." ([Accounts, pull requests, and Claude](#accounts-pull-requests-and-claude)) (S4). Custom Commands: the custom commands for commits (S4), only when there is one. |
| In More | Push '`<branch>`' up to Here..., Copy as Patch, Open on the Web | Push: on a commit of the current branch that is not pushed, it pushes the commits up to this one. Open on the Web: the page of the commit on the site of the remote. |
| In More | Bisect | A submenu: start with this commit as good or bad ([In-progress states](#in-progress-states)) (S4) |
| In More | Collapse or Expand This Merge, Collapse All Merges, Expand All; Highlight This Author; Configure Custom Commands... | [Commit list](#commit-list) (S4) |

**While HEAD is detached,** the menu has no entry that acts on the current branch, as in the Fork app: no Merge, Rebase, Interactive Rebase, Reset, Undo Last Commit, or Push up to Here. The menu of each ref (in the commit list and in the Git sidebar) has no Merge, Rebase, or Interactively Rebase entry. A commit does not drag onto another commit, and the command "Interactive rebase of the current branch" is not in Quick Launch.

**The menu of a ref in the commit list.** It is the menu of the Git sidebar without the entries that the commit menu already has: the checkout of a local branch or a tag, Pull, Rebase, Interactively Rebase, New Branch, New Tag, Tracking, and Checkout as Worktree. A key shows only in the Git sidebar, where it runs the entry.

- A local branch: Fast-Forward to '`<upstream>`' (gray when the branch is not behind it, or has commits that the upstream does not have), Push to '`<remote>`'..., Push and Create Pull Request on '`<remote>`'; Merge into '`<branch>`'...; Rename..., Delete...; Claude; Copy Branch Name. The current branch has the same entries: Merge and Delete are gray.
- A remote branch: Checkout...; Merge into '`<branch>`'...; Rename..., Delete...; Claude; Copy Branch Name.
- A tag: Show Tag Details...; Push to '`<remote>`'...; Merge into '`<branch>`'...; Delete...; Copy Tag Name.

**More than one selected commit:** Cherry-pick... (the oldest first); Squash into Parent..., Drop...; Save Commit Range as Patch...; Claude ("Explain the Changes with Claude..." for two commits); Copy Commit SHAs, Copy Commit Info; More with Copy as Patch.

**A Git stash row:** Apply..., Rename... (F2), Save as Patch...; Delete... (Delete); "Apply and Delete the Stash", "New Branch from This Stash...". F2 and Delete work on a selected stash row of the commit list, as in the Fork app.

### The More submenu

A menu keeps the entries of the Fork app on its first level. The rare parts of the Harness are in one submenu, "More", at its end. While you have no custom command for the target, More has "Configure Custom Commands...", and there is no Custom Commands submenu. Each entry of a menu of the Git page has the capital letters of the Fork app, such as "Hide Remote Branches".

**Submenus:** a submenu opens on hover, with Right, or with Enter, at the side of its row, and it closes with Left or Esc ([Keys of the window](settings-and-keys.md)).

## In-progress states

git stops in the middle of some commands. The page shows the state in a banner under the Repo tab strip, and the Repo tab shows a mark: the name of the state, or only a warning mark in place of the dot in a Repo tab narrower than 210 px, so the name of the Repo stays.

| State | The banner shows | Buttons | Slice |
|---|---|---|---|
| Merge | As in the Fork app: "Merging '`<branch>`' into '`<branch>`'. Fix 1 conflict and then continue.", and "All conflicts fixed." when no conflict is left. The commit box commits the merge | Abort | S3 |
| Rebase | "Rebasing `<branch>` on `<commit>`: step 3 of 7", and the commit of the step as a link. "Fix 1 conflict" is a link to Local Changes in each state, and it stays whole in a narrow banner. | Continue, Skip, Abort | S3 |
| Cherry-pick, Revert | The commit, as a link | Continue, Skip, Abort | S3 |
| Patch series (`git am`) | The patch of the step | Continue, Skip, Abort | S3 |
| Bisect | "Bisect: about 4 steps left", the good and the bad commit as links | Good, Bad, Skip, End bisect | S4 |

- The banner also shows for a state that a Session or a terminal started.
- Abort and Skip ask first. An abort of a merge keeps the changes that were there before the merge.
- "Continue" is off while a conflict is left, and it says so.
- "Continue" commits the resolved step with the message that git prepared, and no editor opens.
- During a merge, the commit box shows the message that git prepared (`MERGE_MSG`), with its `# Conflicts:` lines, as in the Fork app. An edit of the message goes into `MERGE_MSG`, and the draft of the commit box stays for after the merge. The commit keeps the `# Conflicts:` lines, as the Fork app does. The commit button is off while a conflict is left. A merge commit needs no staged file. A rebase and a cherry-pick keep the author of each commit.
- After a conflict that ends, the submodules update when they need it.
- **Bisect:** "Bisect" in the More submenu of the commit menu starts it: "Start Bisect: This Commit Is Good" or "... Is Bad". During a bisect, the same submenu marks a commit good or bad, or skips it. Good, Bad, and Skip in the banner mark the commit that git checked out. The page checks out each step, and it selects that commit in the list. The good commits show green marks and the bad ones red marks. When one commit is left, the banner says "Bisect: the first bad commit is `<id>`", and the page selects that commit. "End bisect" goes back to the branch. It asks first while the bisect has not found the commit.

## Interactive rebase

All of this section is S4.

- **Dialog:** the commits after the picked commit up to the tip, as `git rebase -i <commit>` takes them, the oldest at the bottom, each with its action: Pick, Reword, Edit, Squash, Fixup, or Drop. You drag a row to move it, or press Alt+Up and Alt+Down. Shift and Ctrl select many rows, and a key sets the action of the selection: P, R, E, S, F, and D. A reword opens the message in place. A squash shows the joined message, which you can edit. Merge commits stay out of the list, and the dialog says that the rebase makes the history straight.
- **What changes:** the dialog says how many commits get a new ID, join the commit below, or go. Before the first change, the same line says "Nothing changes yet. Set an action or move a row." The dialog keeps its height: when a second line shows, the list gets lower, and no row and no button moves. A commit that is on a remote shows "pushed", the dialog warns that the branch then needs a force push, and Rebase asks first. With uncommitted changes, "Stash and reapply the changes" (`rebaseAutostash`) shows.
- **Preview:** the right part shows the changes of the selected row.
- **Close:** after you changed an action or the order, Esc, Cancel, and a click outside the dialog ask first: "Throw the rebase plan away?", as in the Fork app. With no change, they close at once.
- **Settings:** "Make a backup branch first" (`rebaseBackup`: the branch `backup/<branch>-<time>`), and "Update the branches on the way" (`interactiveRebaseUpdateRefs`).
- **Root:** "Rebase Interactively from the First Commit..." in the More submenu of a branch.
- **Run:** the page gives git the whole plan at the start, so no editor opens ([ADR 0012](../../adr/0012-git-page.md)). An Edit step stops the rebase: the banner shows "Stopped to edit `<commit>`". You change files, amend in Local Changes, and Continue. Continue with staged changes also amends the commit, and it keeps its message. Each planned message belongs to its commit: when git asks for the message of a reword or of the end of a squash, the page gives the planned message, also after a stop at a conflict. For other steps, the page gives the message that git prepared. A rebase that stops at a conflict closes the dialog, and the banner shows the conflict.
- **Quick actions:** "Edit the message", "Squash into the parent", "Fixup into the parent", and "Drop" in the commit menu, and a drag in the commit list, run the same rebase with a ready plan. Squash, Fixup, and Drop also work for many selected commits. They ask first when the commits are pushed. When a merge commit comes after the commit, they do not run, because the rebase would make the history straight: use the dialog.
- **Fixup commit:** "Commit as a Fixup of..." in the arrow of the Commit button makes a `fixup!` commit of a commit of the current branch, and the dialog has "Autosquash". It is on when the list has a `fixup!`, `squash!`, or `amend!` commit, and it moves each of them under its commit.
- **Authors:** the dialog shows author names through `.mailmap`.

## Conflict resolver

All of this section is S4. The lists and "Resolve with" of [Local Changes](#local-changes) are S3.

- **Open:** "Open in the conflict resolver" on a conflicted file, or a double-click on it. A click on a conflicted file in Local Changes shows the "Merge conflict" panel of the Fork app: "Select the changes or merge them manually", the path, and a card for each branch (the other branch at the left, the current branch at the right; in a panel narrower than 560 px, one under the other) with its change (modified, added, or deleted) and its commits that changed the file. A check box at each card selects the changes to take. With both, "Merge" opens the conflict resolver. With one, "Resolve Using '`<branch>`'" takes that side; for a file that the side deleted, it deletes the file. When you changed the text of the file since git stopped at the conflict, a pick of a side asks first. "Mark as Resolved" asks first for a file with conflict marks. "Merge in `<tool>`" runs the first external merge tool, and its arrow lists the other tools. For a binary file and for a Git LFS file, the panel says that git cannot merge the file and that you take one side.
- **Layout:** the two sides at the top and the result under them (the default), or three columns with the result in the middle (`mergerLayout`). A button in the header switches the layout. In "two over one", you drag the border between the sides and the result, and the two parts scroll together. The headers show the branch names. A gray word after the name says whose side it is: "mine" and "theirs", and in a rebase "new base" and "your commit", because git turns the sides round there. For a stash that conflicts, they show the branch and "Stashed changes". The rows of each conflict line up in all columns, so the columns keep equal widths.
- **Use:** each conflict has check boxes for the lines of each side, and a click on the text of a line ticks it too. The result block of each conflict has buttons to take one side or both in each order, "Edit" to type the text of that conflict, and "Undo". "Undo" in the toolbar and Ctrl+Z take back the last pick or edit, one by one. "Take all of `<branch>`" does it for the file. "Edit the result" turns the whole result into one text field, with the caret at the current conflict. Marks next to the scroll bar show the conflicts: red while open, green when resolved. F7 and Shift+F7 move to the next and the previous conflict.
- **Save:** "Resolve" (Ctrl+Enter) writes the result into the file of the working tree and stages the file. It writes only that file, and it keeps the line ends of the file. It is off while a conflict is left. When another program changed the file after the resolver opened, it asks before it replaces that text. Close or Esc asks first when you picked or typed something.
- **Other files:** for an image, a Git LFS file, a binary file, a submodule, and a file that one side deleted, the tool shows both sides and you pick one with the button next to its name: "Take this file" (or "Take this commit"), or "Keep the file" and "Delete the file". A text file over 2 MB or a file that is not UTF-8 counts as a binary file.
- **Undo:** "Reset to the conflict" in the file menu brings the conflict back.
- **External merge tool:** "Open in the external merge tool" runs a tool of the `externalMergeTools` setting (a name, a program, and its arguments). The file counts as resolved when the tool ends with code 0 and the file has no conflict marks: then the page stages it. `${local}`, `${remote}`, and `${base}` are temp copies of the three sides, and `${merged}` is the file of the working tree.

## Blame and file history

All of this section is S4. Both open in the Large view, over the page.

| View | Behavior |
|---|---|
| Blame | Each line of a file with its commit: the author, the date, and the short ID, in bands by commit. A click on a band shows the commit, with "Show in the commit list" and "Blame the commit before". Back and Forward buttons step through the blamed commits. A Blame that you open from a file history goes back to that history with its place. "Go to line" is Ctrl+G. A time line colors the bands by age. |
| File history | The commits that changed a file, across renames, with the diff of the selected commit and a time line. Two selected commits compare. The menu of a commit has the commit actions, "Reset the File to This Commit...", "Save as...", and the external diff tool. It shows the history on the branch of the commit that you came from. |
| Folder history | The same for a folder, from the File Tree tab |
| History of lines | The commits that changed the selected lines of a diff |
| Open | The file menus, Quick Launch ("File history: `<name>`"), and the diff menu. The menu of a folder in the File Tree tab has "Folder history". A file of Local Changes shows the version of HEAD. The keyboard is in the view at once: the arrow keys, Home, and End step through the commits of a history, and the arrow keys scroll a blame. |
| Long reads | A blame and a file history read in parts. The lines of a blame show first, and the bands come as git finds them. Cancel stops the read and keeps what came. |

## Patches

| Action | Behavior | Slice |
|---|---|---|
| Save as patch | A commit, a range of commits (one file), a Git stash, a file of a commit or of a list, or the changes of the working tree. A patch of commits has their commit data (`git format-patch`). A patch of the working tree includes its untracked files. The dialog starts in the last patch folder. | S3 |
| Copy as patch | A commit, the selected commits, or a file of a diff (the menu of a line), to the clipboard | S3 |
| Apply patch | "Apply patch..." in Quick Launch, a `.patch` or `.diff` file that you drop on the page, or Ctrl+V with a patch in the clipboard. The dialog shows the files of the patch and whether it applies with no conflict. Choices: apply to the working tree, apply and stage, or apply as commits (`git am --3way --keep-cr`, only for a patch with commit data). The dialog keeps the last choice. | S3 |

## Worktrees

| Action | Behavior | Slice |
|---|---|---|
| List | The Worktrees section of the Git sidebar (`showWorktrees`) | S1 |
| Open | A double-click opens the worktree as a Repo tab. | S1 |
| New worktree | The Branch button, Quick Launch, and the menu of the Worktrees section: the folder, and a new branch or one that exists. The default folder is next to the repository, as `<repository>-<branch>`. The Folder field shows the end of its path. A new branch has a start point, HEAD at the start. A branch that another worktree has is not in the list. The new worktree opens as a Repo tab, and the New Session page lists it, because both read `git worktree list`. | S3 |
| Check out as a worktree | The menu of a local or a remote branch. A remote branch gets a local branch with the same name. | S3 |
| Remove | The menu of a worktree. It asks first. The dialog names the changed and untracked files, the commits of a detached HEAD that are on no branch, the lock, and the Session that the Harness made the worktree for. It says that ignored files go too and that the branch stays. The Repo tab of the worktree closes. When a program works in the folder, for example a Terminal, git removes the worktree, but Windows keeps the folder: the failure dialog says so, and the Repo tab closes too. A worktree whose folder is gone shows "Forget the Worktree...". | S3 |
| Lock, Unlock | The menu of a worktree. Lock asks for an optional reason. git then does not prune, move, or remove the worktree. The row shows "locked", and its tooltip shows the reason. | S3 |
| Move | The menu of a worktree: `git worktree move` to a new folder. A Repo tab of the worktree moves with it. A worktree inside its folder keeps its link (`git worktree repair`), and its Repo tab moves too. Not for the main worktree or a locked one. | S3 |
| Copy path, Show in Explorer, Console | The menu of a worktree | S3 |
| Prune | "Prune Worktrees" in the menu of the Worktrees section: git forgets each worktree whose folder is gone. It asks first and names them. | S3 |

The page changes a worktree only through git. It never moves or deletes a worktree folder itself.

The worktrees that the Harness makes for Sessions (`.claude\worktrees`) show here as all others do ([Worktree](window.md#worktree)).

## Submodules and Git LFS

All of this section is S4. The lists and the diffs are S1.

| Area | Actions |
|---|---|
| Submodules | Add (a URL and a path), Update (one or all, with init), Open as a Repo tab, Move, Change the URL (it syncs the parent too), Delete (it asks first), "Discard the changes of the submodule" (it asks first), and custom commands. A click on the title of a submodule Repo opens its parent. The diff of a submodule lists the commits between the two IDs. |
| Git LFS, setup | "Initialize Git LFS" and "Remove Git LFS from this repository" in Repository settings. "Track with Git LFS..." on a file: a pattern, written to `.gitattributes`. |
| Git LFS, data | Fetch, Pull, and Prune, each with its progress. "Download" on a file that is not here. Push and pull show the total LFS progress. |
| Git LFS, status | A dialog: the LFS files to push, and the LFS files of the working tree that are not downloaded |
| Git LFS, locks | A dialog with all locks, a filter, and "Unlock" for many. "Lock" and "Unlock" in the file menus. A locked file shows the owner. |

- **No `git-lfs` in a read:** the page reads the Git LFS state, the tracked patterns, and the LFS files itself: `.gitattributes`, the hooks of the repository, the pointers through `git cat-file`, and the object files in `.git\lfs\objects`. Each `git lfs` command runs as a Git operation. So the lock list and the prune plan show in the Activity log.
- **The Git LFS dialog** shows the state, the tracked patterns with "Stop tracking", the files to push, and the files that are not downloaded, with Fetch, Pull, Prune, Locks, "Initialize Git LFS", and "Remove Git LFS". In a Repo that tracks a pattern or has a lock, the "Git LFS" item of each file menu opens it, and it has Download, Lock, Unlock, "Unlock with Force", and "Track with Git LFS..." or "Stop Tracking". In another Repo, only "Track with Git LFS..." is in the More submenu of a file in Local Changes. A pattern that comes through an attribute macro of `.gitattributes`, such as `*.png lfs` with `[attr]lfs filter=lfs ...`, shows "Stop tracking" as off: `git lfs untrack` cannot remove such a line, and the page does not edit `.gitattributes` for it. Its hover text says to edit that file.
- **Prune** asks first with the objects of `git lfs prune --dry-run`: the count line first, then each object, in each order that git-lfs prints them. "Remove Git LFS" runs `git lfs uninstall --local`, and "Initialize Git LFS" runs `git lfs install --local`. The global git config does not change.
- **The lock list** is read only when you open the Locks dialog, or after a lock or an unlock. The page keeps it, and a file row shows the owner from that list. A file that matches a tracked pattern shows an "LFS" mark.
- **Submodules:** a double-click on a submodule in the Git sidebar opens it as a Repo tab. "Delete" runs `git submodule deinit -f` and `git rm`. "Discard the changes" runs `git submodule update --init --force`. "Sync the URL" runs `git submodule sync`.

## Custom commands

All of this section is S4.

- A custom command is a named command of your own. It shows in the menu of its target: the repository (the gear of the Git sidebar and Quick Launch), a commit, a branch, a tag, a file, or a submodule. The commands show in the "Custom Commands" submenu, with "Configure Custom Commands…" at its end. With no command for the target, only "Configure Custom Commands…" shows. A name with `/` groups: "Build/Debug" shows as "Build › Debug".
- **Kinds:** a program with arguments, a bash script (run by Git Bash), and a URL that opens in the browser.
- **No shell:** the page splits the arguments of a program into a list first (quotes keep spaces), and then it puts in the values. So a value is always one argument, and no shell reads it. An argument that is only a value and that is empty drops, so a check box can add `--force`. A bash script gets the values as bash variables (`${repo_name}` for `${repo:name}`), never as text in the script. A link takes only `http` and `https`, and its values are URL-encoded.
- **Values:** the text can use `${repo}` (the path), `${repo:name}`, `${sha}`, `${ref}`, `${ref:short}`, `${file}`, `${file:name}`, and `${submodule}`. The editor lists them.
- **Dialog first:** a command can ask before it runs, with text fields, branch lists, file pickers, and check boxes. Each control has a name, and the text uses it as `${name}`.
- **Run:** a command runs as a Git operation: it shows in the Activity log with its output, and you can cancel it. "Show the output" and "Refresh after the run" are choices of the command.
- **Where they are kept:** your commands, for all repositories or for one repository, are in the side store. A repository can share commands in `.fork/custom-commands.json`: the page reads that file, and it asks one time for each new or changed shared command before it runs it. The file is a JSON list of commands with the fields of the editor (`name`, `target`, `kind`, `program`, `args`, `script`, `url`, `controls`, `showOutput`, `refresh`). The yes holds for the SHA-256 hash of the command, so a change of one character asks again.
- **Order:** you drag the commands in the editor.

## Accounts, pull requests, and Claude

All of this section is S4.

- **No sign-in in the Harness:** the page keeps no account and no token. For GitHub, it uses the `gh` program when it is installed and signed in. When `gh` is not installed or not signed in, each GitHub part shows one line that says so, and the rest of the page works. A Repo with no GitHub remote shows no GitHub part. A test instance never runs `gh`.
- **GitHub:** the Clone dialog lists your repositories. The Git sidebar gets a "Pull requests" section (the newest 40, with the state: draft, merged, or closed) and an "Issues" section (the open ones) for the repository, each with a filter by author and by assignee. A click shows the branch of the pull request in the commit list, and the menu opens it in the browser. A click on an issue opens it in the browser. A bell in the toolbar lists your GitHub notifications, with the count of unread ones. The page reads GitHub again after 2 minutes, only while a part shows.
- **Avatars:** with `avatarsFromWeb` on, the page loads the pictures of GitHub (for a GitHub noreply email) and Gravatar. It is off by default, because it sends the email hashes of the authors to those sites. The engine server loads each picture, so the window loads no web address. With no picture, the initials show.
- **Commit message from Claude:** the first item of the ≡▾ menu of the commit box. It gives the staged diff (at most 200 KB) to a short Claude run with no Session, and it puts the answer in the box: the first line is the subject, and the rest is the description. It uses plan tokens, so it runs only on a click. It shows "Claude writes the message..." and Cancel.
- **Short Claude run:** the engine server runs the Engine as the /usage run does: through the Session host, with no transcript, no settings files, no tools, one turn, and a short system prompt, in an empty folder of the data folder. So it needs no sign-in and no API key, and no Session shows in the Sidebar. It stops after 3 minutes.
- **Explain with Claude:** in the menu of a commit, of two selected commits, and of a file in a diff. A dialog gives that diff (at most 200 KB) to a short Claude run and shows the answer, with Copy. It shows "Claude reads the change..." and Cancel. A close of the dialog stops the run.
- **Review with Claude:** in the menu of a commit and of a branch. It opens the New Session page in the folder of the Repo, with a Prompt that asks for a review of that commit or of the branch against its base. The base is the default branch of `origin`, else `main` or `master`.
- **Repository statistics:** a dialog with the commits over time, by author, by weekday, and by hour, for a time range, and a tree map of the 400 files with the most changes, colored by their top folder. It counts the commits of the current branch by their author time. The weekday and the hour are in the time zone of the author.

## Git operations

A Git operation is one git command that writes to a Repo or talks to a remote.

- **One at a time:** each worktree runs one operation at a time. The next one waits, and the Operation line says "Waits for: Fetch".
- **Operation line:** while an operation runs, the Repo box shows a ring, the name of the operation, and its progress: "Push: Writing objects 45%". A local operation shows there only after 0.3 s, so a stage or a commit does not blink. After a fetch, a pull, or a push that you started, the Repo box says the result for 2.5 s: "Fetch: nothing new", "Pull done", "Push done". A click opens the Activity log.
- **Activity log:** a panel over the right part of the page. It lists the operations of all Repos, the newest first: the name, the Repo, the start, the time, and the result. A row opens its command line and its output. Automatic fetches are in their own part, closed by default. With `activityDetail` on, the rows start open.
- **Cancel:** each running operation has Cancel. It stops the git process and all processes under it. Then the page reads the Repo again. In a dialog, the progress shows at the left of the buttons, Cancel stops the operation, and the confirm button is off, so the dialog keeps its size. Esc closes the dialog, and the operation goes on. After 2 s, a Hide button does the same. A process that the stop does not reach, such as the `sleep` of a git hook, can hold the output of the operation. So 2 s after the stop, the operation ends as "Canceled" anyway.
- **Failure:** a failed operation opens a dialog in the window where you started it, as in the Fork app. When no Git page shows in that window, and for an operation that no window started, each window with a Git page in view shows the dialog. It says: "Push failed", the Repo, what to do for a known failure (a lock, a refused push, a sign-in, a time limit), the command line, and the whole output of git. The output wraps, and it starts scrolled to its end. Close has the focus, so Enter and Esc close the dialog. With "Pull first…", that button is the main one and has the focus. After an amend or a rebase of pushed commits, "Force push…" stands in its place: it asks at once, with the commits that the remote loses. "Show in the Activity log" opens the row of the operation, "Copy the output" copies it, and a stale lock adds "Remove the lock". For a sign-in failure, the dialog says to sign in with Git Credential Manager or to load the ssh key, and to run the operation again: Git Credential Manager then shows its own sign-in window. When the remote refused the user name or the password, the dialog says that. A connection that broke in the middle of the transfer has its own text. A push that a rule or a hook of the remote refused shows the reason that the remote gives, and a push that the pre-push hook of the Repo stopped says so. Only a push of the current branch that is behind the remote offers "Pull first…": it opens the Pull dialog, and the Push dialog comes back after the pull. A dialog of the page that started the operation shows the failure inside itself, with the same output, so no second dialog opens. The commit box shows a failed commit the same way, under the message. A failure that ends while another dialog of the page shows waits until that dialog closes. One failure shows one message: an action never adds its own notice to the dialog. A conflict opens no dialog and no notice: the In-progress banner shows it. An operation that git refuses because files still have a conflict is a normal failure, and its text says to resolve them first. Only a conflict with no In-progress state (an apply of a stash, and the reapply after a pull or a rebase) shows a short notice, which closes by itself. A failed stage with "Ignore white space" on shows only its notice with "Stop ignoring white space". An automatic fetch never opens a dialog.
- **Restarts:** an operation continues over a restart of the engine server and a reload of the window. A Quit and a Full restart list the running operations, and you confirm one time. When the running operations end first, the Quit or the Full restart continues by itself. A Full restart that only the Session host needs, after an apply, waits until no operation runs. An operation that ended while no engine server ran gets the result "Unknown", and the page reads its Repo again. An operation that waited in the queue at a restart of the engine server does not run: its result is "Canceled".
- **Time:** a local operation stops after 10 minutes. A network operation has no such limit: after 5 minutes with no output, the Operation line says "No output for 5 minutes", and 6 hours end it.
- **Remove the lock:** the process helper sees the names and the start times of the processes, not their folders. A git process that started after the last write of the lock cannot hold it, so the git commands of other agents do not matter. The question names each git process that is older than the lock, with its start, and you decide: a git process that hangs since days must not keep the lock for ever. An operation of the page in that worktree refuses the removal.
- **Client values:** each value that the UI sends to an action has a form: a ref name, a revision, a remote URL, a path in the Repo, a full path, or free text. A value that does not fit is refused with a plain text, such as "A name cannot start with "-".". No value becomes a git option: each git call puts `--end-of-options` or `--` before the values of the client, or the action checks the value first. A path in the Repo cannot be a full path or have a `..` part or a `.git` part, and a file or a folder that an action makes at a full path cannot be in a `.git` folder.
- **After each operation,** the page reads the Repo again at once.

## Waits

Each wait shows the one spinner of the Harness and a text that says what the page waits for ([Waits](window.md#waits)). A button that starts work shows the spinner and its busy text while the work runs. The spinner stands still with reduced motion.

| Wait | Text |
|---|---|
| The open page looks for Repos | "Looking for repositories..." |
| A Repo opens | "Opening `<name>`..." |
| The commit list loads | "Loading the commits... 12,000" |
| "Show more" loads the next commits | "Loading more commits..." |
| "Try again" after a failed load of the commits | "Reading the Repo..." |
| The status reads | "Reading the changes..." |
| The Git sidebar reads the refs | "Reading the refs..." |
| A diff, a file, or a file tree loads | "Loading the diff...", "Loading the file...", "Loading the files..." |
| The details of a commit load | "Loading the commit..." |
| A search runs | "Searching... 12 s, 5 found" |
| A blame or a file history loads | "Reading the history of `<file>`..." |
| An operation runs | Its name and its progress, in the Operation line and at the left of the buttons of its dialog |
| An operation waits | "Waits for: `<operation>`" |
| git asks a question | "git waits for your answer" |
| A dialog checks for conflicts | "Checking for conflicts..." |
| Test connection | "Testing the connection..." |
| The Apply patch dialog reads the patch | "Checking the patch..." |
| A dialog reads the commits of a plan (reset, interactive rebase) | "Reading the commits..." |
| The Git LFS dialogs | "Reading the Git LFS files...", "Reading the Git LFS locks..." |
| The Repository manager scans | "Looking for repositories..." |
| The GitHub rows load | "Reading GitHub..." |
| Repository statistics | "Counting the commits..." |
| Commit message from Claude | "Claude writes the message..." |
| Explain with Claude | "Claude reads the change..." |
| An external diff or merge tool runs | "The external tool runs..." |
| The custom commands editor, Repository settings, and the `.gitignore` templates load | "Reading the custom commands...", "Reading the settings...", "Reading the templates..." |

A wait shorter than 0.3 s shows nothing.

## Destructive actions

Each action below asks first. The dialog names what is lost, and its confirm button names the action. It opens at once: while git still looks for what is lost, it says so, and the confirm button is off. The focus starts on Cancel. The confirm button is red when the action destroys something. When a Git dialog asks, Cancel goes back to that dialog.

A question about files names each file, up to 200 of them and then "and N more files", and says what it is: changed, new file, deleted, resolved, or "untracked, in the way" (git replaces an untracked file, or a whole untracked folder, that has the name of a file of the other commit). Other programs change files while a question is open. So the page looks one more time after your yes: when more files would go, it asks again with the new list.

**Links:** a junction in a Repo, such as `node_modules` that leads to the folder of another worktree, is a plain folder for git. git goes through it, and it empties the folder behind it when it removes a worktree or a submodule, or when it writes a file at the place of the link. So the page never lets git do that. A remove of a worktree or a submodule, a hard reset, a checkout with "Discard changes", a stash, a discard, and an abort take the link away first, and the folder behind it stays. When the operation does not happen, the link comes back. A plain checkout, a merge, a rebase, a pull, a cherry-pick, a revert, and an apply of a stash stop when git must write at the place of a link, and a notice names the link. A discard skips the files behind a link and says so.

**Ignored files:** git writes over an ignored file, such as `.env`, with no word when the other commit holds a file at its place, and no commit has the text that is gone. So a plain checkout, a merge, a rebase, a pull, a cherry-pick, a revert, and an apply of a stash stop, and a notice names the file. A file with the same text stops nothing. The question of a hard reset and of a checkout with "Discard changes" names the file as "untracked, in the way".

**Undo:** after a delete of branches, tags, or stashes, a notice names them and has an "Undo" button for 20 seconds. It brings a branch back with its upstream, a tag with its message, a stash to the top of the list, and what went on the remote too, when nobody made the same name there again. The commits that leave a branch through a reset stay in "Show Lost Commits (Reflog)".

| Action | The dialog says |
|---|---|
| Discard files, a hunk, or lines | The files with their added and removed lines. "These changes are lost.", or for untracked files "The files go to the Recycle Bin.", or both |
| Discard all changes | The counts of changed and untracked files, and each file |
| Reset, hard | The commits that leave the branch, with their subjects (the first 10), and each file whose changes go. "Show Lost Commits (Reflog)" shows the commits again. |
| Check out with "Discard changes" | Each file whose changes go |
| Check out a remote branch with "Reset it to" | The commits that leave the local branch, with their subjects (the first 10) |
| Force push | The commits of the remote branch that the push removes, with their subjects (the first 50, then "and N more commits") |
| Delete a branch | The branch, and for a branch that is not merged: "N commits are only on this branch.", or "not merged, its commits are on other refs" when another branch or a remote branch has them |
| Delete a remote branch or a remote tag | The remote and the name. "Other people lose it too." The page looks at the remote first: when somebody pushed to the branch after the last fetch, it stops and says so. A branch that is gone on the remote already counts as deleted. |
| Delete a tag | The tag and its commit |
| Drop a Git stash | The message and the count of files of each stash |
| Remove a worktree | The folder, each link in it to a folder outside (the first 5), each changed and untracked file, and each repository inside the folder (a clone or a submodule, also in an ignored folder) with the count of its changed files and of its commits that are on no remote. A worktree that holds another worktree is not removed: the page names that one, because git would delete it with its work and say nothing. |
| Prune the worktrees | The folders that are gone, their branches, and the commits that are on no branch |
| Reset a file to a commit | The files. "The changes of these files in the working tree are lost." |
| Remove a remote | The remote and the count of its branches |
| Delete a submodule | The path, and each changed and new file in it |
| Discard the changes of a submodule | The path, each file whose changes go, and the commits that are on no branch then. Untracked files stay. |
| Abort a merge | The files that you resolved, and each other file that was staged since the merge started, because git takes those too. "Changes that are not staged stay." |
| Skip a step of a rebase, a cherry-pick, a revert, or a patch series | The commit, and the files that go: those that you resolved, and in a rebase each file with uncommitted changes, also one that another program changed |
| Take a side, or mark as resolved, in a conflict | The files that you changed since the conflict, and the files that go because this side deleted them, or the files that still have conflict marks. A file that another program resolved in the meantime stays as it is. |
| Drop a commit with the quick action | The commits with their subjects |
| Abort a rebase, a cherry-pick, a revert, or a bisect | "The work of this rebase is lost." with the count of steps done, and the files that go, as for a skip. For a rebase, also each commit that somebody made in it, for example an agent that works in the folder: "1 commit made in this rebase leaves the branch.", with the place that shows it again. A commit that the rebase only moved is not named, because the branch gets its old one back. For End bisect, the steps are the marked commits. |
| Rewrite pushed commits (amend, interactive rebase, undo the last commit) | "These commits are on `<remote>`. The branch then needs a force push." (for one commit: "This commit is on `<remote>`. …") |
| Remove a stale `index.lock` | The age of the file, and each git process that runs since before the file, with its start; else "No git process that runs now can hold this file." |
| Git LFS prune, Remove Git LFS | What goes |

## Sessions in the same Repo

Sessions run git in the same Repos while the page is open.

- **The page never blocks a Session:** a read of the page takes no lock.
- **`index.lock`:** when an operation of the page meets the lock of another git process, it tries a short operation again 3 times in 1.5 s. Then the notice says "Another git process works in this Repo. Try again." A lock file that is older than 10 s, with no operation of the page in the Repo, adds "Remove the lock".
- **HEAD moves:** when a Session commits, checks out, or resets, the page shows the new state after its next refresh. A dialog that you opened before shows "The Repo changed" and reads its values again. An operation that was prepared on the old HEAD does not run: "HEAD moved from `<id>` to `<id>`. Check and run it again." A plain commit asks only for the same branch: it goes on top of a commit that a Session made a moment before.
- **The working tree changes:** the lists and the open diff follow. A selection of lines that is no longer there clears.
- **A Session checks out the branch of the page,** or the page checks out while a Session works: the page does not stop you, but the Checkout, Reset, Rebase, Pull, and Discard dialogs show "A Session runs in this folder: `<name>`" when a Session that runs has this worktree as its folder. With more Sessions, one line has their count and at most three names, such as "6 Sessions run in this folder: Fix the build, Write the docs, Run the tests, and 3 more".
- **States from outside:** a merge or a rebase that a Session started shows its banner, and the page can continue or abort it.

## Refresh

- The page reads a Repo again after a change of its working tree, its index, its HEAD, or its refs, and after each of its own operations.
- An operation ends for the page when the new state is there: the dialog closes, and the Repo box, the branch list, and the counts change together. Only the states of the submodules come later, because git needs most of a second for them on Windows. The page reads them only in a Repo that has a `.gitmodules` file.
- A burst of changes makes one read. The reads of one Repo never run twice at a time, and the page waits longer between reads when a read is slow or finds nothing new ([ADR 0012](../../adr/0012-git-page.md)). A build or a dev server that writes into an ignored folder does not make the page late: a commit, a stage, or a change of another file shows after at most 2 s and the time of the read.
- A read of a file is not a change. Windows updates the last access time of a file that git reads, and `fs.watch` reports it as a change. So the watch skips a change event of a folder, and a change event of a file that was not written in the last 10 s.
- The Harness watches each Repo one time, also when more than one part of it follows the Repo. Windows gives it no event at all from a skipped folder: `.git` (its state files have their own small watches), `.claude\worktrees`, the work folders of a Unity Project, and `node_modules` when the `.gitignore` of the Repo names it. An agent that builds in a worktree thus costs the engine server no work.
- A Repo that is deleted and made again at the same path, such as a worktree that an agent removes and adds again, ends its watch. The Harness opens the watch again after 1 s, and then after waits that double up to 30 s. When the watch opens again, the page reads the whole Repo, because the changes before that gave no event.
- Only the Repo that a visible Git page shows follows changes at once. The other open Repo tabs read their state every 60 s (`statusRefreshSeconds`), for the dot. While no Git page shows, the page starts no git process.
- F5 and the Refresh item read the Repo now. The page also reads the Repo that shows when the window gets the focus again.
- A Repo whose reads are slow shows "Slow refresh" in the Repo box, with the time of the last read.

## Credentials and prompts

- The page keeps no password, token, or key.
- Git Credential Manager can show its own sign-in window during a Fetch, Pull, Push, or Clone that you started. An automatic fetch never shows a window. If it needs a sign-in, the Repo tab shows "Sign in needed", and the next fetch by hand asks.
- When git itself asks (a password, the passphrase of a key, a new host key), the page shows a dialog with the text of git, the operation, and a field. The field of a password or a passphrase hides the text. A question with yes and no (a new host key) shows Yes and No buttons. The answer goes to git and is kept nowhere. Cancel and Esc fail the operation.
- When git needs a message that the page did not get before (a merge after conflicts), the page shows the message in a dialog. Lines that start with `#` are left out, as in git. Ctrl+Enter or OK gives the message to git. Cancel stops the operation, as an empty message does.
- An automatic operation never asks. When git asks in it, the git helper fails at once, and the operation fails.

## Keys

The Git page has its own key context, "Git page". A key of the Fork app stays when no row of the Harness key map has it. Else the Harness key wins, and the row says what the action uses in its place. A key of the page applies only where its action can run now: Ctrl+C with no selected commit or file, Space and Enter on a button, and Left and Right in a field do what they do in the rest of the window. While a dialog is open, the keys of the page behind it do not act: Ctrl+Enter in the Push dialog or in the conflict resolver makes no commit. Enter confirms a dialog, and Ctrl+Enter confirms it also from a text field with more than one line.

**A window with only the Git page:** in a window whose only Tab is the Git page, the keys of the Fork app win over the Tab keys of the Harness. The git window of the preset "Harness - Git" is the usual case. These keys then also apply when the focus is outside the page, for example on the Tab strip: Ctrl+1, Ctrl+2, Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+T, Ctrl+Shift+F, and Ctrl+comma. In a window with more Tabs, the keys of the Harness stay, and the keys of the page below (Alt+3, Ctrl+0, Ctrl+PageDown, Ctrl+PageUp) work in each window. The menus, the tooltips, and Quick Launch show the key that applies in the window. The Keys section of the Settings page marks these rows "(a window with only this page)".

| Action | Key | Key of the Fork app | Slice |
|---|---|---|---|
| Open the Git page (whole window) | `` Ctrl+Shift+` ``, and Alt+3 for Local Changes | - (Rider: Git branches, the Commit window) | S1 |
| Quick Launch | Ctrl+P | Ctrl+P | S1 |
| Local Changes view | Alt+3. In a window with only the Git page: Ctrl+1; a second press focuses the commit subject. | Ctrl+1, which is Tab 1 in a window with more Tabs | S1 |
| All Commits view, then the HEAD commit | Ctrl+0. In a window with only the Git page: also Ctrl+2. | Ctrl+2, which is Tab 2 in a window with more Tabs | S1 |
| Next and previous Repo tab | Ctrl+PageDown, Ctrl+PageUp. In a window with only the Git page: also Ctrl+Tab and Ctrl+Shift+Tab. | Ctrl+Tab and Ctrl+Shift+Tab, which move between Tabs in a window with more Tabs | S1 |
| Open a Repo or a folder | Ctrl+O. In a window with only the Git page: Ctrl+T shows the open page in place of a new Repo tab. | Ctrl+T, which is a new Tab in a window with more Tabs; Ctrl+O | S1 |
| Close the Repo tab | Middle-click, ×. In a window with only the Git page: Ctrl+W. On the open page, Ctrl+W goes back to the Repo tab. | Ctrl+W, which closes the Tab in a window with more Tabs | S1 |
| Reopen the closed Repo tab | The Repo tab menu. In a window with only the Git page: Ctrl+Shift+T. | Ctrl+Shift+T, which opens the last closed Tab again in a window with more Tabs | S1 |
| Refresh | F5 | F5 | S1 |
| Search or filter | Ctrl+F | Ctrl+F | S1 |
| Next and previous hit | F3, Enter; Shift+F3, Shift+Enter | The same | S1 |
| Copy the commit ID; copy the path of a file; copy the names of the selected refs in the Git sidebar | Ctrl+C | Ctrl+C | S1 |
| Copy the commit info | Ctrl+Shift+C | Ctrl+Shift+C | S1 |
| Large view; on a file of a file list, the large diff of that file | Space | Space | S1 |
| Next and previous change | F7, Ctrl+Down; Shift+F7, Ctrl+Up | Ctrl+Down, Ctrl+Up | S1 |
| Filter by the current branch | Ctrl+Shift+A | Ctrl+Shift+A | S1 |
| Collapse or open a folder or a merge. In a tree of files, Left on a file or a closed folder goes to the folder above it, and Right on an open folder goes to its first entry | Left, Right | Left, Right | S1, S4 |
| The menu of the selected row: a commit, a file, a ref | Shift+F10, the Menu key | - | S1 |
| Next and previous region: the Git sidebar, the main view, and the Details pane | Tab, Shift+Tab | - | S1 |
| Open in Explorer | Ctrl+Alt+O | Ctrl+Alt+O | S1 |
| Console | Ctrl+Alt+T | Ctrl+Alt+T | S1 |
| Open the selected file in the editor | Ctrl+O, with the focus in a file list | Ctrl+O | S1 |
| Commit | Ctrl+Enter | Ctrl+Enter | S2 |
| Stage or unstage the selection | Enter, Ctrl+Shift+S | Enter, Ctrl+Shift+S | S2 |
| Stage or unstage all | Ctrl+Alt+Shift+S | Ctrl+Alt+Shift+S | S2 |
| Discard the selection | Backspace, Ctrl+Alt+Z | Backspace; Ctrl+Shift+D, which is the Diff pane | S2 |
| Save stash | Ctrl+Shift+H | Ctrl+Shift+H | S2 |
| Rename the selected branch or stash; in the commit list, the selected stash row | F2 | F2 | S2, S3 |
| Delete the selected branches, tags, or stashes; in the commit list, the selected stash rows | Delete | Delete | S2, S3 |
| Open and close a submenu of a menu | Right, Enter; Left, Esc | The same | - |
| Commit and push | Ctrl+Shift+Enter, Ctrl+Alt+Enter | The same | S3 |
| New branch | Ctrl+Shift+B | Ctrl+Shift+B | S3 |
| New tag | Ctrl+Shift+G | Ctrl+Shift+G | S3 |
| Quick checkout | Ctrl+B | Ctrl+B | S3 |
| Fetch | The Fetch button. In a window with only the Git page: Ctrl+Shift+F. | Ctrl+Shift+F, which is the Search page in a window with more Tabs | S3 |
| Quick Fetch | Ctrl+Alt+Shift+F | Ctrl+Alt+Shift+F | S3 |
| Pull; Quick Pull | Ctrl+Shift+L; Ctrl+Alt+Shift+L | The same | S3 |
| Push; Quick Push | Ctrl+Shift+P; Ctrl+Alt+Shift+P | The same | S3 |
| Clone; Initialize | Ctrl+N; Ctrl+Shift+N | The same | S3 |
| Apply the patch of the clipboard | Ctrl+V, with the focus in no field | Ctrl+V | S3 |
| Open in the external diff tool | Ctrl+D | Ctrl+D | S4 |
| Go to line, in Blame | Ctrl+G | - | S4 |
| Set the action of rows, in the interactive rebase | P, R, E, S, F, D | - | S4 |
| Move the selected rows, in the interactive rebase | Alt+Up, Alt+Down | - | S4 |

- **No key:** "Show or hide the Details pane" (the Fork app: Ctrl+Shift+D, which is the Diff pane), "Show lost commits" and "Show ignored files" (Ctrl+Shift+period, which is Zoom in), and the settings of the page (Ctrl+comma, which is the Search page; in a window with only the Git page, Ctrl+comma opens the Git section of the Settings page). Each has a button or a menu item.
- **Zoom:** the keys of the Fork app (Ctrl+= and Ctrl+-) do not apply. The zoom keys of the Harness do.
- **The list of keys:** the Keys section of the Settings page lists each key of the Git page, as it lists every key of the key map.
- **F2** on the Git page renames the selected ref, as F2 in the Sidebar renames the selected Session.
- **Mouse:** Ctrl+click on Fetch, Pull, or Push runs the quick form. Ctrl+click or Alt+click on Commit commits and pushes. A middle-click closes a Repo tab. A double-click on a ref checks it out.
- **In a Terminal** of the Console, the keys go to the program ([Terminal keys](session-view.md#terminal-keys)). `` Ctrl+Shift+` `` is a kept key.

## Settings

The settings of the page are in the Git section of the Settings page, and in `settings.json` under `extensionSettings.git`. A dialog that has the same choice shows the setting as its start value, and it writes the value back when you change it. The defaults are the values that the user has in the Fork app (in brackets: the key of the Fork app).

| Setting | Default | What it sets | Slice |
|---|---|---|---|
| `maxCommits` | 50000 (`MaxCommitCount`) | The most commits that the commit list loads | S1 |
| `commitOrder` | `date` (`RevisionSortOrder` 1) | The order of the commit list: by date or by topology | S1 |
| `layout` | `top-bottom` (`RevisionListOrientation` 1) | The commit list above or left of the Details pane | S1 |
| `compactBranchLabels` | on (`CompactBranchLabels`) | One label for a branch and its upstream | S1 |
| `fileListMode` | `list` | List, Tree, or Combined in the Details pane | S1 |
| `localChangesListMode` | `tree` (the Local Changes view of the Fork app of the user, screenshot of 2026-11-16) | List, Tree, or Combined in Local Changes | S1 |
| `branchSort`, `remoteBranchSort` | `name` (`LocalBranchSortOrder` 1, `RemoteBranchSortOrder` 1) | The order in the Git sidebar | S1 |
| `tagSort` | `newest` (`TagSortOrder` 2) | The order of the tags | S1 |
| `showWorktrees` | on (`ShowWorktrees`) | The Worktrees section | S1 |
| `diffLayout` | Details pane, Local Changes, file history: `unified`; Large view: `side-by-side` (`RevisionDiffLayoutMode` 0, `CommitDiffLayoutMode` 0, `HistoryDiffLayoutMode` 0, `RevisionWindowDiffLayoutMode` 0, `PopupDiffLayoutMode` 1) | The layout of the diff in each place | S1 |
| `diffContext` | 3 (`DiffContextSize`) | The lines around a change | S1 |
| `diffEntireFile` | off (`DiffShowEntireFile`, `RevisionWindowDiffShowEntireFile`) | Show the entire file | S1 |
| `diffIgnoreWhitespace` | off (`DiffIgnoreWhitespaces`) | Ignore white space | S1 |
| `diffShowWhitespace` | off (`DiffShowHiddenSymbols`) | Draw spaces, tabs, and line ends | S1 |
| `diffWordWrap` | off (`DiffWordWrap`) | Wrap lines | S1 |
| `diffChangeMarks` | off (`DiffShowChangeMarks`) | The `+` and `−` marks | S1 |
| `diffFontSize` | 13 (`CodeEditorFontSize`) | The font size of code, in px | S1 |
| `diffTabWidth` | 4 (no value in the file of the Fork app) | The width of a tab in a diff, in columns | S1 |
| `syntaxColors` | on (`DisableSyntaxHighlighting` off) | Syntax colors | S1 |
| `imageDiffHighlightPixels` | off (`ImageDiffHighlightPixels`) | Start an image diff in the Difference mode | S1 |
| `statusRefreshSeconds` | 60 (`AutomaticStatusUpdateInterval`) | The fallback read of each open Repo | S1 |
| `activityDetail` | on (`ActivityManagerViewMode` 1) | The rows of the Activity log start open | S2 |
| `commitSubjectSoft`, `commitSubjectHard` | 50, 70 (`CommitSubjectLowLimit`, `CommitSubjectHighLimit`) | The two limits of the subject | S2 |
| `commitPageGuide` | 72 (`PageGuideLinePosition`) | The guide line of the description | S2 |
| `commitSpellCheck` | off (`CommitSpellCheckingMode` 0) | Spell check in the commit box | S2 |
| `stashStageNewFiles` | off (`SaveStash_StageNewFiles`) | Save stash puts the untracked files into the stash too | S2 |
| `applyStashDelete` | off (`ApplyStash_DeleteAfterApply`) | Delete the stash after the apply | S2 |
| `autoFetch` | on (`FetchRemotesAutomatically`) | The automatic fetch | S3 |
| `fetchAllRemotes` | off (`Fetch_FetchAllRemotes`) | Fetch all remotes | S3 |
| `fetchAllTags` | off (`FetchAllTags`) | Fetch all tags | S3 |
| `pullRebase` | off (`Pull_Rebase`) | Pull with a rebase | S3 |
| `pullStashAndReapply` | off (`Pull_StashAndReapply`) | Stash and reapply at a pull | S3 |
| `pushAllTags` | on (`Push_PushAllTags`) | Push all tags | S3 |
| `pushOnCommit` | off (`PushAutomaticallyOnCommit`) | Push after each commit | S3 |
| `createTagPush` | off (`CreateTag_Push`) | Push a new tag | S3 |
| `createBranchCheckout` | on (`CreateBranch_Checkout`) | Check out a new branch | S3 |
| `checkoutStashAndReapply`, `checkoutAndSyncStashAndReapply` | off (`Checkout_StashAndReapply`, `CheckoutAndSync_StashAndReapply`) | Stash and reapply at a checkout | S3 |
| `updateSubmodulesOnCheckout` | on (`UpdateSubmodulesOnCheckout`) | Update the submodules after a checkout | S3 |
| `mergeType` | `default` (`MergeType` 0) | The kind of merge that the Merge dialog starts with | S3 |
| `rebaseAutostash`, `rebaseUpdateRefs` | off (`RebaseAutostash`, `RebaseUpdateRefs`) | The choices of the Rebase dialog | S3 |
| `branchSpaceCharacter` | `-` (`ReferenceSpaceCharacterReplacement`) | What a space in a branch name becomes | S3 |
| `verboseGitOutput` | off (`VerboseGitOutput`) | `--verbose` for network commands | S3 |
| `rebaseBackup`, `interactiveRebaseUpdateRefs` | off (`InteractiveRebase_CreateBackup`, `InteractiveRebase_UpdateRefs`) | The choices of the interactive rebase | S4 |
| `mergerLayout` | `two-over-one` (`MergerLayoutOrientation` 0) | The layout of the conflict resolver | S4 |
| `externalDiffTools`, `externalMergeTools` | Rider; none (`ExternalDiffTools`, `ExternalMergeTools`: empty) | The external tools: a name, a program, and its arguments. As in the Fork app, a preset fills the three fields: Beyond Compare, Araxis Merge, P4Merge, KDiff3, Visual Studio Code, Rider, or Custom. A preset uses the default install folder of the tool, and its arguments for a diff or for a merge. You can change each field before Add. | S4 |
| `gitFlow` | Delete the branches: on; rebase the feature: off; no fast-forward: off; merge the release back: on (`GitFlowFinish*`) | The choices of the Git flow dialogs | S4 |
| `repoSourceFolders`, `repoScanDepth` | Your home folder (the value `null` in `settings.json`), 5 (`RepositoryManager`) | The folders of the Repository manager | S4 |
| `avatarsFromWeb` | off | Pictures from GitHub and Gravatar | S4 |

- The shell of the Console is the Default shell setting of the Harness (the Fork app: `ShellTool`, empty).
- The sizes of the panes, the widths of the columns, and the last patch folder are state in the side store, not settings.

## What the Harness keeps

| Data | Store |
|---|---|
| The open and the closed Repo tabs, their order, their names and colors, and the view state of each Repo | Side store, tables of the `git` Extension |
| What all worktrees of a repository share: the pinned and hidden refs, the recent commit messages, the draft message, its custom commands, its issue tracker rules, and its Lean branching target | Side store, tables of the `git` Extension |
| The recent searches, the workspaces, the pane sizes, and the column widths | Side store, tables of the `git` Extension |
| The Git operations with their output tails. Rows older than 30 days go. | Side store, `git_operations` |
| The settings | `settings.json`, `extensionSettings.git` |
| The Repo and the view of the Git page of a Tab | The page state of the Tab |
| The Terminal Tabs of the Console | The Tab store, as for each Terminal Tab ([Terminal Tab](window.md#terminal-tab)) |

The page writes nothing else. It never writes the files of the Fork app. It writes into a Repo only through git, with three exceptions: Ignore adds a line to `.gitignore` or `.git/info/exclude`, a `.gitignore` template adds its lines to `.gitignore`, and a discard moves an untracked file to the Recycle Bin.

## Limits

The numbers of the reference Repo, a large Unity Repo with Git LFS, measured on 2026-11-13 with read-only commands (git 2.50.1, Git LFS 3.7.0):

| What | Number | What the design does |
|---|---|---|
| Commits in all refs | About 3,000, with about 400 merges | The log read takes 82 ms and gives about 0.6 MB. The list is virtual up to 50,000. |
| Refs | More than 100 local branches, more than 100 remote branches, a few tags, tens of Git stashes, and a few worktrees | One refs read: 73 ms. The sections with many rows show the newest 20. |
| Tracked files | About 35,000, with an index of about 6 MB | One status read with untracked files: 96 to 141 ms. It never takes a lock. |
| Git LFS | About 5,000 files, tens of GB in `.git\lfs`; `git lfs ls-files` takes 3.4 s | No read of the page starts `git-lfs`. The LFS lists read only when you open the LFS dialogs. |
| The largest commit | About 3,500 files | The file list is virtual. Line counts load with each diff. |
| `git log --shortstat`, 400 commits | 13.5 s | The commit list shows no change counts. |
| A search in diffs | 27.5 s | It shows hits as they come, with Cancel. |
| Blame, file history | 76 ms, 178 ms | - |
| Pack files | Tens of packs, about 3 GiB | - |

## Not built

| Feature of the Fork app | Reason |
|---|---|
| The theme switch, "Follow the system theme", and the Appearance button | The Harness has one dark theme ([Style](window.md#style)). |
| The updater, the release notes window, licensing, feedback, the crash report, About, and the links to the site of the Fork app | They belong to the Fork app as a product. The Harness has its own builds and Version notice. |
| The menu bar (File, View, Repository, Window, Help) | The window of the Harness has no menu bar. Each item is in the toolbar, in a menu, or in Quick Launch. |
| Layout scaling (Ctrl+=, Ctrl+-) | The zoom of the Harness does it. |
| Separate windows for a commit, Blame, the file history, and the diff | The Harness has one window. They open in the Large view, and a second Tab can show a second Git page. |
| The vertical tabs side panel | The ▾ list of the Repo tab strip does it. |
| Sign-in with a token to GitHub, GitLab, Bitbucket, Gitea, Azure DevOps, and private servers | The Harness keeps no token. GitHub data comes through `gh` (S4). The web links work for every host with no account. |
| The OpenAI sign-in and its commit messages | The Harness runs on the Claude subscription. Claude writes the message (S4). |
| The SSH key manager (make a key, pick a key for a remote) | The Harness keeps no key. OpenSSH and its agent keep them, and the page shows their prompts. |
| The choice of a git program, the git of the Fork app, and "Update git" | The page uses the system `git`, as the rest of the Harness does. |
| The list of other editors in "Open in" (VS Code, Visual Studio solutions, and more) | The Path menu is the one menu for a path, and it has one editor setting. |
| The command line of the Fork app (`fork.exe` with arguments) | The Harness has no command line client. The ways in open the page. |
| Windows notifications for GitHub | Alerts are for Sessions ([ADR 0011](../../adr/0011-alerts-without-hooks.md)). The bell lists them (S4). |
| The repository benchmark, "Trace the time", and the debug windows | They are developer tools of the Fork app. |
| "Disable hardware acceleration" | It is a setting of the window shell, not of this page. |
| The welcome window that asks for a name and an email | git has them already. Repository settings can set them (S4). |
| "Show the workspace in the title bar" | The window has no title bar text. The Workspace button shows the name. |
| "Force English" for the spell check, and the monospace switch of the description | The spell check of the Harness has its own languages. The description is always in the mono font. |
| Saved passwords for an ssh login | The Harness keeps no secret. The ssh agent and the credential helper keep them. |

## Changed decisions

- **Git Module:** a click on the Git Module of the status line opens the Git page. Before, it opened the Uncommitted diff ([#26](https://github.com/HaroldasKogstas/Harness/issues/26)). The Uncommitted diff stays in the Diff pane.
- **`` Ctrl+Shift+` ``** opens the Git page. Before, it had no action, because Rider opens Git branches with it.
- **Console:** it opens a Terminal Tab in the folder of the Repo. The terminal pane does not show on the Git page.
- **Contract kinds:** [ADR 0006](../../adr/0006-core-extensions-and-builds.md) says that a new kind joins the contract only when two Extensions need it. The Git page adds parts that only it uses now: data for one key, a key context for a page, and a Terminal Tab for a folder. The user asked for the page, and each part is general.
- **Motion:** each wait of the page uses the one spinner of the Harness, with the live look of [Motion](window.md#motion). The page has no other busy animation.

## Later seams

| Later item | What the Git page keeps for it |
|---|---|
| PR status, Create PR, and Sync with the base branch ([Later list](scope.md#later-list)) | The `gh` reads and the "Pull requests" section are one code module of the Extension. A Later PR Module can read the same data. |
| A Changes Module with PR rows | The named data `repo` and `status` of a Repo are there for any Module. |
| Other devices | The page reads only through the core service `repos`. A remote engine server can give the same service. |
| The plugin API | The contract parts that the page adds are in `extension-api`, for user Extensions too. |
| Rebinding of keys | Each key of the page is a row of the key map. |

## Check before coding

Each row is a fact that no test confirmed yet, with its fallback.

| Fact | Fallback |
|---|---|
| The numbers in the `settings.json` of the Fork app mean what this file says: `RevisionSortOrder` 1 is by date, `FileListMode` 1 is Combined, `LocalBranchSortOrder` 1 is by name, `TagSortOrder` 2 is newest first, `RevisionListOrientation` 1 is top and bottom, `MergeType` 0 is the default of git, `ActivityManagerViewMode` 1 is open rows. They come from the screenshot of 2026-11-13. | The user compares the first build with the Fork app, and the default changes. |
| The Session host can pass an `env` on `spawn-command`, and `attach-command` gives the output that the engine server missed. Confirmed on 2026-11-14 by the operation tests of G2.1 (an operation continues over a restart of the engine server, and the new engine server gets its whole output and its exit code). | The operation runs in the engine server, and the Activity log says that a restart stops it |
| `fs.watch` on a git folder, not recursive, reports the rename of `index.lock` to `index` with one of the two names. Confirmed on 2026-11-14 by the watch tests of G1.1 (a stage gives the `index` flag). | The 60 s read shows the change |
| With `core.fsmonitor=false`, a status read of a Repo where the user turned the fsmonitor on stays under 1 s | The read keeps the value of the user, and a test proves that no daemon starts in the Job |
| Git Credential Manager shows its window from a process of the Session host, and `SSH_ASKPASS_REQUIRE=force` works with the ssh of this PC | The Console runs the command, where git can ask in the Terminal |
| The Fork app fetches every 10 minutes by itself (its `settings.json` has no value) | 10 minutes stays, as a constant |
| The format of the shared custom commands file of the Fork app (this PC has none) | The page reads only its own format, and it says so for a file that it cannot read |
| The 8 lane colors and the new keys pass `npm run check` (the style rules, the key conflicts) and the Rider key check of [#32](https://github.com/HaroldasKogstas/Harness/issues/32) | Another color or key, and this file changes with it |
| `git merge-tree --write-tree` (git 2.38 or newer) tells whether a merge, a rebase, or a cherry-pick has conflicts, in under 2 s on the reference Repo | The dialog shows no forecast |
| A Git LFS object is at `.git\lfs\objects\<2>\<2>\<id>` of the common git folder, for each worktree | The image shows as an LFS row with its sizes |
| `git log` with `--date-order` and 50,000 commits gives its first rows in under 1 s on a repository with no commit-graph file | The list shows "Loading the commits..." until the read ends |
| `claude -p` with `--no-session-persistence` writes no transcript and takes the diff on stdin | "Commit message from Claude" opens the New Session page with the Prompt |
| `gh` is installed and signed in on this PC | Each GitHub part shows one line that says what is missing |
