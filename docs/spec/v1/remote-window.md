# Remote window

A remote window shows the UI of one Device on another Device (items 2 and 7). On a PC, it is a frame in a remote Tab. On the phone, it fills the screen. This file specifies the remote window, the remote Tab, the messages between the frame and its host, and the frame rules of the window shell. The Devices, the trust, the ticket, and the device listener are in [Devices](devices.md).

## Views

A remote window shows one of three views. The address of the UI gives the view:

`/?remote=1&window=<id>&view=<window|session|page>&session=<id>&page=<name>`

| View | What it shows | Window ID |
|---|---|---|
| `window` | The full UI of the Device: Tab strip, Sidebar, status line. This is "Open device". | `remote:<deviceId>:main` |
| `session` | Only the Session view of one Session. No Tab strip, no Sidebar, no status line. | `remote:<deviceId>:s-<sessionId>` |
| `page` | Only one page, such as the Git page. No Tab strip, no Sidebar, no status line. | `remote:<deviceId>:p-<page>` |

- A page name is the short name, such as `git` or `settings`. The UI makes the page ID from it.
- A parameter that is not valid gives the `window` view.
- The UI checks each parameter with the schemas of the device contract.

## The UI as a remote window

- The socket follows the page: `wss://` on an `https:` page, else `ws://`, on the host of the page. A remote window opens the socket on the path `/ws/<name>`, with the last part of its window ID as the name. The server makes the window ID `remote:<Device of the session>:<name>` from the remote session and the path, and it ignores `?window=`.
- All addresses are relative to the page.
- A remote window has no preload bridge. A copy goes through `navigator.clipboard`. A file pick goes through `<input type="file">`. The actions that need the bridge do not show.
- A remote window is never the main window. It plays no Alert sound.
- The UI hides each action that the access table refuses for the shares of the remote window (`snapshot.remote`). When the server refuses a message, the UI shows the short text of `remote-refused`, such as "desk-pc does not share Git with this Device.", one time for each text. A refused call or watch of an Extension shows the text as one plain line in the place of its page or part, with no notice and no error.

## Tabs of a remote window

- Each remote window has its own Tabs in the Tab store. A local window never lists a `remote:` window, never moves a Tab into it, and never gets its closed Tabs. A preset never holds a `remote:` window.
- A message of a remote window that names a Tab of another window does nothing.
- The engine server stamps the time of each new client of a `remote:` window. It removes a remote window with no client for 30 days, at start and at the next new client.

## Remote Tab

A remote Tab is a Tab that shows a remote window of another Device in a frame. Its state is `{device, view, sessionId?, page?, title?}`. It survives a restart.

- `open-remote {device, view, session?, page?}` opens a remote Tab. When a remote Tab for the same Device and the same view target is open in the window, the Harness activates it.
- The remote Tab asks the engine server for a ticket (`device-ticket`). It shows a wait while it asks.
- When the ticket fails, or when the Device does not answer, the Tab shows the error and a Retry button.
- After 20 seconds with no answer from the frame, the Tab shows "does not answer" with a Retry button.
- The Tab shows the icon of the Device in its color ([Icons and colors](devices-ui.md#icons-and-colors)). The icon dims when the Device is offline. The Tab shows the title and the state of the frame.
- When the remote session ends (the socket closes with 4403), the frame sends `harness-remote-ended`. The Tab then shows a plain text and a Retry button, which asks for a new ticket. When the shares change (4409), the frame connects again at once.

## Frame messages

The frame and its host talk with `postMessage`. Each side checks the source window and the origin of each message, and it checks each message with a schema.

| Message | From | What it does |
|---|---|---|
| `harness-remote-ready` | Frame | The frame is ready. The host answers with the host keys. |
| `harness-remote-ended` | Frame | The remote session ended (close code 4403). The host shows a plain text and Retry in place of the frame. |
| `harness-remote-title {title, state}` | Frame | The title and the Session state of the frame, for the Tab. |
| `harness-host-keys {combos, inTerminal}` | Host | The keys that the host handles. |
| `harness-remote-key {code, ctrlKey, altKey, shiftKey, metaKey}` | Frame | A host key that the frame took. The host checks it again and runs it. |
| `harness-remote-open {view, session?, page?}` | Frame | In the `session` and `page` views, a Session or a page that the frame opens goes to the host as a new remote Tab. |
| `harness-remote-focus` | Host | The remote Tab became active. The frame puts the focus into its Prompt box or its page. |

- The frame learns the origin of the host from `location.ancestorOrigins`, or from the first message of its parent window.
- The host keys are the core Tab, window, Sidebar, status line, zoom, Mute, palette, and Settings keys. In a Terminal, only the keys that the Terminal routing keeps go to the host. The keys of an Extension stay in the frame.

## Window shell

- The top page loads only from the Harness origin, as before.
- A frame loads only from the Harness origin or from an origin in the `frame-src` list of the CSP of the engine server. The engine server puts the origins of the trusted PCs into that list. The window shell reads the list from the response headers of the UI page. It asks the page for nothing.
- A frame of a trusted PC gets only the clipboard permissions. A test window gives a frame no clipboard permission. Each other frame gets no permission.
- The frame has `sandbox` with no top navigation, and `allow="clipboard-read; clipboard-write"`.
