---
name: find-session
description: Find a past Session or message that the user remembers, and answer with a Harness link that opens that exact place. Use when the user asks where an old conversation, answer, or decision is, or asks you to find something from an earlier chat.
argument-hint: "[what to find]"
---

# Find a Session

The user wants: $ARGUMENTS

Each Session is one transcript of the user. Each user and assistant message has a `uuid`. Use the tool `mcp__harness__find_sessions`: it searches the search index of the Harness on each PC of the user, and it only reads. A hit on another PC names that PC, and its link opens it from here too. The first line names each PC that did not answer: tell the user when that matters.

## Steps

1. **Search.** Call `find_sessions` with `query`: words that must all be in one message, in any case. Put a phrase in quotes ("purple lighthouse"). Put `-` before a word to exclude it. Set `role` to `user` for the user's messages only, or to `assistant` for the replies only. Set `project` to a Project name or folder to search one Project, and `device` to the name of a PC to search one PC. Each hit shows the time, the Project, the Session ID, the Session name, the role, the line `uuid`, and the text near the match. The Sessions that match the words best come first, and in each Session the newest hit comes first. A plain word also matches its other forms (renaming finds rename). Try more words, synonyms, and the user's own phrasing until a hit is the place that the user means. If no word is left to try, tell the user the words that you tried.
2. **Read around.** Call `find_sessions` with `sessionId` to search inside one Session, oldest first. With no `query`, it shows each message of the Session in order. Set `limit` (at most 50) for more lines.
3. **Answer with links.** For each place, write a Markdown link to `harness://session/<Session ID>?at=<uuid>`, with the Session name and the date as the link text, and one short sentence about what is there. Link the line that the user asks for: their own message for "where did I ask", the reply for "where did you answer". Without `?at=<uuid>`, the link opens the Session at its usual place. Write the link as plain Markdown text, so that the Harness shows it as a button:

```markdown
[Fix the build of demo-game · 16 Nov](harness://session/0b7e2a52-3c1d-4e8f-9a6b-5d4c3b2a1f00?at=7c1e9d40-2b3a-4c5d-8e6f-a1b2c3d4e5f6): your question about the failed build, and the answer under it.
```

In the Harness, a click opens the Session at that line, and Ctrl+click opens it in a new Tab. Other apps show the link as text only.
