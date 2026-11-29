# The Harness owns every Alert and reads Session state, not hooks

The Inbox and its Alerts read the same sources as the Sidebar: the Engine's messages for Harness Sessions, and the session registry, the transcript tail, and the app record for the other Sessions. The Harness adds no hook to the user's `~/.claude/settings.json`. It also owns every sound and every Windows notification, for every Session on this PC, so the user's own `Stop` and `Notification` sound hooks go away. So no sound plays twice, and one place decides when an Alert stays quiet. The full rules are in [Which events show in the Inbox and play a sound?](https://github.com/HaroldasKogstas/Harness/issues/21).

## Considered Options

- **One intake through HTTP hooks, as the harness survey suggested:** hooks give exact events with their data. But the Harness must then write the user's `settings.json` and keep its hooks merged with the user's own. Each hook needs the token and a short `timeout`, because the default is 600 s. A hook fails while the engine server restarts ([ADR 0002](./0002-session-host.md)), Claude Code holds back hooks until the folder is trusted, and `Stop` does not run after Esc. The registry and the transcript already give every state that the Sidebar shows.
- **The user's sound hooks keep the sounds, and the Harness plays none:** a hook cannot tell whether you see the Session, so it cannot stay quiet then. Each kind of event also needs its own hook.
- **The Harness owns the sounds, and the hooks stay with a guard that plays only while the Harness does not run:** CLI and Claude app Sessions keep a sound after a Quit. But each event in each Session starts PowerShell (about 150 ms), and the guard ties the user's settings to the Harness process.

## Consequences

- **Hook removal:** when the Harness sounds work, the user removes the `Stop` and `Notification` hooks from `~/.claude/settings.json`. The Harness never edits that file. After a Quit, or while the window shell is down ([ADR 0008](./0008-tray-and-lifecycle.md)), CLI and Claude app Sessions play no sound.
- **Claude app notifications:** if the Claude app plays its own notification sound, the user turns it off in the app.
- **Details without hooks:** the registry names only the kind of a wait. For a permission prompt in a CLI or app Session, the tool and its target come from the last tool call in the transcript.
- **No hook gap:** neither the Sidebar nor the Inbox uses hooks, so the restart gap of ADR 0002 does not apply. Events that the engine server missed come from the transcripts when it is back, and old ones do not alert.
- **Other hooks still run:** the user's other hooks and the hooks of plugins run in every Session, as before.
- **No events from:** the `/usage` run of the Stats page and dialog runs. A Session in the Terminal fallback gets its events from the registry, as a CLI Session does.
