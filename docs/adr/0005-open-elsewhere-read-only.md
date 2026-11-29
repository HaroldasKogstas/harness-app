# A Session that is open elsewhere is read-only in the Harness

Nothing locks a Claude Code transcript. When two processes have one Session open, both append to its transcript, and each one continues from its own copy of the conversation in memory. So the Harness never writes to a Session that is open elsewhere. Its Tab shows the Session live and read-only until the other process stops, or until you choose "Open here anyway". When another process opens a Session that a Harness Engine has open, the Harness lets go of it. The full Tab rules are in [How do Tabs work?](https://github.com/HaroldasKogstas/Harness/issues/12).

## Considered Options

- **Open it here as usual:** the SDK resumes a Session that a terminal or the Claude app has open, with no error. Then two processes write one transcript, and the messages of one process become a side path of the other.
- **Lock the Session, or end the other process:** Claude Code has no lock, and the Harness must not end the processes of the Claude app or a CLI.
- **Fork only:** this is safe, but each open makes a new Session. The Claude app keeps a process for each Session that it has open (16 at one check), so most Sessions that you used in the app today are open elsewhere.

## Consequences

- **Detection:** a Session is open elsewhere when a registry file (`~/.claude/sessions/<pid>.json`) names it, its process is alive with the same start time (`procStart`), and the Session host does not own that process. The engine server already watches the registry ([How can the Harness see live state and usage of Sessions it did not start?](https://github.com/HaroldasKogstas/Harness/issues/5)).
- **Read-only Tab:** the chat view shows the transcript live. A banner names the other process (the Claude app or a CLI) and its state, and the Tab shows a lock. Send and rename are off. The Prompt box keeps the Draft ([How does the prompt box behave?](https://github.com/HaroldasKogstas/Harness/issues/17)). Rename stays off because the other process can write its old title again. When the other process stops, the Tab unlocks by itself.
- **Fork:** the banner offers a Fork at the latest message ([ADR 0004](./0004-forks-and-rewinds.md)). The Tab then holds the Fork.
- **Open here anyway:** the banner asks first, and it warns that the other process must not write to the Session again. The button is off while the other process runs a turn or waits for an answer. Then the Harness starts its own Engine with `resume`.
- **Let go:** when another process opens a Session that a Harness Engine has open, the engine server stops that Engine at the end of its current turn, because the memory of the Engine is then out of date. The Tab becomes read-only, and a later Engine resumes from the transcript.
- **Gap:** the Harness cannot stop the other process. While the Harness Engine finishes its turn, both processes can write.
- **Not tested:** whether Harness Engines (entrypoint `sdk-ts`) write registry files, so that the Claude app, the agent view of the CLI, and VS Code see Harness Sessions as open.
