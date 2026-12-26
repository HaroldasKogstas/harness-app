---
name: add-extension
description: Recipe to build a Harness Extension in extensions/<name>/ with the extension-api contract - a Module, a page, a command, named data, an action, and their tests. Use it when a slice builds a feature as an Extension, adds a part to an Extension, or adds a kind or a core service to the contract.
---

# Add an Extension

An Extension is one folder, `extensions/<name>/`. It plugs in through one contract, `@harness/extension-api` ([ADR 0006](../../../docs/adr/0006-core-extensions-and-builds.md), [Code layout](../../../docs/spec/v1/architecture.md#code-layout)). The build finds the folder. You edit no list.

## Rules

- **Name:** a-z, 0-9, and `-`. The folder name is the name of the Extension. It is the on/off key in `settings.json` (`"extensions": { "<name>": false }`, on by default), and the first part of each full id: `<name>.<id>`.
- **Imports:** only `@harness/extension-api`, your own files, and libraries such as `react`. Never a core package or another Extension. `ui.tsx` and the files that it imports are UI code. `server.ts` and the files that it imports are server code. UI code and server code never import each other. Put code for both halves in `shared.ts` or in a file that `shared.ts` imports. `npm run check` enforces this.
- **Style:** only the theme classes (`bg-glass`, `text-muted`, `border-line2`) and the shared classes (`pane`, `btn btn-secondary`, `chip`, `count`, `type-module-title`). `npm run check` refuses color values.
- **Errors:** do not catch an error only to hide it. The core shows it in the place of your Extension, and the rest of the Harness keeps working.

## Files

| File | What it holds |
|---|---|
| `shared.ts` | The schemas of the named data and the actions |
| `server.ts` | The server half. Leave it out when the Extension has no data and no actions. |
| `ui.tsx` | The UI half: Modules, pages, and commands |
| `*.test.ts`, `*.test.tsx` | The tests. `.test.ts` runs in Node, `.test.tsx` in jsdom. |

## shared.ts

```ts
import { defineShared, z } from '@harness/extension-api';

export const shared = defineShared({
  data: {
    count: { scope: 'all', schema: z.number().int() },
    greeting: { scope: 'session', schema: z.object({ text: z.string() }) },
  },
  actions: {
    bump: { input: z.object({ by: z.number().int() }), output: z.object({ count: z.number().int() }) },
  },
});
```

- `scope: 'all'` is data for all Sessions. `scope: 'session'` is data for one Session. `scope: 'key'` is data for one key of your own, such as a Repo ID: the reader gets the key, `api.useData(name, key)` watches it, and `api.changed(name, key)` reads it again for the watchers of that key only. Put `live: true` on data that changes each second or faster: on the phone, a part of the status line that is out of view then gets no new values.
- Use `z` from the contract. Keep each value plain JSON: it goes over the WebSocket.
- Put `read: true` on an action that only reads. When the connection breaks, the Harness asks it again by itself, and the page shows no error.

## Named data and actions: server.ts

```ts
import { defineServer } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineServer(shared, (api) => {
  let count = 0;
  return {
    data: {
      count: () => count,
      greeting: (sessionId) => ({ text: `Hello from Session ${sessionId}` }),
    },
    actions: {
      bump: ({ by }) => {
        count += by;
        api.changed('count');
        return { count };
      },
    },
  };
});
```

- Give a reader for each data name and a handler for each action. TypeScript checks the names and the types against `shared.ts`.
- After a change, call `api.changed(name)`, or `api.changed(name, sessionId)` for the data of one Session. The engine server reads the data again for each watcher.
- `api.core` holds the core services, such as `api.core.transcripts.readSession(file)`. Each core slice adds its service to `CoreServices`.
- `api.log?.(event, data)` writes one line to the server log, with the name of the Extension. Use it for a decision that you must trace later, such as each Alert of the Inbox.
- Readers, handlers, and the setup function can be async. Keep them async-safe: a Later build can move the server half into a worker thread.
- The engine server checks each action input, action output, and data value against its schema. A throw or a failed check goes to the UI half as an error.

## Modules, pages, and commands: ui.tsx

```tsx
import { defineUi, type ModuleProps } from '@harness/extension-api';
import { shared } from './shared.ts';

export default defineUi(shared, (api) => {
  function Counter() {
    return (
      <div className="flex items-center gap-2">
        <p>{api.useData('count') ?? '…'}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void api.call('bump', { by: 1 })}>
          Bump
        </button>
      </div>
    );
  }

  function Greeting({ sessionId }: ModuleProps) {
    return <p>{api.useData('greeting', sessionId)?.text}</p>;
  }

  function Page() {
    return <h1>The page</h1>;
  }

  return {
    modules: [
      { id: 'counter', place: 'sidebar', title: 'Counter', component: Counter },
      { id: 'greeting', place: 'rail', title: 'Greeting', component: Greeting },
    ],
    pages: [{ id: 'main', title: 'Counter', component: Page, button: { count: 'count' } }],
    commands: [{ name: 'open', title: 'Open the counter page', slash: 'counter', run: () => api.openPage(`${api.name}.main`) }],
  };
});
```

- **Module places:** `sidebar`, `rail`, `status-line`, and `new-session` (the summary area of the New Session page). The core draws the frame with the title. The component gets `sessionId`: the Session of the visible Tab in the rail and the status line, else `null`. A rail Module that shows values of the PC itself takes `ofPc: true`: its head then names the PC in a remote window.
- **Module options:** a status line Module can give `options: [{ id: 'count', title: 'Count', values: [{ id: 'all', title: 'All' }, { id: 'mine', title: 'Mine' }] }]`. The Module menu (a right-click) shows them, and `settings.json` keeps the choice. The component gets the picked value of each option in its `options` prop, the first value by default. With `multi: true`, the values are toggles: each one is a check item in the Module menu, all are on by default, and the prop holds the IDs that are on, joined with commas. `default` gives another default, such as `default: 'mine,all'`. Words and Characters of `status-line` are the example. A Module can also give `menu(props)`: entries that the Module menu shows after the options and before the sizes. The core calls it when the menu opens, so read your settings there with `api.getSetting(name)`, not with the hook. `pulse-line` is the example.
- **Module sizes:** a status line Module is 1×1 by default. The user picks 2×1, 1×2, or 2×2 in the Module menu, and the frame of the status line places it. The component gets `size` (`{ width, height, low? }`) in its props, so a larger Module can show more. With `low: true`, the Module is in the one low row of a low window: show the value, and the name only when the value alone does not say what it is. A status line Module with no value marks its part with `data-none`, and then it takes no room in the low row. A status line Module with the same value in each Tab takes `everywhere: true`: it stands at the right end of the low row, where it does not move when the Tab changes.
- **Nothing to show:** a `rail` Module or a rail part with nothing to show gives only `<p data-none>none</p>`, with one gray word in the words of the [Session rail](../../../docs/spec/v1/window.md#frame): "none", "none yet", "no Session", or "not running". The frame then shows only the header, with the word at its right, and no empty box. Buttons that must stay, such as a scope switch, go before it.
- **Page:** it shows in a Tab in place of the Session view. `api.openPage(id, { state, newTab })` opens it with a page state, by the one rule of the Tab store for the active Tab (a Locked Tab opens a new Tab). `keyContext` takes each key context but Whole window, such as `'Git page'`. With `button`, its button shows in the top Module of the Sidebar. `button.count` names number data for all Sessions. `button.peerCount(state)` also counts the Sessions of the other PCs whose state passes. Give the search or filter box of the page `ref={api.useSearchBox()}`: Ctrl+F on the page focuses it. The component gets `state` and `setState`: the page state, which the Tab keeps in its history and the side store, so Back, Forward, and a restart bring it back. `label(state)` gives the second line of the Tab label, under the page title (such as the query of the Search page). `icon` names an App icon of the set in `protocol/src/app-icons.ts`, such as `'git'`: while the page shows in the focused Tab of a window, the window has that icon in the taskbar, in Alt+Tab, and in its logo. A new icon needs its mark in `protocol/src/taskbar-icon.ts` (`marks`) and its name in `appIcons`. `api.openSession(sessionId, { newTab, at })` opens a Session in a Tab.
- **Command:** a `slash` name, a Session menu item (`sessionMenu: true`), and keys are all optional. `run` gets `{ sessionId?, args? }`. `when()` is optional: while it gives false, the key dispatcher skips the key row of the command, and the key goes on to the next row or to the field (so Ctrl+C still copies in a field).
- **Keys:** `keys: { keys: ['Ctrl+Alt+K'], context: 'Whole window' }` is a row of the [key map](../../../docs/spec/v1/settings-and-keys.md#key-map). A key is a physical key with its US name, and the modifiers come in the order Ctrl, Alt, Shift. In a Terminal, a whole-window key goes to the program, unless the row has `terminal: 'kept'`. `npm run check` fails when your key is in another row of the same context, when a whole-window key takes a key of the Prompt box, or when a key uses Ctrl+Alt with E, 7, 8, 9, or 0. `api.KeyHint` shows the first key of a row, also of an Extension row: `<api.KeyHint action="<name>.<command>" />`. A page with `keyContext: 'Search page'` runs in that key context, so the command rows of that context work while the focus is in the page.
- **Full names:** the core adds `<name>.` to each Module, page, and command id. Use the full name to run a command (`api.runCommand('stats.open')`) or to open a page (`api.openPage('stats.main')`), also for your own. `api.hasCommand('diff-review.open')` tells whether a command is there, so a link to an Extension that is off can hide.
- **Data:** `api.useData(name)` and `api.useData(name, sessionId)` give `undefined` while the data loads. On an error, they throw, and the error boundary of the Module or page shows the error. `null` as the Session ID watches nothing.
- **Actions:** `api.call(action, input)` gives a promise. It rejects with the error of the engine server.
- **Other PCs:** `api.usePeerDevices()` gives the paired PCs with `online` (on the phone, the PCs that share with it; none in the window of another PC). `api.useThisPc()` gives "this PC", or the name of the home PC in a remote window: use it in each text about the PC. `api.canCall('action')` tells whether this window may call an action of the Extension. `api.usePeerData('rows', peers, key?)` watches named data on them, `api.usePeerHold(asking)` tells a list to wait a moment for a PC that is still asked, and `api.usePeerCall('list', peers, (device) => input, (device) => round)` calls an action on each of them and again when the input or the round changes (`null` as the round waits). Both give one answer for each PC: `asking`, `ok` with `value`, or `missing` with `text`. `okAnswers(answers)` keeps the good ones. `api.call(action, input, { device })` runs one action there. `api.openSession(id, { device })` and `api.openSessionMenu(id, at, { device })` take the PC too. Show `<api.DeviceLines answers={answers} missing="events" />` at the top of the list, `<api.DeviceIcon device={id} />` on each row of another PC, and `<api.DeviceFilter all value onChange />` with `deviceChoice(peers, value, 'all')` for a filter of one PC at a time. `api.usePeerProjects()` maps a folder of another PC to the joined Project here (`home`), and Projects of a filter back to its folders (`folders`), and gives the Projects of a PC with their count of Sessions for a filter (`list`). A new field in a schema that another PC reads is optional, because the two PCs update at different times. `inbox` and `stats` are the examples.
- **Statistics of the PCs:** a page or a Module with statistics has the [Devices choice](../../../docs/spec/v1/devices-ui.md#devices-choice). Keep it in a setting `pcs` (`z.array(z.string())`, optional: `undefined` means the default of the place), and give the setting its rows in `protocol/src/own-view.ts` and `protocol/src/remote-access.ts`. On a page, put `<api.PcFilter value={value} onChange={(pcs) => api.setSetting('pcs', pcs)} />` next to the title. For a Module or a rail part, give `pcs: { value, useValue, onChange }`, and the core makes the menu entry, the row in Settings > Status line and rail, and the icons in the head of a rail Module; `off()` gives the reason while the entry is off. In the status line the default is the PC of the Session: give `base: 'session'` there, and `'session'` as the second parameter of `usePcPick`. `api.usePcPick(value, base)` gives the picked `pcs`, `here` (the PC of this page is in), `peers` (the others), and `marks` (each value needs the icon of its PC: show the values with `<api.FitPcs label items={[{ pc, forms }]} />`), and `api.usePcs()` gives all of them, this PC first. Each PC has its `color`: use it for its line, and `<api.DeviceIcon device color off />` for its icon. To keep the last numbers of a PC that is off, give `true` as the last parameter of `usePeerData`, or `{ as, fits }` as the last one of `usePeerCall`: a missing answer then has `last` with its `value` and its `at`, `DeviceLines` says from when the numbers are, and `knownAnswers(answers)` gives them with the others. Put a moving line of another PC on the clock of the window with `createClocks()`. The rail of a remote Tab gets the numbers of the PC where the user sits only for the data in `hostNumbers` of `protocol/src/remote-frame.ts`: add a row there for new data of a Module. `stats`, `system-monitor`, and `pulse-line` are the examples.
- **Waits:** while data loads or work runs, show `<api.Wait text="Reading the folders…" />` in the place of the result, never an empty state. It has `role="status"` and shows the spinner and the text only after 300 ms (`delay` changes it), so a fast load does not flash. Show an empty state ("No Sessions") only when the load is done. A button that starts work is `<api.BusyButton busyText="Importing…" onClick={() => api.call('run', input)}>Import</api.BusyButton>`: while the promise of `onClick` runs, or while `busy` is true, it is off and shows the spinner and `busyText`. A button that copies a text is `<api.CopyButton text={path}>Copy path</api.CopyButton>`: it says "Copied" for 1.2 s. Add each wait text to the Waits table of [Window](../../../docs/spec/v1/window.md#waits).
- **Menus and dialogs:** `api.openMenu({ label, at, groups })` opens a menu at the pointer, in the look and keys of the Session menu. An entry has `id`, `label`, and optional `off` (the reason that it is off), `checked`, `hint` (an action of the key map, shown as its key hint), `items` (a submenu), and `run`. A `run` that gives a promise shows the spinner, and a rejected promise shows its error under the entry. `api.openPathMenu(path, { extra })` adds your groups after the items of the Path menu. `<api.Dialog title="..." onClose={close} footer={buttons} wide>` is the one dialog frame: modal, Tab stays inside, and Esc closes it.
- **Edges and diffs:** `<api.ResizeEdge label side size limits onDrag onSize />` is the resize edge of the core, with the keys and the double-click of [Resize](../../../docs/spec/v1/window.md#regions). `<api.DiffView file layout />` shows a diff of `DiffHunk`s (`parseGitDiff(output, top)` from the contract makes them from `git diff` output). `api.openTerminalTab(folder)` opens a Terminal Tab with the Default shell in a folder.
- **Glyph water:** `<api.GlyphWater still ring className="opacity-50" />` draws the [Glyph water](../../../docs/spec/v1/window.md#glyph-water) to the box of its nearest positioned parent. `still` stops the currents and the click rings, and `ring` drops one ring at the center when it first shows. It follows the setting `glyphWater` and reduced motion. Put the text over it in a `relative` element with the `water-veil` class. In a test, give the fake API `GlyphWater: () => null`.
- **Hover text:** put the hover text of a part in `title`. The UI shell shows it in its own hover card, not in the hover text of Chromium, and changes it in place while its numbers change. The first line is the main one, and the next lines are muted. Use `data-hover` in place of `title` when no screen reader needs the text. Do not repeat the label: the card then shows only while the label is cut.
- **Moving drawings:** a canvas, an SVG, or a running clock that draws more than once each second uses `onFrame(draw, gapMs)` of the contract, never its own `requestAnimationFrame` loop. It gives back the function that stops it. A canvas that changes one time, for example with new data, uses `drawSoon(draw)` of the contract, which draws in the next frame. Never draw on a canvas in an effect: while the graphics card hangs, such a draw stops the whole page. All drawings then share one frame, at most 30 each second ([Motion](../../../docs/spec/v1/window.md#motion)). One exception is a drawing in place of the pointer: its `draw` calls `drawSoon(draw)` again, and it then draws at the rate of the screen. The same frame can call it two times with the same `time`: skip the second one. `whip` is the example. Stop each drawing while the part is out of view and with reduced motion. In an SVG that moves, use `fillOpacity` and `strokeOpacity`, not `opacity`: each `opacity` makes its own piece for the browser to sort.
- **Sortable lists:** give each column of a table with more than one column an `<api.SortHeader list="<name>.<list>" column="cost" first="desc">Cost</api.SortHeader>` in place of its `<th>`. `first` is `'asc'` for a text column and `'desc'` for a number or date column. Sort the rows with `sortRows(rows, api.useListSort('<name>.<list>'), { cost: (row) => row.cost, ... })` from `@harness/extension-api`: one key for each `column`, a value of text, a number, or `null`. With no sort, `sortRows` keeps your order. The core keeps the sort of each list ID in `settings.json` (`listSorts`), so it stays across restarts. The core UI uses the same `SortHeader` and `useListSort` from `ui/src/sortable.tsx`, inside `ListSortsContext`. The rules are in [Lists](../../../docs/spec/v1/window.md#lists).
- **Form controls:** never write a native `<select>`, or an `<input>` of type radio, checkbox, range, or date: the style check fails. Use the shared controls of the core: `<api.Select label="Range" value={range} options={[{ value: '7d', label: '7 days' }]} onChange={setRange} />` (an option can have `detail`, `off` with its reason, and `line` for a line above it), `<api.Checkbox checked={on} onChange={setOn}>Label</api.Checkbox>`, `api.Radio` with `name`, `api.Switch`, `api.Range`, and `api.DateField` (a `YYYY-MM-DD` value, `''` for none). `<api.LineList label="Whip messages" value={list} onChange={setList} />` edits a list of texts, one text per line, with numbers. Without children, give `label`. Give a text field or a text area the `field` class. The looks are in [Form controls](../../../docs/spec/v1/window.md#form-controls). In a test, give the fake API small stand-ins for the controls that the page uses (see `extensions/stats/ui.test.tsx`).

## Side store tables

```ts
// server.ts
export default defineServer(shared, (api) => ({ data: {}, actions: { add: async ({ id }) => {
  await api.store.run('INSERT INTO ext_notes_rows (id) VALUES (?) ON CONFLICT (id) DO NOTHING', [id]);
  return api.store.all<{ id: string }>('SELECT id FROM ext_notes_rows');
} } }), { tables: ['CREATE TABLE ext_notes_rows (id TEXT PRIMARY KEY)'] });
```

- `tables` is the list of the numbered steps of your tables. The core runs each new step one time, before your setup, after a copy of the side store. Never change or remove a step. Add a new step at the end.
- A step only adds: `CREATE TABLE`, `CREATE INDEX`, or `ALTER TABLE ... ADD COLUMN`, one statement for each step. Each table and index name starts with `ext_<name>_` (with `_` for `-`). A bad step stops your Extension, and the core shows the error.
- A table with rows per Session (a `session_id` or an `owner` column) goes into the `sessionTables` option: `{ tables, sessionTables: [{ table: 'ext_notes_rows', column: 'session_id' }] }`. An app rewind moves its rows to the new Session ID, and the Delete cleanup removes them. Add `keptAfterDelete: true` when your own code prunes the rows of a deleted Session. `tools/extension-session-tables.test.ts` fails for a table that is not in the list.
- `api.store.run` and `api.store.all` are async. Use only your own tables. A row write uses `INSERT ... ON CONFLICT DO UPDATE` with only your own columns. A test can give a store over `new DatabaseSync(':memory:')` (see `extensions/storage/disk.test.ts`).

## A rail part

`railParts: [{ id: 'map', title: 'Map', component: MapPart }]` adds a rail part. "Add module" in each rail column lists it next to the Modules, and it has the head and the menu of a Module. As a Module, it can give `header` (the value at the right of its title) and `menu(props)` (entries of its own in the menu). The part is one element of a rail column, and its title is the drag grip, so you can drag it to each column. It draws to the width of its column. A new part is in no column until you add it, unless you put it in `defaultRailLayout` (`protocol/src/settings.ts`). The component gets `sessionId`, the Session of the active Tab, or `null` with no Session. `lot-map` is the example.

Add `height: { min, max, initial }` to give the part a height drag: a handle at its lower edge sets its height, the side store keeps the height of each part, and a double-click on the handle goes back to `initial`. With no `initial`, the default height is the height of the content. The component then sits in a box of that height: a chart fills it with `flex-1`, and other content scrolls. `agents` is the example.

## A background component

`background: Component` in the UI half is a component that the core mounts once, hidden, while the Extension is on, also while the window hides. It renders nothing. Use it for work that must run all the time, such as the Alert player of `inbox`. `api.playSound(file, volume)` plays a local audio file in the hidden player window of the window shell and gives `true` when it played. In a test window it only writes the file to `dev-sounds.txt` of the data folder. `api.notify({ id, title, body })` shows a silent Windows notification (a new one with the same `id` replaces the old one), `api.closeNotification(id)` removes it, and `api.onNotificationClick(listener)` gets the `id` of a click. A test window writes them to `dev-notifications.txt`. `windowBackground: Component` is the same, but the core mounts it in the UI of each window, not only in the main window. The `inbox` uses it for the Mute state. `api.setMuted(until)` gives the end of the mute (or `null`) to the tray icon and to the Mute button of the window, and `api.onMuteToggle(listener)` gets the "Mute sounds" item of the tray menu and the Mute button of the window.

## Settings and a settings section

```ts
// shared.ts
export const shared = defineShared({ settings: { fee: z.number().positive().optional() } });
// ui.tsx
const fee = api.useSetting('fee'); // the default while the value is missing or bad
api.setSetting('fee', 20); // undefined removes it
return { settings: { title: 'Fees', names: ['Monthly fee'], component: FeeSection } };
```

- `settings.json` keeps the value under `extensionSettings.<name>.fee`. A schema with `.default(value)` reads as that value while the setting is missing. The server half reads the same settings with `api.settings.get('fee')`, and `api.settings.subscribe(listener)` calls the listener when a setting of your Extension changes. A bad value reads as the default and shows the bad-edit notice.
- `group` puts the section into a group of the list: `'work'`, `'panels'`, `'pages'` (the default), or `'app'`. The filter box finds it by its title and by `names`.
- A setting that has no effect on a phone gets `desk` on its `api.SettingRow`, and its name stands in `deskNames` too: a phone hides the row, and its filter does not find the name. `phoneLine` is the line of the section on a phone. `api.useHandheld()` is true on a phone, and false in a narrow window of a PC, where `api.usePhone()` is true too.
- Draw each setting with `<api.SettingRow name="Monthly fee" changed={fee !== undefined} onReset={() => api.setSetting('fee', undefined)} note="One line that says what it does.">control</api.SettingRow>`. It gives the grid of the page, the mark, and the Reset, and it hides the row when the filter does not match its name. `api.ColorPicker` is such a row already.
- `about: { title: 'Fees', adds: 'The Fees page.' }` in `defineShared` gives the name and the line of the switch in Settings > Extensions. `adds` says what goes away when the user turns the Extension off.
- `<api.Range slow ... />` is for a value that comes back late, such as a setting: the thumb follows the pointer, and the changes go out at most each 80 ms. `api.openSettings('<name>')` opens it.
- `api.notice(text)` shows a local notice in the active Tab, for a slash command such as `/usage`. A route in `protocol/src/slash.ts` whose target is `<name>.<command>` runs that command.
- `api.notice(text, actions)` can carry buttons: `[{ label, run }]`. A click runs one and removes the buttons. A notice with buttons stays until a click. On a page, a notice whose buttons all have `brief: true` (an Undo) closes after 20 seconds.
- `api.saveDialog({ defaultPath, filters })`, `api.openDialog({ filters })`, and `api.pickFolder()` open the native dialogs of the window shell and give a path or `null`. A test instance stubs the save and open dialogs with `dialog-stub.json` in its data folder: `{ "save": "<path>", "open": "<path>" }`. `api.copy(text)` copies.
- `api.soundVolume()` gives the volume for a sound that the page itself plays, from 0 to 1. It is 0 while the sounds are muted. Ask it before each sound.
- A command with `sessionMenu: true` and `submenu: 'Export'` shows under one Session menu entry of that name, with the other commands of the same submenu.

## A New Session page action

`newSessionActions: [{ id, title, run, drop: { extensions: ['.zip'], run(file) } }]` puts a button on the New Session page. With `drop`, a file that you drop on the page goes to `drop.run` with its path from the window shell, when its name ends with one of the extensions. Import Session of `export-import` is the example.

## A chat renderer

A chat renderer is a rich view of one kind of tool call. It shows under the plain line of the call in the chat view. The core keeps the plain line, so a renderer only adds to it.

```tsx
// ui.tsx
function Echo({ sessionId, call, detail }: ChatRendererProps) {
  return <p>{`${call.name}: ${String(detail.input.text)}`}</p>;
}
return { chatRenderers: [{ id: 'echo', tools: ['SampleTool', 'mcp__*'], when: (call) => !call.error, component: Echo }] };
```

- **tools:** the tool names that the renderer takes. A name that ends with `*` takes each tool name that starts with the part before it, and `'*'` takes all tools.
- **when:** optional. The core calls it with the summary of the call (`ChatToolView`: id, name, label, argument, result, error, and the count of its result images) before it asks the engine server for the detail. Use it to keep a broad renderer cheap, as the images renderer of `tool-cards` does.
- **detail:** `ToolDetail` gives the full input, the result parts (text, and images as `src` links), the error flag, the `toolUseResult` of the transcript line as `meta` (kept for Edit, Write, Agent, and Task), and the `files` of an input with a `files` list (path, name, size, MIME type, and a `src` link).
- **Errors:** each renderer runs in its own error boundary. A renderer that throws shows nothing, and the plain line stays. The off switch of the Extension removes all its renderers.
- **Calls:** `api.openImages`, `api.AudioPlayer`, `api.openPath` (`{ editor: true, line }` opens the file in the editor of the Harness), `api.showInExplorer`, and `api.runCommand` (for example `diff-review.open-file`) are there for renderers. Show Open and "Show in Explorer" only while the hook `api.useOpensFiles()` is true: on a phone, no program opens a file.
- **Line renderer:** with `line: true`, the renderer draws the line of the call in place of the plain line, as the Subagent lanes of `tool-cards` do. It gets `open` and `onToggle`: the toggle opens the core view under the line, such as the tool calls of a Subagent. If it throws, the plain line comes back. `call.subagent` holds the lane numbers of a Subagent: the name, the type, the tool uses, the tokens, the time, the live state, and the tool call that runs now.
- **No detail:** a renderer that draws only from `call` sets `detail: false`. Then the core asks for no tool detail, and the renderer shows in the first render. Its `detail` prop is empty.
- **Strip item:** `chatStripItems: [{ id: 'summary', component: Summary }]` shows in the strip place under the chat header. It gets `sessionId` and `tasks`, the latest task list of the Session. Show nothing when there is nothing to show.

## A pane, a chat header item, and a Turn-end item

```tsx
return {
  panes: [{ id: 'diff', title: 'Diff', component: DiffPane }],
  chatHeaderItems: [{ id: 'chip', component: Chip }],
  turnEndItems: [{ id: 'counts', component: TurnEnd }],
};
```

- **Pane:** it sits right of the chat column, one open pane for each Session. The core keeps the open pane, its width, its fill state, and the state of each pane in the side store. The component gets `sessionId`, `state`, `setState`, `fill`, `onFill`, and `onClose`. `api.openPane(sessionId, '<name>.<id>', { state, focus: true })` opens it, `api.closePane(sessionId)` closes it, and `api.paneOf(sessionId)` gives the open pane. Esc in the pane moves the focus to the Prompt box.
- **Chat header item:** a small control in the chat header. It gets `sessionId`. The phone has no chat header, so there the item gives rows of the ⋯ menu with `<api.PhoneMenu items={rows} />`.
- **Turn-end item:** a control at the end of each finished Turn. It gets `sessionId`, `turn` (the UUID of the Prompt), and `changes` (the counts of the Turn diff, or `null`).
- The core service `api.core.changes.of(sessionId)` gives the Session diff and the Turn diffs from the transcript.
- `api.send(sessionId, text)` sends a Prompt to the Session, or to its Queue while a Turn runs. It gives `null` when the Prompt is taken, else the reason. Remove your own copy of the text only on `null`. The Draft stays as it is. A field in a pane that handles Esc itself has the attribute `data-keeps-esc`.

## Tests

- **Server half:** call the setup function with a fake `api`, then call the readers and handlers:
  `const half = await definition.setup({ name: 'counter', core: fakeCore, changed: vi.fn() });`
- **UI half:** call `definition.setup(fakeApi)` with a fake `useData` and `call`, then render the component of a Module or page with Testing Library.
- **Full path:** the samples `test/extensions/sample` and `test/extensions/broken` show each kind. `test/smoke/extensions.spec.ts` builds them into a test instance with `instance.build({ extensions: [folder] })`.

## A new contract kind or core service

- **Kind:** add its type to `extension-api/src/index.ts`. Render it in its own error boundary in `ui/src/extensions.tsx`, or guard its server call in `server/src/extensions.ts`. Add it to a sample, add a test, and add its recipe to this file.
- **Core service:** add it to `CoreServices` in `extension-api/src/index.ts` and to `createCoreServices()` in `server/src/services.ts`, and wrap each `subscribe` of it in `guardedCore` of `server/src/extensions.ts`. Add a stand-in to `test/helpers/no-seen.ts`. Keep it async.
- **Git:** `api.core.repos` runs each git read of an Extension (`read`, `stream`, `watch`) and, from slice 2 of the Git page, each Git operation (`run`). An Extension never starts a process itself ([ADR 0012](../../../docs/adr/0012-git-page.md)). A test makes its Repo with `makeRepo(options)` of `test/helpers/git-repo.ts`, in a temp folder. `api.core.repoLocks` checks and removes a stale `index.lock`.
- **Recycle Bin:** `api.core.recycleBin.move(paths)` moves files to the Recycle Bin and gives `{ moved, refused }`. A test instance uses the fake helper, which moves the files into `fake-recycle-bin` of its data folder.
- **Programs:** `api.core.programs.start({ command, args, cwd, wait })` starts a program for you through the Session host, such as an external diff tool. The command `rider` is the Rider of the General settings. With `wait`, the engine server starts it and gives its exit `code`. `api.core.programs.read({ program: 'gh', args, folder })` reads the output of an allowed program (only `gh` now): at most 2 at a time, 30 s, 4 MiB, and no prompt. It gives a `GitReadResult`: `failed` with `code: null` means that the program did not start.
- **Output:** `api.core.output.subscribe(listener)` gives the output events of the main agent of each Session that runs in the Harness: `running` (the Turn starts), `message`, `chars` (a streamed text, thinking, or tool input part), `tokens` (the exact output count of the message, and `thinking`, its thinking tokens, when the Engine gives them), `tool` (the name of the tool call that runs, `null` when its results come), `thinking` (`open: true` when a thinking block starts, `open: false` when a content block ends), and `end`. `pulse-line` is the example.
- **Claude:** `api.core.claude.ask({ folder, prompt, input })` runs a short Claude run with no Session and gives `{ done, cancel() }`. It uses plan tokens, so call it only on a click of the user.
- **Prompts:** `api.core.prompts.list()` gives a `PromptRecord` for each sent Prompt and each Draft of all Projects: the Prompts of the search index with their times from the usage record, the sent Prompts of the Harness, the CLI history, the Drafts, the stashes, and the unsent drafts, with one record for each Prompt and for each Draft text. `subscribe(listener)` calls the listener when the Prompts of a transcript change. `prompts` is the example.
- **Agent search:** `api.core.agentSearch.find({ prompt }, onQuery)` runs a short Engine run with no Session that finds the Sessions and the messages that the prompt describes, with only the read-only tool `find_sessions`. It calls `onQuery` with each query of the agent and gives `{ done, cancel() }`; `done` gives up to 5 `AgentSearchHit` rows or an error. The model and the effort come from the setting `agentSearch`, and `<api.ModelChips setting="agentSearch" />` shows the chips that change it. It uses plan tokens, so call it only on a click of the user.
