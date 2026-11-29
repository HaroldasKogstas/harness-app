# Session bundles carry the raw transcript, and Markdown is one-way

A Session exports in two ways. A Markdown export is one file for people to read. A Session bundle is a zip that holds the transcript and its side files as Claude Code wrote them. Markdown cannot hold tool calls, thinking signatures, or Subagents, so a Session made from it cannot resume the real conversation. So only a bundle, or a bare `.jsonl` transcript, imports. The import puts the transcript into `~/.claude/projects`, as the Agent SDK docs say to do to move a Session. The result is a normal Session that the Harness, the CLI, and the Claude app can resume. The full rules are in [How do Session export and import work?](https://github.com/HaroldasKogstas/Harness/issues/23). Facts: [session-export.md](https://github.com/HaroldasKogstas/Harness/blob/research/session-export/docs/research/session-export.md).

## Considered Options

- **Markdown only:** one readable file, as item 17 first asks. But an import can then only start a new Session that reads the text, with no tool calls, thinking, or Subagents.
- **A bundle only, with "Copy as Markdown":** one export to build. But you must unzip it to read it.
- **A Harness format of its own:** a neutral copy of the messages that does not change when the transcript format changes. But each import must then write a transcript from it, so the Harness must follow the internal format of every release.
- **Change the old paths on import:** a transcript names its tool output files by absolute path, so after a move Claude cannot reopen them. But other absolute paths, such as memory and temp files, stay old anyway, and the change edits the transcript.

## Consequences

- **Bundle:** a `.zip` with the transcript as it is (side paths too), its Subagent files, its tool output files, the Markdown export with the real images, and a manifest. The manifest holds a format version, the Session name, the Origin, the Device (the PC where the Session started), the link of the Session in the Fork tree (its Fork source and fork point, or its parent), the export time, and the Engine version.
- **Fork:** the bundle of a Fork also takes the Subagent files and the tool output files of its copied part from its source ([ADR 0004](./0004-forks-and-rewinds.md)).
- **Out of the bundle:** checkpoints, the records of the Claude app, and the side store data of this PC (Marks, Draft, Queue, launch options, grants). So an imported Session can rewind its conversation, but not the code of the Turns before the import, as a Fork.
- **Transcript format:** the docs call it internal. The bundle carries it unchanged, and the manifest names the Engine version that wrote it.
- **Write:** the SDK has no import function. So a core action writes the new files, because the core owns the stores ([ADR 0006](./0006-core-extensions-and-builds.md)). The transcript goes into the project folder of the target folder, and its side files go into the Session folder next to it. The import only adds files, and it never changes an existing transcript. This is a change to [ADR 0001](./0001-agent-sdk-engine.md).
- **One file per ID:** a resume fails when two project folders hold the same ID. So the import checks the ID in every project folder. If the ID is there, the user opens that Session or imports a copy. A copy gets a new ID, and the import changes `sessionId` to it on each line, because Claude Code reads titles under the ID of the last line. The uuids and message IDs stay.
- **Old paths:** the transcript keeps the absolute paths of the PC that wrote it. The Harness looks for a tool output file at its path, then by its file name in the Session folder, then, for a Fork, in the folder of its source. After a move, Claude keeps the preview of each old output, but it cannot reopen the full file.
- **No trust:** a bundle can come from someone else. The import takes no grants and no permission mode, checks each path in the zip, and runs nothing from it. The history goes to Claude as it is, so the permission prompts stay the guard.
- **Stats:** the usage record skips the replies that an import brought in. They ran before: on another PC, or they are already counted.
- **Seam:** export and import are one Extension. Import Session is an action on the New Session page, a new kind of seam in ADR 0006.
- **Not tested:** a resume of an imported Session after a move to another folder or PC; a copy with changed `sessionId` lines; a bundle from another Claude account (thinking signatures); a bundle from a newer Engine on an older one.
