# Forks copy through `forkSession()`, and a rewind stays in its transcript

A Harness Fork is a new transcript that the SDK function `forkSession()` writes, with no Engine and no tokens. The copied messages get new IDs, and the transcript holds no link to its source, so the side store keeps the source and the fork point of each Fork. A Harness rewind stays in the Session's own transcript, as in the CLI: the Session resumes at the rewind point, and the old messages become a side path. So one Session is always one transcript, and its Session ID never changes.

## Considered Options

- **Resume with `forkSession: true` and `resumeSessionAt`:** the copies keep the source's message IDs and Session ID, as in the Forks of the Claude app, so the transcript itself shows the link. But each Fork needs an Engine, and the docs show the Fork made together with its first prompt. "Fork from here" must make an idle Fork at once.
- **Rewind as the Claude app does:** each rewind writes a new transcript and keeps the links in a private app record. The transcript ID then changes at each rewind, but the Harness keys Tabs, marks, and the side store on that ID.

## Consequences

- **Fork link:** for each Harness Fork, the side store holds the source Session ID, the fork point in the source, and the last copied message in the Fork. The Fork tree, the fork marks of the chat view, and the search fold read it. If the side store loses a link, the Fork stays a normal Session with no link.
- **Checkpoints:** `forkSession()` copies no checkpoints. So a Fork can rewind only to its own prompts.
- **Subagents:** a Fork gets no subagent files. The chat view finds the subagents of the copied part under the source, through the link. Before a Delete removes the source, it copies these Subagent files and the tool output files of the copied part into the Fork's own Session folder. Then the chat view and the Fork's bundle find them there ([ADR 0010](./0010-deletes-by-hand-to-the-recycle-bin.md)).
- **Rewind:** "Restore conversation" starts a new Engine with `resume` and `resumeSessionAt`, so MCP server state is lost, as after an idle stop. The side store keeps the rewind point until the next prompt writes it, so a restart does not undo the rewind. "Restore code" calls `rewindFiles()`, so every Engine starts with `enableFileCheckpointing`.
- **Other programs:** the Harness reads their links and never writes them. From the app records: Forks (`forkedFromSessionId`), rewinds (`rewindEdges`, `priorCliSessionIds`), and child Sessions (`spawnedFrom`). The older transcripts of an app rewind fold into their Session as side paths. A CLI copy (`/branch`, `--fork-session`) is found from its copied lines, if they keep the source's Session ID, as the app's Forks do.
- **Not tested:** a rewind with `resumeSessionAt` that appends to the same transcript; a Fork from a message on a side path; where the transcript of a Fork goes when the Fork runs in a new worktree; the copy format of the CLI; whether `forkSession()` keeps `message.id` on copied replies, which the usage stats count once.
