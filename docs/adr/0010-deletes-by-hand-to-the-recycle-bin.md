# A Delete moves whole Sessions to the Recycle Bin, and only you start it

The Session store grows about 1 GiB a week, and nothing trims it, because `cleanupPeriodDays` is 36,500 on this PC. The Storage page cleans it up, but only by hand. Each Delete moves all Session files of whole Sessions to the Windows Recycle Bin, after one confirm that shows the plan. No cleanup of Sessions runs by itself, the Harness has no permanent delete, and it never makes a transcript smaller. The Session menu and the Storage page use one core Delete action, because the core owns the stores ([ADR 0006](./0006-core-extensions-and-builds.md)). The full rules are in [What does the Storage page clean up?](https://github.com/HaroldasKogstas/Harness/issues/30).

## Considered Options

- **An automatic rule, such as the age sweep of Claude Code or the 30-day worktree removal of the Claude app:** it needs no clicks. But the user raised `cleanupPeriodDays` to keep every Session, and the 3.9 GiB store is small next to the 199 GiB that is free on C:.
- **A permanent delete:** it frees the space at once. But then nothing can bring a Session back. The bin on C: holds up to 188 GiB, and Storage Sense empties its items that are older than 30 days when the disk is low.
- **A Harness trash folder:** the Harness can restore from it. But it is more code, and on the same drive it frees no more space than the bin.
- **Smaller transcripts:** images are 35% of the transcript bytes, and tool output is a large part of the rest. But a stripped transcript is no longer a normal Claude Code Session, and the Harness, the CLI, and the Claude app all read the same file.
- **A Session bundle of each Session before the Delete:** it keeps a cold copy. But the bin is already the undo, and Export stays in the Session menu.

## Consequences

- **What a Delete takes:** every file that Claude Code names by the Session ID. That is the transcript and its set-aside copies, the Session folder (Subagents, tool output, MCP tasks), and the folders of the Session in `file-history`, `session-env`, `tasks`, `debug`, and `uploads`. It also takes the temp folder of the Session (`%TEMP%\claude\<project>\<id>`: pasted images and the scratchpad), and the older transcripts of the Session's app rewinds, which fold into it ([ADR 0004](./0004-forks-and-rewinds.md)).
- **What stays:** auto memory, `history.jsonl`, `~/.claude.json`, the record of the Claude app, the usage record, and the Fork links. The usage record keeps the Session name, so the Stats page can still name a deleted Session.
- **Fork sources:** before a Delete removes a source, it copies the Subagent files and the tool output files of each Fork's copied part into that Fork's Session folder. It only adds files, as an import does ([ADR 0009](./0009-session-bundles.md)).
- **Refused:** the core Delete refuses a Session that is Busy or open elsewhere. The list of the Storage page also leaves out the Sessions in a Tab and the Pinned Sessions.
- **Never deleted:** a part of a Session; the files of Claude Code that are not Session files; the files of the Claude app; anything in a Project folder (code, `.git`, build output, worktrees); Session bundles and Markdown exports.
- **Only your click:** a Delete needs your click on its confirm in the Harness window. A Session can open the Storage page, but it cannot confirm a Delete.
- **Fresh check:** the list can be out of date, so the core checks each Session against these rules again at the moment of the Delete.
- **Order:** the transcript moves last. So a failed Delete leaves a whole Session that you can delete again.
- **Bin limits:** if the bin cannot take a file, the Delete keeps that Session and tells you. It never changes to a permanent delete.
- **Bin move:** the engine server moves the files through a small C# helper process on the .NET Framework that ships with Windows, so no new toolchain is needed. The helper uses the Windows Shell file operation (`IFileOperation`) with the recycle flag and a progress sink. The sink stops each item that would skip the bin (its `PreDeleteItem` flags lack `TSF_DELETE_RECYCLE_IF_POSSIBLE`). Electron's `shell.trashItem` is not used: it runs only in the window shell, so the Delete would then depend on the window shell, and the order and the fresh check would leave the engine server. The user chose this on 2026-10-30, while the v1 spec was written.
- **Restore:** a Session that you restore from the bin comes back through the file watcher. The side store keeps its rows and its Terminal output for 30 days, so it comes back with its Marks.
- **Harness data:** it has its own rules, which run by themselves ([ADR 0003](./0003-harness-stack.md)). Only Sessions need your click.
- **Worktrees:** worktree cleanup and the Project purge are Later. The side store records each worktree that the Harness makes, so the Later cleanup can find them.
- **Not tested:** that the progress sink of the bin move stops exactly the items that would skip the bin; a restore from the bin while the Harness runs; which of the folders named above Claude Code 2.1.312 writes.
