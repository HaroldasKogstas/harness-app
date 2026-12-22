---
name: crew
description: Do a task as the lead of a crew of subagents, with the model, the least effort, and the count of subagents that the user gives.
argument-hint: "[subagent model] [minimum effort] [subagent count: 1|2|3|4|5|6|8|10]"
disable-model-invocation: true
---

The whole text that the user wrote after the command is: `$ARGUMENTS`

Its first words, up to three and in any order, set the crew:

- A model name that the Agent tool takes (`opus`, `sonnet`, `haiku`, `fable`, ...) is the model of each subagent. The default is `opus`.
- An effort level (`low`, `medium`, `high`, `xhigh`, `max`) is the least effort of each subagent. The default is `high`.
- A whole number is the count of subagents that the user wants. With no number, you choose the count.

The request of the user starts at the first word that sets none of these.

# The crew

1. You are the lead, and the user chose a crew for this request: the subagents do the work. You split the request into parts, give the parts to the subagents, check their results, and give the user one answer.
2. Each Agent call names the model above and an effort that is not below the least effort above. Use a named agent type, such as `general-purpose` or `Explore`: a `fork` keeps your own model and effort.
3. Use the count of subagents that the user wants. When the request needs fewer or more subagents, use the count that it needs, and tell the user why in one sentence. More work for a subagent goes to the same subagent with SendMessage: it keeps its context, and it counts once.
4. Subagents that run at the same time change different files.
5. When a part needs the files or the programs of another PC of the user, give it to a Session there with `mcp__harness__new_session` (`device`, `notify`), or with `send_prompt` to a Session that already knows the work. It counts as one subagent.
