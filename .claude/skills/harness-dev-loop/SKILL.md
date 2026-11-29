---
name: harness-dev-loop
description: Recipe to change the Harness from a Session inside the Harness - check, build, apply, verify, merge, push. Use it when a Session edits the Harness code and wants the change to run in the Harness that runs now, or when an apply fails and the last good build runs again.
---

# Harness dev loop

The Harness runs only from a numbered build in its data folder. A Session that edits the Harness code applies its change with `npm run apply`. There is no file watcher and no hot reload ([Apply](../../../docs/spec/v1/architecture.md#apply)).

## Steps

1. **Check:** `npm run check`. Fix each error. `npm run apply` runs it again, so this step only gives you the errors sooner.
2. **Apply:** `npm run apply`. It checks, builds the next numbered build, and asks the Session host to switch. It waits and prints the result.
3. **Verify:** read the result.
   - "Build N runs." The new build runs. The line names the parts that changed.
   - "Build N failed: ..." The error, the log tail, and the build that runs again. The Engines stay alive, so this Session keeps running. Fix the cause, and apply again.
4. **Merge:** when the change works, run `npm run smoke`, merge the feature branch into `master`, and push to `origin`.

## What each change restarts

| Change | Restart |
|---|---|
| UI | The window reloads. |
| Engine server | The engine server restarts. The Engines keep running, and the new engine server reattaches. |
| Window shell | The window shell stops, `window\` gets the new app, and the window shell starts again. |
| Session host | It waits for the next Full restart. The apply result says so. |

Drafts and Tabs survive each step.

## Rules

- Apply only a build that `npm run check` passes. `npm run apply` refuses the build when the check fails.
- A build is good when the engine server answers and the window shows the UI shell in time. Else the Session host starts the last good build again.
- If the UI fails later, the window shows its rescue page with Retry and Roll back. Roll back switches to the last good build.
- `npm run restart -- server` restarts only the engine server, with the same build. `npm run restart -- window` restarts the window shell.
- A Session never starts the engine server itself. It asks the Session host through these commands, because Claude Code can kill the process tree of a Bash call.
