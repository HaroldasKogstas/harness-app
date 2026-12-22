---
name: new-session
description: Start a new Session of the Harness with a first Prompt, and answer with its link. Use when the user asks to start a Session, to hand work to a new Session, or to start one Session for each worktree.
argument-hint: "[Project or folder] [task]"
---

# Start a new Session

The user wants: $ARGUMENTS

A new Session is a new conversation in the Harness, with its own Engine. It shows in the Sidebar and gets a Tab next to this Session. Use the tool `mcp__harness__new_session`.

## Steps

1. **Find the folder.** Take the Project name or the folder path that the user gives. With none, leave `folder` out: the new Session starts in the folder of this Session. When the user names another PC, or when the files are only there, set `device` to its name: `mcp__harness__list_devices` shows the PCs and their Projects.
2. **Write the first Prompt.** The new Session knows nothing of this conversation. So the Prompt stands alone. It gives:
   - the goal, in the user's words where you can;
   - the context: what is known, what was decided, and what was ruled out;
   - the files and the places to read first, with full paths;
   - what "done" is, and what the Session reports at the end.
3. **Start it.** Call `new_session` with `prompt`, and `folder` when you know it. Set `name` to a short name. Set `worktree` to `true` to start in a new git worktree, so that the Session does not change the files of this Session. Leave `model`, `effort`, and `permissionMode` out unless the user names them: the Session then gets the defaults of the New Session form. The permission mode is never wider than the mode of this Session.
4. **Answer with links.** For each new Session, write a Markdown link to `harness://session/<Session ID>` with its name as the link text. The tool returns when the Session starts: it does not wait for the reply. Set `notify` to `true` when you need the result: the Harness then sends you the last reply of its first Turn by itself. For more work after that, use `mcp__harness__send_prompt` with its Session ID.

For one Session per worktree, call `new_session` one time for each worktree folder, each with its own Prompt.

## Example

The user writes: "Start a Session in demo-game that fixes the failed build."

```
new_session({
  folder: "demo-game",
  name: "Fix the build",
  prompt: "The build of demo-game fails since the last commit. Run `npm run build` in C:\\work\\demo, read the first error, find its cause, and fix it with the smallest change. Done when the build passes. Report the cause and the fix in three lines.",
  worktree: true
})
```

Answer: `[Fix the build](harness://session/0b7e2a52-3c1d-4e8f-9a6b-5d4c3b2a1f00)` started in a new worktree of demo-game.

## Refusals

The tool refuses when the folder is not trusted (the user opens it one time in the Harness), when 10 Sessions that the tool started work at one time, and when this Session was started by the tool itself. Tell the user the refusal text: it says what to do.
