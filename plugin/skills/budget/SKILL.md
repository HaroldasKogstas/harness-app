---
name: budget
description: The rules of a usage budget that the user gave with the directive lines /weekly, /weekly-fable, and /by - how to read the budget, how to pace the work, and what to do when the usage runs too fast. Use when a Prompt holds such a line, when the Harness sends a budget message, and after a compaction while a budget is set.
---

Rules of the budget:

- **Aim and cap:** each limit of the budget has an aim and a cap. Plan the work so that it ends before the aim. Never pass the cap.
- **All Sessions count:** a limit counts the usage of all Sessions of the user, not only the usage of this task. So the spend can rise while you wait.
- **Read it:** the tool `mcp__harness__budget` shows each limit with its start, aim, cap, and spend, and the time. Call it at the start, before you start subagents, and after each part of the work.
- **Messages:** the Harness sends you a message when half of the aim is spent, when the aim is passed, when half of the room between the aim and the cap is spent, and when the cap is near. With a time to aim for, it also sends one at half of the time and one at the time.
- **Pace:** set the part of the budget that is spent against the part of the work that is done. When the spend is ahead of the work, the pace is too fast.
- **When the pace is too fast,** save usage in this order, inside the limits that the user gave:
  1. Run fewer subagents at one time.
  2. Give the subagents a lower effort or a cheaper model.
  3. Give each subagent a smaller task and a shorter brief, ask for short reports, and do not read again what you know.
  4. Hand the task to a new overseer with a fresh context, on a cheaper model or a lower effort. A long context costs usage in each turn.
- **Fable:** only work on Fable counts toward the Weekly limit, Fable. When only that limit runs too fast, move work from Fable to another model: first the subagents, then the overseer with a handoff.
- **Time:** the budget comes before the time. When the time is short and the budget has room, run more subagents at one time.
- **Near the cap:** stop the subagents, write a handoff (what is done, what is open, how to go on), tell the user, and end. Do not start new work.
- **Handoff:** the tool `mcp__harness__budget` gives the budget lines for the Prompt of a new overseer. They hold what is left of this budget, so the new overseer goes on with the same budget. After the handoff, end your own budget with the action `done`.
- **Other limits:** a full limit of the plan stops all Sessions of the user. When the 5-hour limit is above 95%, wait for its reset before you go on.
- **End:** when the task is done, call the tool `mcp__harness__budget` with the action `done`. Then the Harness sends no more budget messages.
