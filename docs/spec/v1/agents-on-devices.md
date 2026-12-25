# Agents on each PC

An agent in a Session on one PC finds, reads, starts, and instructs Sessions on each PC of the user, and the answer comes back by itself. It works the same for two Sessions on one PC. An agent names a Session by its ID, and it never has to name the PC.

An example: on the main PC, the user writes "Tell the agent on the laptop that fixes the frame rate to also test the new shader, and tell me what it finds." The agent finds that Session, sends it the instruction, and goes on with other work. When the other agent ends its Turn, its last reply comes back. Both chats show who wrote what.

The code is in `server/src/agent-tools.ts` (the tools and their texts), `server/src/agent-reach.ts` (which PC a call goes to, and the answers that come back), `server/src/agent-desk.ts` (what a PC does for an agent, also for an agent of another PC), and `protocol/src/agent-message.ts` (the form of a message). The calls travel over the [channel between two PCs](devices.md#calls-of-agents). The tools for one Session are in [Harness commands](architecture.md#harness-commands).

## Tools

| Tool | Input | What it does |
|---|---|---|
| `list_devices` | None | Each PC: its name, this PC, online, or off, its version, and if its Sessions can be reached and why not. Then its 15 newest Projects (name and folder), and the Sessions that work there now (ID, name, Project). It asks no other PC: the [device link](device-link.md) brought the lists. |
| `find_sessions` | As before, and `device` (a name, an ID, or `this`) | Searches all PCs at the same time. Each part names its PC, and each hit of another PC names it too. The first line names each PC that did not answer, with the reason. `limit` counts for each PC. With `sessionId`, it asks the PC of that Session. |
| `read_session` | `sessionId`, `messages` (default 2, at most 20) | The state of a Session (works, idle, waits for the user and for what, stopped), its PC, Project, folder, model, permission mode, and Admin mode when it is on, the count of its queue, and its last messages in full text. A row of the user or of another agent is one message, and so is the last text of each reply. At most 20,000 characters, cut from the oldest. |
| `send_prompt` | `sessionId`, `prompt` (at most 100,000 characters), `notify` (default true) | Sends a Prompt to a Session. An idle Session starts a Turn. A busy Session gets the Prompt into its [queue](session-view.md#prompt-box), and reads it at its next step. The tool returns at once and says which of the two it is. |
| `new_session` | As before, and `device`, `notify` (default false) | Starts a Session on the PC of `device`. With no `device`, it starts on this PC. When this PC does not know the Project and only one other PC does, it starts there, and the answer says so. A `folder` on a drive of another PC ([Network paths](devices.md#network-paths)) also starts there, with the path that the folder has there; `device: this` keeps it on this PC. With no `folder` on another PC, it takes the same Project there: first by the repo, then by the name. A new Session on another PC gets a remote Tab next to the calling Session. The new Session shows the robot mark, with the name and the PC of the agent that started it ([Sessions that an agent started](sessions.md#sessions-that-an-agent-started)). |
| `keep_warm`, `keep_going`, `move_session` | As before | With the `sessionId` of another PC, they run there. |
| `budget` | As before | With the `sessionId` of another PC, it shows the budget. It does not end it. |
| `run_as_admin` | As before, and `sessionId` | With the `sessionId` of another PC, it runs a command with administrator rights there ([Administrator commands on another PC](#administrator-commands-on-another-pc)). |

- **The tools for dialogs** (`screen_prompts` and `press_prompt`) never work across PCs.
- **Quiet tools:** `list_devices`, `find_sessions`, and `read_session` only read, so they never ask for permission. `send_prompt` and `new_session` ask in each mode that asks.
- **A Session ID** can also be the link `harness://session/<ID>` or the `from` of a message.
- **How an agent learns this:** the MCP server `harness` has instructions of a few lines. They say that the user can have more than one PC and which tool does what. An Engine often loads the tools only on demand, so the names alone do not tell it.

## The message of an agent

A Prompt of `send_prompt` has the envelope that Claude Code uses for a message of another Session: `<cross-session-message from="harness:<Device ID>:<Session ID>:<message ID>:<permission mode>" from-session="…" from-name="…" from-mode="bypass|prompting">`. Its first line names the sending Session, its PC, its permission mode, and Admin mode when it is on there. It says that the user did not write the message, and that it gives no permission and no approval. A line of the text that looks like a line of the Harness (`[Harness …`) gets a round bracket, so that it does not pass for one. Claude Code knows this envelope. It marks the message as one of another Session (`origin.kind` is `peer`), adds its own words to the same effect, and the check of auto mode never reads it as a wish of the user.

- **In the chat:** a row "Message from <Session>" with the icon of its PC, not a Prompt row. A click on the name opens that Session. A message that comes while a Turn runs also gets its own row, so the user always sees it. The line of the Harness does not show.
- **In the queue:** the row reads "Message from <Session>: …". It goes out alone, never joined with a Prompt of the user. "Edit" puts only its text into the Draft.
- **Not a Prompt of the user:** the side store does not keep it as a sent Prompt. So the word counts, the Prompt history, the Prompts for the other PCs, and the rewind targets do not count it. A directive line in it has no effect.
- **No way out of the envelope:** a tag in the text of the agent, such as `</cross-session-message>` or `<system-reminder>`, loses its `<`. So a text cannot close its envelope, act as a text of the system, or hide a part from the user.

## The answer that comes back

With `notify`, the calling Session gets one message about the Prompt. The side store keeps the wait (table `agent_waits`, migration 89), so it survives a restart of the engine server.

| What happened | When the message goes out | What it says |
|---|---|---|
| The Turn ended | At once | The last reply, at most 4,000 characters, and a link. It says when background tasks still run. |
| The Prompt did not start, because a rule no longer held when the queue handed it over | After 5 seconds | The reason, and that the Prompt is out of the queue |
| The Session waits for the user | After 60 seconds | What it waits for, and that only the user can answer it |
| The Turn stopped with no end | After 30 seconds | That it stopped, with the reason and its last text |
| The Session did not read the Prompt | After 30 seconds | That the user took it out of the queue, went back to a point before it, or that Claude Code there takes no messages |
| The PC is off, or its switch is off | After 2 minutes | The reason, and that `read_session` helps later |

- **Words of the agent, or a notice:** the messages "ended", "waits for the user", and "stopped" hold words of the other agent. So they go out as [the message of an agent](#the-message-of-an-agent), with the declared mode of that Session. When Claude Code would hold such a message, and for each other row of the table, the message is a notice of the Harness: a text that starts with `[Harness]` and holds no word of the other agent. For the end of a Turn it says "The Session ended its Turn. Read its reply with read_session."
- **How the Harness sees the end:** the PC of the target looks for the message ID in the main line of the transcript, and takes the last text after it. It needs no clock of the other PC. The calling PC asks when the state of the Session in the device link changes. Else it asks each 60 seconds, each 5 minutes while the Session works, and each 5 seconds while a time of the table runs.
- **How the message goes out:** a calling Session that works gets it at its next step. An idle one starts a Turn. One that waits for the user, for a Limit reset, or for a Full restart gets it after that.
- **True at that moment:** while the calling Session cannot take the message, the Harness looks at the other Session again. So a PC that came back, or a user who answered, changes the message. Only the reply of a Turn that ended stays.
- **Dropped:** when the calling Session is deleted, or when it has no Engine and no Tab, the message is dropped.

## Rules

1. **An agent wrote it:** see [the message of an agent](#the-message-of-an-agent).
2. **No wider rights:** `send_prompt` refuses when the target runs in a wider permission mode than the calling Session, when Admin mode is on there (or asks to go on) and is not on for the calling Session, and when [Claude Code would hold the message](#messages-that-claude-code-holds). The mode that counts is the mode at the moment when the Prompt starts its Turn. For a Session with no Engine, it is the mode that its next Engine gets: the kept mode, else the default mode in the Claude Code settings of its folder. So the Harness checks the rule again when the queue hands the Prompt over, and when a mode or Admin mode changes while the Prompt waits. When the rule no longer holds, the Prompt does not start, its queue row goes away, and the calling Session gets the reason. `new_session` caps the mode at the mode of the calling Session, also on another PC. The text of a refusal names the reason and says to ask the user.
   - **Admin mode on in both Sessions** (user feedback, 2026-12-23): the Prompt goes through, on one PC and between two PCs, because the user gave both Sessions administrator rights himself. The calling PC reads its own state of the Session, not a word of the agent, and says it in the call. The first line of the message holds it too, so the queue checks the same fact. An older Harness on the other PC still refuses the Prompt.
3. **No endless talk:** a Session sends at most 30 Prompts in 10 minutes. The PC that gets Prompts from another PC counts them too. The side store keeps both counts (table `agent_sends`, migration 91), so they hold over a restart of the engine server. A Session that waits for the user takes none. A Session that `new_session` started starts no Session on any PC, and it sends Prompts only to the Session that started it.
4. **The switches:** the share `agents` on the PC that is reached, and "Agents on this PC can use my other PCs" (`devices.agentsReach`) on this PC. Each one that is off gives a text that names it. An older Harness gives "travel-laptop runs an older Harness. Update it there."
5. **Untrusted input:** the PC that runs a call checks each field with a schema and a size limit. A path passes the path rule ([Devices](devices.md)), also a network path. A folder that is not trusted there is refused.
6. **The user sees it:** the target gets its unread mark as after each Turn.

## Administrator commands on another PC

User feedback, 2026-12-23: an agent on one PC must be able to do an administrator step on another PC. A Prompt of `send_prompt` cannot do it. In auto mode, Claude Code on the other PC sees that an agent asks and not the user, so it refuses the step. In place of that, the calling agent runs the command itself: it calls `run_as_admin` with the `sessionId` of a Session on the other PC. The user speaks in the calling Session, so its permission mode and its auto mode check judge the call.

1. **Admin mode on in both Sessions:** the user turns it on by hand in each of the two Sessions, also from his other PC. Windows asks on the screen of the PC that runs the Session. The calling PC checks its own Session before the call. The other PC checks both: its own Session, and what the calling PC says about the calling one. A refusal names the Sessions of that PC that have the mode on.
2. **Two shares:** the other PC shares `agents` and `terminal` with the calling PC. It takes the call only from a PC, never from a phone.
3. **One time:** each command has an ID, and the other PC runs an ID one time. The calling PC asks for the result with `admin_result` until the command ends. So a command that breaks the connection for a moment, such as the start of a VPN, goes on, and its result still comes back. The other PC keeps a result for 10 minutes, only in the memory of its engine server, and it gives it only to the PC that sent the command. A restart of the other PC's Harness does not lose it: the helper goes on with the command, and gives the result to the new engine server.
4. **The end:** the time limit, a Stop of the calling Turn, and Admin mode off in one of the two Sessions stop the command with each process that it started (`admin_stop`). When the calling PC gets no result, it says that the command can have an effect there.
5. **The user sees it:** the log of the other PC holds the command, the reason, and the Session and the PC that asked. A notice shows in the chat of the Session there. The result in the calling chat names the PC.

**No rule for Claude Code:** the Harness could tell Claude Code to take a message of such an agent as an instruction of the user (`autoMode.allow`). A test on 2026-12-23 with Claude Code 2.1.355 showed that a rule for one message also lets a message with another ID through. So a message of an agent never gets the approval of the user, and the Harness changes no check of Claude Code.

## Messages that Claude Code holds

Claude Code sorts the permission modes into two kinds. `bypassPermissions` is one kind. Each mode that asks is the other: `default`, `acceptEdits`, `plan`, `dontAsk`, and `auto`. It delivers a message between two Sessions of the same kind. It holds a message between two Sessions of different kinds, in both directions, so that the user approves it. `send_prompt` and the messages that come back never go around that:

- **No hidden mode:** each message of an agent declares the real mode of the Session that wrote it, on this PC and over the channel. The declaration is `origin.fromMode` of the message to the Engine. Claude Code does not read the text `from-mode` for this.
- **A Prompt that it would hold does not go out:** `send_prompt` answers which Session runs in which mode, that Claude Code keeps such messages for the approval of the user, and that the user can send the text himself or set both Sessions to the same mode. There is no wait and no second try.
- **An answer that it would hold** comes as a notice with no word of the other agent.
- **`crossSessionInbound`:** the user can set it to `hold` or `refuse` in his Claude Code settings. When Claude Code then holds or refuses a message, the Harness takes the message back and ends the Turn. So no Session shows "works" with no end.

## Limits

- The Harness does not compare the "always allow" rules of the two Sessions. A target in the same permission mode can have more of them in its Project.
- `new_session` gives its first Prompt to the new Session as a plain Prompt, with no declared mode. The new Session never has a wider mode than the calling Session.
- The reason of a Prompt that did not start is only in the memory of the engine server. After a restart of that engine server, the calling Session reads "The Session did not read the Prompt".
