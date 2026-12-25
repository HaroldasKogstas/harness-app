# Device link

The device link joins two paired PCs, so that they work as one. Each PC shows the Sessions of the other PC with their states. The link carries only lists and events. A command to the other PC goes over a [channel](devices.md#channel-between-two-pcs). Arrow Up in the Prompt box also shows the Prompts and the Drafts that you wrote on the other PC. When a Session on the other PC needs you or finishes, the PC where you sit calls you with an Alert. A phone does not link. It gets the Alerts with a long poll ([Alerts for a phone](#alerts-for-a-phone)).

The pairing, the trust store, the shares, and the device listener are in the device contract (`protocol/src/devices.ts`) and in `server/src/devices/`. The UI is in [Devices UI](devices-ui.md). The code of the link is in `server/src/devices/link/`.

## Rules

- **Closed by default:** the link runs only while the Device link switch is on. Each link and each request needs the signature of a trusted Device.
- **Shares first:** a stream runs only while its share is on. A share that is off sends nothing. When a share goes off, the stream stops at once, and the other PC deletes its copy.
- **Untrusted input:** a value from another Device is untrusted. The link checks each message with zod and with size limits, and it drops a value that fails its check. It never puts such a value into a path, a command line, or HTML.
- **No new listener:** the link uses the device listener. It opens no other port.

## Connections

- **Two links for two PCs:** each PC dials each trusted PC that has an origin. So two PCs have two links, one in each direction. On a link, the PC that listens sends the data, and the PC that dials receives it.
- **Address:** `wss://<origin>/device/link` for an `https` origin, such as `wss://desk-pc.demo-net.ts.net/device/link`. `ws://` is only for the `http` origins of test instances.
- **Proof of the dialer:** the dialer signs the upgrade request with the signed headers of the device listener (`x-harness-device`, `x-harness-time`, `x-harness-nonce`, and `x-harness-signature`). The listener accepts only a trusted PC. A request with no signature gets 401. A Device that is not trusted, or a wrong signature, gets 403.
- **Proof of the listener:** the first message of the listener is `hello` with `proof`. The proof is the signature of the key of the listener over four lines: `harness-link-v1`, the nonce of the upgrade request, the ID of the dialer, and the ID of the listener. The dialer checks the proof with the public key that it stored at the pairing, before it reads another message. When the check fails, the dialer closes the link (4003). So a machine with another key gets no data and cannot give false data.
- **One link for each Device:** a new link from a Device closes its older link (4000).
- **Reconnect:** after a link closes, the dialer waits half a second and dials again. Each failure doubles the wait, up to 5 seconds. A link that passes the proof sets the wait back to half a second. When the other PC dials this PC, this PC dials back at once: the other PC is there. For that it ends a dial of its own that has no answer after 1 second, but never a dial that it started as such a call back. So on a slow line, the two PCs do not end the dials of each other again and again.
- **Keepalive:** each side sends a ping each 10 seconds. When no pong comes before the next ping, it ends the link. So a PC that goes to sleep is offline after 20 seconds. When this PC slept itself (a ping comes more than 25 seconds late), it ends its link at the first ping and dials again.
- **Online:** a PC is online while a link to it passed the proof, or while a link from it is open.
- **Offline:** when the link goes down, the dialer keeps the Session list of the other PC and drops the states. It waits 5 seconds before that, so a short break of the network, or a restart of the engine server of the other PC, does not show. A removed Device and a Device link that this PC turns off are offline at once.
- **Refused:** when the listener refuses the upgrade with 403, the dialer deletes its copy of the Sessions and the Prompts of that PC. The other PC removed this PC, or its link is off.
- **Key change:** when the stored key or the origin of a Device changes, the links to and from that Device close. The dialer dials again with the new key.

## Streams and shares

The dialer sends `subscribe` with the streams that it wants. The listener starts each stream whose share is on for the dialer (`sharesFor` with the settings of the listener).

| Stream | Share | What it carries |
|---|---|---|
| `sessions` | `sessions` | The Session list, the state of each Session, and the `viewers` list. |
| `prompts` | `prompts` | The sent Prompts, the unsent Drafts, and the Drafts of the Prompt boxes. The dialer asks for it only while `devices.promptsFromDevices` is on. |
| `devices` | `devices` | `device-added` and `device-removed`. A phone never has this share. |
| `alerts` | `sessions` | Each new Alert event of the listener, as it happens ([Alerts from the other PCs](#alerts-from-the-other-pcs)). The dialer asks for it only while `devices.alertsFromDevices` is on. |
| `settings` | `settings`, and `sessions` | The changed settings that are the same on all PCs ([Settings of the other PCs](#settings-of-the-other-pcs)). |

- **Share off:** the listener stops the stream at once and sends `stop`. It also sends `stop` when the share is off at the subscribe. The dialer then deletes its copy of that kind for that PC.
- **Trust ends:** when the listener removes the dialer, it sends `stop` for `sessions` and `prompts`, and it closes the link (4003). The next dial gets 403.
- **Link off:** when the Device link switch goes off, each link closes, and the PC dials nothing. The links close before the device listener stops, because the listener waits for each open socket.
- **Prompts from Devices off:** when you turn off `devices.promptsFromDevices` on a PC, that PC subscribes again with no `prompts`, and it deletes its copies of the Prompts of all other Devices at once. When you turn it on again, the PC gets a full list.

## Messages

Each message is one JSON text frame with a `type`. The link ignores a binary frame.

| Type | From | Fields |
|---|---|---|
| `hello` | Both | `v` (1), `version` (the app version, or null), `build` (the build number, or null), `device` (`name`, `icon`, `color`, `kind`), `now` (the time of the sender, not from an older Harness), and `proof` from the listener only. |
| `subscribe` | Dialer | `what` (a list of stream names) and `prompts` (the Prompt cursor of the dialer, or null for a full list). |
| `sessions` | Listener | `full`, `sessions` (a list of Sessions), `removed` (Session IDs), `states` (Session ID to state), and the optional `projectMarks` (folder path to the marks of the Project). |
| `viewers` | Listener | `devices`: the IDs of the Devices that the listener lets see its Sessions. |
| `gives` | Listener | `control`: true when the listener lets the dialer control it. `agents`: true when it lets the agents of the dialer in. A missing `agents` means an older Harness. `terminal`: true when it gives the dialer its Terminals. `computer` (the name of the PC in Windows) and `folders` (its shared folders, each with `name` and `path`) come only when it gives the dialer the share `files` ([Network paths](devices.md#network-paths)). A wrong item of `folders` is dropped. The listener sends `gives` at the start and after each change of the shares or of the shared folders. |
| `prompts` | Listener | `full`, `entries`, `removed` (entry IDs), `cursor`, and `more`. |
| `device-added` | Listener | `device`: the card of a trusted Device (`deviceId`, `name`, `kind`, `icon`, `publicKey`, `origin`), and the optional `at` (the time of its pairing). |
| `device-removed` | Listener | `deviceId` and `at` (the time of the removal). |
| `stop` | Listener | `what`: the stream that stopped. |
| `settings` | Listener | `entries`: a list of `id`, `at`, `by`, and `value`. A `value` of null means the default. |
| `alert` | Listener | `id` (the Inbox event), `sessionId`, `name`, `project`, `kind`, `at`, `seen`, and `text`. An older Harness sends no `text`. |

- **Version:** `hello` has `v: 1`. A dialer closes a link with another `v` (4000).
- **Two builds:** the link ignores a message of an unknown type and an unknown field. It drops an item of a list that fails its check, and it keeps the other items. A wrong message never ends the link.
- **Session:** `sessionId`, `name`, `project` (`path`, `name`, and the optional `repo` and `gone`), `folder`, `created`, `lastActivity`, `origin`, and `length`. After version 0.8.1 also: `marks` (always, `{}` with no mark), `keepGoing` and `keepWarm` (the view of the switch, only while it is on), `worktree`, `file` (the path of the transcript on that PC), and `link` (the source of a Fork or the parent of a child Session). A Session with no `marks` comes from an older Harness. A bad new field is dropped, and the Session stays. No transcript text crosses.
- **State:** `state`, `needs`, `tasks`, `busy`, `turnEnd`, and the optional fields of the Session state. `waits` is true while the Engine waits for an answer, so Stop has something to stop. A field that fails its check gets its default.
- **Prompt entry:** `id`, `kind` (`sent` or `unsent`), `text`, `at`, `remoteSession`, and `project`.
- **Hello:** a `hello` on a link with a proof of the key (the signed upgrade, or the `proof` of the listener) records the version, and the `name`, `icon`, and `color` of that Device in the forms of the pairing card. A bad field changes none of them, and a field that the Device did not change stays. A look in `deviceLooks` ([Icons and colors](devices-ui.md#icons-and-colors)) wins over the look of the `hello`. A PC sends `hello` again on each open link when its own name, icon, or color changes.
- **Another clock:** the dialer compares `now` of the first `hello` with its own clock, and it takes the time of the dial into account. A difference of 5 seconds or more counts. Then the dialer moves the times of the Sessions, the states, the Alerts, and the removals of that PC to its own clock. So "5 min ago" and the order of the Sessions are right, no time is in the future, and a new Alert makes its sound. The times of the Prompts stay as they came, because the side store keeps them. When the clock of a PC jumps, or the PC slept, that PC ends each link, and both PCs dial and measure again.

## Sessions

- **Full list:** at the start of the stream, the listener sends its Session list, newest first, with at most 5000 Sessions, in chunks. The first chunk has `full: true`, and the dialer replaces its copy. A listener that just started sends it only after it has read the list and the states of its Sessions, so the dialer sees at once which Session needs you.
- **Changes:** after that, the listener collects the changed Sessions, the removed Sessions, and the changed states. It sends them at most one time in 500 ms. The first change after a quiet time goes at once (40 ms).
- **Marks and switches:** a change of a Mark, of Keep going, of Keep warm, or of the Starter ([Sessions that an agent started](sessions.md#sessions-that-an-agent-started)) sends the Session again. An archived Session travels with its mark, and the other PC hides it by its own rule. The first chunk after a change of a Project mark has the whole `projectMarks`.
- **Copy:** the dialer keeps the list in `peer_sessions`, with at most 5000 Sessions for each Device. It deletes the oldest Sessions over the limit. It keeps the states in memory only. The last `viewers` list of the PC is the row with an empty `remote_session`, and it goes with the copy. So after a restart of this PC while the other PC is off, a phone still sees the Sessions of that PC, and its last known numbers on the Stats page.
- **UI, full list:** the engine server sends `peer-sessions` (`device`, `online`, `sessions`, `states`, `projectMarks`) to each UI client. It sends one for each trusted PC when the client connects. It sends one at once (40 ms), and at most one in 500 ms, after a Session comes or goes, after a Session changes its name, its Project, its folder, a Mark, or a switch, and after the PC goes online or offline. For a change of another field, such as the last activity, the length, or the clock of a switch, it sends only the rows of the changed Sessions (`rows` of `peer-states`), at most one time in 10 seconds: with 1000 Sessions, the full list has some 700 KB, and a phone with a slow line loads nothing else while it comes. An offline PC has no states.
- **UI, states:** the engine server sends each state change in `peer-states` (`device`, `online`, `states`, `activity`, and at times `rows`), the first one at once and then at most one in 500 ms for each Device. `states` holds only the Sessions with a new state. `activity` holds the new last activity of only the changed Sessions. So a state change of one Session of 3000 is a message of less than 2 KB. `peer-states` has the share `sessions` (`serverAccess`), and a remote window gets it only when it can see the Sessions of that Device.
- **Facts:** the Devices page gets the online mark and the Session count of each PC (`setPeerFacts`). A PC that said `gives` with `control: false` has `controls: false` in its facts, and no entry of this PC starts a Session on it.
- **Remote windows:** a window that Device V opened on this PC gets the Sessions of Device X only when X lets V see them: the `viewers` list of X holds V. Else the window gets no message about X, and one empty list when it had the Sessions of X before. A remote window of X never gets the Sessions of X back.

## Prompts across Devices

- **Source:** the listener reads the sent Prompts (`sent_prompts`), the unsent Drafts (`unsent_drafts`), and the Drafts of the Prompt boxes that are not empty (`drafts`). Only the text crosses. Pictures and files do not cross.
- **IDs:** `sent:<session>:<uuid>`, `unsent:<id>`, and `draft:<owner>`.
- **Cursor:** a time in milliseconds. Each 1.5 seconds, the listener reads the rows with a time after the cursor and up to 1 millisecond before now. The end of that range is the new cursor. So each row goes one time, and a Draft gets to the other PC in about 2 seconds.
- **Full list:** with no cursor, the listener sends the newest 1000 entries. Each send has at most the newest 1000 entries, in chunks of at most 200 entries. `more` is true on each chunk but the last.
- **Empty Draft:** when you empty a Draft, its ID goes in `removed`.
- **Text limit:** a text that is empty or longer than 20000 characters does not go.
- **Copy:** the dialer keeps the entries in `peer_prompts`, with at most 1000 entries for each Device. It deletes the oldest entries over the limit. It keeps its cursor in memory, so after a restart it gets a full list.
- **Arrow Up:** the history adds the entries of the other Devices to the scope `all`, with the field `device` (the Device ID). It does this only while `devices.promptsFromDevices` is on (the default). The entries sort by time with the other entries that are not of this Session. A text that the history shows already does not show again. An unsent entry does not show when a sent entry with the same text is as new or newer.

## Trust messages

- **Send:** at the start of the `devices` stream, the listener sends `device-added` for each trusted Device and `device-removed` for each removed Device. After that, it sends each change. It never sends the dialer its own card.
- **Accept:** the dialer accepts these messages only from a linked PC that has the share `devices` on the dialer.
- **Added:** `device-added` makes a `pending` Device, which waits for your yes, with `addedBy` set to the sender. It never changes a known Device, with one exception: a Device that this PC has as `removed` becomes `pending` again when its key is the same and `at` is after the removal. So a phone that you remove and pair again on one PC waits for your yes on the other PCs, with the default shares. An older PC sends no `at`, and then the Device stays removed. One PC can add at most 20 pending Devices.
- **Removed:** `device-removed` sets a known Device to `removed`. It never removes the sender or this PC. It always removes a pending Device that this PC did not remove before. It does not remove a trusted Device, or a Device that waits again, when its pairing is after the time `at`. So an old removal never undoes a new pairing.
- **Removal time:** each PC writes the time of each removal into `removed_at` of the `devices` table. A removal from another PC keeps the time of the first removal, so the time does not change when the removal goes on to the next PC. A time in the future counts as now.

## Alerts from the other PCs

- **Source:** the listener reads the same Alert events as for a phone, with the same skips ([Alerts for a phone](#alerts-for-a-phone)). The stream starts at the newest event, so a new link gives no old alerts. The listener reads the new events each 1.5 seconds.
- **Seen:** `seen` is true when the Session shows in the active Tab of a focused window of the listener PC, you are not away there (the `viewing` part of the seen rule of that PC), and you gave an input in a Harness window of that PC in the last minute, as for a local Alert. So when you go from one PC to the other, a question sounds on the other PC at once. A remote Tab of that Session is a remote window on the listener PC, so it counts there.
- **Alert:** the Inbox Extension of the dialer gets each alert through the core service `peerAlerts`, and it makes an Alert of it, as for an event of this PC. So the sound set of the kind, the switches of each kind, Mute, the burst rules, and the rule of the Windows notification hold. An alert with `seen` plays no sound and shows no Windows notification.
- **Text:** the title of the Windows notification names the Device and the Session, such as "desk-pc: Fix the build · demo-game". The body is the text of the event, as for a local Alert ([Windows notifications](inbox.md#windows-notifications)). The listener makes it: plain text on one line, with at most 300 characters. When an older Harness sends no text, the body is the name of the kind, such as "Finished".
- **End:** the Windows notification leaves the Windows notification center when you look at the Session on its PC or in a remote Tab, as for a local Session. It also leaves when the wait of a Permission, Question, or Plan alert ends, because you answered it in another place. The dialer reads both from the states of the `sessions` stream (`viewing`, `seenAt`, and `needs`), so this also works with an older Harness on the other PC. When you looked at the Session between the event and the alert, the alert counts as `seen`. When the Session shows on its PC and nobody is there, that view does not count as a look: then only the answer or a new look ends the alert.
- **Only this PC:** the text can hold a part of a chat. So a remote window cannot read the Alerts of its home PC (`extensionAccess` gives the named data `alerts` and `viewing` of the Inbox the access `never`).
- **Click:** a click on the Windows notification opens a remote Tab of the Session (`open-remote` with the view `session`). For a Limit alert, it opens the remote window.
- **Switch:** "Alerts from the other Devices" (`devices.alertsFromDevices`, on by default) in Settings > Devices. While it is off, the PC does not ask for the stream, and it drops each alert that still comes. A remote window cannot change it (`settingAccess` gives `devices` the access `never`).
- **Not in v1:** the Inbox page does not list these alerts, the taskbar badge and the tray icon do not count them, and they have no reminder.

## Settings of the other PCs

The settings that are the same on all PCs ([Settings and keys](settings-and-keys.md#same-on-all-pcs)) travel in a stream of the link, not over the channel. The link is always open, it starts a new exchange after each connection, and an older Harness ignores a stream that it does not know.

- **Start:** the listener sends each item that it knows a change of, with the time (`at`) and the Device (`by`) of the change. The two PCs have one link in each direction, so each side gets the changes of the other side. After that, the listener sends each new change.
- **Take:** the dialer takes an item only when its change is later than the change that it knows. It checks the group, the shares that it gives the listener, and the value.
- **No loop:** an item that came from a PC does not go back to that PC. It goes on to each other linked PC, and a PC that knows the change drops it.
- **Ask:** the dialer asks for the stream only while a group is on and while it gives the listener the shares `sessions` and `settings`. When a group or a share changes, it subscribes again and gets all items again.

## Limits

| Limit | Value |
|---|---|
| Size of a message to the dialer | 1 MB |
| Size of a message to the listener | 64 KB |
| Settings in one message, settings that one PC keeps, and the size of one value | 500, 5000, and 200,000 characters |
| Size of a chunk | 768 KB of JSON, 1000 Sessions, or 200 Prompt entries |
| Flood at the dialer | More than 600 messages or 40 MB in 10 seconds |
| Flood at the listener | More than 100 messages or 512 KB in 10 seconds |
| Sessions of one Device | 5000, the newest |
| Prompt entries of one Device | 1000, the newest |
| Text of a Prompt entry | 20000 characters |
| Pending Devices from one PC | 20 |
| Handshake | 15 seconds |
| Ping | Each 30 seconds |
| Reconnect wait | 0.5 seconds, doubled after each failure, up to 5 seconds |

- A message over the size limit ends the link (1009).
- A flood ends the link (4008). The dialer dials again after its usual wait.

## Alerts for a phone

A phone gets the Alerts of this PC with a long poll on the device listener.

- **Request:** `GET /device/alerts?cursor=<c>`, signed by the phone. A request with no signature gets 401. A Device that is not trusted gets 403.
- **Share:** only a Device with the share `sessions` gets Alerts. Else the answer is 403.
- **First request:** with no cursor, the answer comes at once: `{cursor, alerts: []}`, with the newest cursor. The phone keeps the cursor for its next request.
- **Hold:** with a cursor, the engine server holds the request until new Alert events come, for up to 50 seconds. The answer is `{cursor, alerts: [{id, sessionId, name, kind, at}]}`, with at most 50 alerts. After 50 seconds with no event, the answer is `{cursor, alerts: []}`.
- **Cursor:** the ID of the last Inbox event that the phone has. A cursor that is not 1 to 15 digits gets 400.
- **Kinds:** `permission`, `question`, `plan`, `finished`, `error`, and `limit` ([Event kinds](inbox.md#event-kinds)). The answer skips the events that you read when they came, the late events, the quiet Finished events (a turn of a timer or of a Monitor), the events of a Session or a Project with the Unimportant Mark, and the events of a [muted Session](inbox.md#muted-session).
- **Seen or answered:** the answer also skips an Alert that needs you no more: you answered it, you looked at the Session after the event, or you marked it as read. A look on a PC needs an input in the window that shows the Session. On a phone, the Session on its screen is enough. So a phone that was offline gets only the Alerts that are still new.
- **The Session on the phone:** an event of the Session that shows on the screen of this phone gives no Alert.
- **The Session on the PC:** while a PC window shows the Session, and you gave an input in the last minute, the Alert waits up to 30 seconds. Your next input there is a look, and the Alert does not go out. With no input in that time, it goes out.
- **Read notifications:** the phone adds `shown=<id>,<id>` with the Alerts whose notifications it still shows, at most 50. When you looked at one of them or answered it, or when its event is gone, the answer comes at once and has `read: [<id>]`, and the phone takes these notifications away.
- **Name:** the name of the Session, else the start of its ID. A Limit event with no Session has the name "Limits". The text of the event does not go to a phone.
- **Checks during the hold:** each second, the engine server checks the trust and the share again. When one of them is gone, the answer is 403.
- **Held requests:** a Device can have at most 2 held requests. A third request ends the oldest with an empty answer.
- **Source:** the events come from the Inbox table `ext_inbox_events`. When the table does not exist, there are no Alerts.
- **Files:** the same long poll tells the phone that a file job waits, so the phone holds one request for both. A phone app that knows the files adds `files=<state>` to the query. Then the answer also has `files`: true when a job waits, and the answer comes at once. With `alerts=0`, the phone asks for the files only, and no share is needed. With the share `sessions` off and `files` in the query, the answer has `refused: true` in place of the 403. A request with no `files` gets the answers above, with no change ([Files of a phone](devices.md#files-of-a-phone)).

## Stores

| Table | Migration | Columns |
|---|---|---|
| `peer_sessions` | 82 | `device_id`, `remote_session`, `data` (the Session as JSON), and `updated_at` |
| `peer_prompts` | 83 | `device_id`, `entry_id`, `kind`, `text`, `at`, `remote_session`, and `project` |

- Migration 83 also adds an index on the time of `sent_prompts`, `unsent_drafts`, and `drafts` for the cursor reads, and the column `removed_at` of `devices`. Migration 84 adds the column `announced` of `devices`: the last `name`, `icon`, and `color` that the Device sent in its `hello`.
- The Session ID of another Device is in the column `remote_session`, never in `session_id`. So the rewind and the Delete cleanup of this PC never touch these rows.
- When a Device is no longer trusted, its rows go away at once.

## Known limits

- **Removals:** a PC with the share `devices` on this PC can remove each other Device on this PC. Give the share `devices` only to your own PCs.
- **Clocks:** the order of a removal and a pairing uses the clocks of two PCs. When a clock is wrong, a removal and a pairing in the same few seconds can come in the wrong order.
- **A short 403:** the dialer deletes its copy at each 403 of the upgrade, also when the other PC refuses for a short time. The copy comes back with the next link.
- **Phone Alerts:** the phone gets each Alert one time, with no reminder. Mute and Away of the PC do not stop the Alerts for the phone.
