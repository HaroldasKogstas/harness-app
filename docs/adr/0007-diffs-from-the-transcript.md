# Session and Turn diffs come from the transcript

The Diff pane shows four diffs: the Session diff, the Turn diffs, Uncommitted, and Branch. The Session diff and the Turn diffs come from the Edit and Write results in the transcript of the Session and of its subagents, not from git or from checkpoints. Each result holds the full file before the edit (`originalFile`) and the patch (`structuredPatch`), in app, CLI, and Harness Sessions alike. So these diffs work for every Session, with no Engine and no git, also while the Session is open elsewhere. Git gives only the Uncommitted and Branch diffs. The full design is in [How does the Harness show what a Session changed?](https://github.com/HaroldasKogstas/Harness/issues/26).

## Considered Options

- **Git only, as the CLI `/diff` does for its main view:** it needs a git repo. Many Sessions can write to one folder, because a Fork shares the folder of its source by default. So git cannot tell what one Session or one Turn changed.
- **Checkpoint backups (`~/.claude/file-history`):** their format is undocumented, and they skip subagent edits. The documented reader, `rewindFiles()` with `dryRun`, gives only a file list and line counts, and it needs a running Engine.

## Consequences

- **Commands:** the transcript does not hold the file changes that a command (Bash, PowerShell) makes. They show only in the Uncommitted and Branch diffs, as in the CLI.
- **Baseline:** the Session diff compares each file before its first edit in the Session with the file on disk now. So it also shows later changes to that file by other writers, and it marks the file. The Session diff of a Fork starts at its fork point ([ADR 0004](./0004-forks-and-rewinds.md)).
- **Turn diffs are snapshots:** the text after a Turn comes from the transcript, not from the disk.
- **Subagents:** their edits show with a mark. A rewind does not restore them ([checkpointing](https://code.claude.com/docs/en/checkpointing#subagent-edits-not-restored)).
- **Reader:** the one transcript module of [ADR 0001](./0001-agent-sdk-engine.md) reads these fields too, and it skips unknown lines.
- **Not tested:** the result shape of NotebookEdit.

## Amendment

`originalFile` does not always hold the full file. Claude Code leaves it null for a file of 10,000 characters or more. On a copy of the real transcripts, 3,821 of 7,194 Edit results had a null `originalFile`, and 163 of 329 Sessions with edits had such a file. So the Harness rebuilds the text before each edit of such a file: it applies the patches in reverse, from the newest known text back (the text after the last edit that it can rebuild, else the file on disk), and it checks the context lines of each hunk. Then it builds the Session diff and the Turn diffs from the first and last texts, as for small files. The mark "partial" stays only for a file where the check fails, for example a file that changed on disk after the Session at an edit.
