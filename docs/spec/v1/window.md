# Window, Tabs, and Sidebar

This file gives the look of the Harness and the parts of its window: the window regions, the Tabs, the New Session page, the Sidebar, the Session menu, the Path menu, the status line, and the Session rail. The chat column with its Prompt box, the Diff pane, and the terminal pane are in [session-view.md](session-view.md). The data that the Sidebar rows show (Session states, Session names, Origin, Marks, open elsewhere) is in [sessions.md](sessions.md). Each key and each setting value here matches the table of record in [settings-and-keys.md](settings-and-keys.md).

## Style

The Harness uses the style variant H12 "Graphite". The prototype is on the `prototype/visual-style` branch, which is never merged: [`variants/h12.js`](https://github.com/HaroldasKogstas/Harness/blob/prototype/visual-style/prototypes/visual-style/variants/h12.js) and [h12.png](https://github.com/HaroldasKogstas/Harness/blob/prototype/visual-style/prototypes/visual-style/h12.png). The chat view prototype ([`prototype/chat-view`](https://github.com/HaroldasKogstas/Harness/tree/prototype/chat-view/prototypes/chat-view), variant D) uses the same style, and it shows the two-line Tab label. v1 has one dark theme. The theme colors are CSS variables of the React UI ([ADR 0003](../../adr/0003-harness-stack.md)).

### Colors

| Role | CSS variable | Value |
|---|---|---|
| Window background | - | `#0f0f0f`, with a faint dot grid: 1 px dots of `rgba(255,255,255,.045)` every 22 px |
| Panes and Modules | `--glass` | `#151515` |
| Raised parts (the New Session button, the icon square of a collapsed Module) | `--raised` | `#1b1b1b` |
| Hover | `--hover` | `#1e1e1e` |
| Fill of an active item | - | `#1c1c1c` |
| Lines | `--line` | `#232323` |
| Strong lines (the borders of buttons, chips, and Flairs; dashed spots) | `--line2` | `#2c2c2c` |
| Text | `--text` | `#ebebe8` |
| Muted text | `--muted` | `#a3a39e` |
| Faint text | `--faint` | `#6d6d68` |
| Accent | `--acc` | `#f5733b` |
| Light accent (the Harness Origin Flair, links) | `--acc2` | `#f4a683` |
| Text of a code span: the text color with a little of the light accent | `--code` | 22% of `--acc2` in `--text` |
| Fill of a code span | `--code-fill` | `--text` at 7% |
| Live core: the core of each animation that says that a Session or a task runs. A saturated red-orange near the red end of the gradient. | `--live` | `#ff5a36` |
| Live halo: the halo, the ring, or the track of each live animation | `--live-halo` | `#f2392b` |
| Live gradient (the Icon frame animation) | `--live-grad` | `linear-gradient(135deg, #f2392b, #ff5a36)` |
| Glow of the Running dot | `--glow-live` | `0 0 10px rgba(242,57,43,.44)` |
| Gradient | `--grad` | `linear-gradient(90deg, #e6544f, #f5733b)` |
| Text on the gradient | - | `#1d130c` |
| Accent tint (icon squares) | - | `rgba(245,115,59,.12)` |
| Additions | `--green` | `#78c18f` |
| Deletions and errors | `--red` | `#e6554f` |
| Unread dot | - | `#f2f2f5` |
| Meter track | - | `#282828` |
| Ring track | - | `#262626` |
| Dark field (the search box, the frame of tool rows, MCP chips) | - | `rgba(0,0,0,.28)` |
| Keyboard focus ring | `--focus-ring` | `rgba(235,235,232,.38)`, 1 px, 2 px outside the part. It replaces the focus outline of the browser on each part. |
| Selected text | `--selection` | `rgba(245,115,59,.32)` |
| Scrollbar thumb | `--scroll-thumb` | `#3a3a38` on a clear track, in each pane, popup, list, and text area |
| Placeholder text | `--faint` | `#6d6d68` |
| The [Whip](session-view.md#whip): its leather, its plait, its rings, its edge, and its shadow | `--whip-leather`, `--whip-plait`, `--whip-metal`, `--whip-edge`, `--whip-shade` | `#7d4b27`, `#bf8650`, `#e0bd84`, `#1a0f08`, `rgba(0,0,0,.4)` |

The native parts of Chromium take the theme: `color-scheme: dark`, and `accent-color` is the accent. The app shows no native select, radio button, checkbox, range, or date field. It uses the [form controls](#form-controls) in their place. These colors keep their own meaning and do not follow the accent: the red and green of a diff, the tones of a notice, the series colors of a chart, the model colors, and the colors of a Terminal.

### Color scheme

The Colors section of the Settings page lays a custom color scheme over the colors of the theme ([Settings sections](settings-and-keys.md)). The user asked for it on 2026-12-02. The scheme is off at first. While it is off, the Harness writes no color, so each pixel is as the theme gives it.

- **One source:** each color of the theme is a variable of `:root` in `ui/src/index.css`, and the style check refuses a color in another file. At run time, the Harness reads the variables and their values from the style sheet. It keeps no second list of colors. So a variable that a new feature adds shows in the Colors section by itself. A value that holds more than one color, such as a gradient or a shadow, changes in each of its colors.
- **Hue:** the slider turns each color of the accent family by the same angle in OKLCH. Each color keeps its lightness and its chroma; a color that leaves the sRGB range loses chroma until it fits. The accent family is each color with a chroma of 0.04 or more and a hue within 40° of the hue of `--acc`: the oranges and reds of the accent, the gradient, the tints, the glows, and the live colors. The grays do not change. The colors with a fixed meaning do not change: `--red`, `--green`, and each `--chart-`, `--lane-`, `--graph-`, `--model-`, and `--context-` variable.
- **Single colors:** the list shows each distinct color of the theme one time, with the count of the variables that use it, grouped by the first word of the name of the variable that uses it first, in the order of the file. A hover shows the names of all its variables. A pick changes the color in each variable that uses it and keeps the alpha of each. A pick comes before the Hue. Reset removes the pick.
- **Apply:** each window writes the changed variables on its root element at its start and at each change of the setting. Then one event tells each part that reads a color into a script to read the colors again: the Glyph water, the terminal, the Pulse, the radar of the Agents page, the Usage chart, and the image diff. The system monitor reads its colors at each frame.
- **Outside the page:** the title bar buttons, the Starting page, and the tray icon keep the colors of the theme. The hint of the switch says so.
- **A way back:** a pick can never make the app unusable for good. The switch and Reset all are in the Colors section, and `colorScheme` in `settings.json` of the data folder holds the scheme: set `"on"` to `false` there.

### Edges, glow, and shape

- The gradient fills the meters, the context ring, the primary buttons, the send button, the logo, and the Inbox count. Text and icons on the gradient are `#1d130c`.
- The gradient also edges each active item: the active Tab, the Sidebar row of the active Tab's Session, the Prompt box while the caret is in it, and the Find bar. The docked cards have a neutral border. The edge is a 1 px border: the gradient fills the border box, and the fill of the item covers the padding box.
- A soft glow goes with each gradient edge. It is a static `box-shadow` in the accent color, such as `0 0 22px -8px rgba(245,115,59,.41)` on the active Tab. The glow of the Prompt box is the one that moves ([Motion](#motion)).
- Corners are 3 px on panes, Modules, Tabs, rows, chips, and buttons. They are 2 px on Flairs, key hints, and the send button.
- Only dots and the context ring are round: the state dots, the status dots, the live dots, the legend dots, and the radio marks of the Question card.

### Type

One type scale of eight steps gives each font size. The steps are CSS variables of the theme, and each has a class of the same name. On a touch screen (`pointer: coarse`), each step up to `lg` is one size larger. The style check refuses each other font size in the UI and the Extensions. The code of a diff and the Terminal keep their own size.

| Step | Size | On touch | Use |
|---|---|---|---|
| `2xs` | 10 px | 11 px | The count in a badge, the axis of a chart, a status line label |
| `xs` | 11 px | 12 px | Flairs, key hints, Module titles |
| `sm` | 12 px | 13 px | Second lines, labels, code |
| `base` | 13 px | 14 px | Rows, controls, menus |
| `md` | 14 px | 15 px | Replies, the text of the Prompt box, the names of rows |
| `lg` | 16 px | 17 px | Headings in a reply, large values |
| `xl` | 20 px | 20 px | The title of a page |
| `2xl` | 24 px | 24 px | The big number of a chart |

| Use | Font | Look |
|---|---|---|
| UI text | `"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif` | `md`, line height 1.5, letter spacing −0.01em |
| Labels, numbers, paths, code, Flairs, key hints | `"Cascadia Code", "Cascadia Mono", Consolas, monospace` | A step of the scale |
| Module titles | Mono, uppercase | Weight 600, `xs`, letter spacing 0.07em |
| Status line labels | Mono, uppercase, faint | Weight 600, `2xs`, line height 12 px, letter spacing 0.08em |
| Status line values | Mono | Weight 500, `base`, line height 16 px |

### Times and dates

- The app has one form for each kind of time: `protocol/src/when.ts` makes them, and the Extensions get them from the contract.
- A time has 24 hours and no seconds: 03:14. A day comes before its month: 22 Dec. The year shows only when it is not this year. A time of today is only the clock. An age is one short word: 5m, 3h, 2d, 1w.
- A hover text can give the whole time: Tue 22 Dec 2026 03:14:09.
- The commit list of the Git page keeps the long form of the Fork app: 22 Dec 2026 03:04.
- A one-line preview of a Prompt or a reply shows no Markdown signs (`protocol/src/plain.ts`).

### Motion

- Nothing moves all the time. Glows are static. The default spinner does not turn. One exception: the faint currents of the [Glyph water](#glyph-water).
- An animation runs only when a state changes. It uses only `transform` and `opacity`. One exception: a clickable part (a button, a link, a Tab, a menu row, a list row, a field, a status line slot) also fades its color, fill, border, and glow.
- **One clock for the live drawings:** the Timeline, the Pulse line, the Map, the Flow, the Radar, and the graphs of the system Modules draw together in the same frame, at most 30 times each second (`onFrame` of the Extension contract). Each frame that changes something makes the window sort all of its layers again. With one loop for each drawing, that ran 110 times each second on a 120 Hz screen, and five Subagents took two CPU cores. The background animation at rest draws in the same frames. When only slow drawings are left, a frame takes along each drawing that has waited for half of its time, so the graphs at rest share their frames. One exception: the [Whip](session-view.md#whip) draws at the rate of the screen while it moves, because it shows in place of the pointer.
- **A canvas draws only in a frame:** a live drawing uses `onFrame`, and a drawing that changes one time uses `drawSoon`, which waits for the next frame of the page. Two draws on one canvas between two frames make the page wait for the graphics process, with no time limit. So one hang of the graphics card stopped the whole page. Now no frame comes during a hang, so nothing draws, and the page answers.
- **A picture with WebGL draws in a worker:** its start waits for the graphics card also inside a frame. With a card that a game or an AI model uses, that took 1 to 3 s at each start of a Subagent and at each New Session form. The page only records the calls, and the worker runs them on its own canvas (`openGl`), so only the worker waits. The Starting page draws directly, because it has no other work.
- **Terminal and the graphics card:** a Terminal uses the graphics card only when a short check in the same worker ends within 250 ms. Else this Terminal draws its text without the card.
- **Late frames:** when the frames come more than 100 ms late for 3 seconds, the graphics card has no time for the window. Then the live drawings go down to 2 frames in a second. After 3 seconds with frames on time, they go back. Each drawing keeps its last picture between two frames, so nothing blinks.
- **New graphics process:** when Chromium starts its graphics process again, each canvas is empty. The page then draws all of them again (`colorsVersion` of the Extension contract changes, as after a change of the color scheme).
- **What moves draws on a canvas:** a change of one SVG part at each frame makes the window sort all of its layers, and a change of a canvas does not. So the moving parts of the Map and of the Flow draw on a canvas above and below their still parts. A new part that moves for a long time does the same, or it is a CSS animation of `transform` or `opacity`. An `opacity` animation that is out of view costs the same sort at each frame, so a part that can scroll out of view stops its animation there. Each running dot and each spinner does so on its own.
- **A window that does not show draws nothing:** while the window is minimized or in the tray, the shared clock stops and all CSS animations pause. They go on when the window shows again.
- **Hover response:** each clickable part responds to the pointer. It fades in at `--hover-in` (120 ms) and out at `--hover-out` (200 ms), and a press takes `--press-in` (60 ms). Three shared looks exist:
  - Lift: the fill goes to `--hover`, the border to `--lift-line` or `--line2`, and the text to the text color. Secondary, plain, and page buttons, the + and ▾ buttons of the Tab strip, chips, the Prompt row chips, a Tab that is not active, the parts of a segmented switch, and the search and filter fields use it. A status line Module that opens something gets a raised fill, a `--line2` border, and a stronger icon tint. A Module header brightens its title, its count, its chevron, and its icon square, and the border of its Module goes to `--line2`.
  - Glow: a primary button (Send, the primary button of a card or a dialog) gets the stronger glow `--glow-button-hover`. The New Session button gets an accent border and a soft glow. Both rise 1 px.
  - Row: a Session row, a menu row, and the folded Work line get a row fill. A fold of the chat view brightens its text and its chevron.
  - An active item with the gradient edge (the active Tab, the current page button, the current Settings section) gets a stronger glow.
  - A press gives a short dip: a button sinks 1 px, a raised primary button goes back to its place, and a row gets the darker fill `--press`.
  - A part that is off shows no response. The focus ring does not change. With reduced motion, only the colors change, at once, with no move.
- One exception: the live look shows that something runs. It is always in the live colors: the core in `--live` and the halo in `--live-halo`. Its default animation is the breathing dot, the look of the core of the [Map](#map): a halo disc behind a core. The halo grows and gets brighter, then shrinks and fades, in 1.6 s, as a half sine: it starts fast, slows at its peak, and falls back fast. It never stops while the thing runs. On the Map core, the halo grows from 1.075 to 1.325 times the core radius, with opacity from 5% to 24%. A small part has a larger halo, so that the motion shows: from 1.1 to 2.25 times its core, with opacity from 12% to 40%. These parts have the live look: the Running dot ([State dots](#state-dots)), the spinner, and the running dot of the tray icon and of the taskbar icon ([Tray icon](architecture.md#tray-icon)). Each dot is one CSS animation of a pseudo-element, with no JavaScript timer, so ten running Sessions stay cheap. The live parts of the Map (the core halo and the core edge while something runs, a running station, and the subagent dots) use the live colors too. The Needs-you dot keeps its steady orange `--acc` and its ring, so it stays easy to tell apart from the red-orange Running dot.
- The spinner is one component of the UI, with a 14 px box: a `--live` core of 6 px in the breathing halo. The core and the halo have the same box, and each gets its size from a `transform: scale()`, so they always share one center. A core with a plain inset box got a different pixel snap than the animated halo at a zoom that is not 100%, so it sat up to 0.4 px off the center of the halo. The box of the spinner is centered on the text line by its flex row. The Activity line, the task in progress, the start card of a Start command, Searching on the Search page, each wait, and each busy button use it ([Waits](#waits)). An Extension gets it from the contract (`api.Spinner`), and it follows the setting too. No other busy animation exists.
- **Animation library:** the Visuals section of the Settings page offers 12 animations for the spinner and 7 for the Running dot ([Settings](settings-and-keys.md#sections-and-settings)). Each is CSS only, on `transform` and `opacity`, with no JavaScript timer, in the live colors, and readable from 8 px to 20 px. Each has a static form for reduced motion. The one spinner component and the one Running dot read the setting, so each place of the app changes at once.

| Animation | Look | Static form | Running dot |
|---|---|---|---|
| Breathing dot | A core in a halo that grows and fades in 1.6 s | The core | Yes |
| Ripple | A ring leaves the core, grows, and fades, in 2 s | The core | Yes |
| Orbit | A small dot circles a smaller core in 2.4 s | The dot at the top right | Yes |
| Wave | Three dots rise and fall one after the other | Three dots in a row | No: too small at 8 px |
| Equalizer | Three bars grow and shrink | Three bars of different heights | No: too small at 8 px |
| Arc | A thin arc turns on a faint track in 1.4 s | The arc at the top | No: an arc around no core |
| Morph (default) | A square turns and becomes a dot, then a square again, in 2.6 s | The square | Yes |
| Heartbeat | The core beats twice, with a short halo, then rests, in 1.6 s | The core | Yes |
| Scan line | A line moves up and down a faint disc | The line in the middle | No: the line blurs at 8 px |
| Radar | A wedge sweeps a faint disc in 2.4 s | The wedge | No: it blurs at 8 px |
| Ember | The core and its glow flicker softly | The core in its glow | Yes |
| Icon frame | A square frame in the live gradient, like the Harness icon, breathes around a small square | The frame | Yes |

- The tray icon and the taskbar icon do not follow the Running dot animation: they are pixel frames that the window shell paints. The Taskbar animation setting chooses their pulse, with the shape, the period, and the easing of the Running dot look of the same name ([Tray icon](architecture.md#tray-icon)).
- One exception: while the caret is in the Prompt box and the box holds text, its glow breathes slowly (opacity from 45% to 100% and back in 6 s), and a faint red light runs once around its edge in 8 s (a conic gradient turns behind a 1 px ring, with `rotate`, so the graphics card moves it alone). When the glow turns on, it gives one impulse first, as the headlights of a car: in about 120 ms it rises to a wider and brighter red glow (`--glow-prompt-ignite`, `0 0 40px -4px rgba(255,54,34,.8)`), and in about 500 ms it settles to the normal glow. Then it breathes. While the glow stays on, the impulse does not play again. When the glow turns off, it fades out in 450 ms. The box keeps its size, and no JavaScript timer runs.
- **Impulse:** the same impulse, smaller (`--glow-impulse`, `0 0 18px -3px rgba(255,54,34,.5)`), plays one time on the part that becomes active: the Session row of the Sidebar that becomes the chosen one, the page button that becomes current, and the active Tab of the group in focus. It plays for a click and for a key, and fades to nothing: the resting look of the part does not change. It does not play at the start of the app, for a part that only shows again, or while nothing changes. One shared CSS rule (`[data-impulse]` and `@keyframes impulse`) gives it, on a pseudo-element, by `opacity`; the variable `--glow-impulse` sets its strength. The Prompt box uses the same rule with `--glow-prompt-ignite`. On a Tab the impulse also glows inside the edge of the Tab (`--glow-tab-impulse`, `inset 0 0 12px -1px rgba(255,54,34,.6)`), because the scroll box of the Tab strip cuts the glow outside the Tab.
- **Session change of the panels:** the status line and the Session rail show the Session of the active Tab of the group in focus. When that Session changes (a click into another Tab group, another Tab, Ctrl+Tab, a Session row of the Sidebar, a new Session, Back and Forward), both panels change in one move of 220 ms:
  - No empty moment: each Module and each rail part keeps the values of the old Session until the data of the new Session is there, and then all of them change at once. The UI keeps the data of the Session of each Tab group ready, so a click into another group needs no wait. For another Session the wait is at most 1 s; after that, a part that still has no data shows its wait.
  - A number counts from the old value to the new value. A bar or a meter slides to its new length. A text fades from the old text to the new text. A line, a chart, or the Map fades to its new look. When a rail part gets another height, the parts under it slide to their new place.
  - Only what changes moves: a value that is the same in both Sessions stays still, and a Module whose data does not belong to one Session (Pulse line · all, the limits, Memory, the System monitor) does not move and keeps its state. When the new Session is on another PC, a Module that shows the PC of the Session ([Devices choice](devices-ui.md#devices-choice)) changes in the same step, and the UI asks that PC for its numbers at once.
  - A new change during the move starts from what shows at that moment, with no flicker and no queue.
  - The frame of the Modules and the rail parts gives this move, so each Module and each rail part of an Extension gets it with no code of its own. It uses only `opacity` and `transform`, and a short animation frame loop for a number.
- Reduced motion follows the Windows animation setting. The Harness has no setting for it. With reduced motion, nothing animates. The Prompt box then shows a static glow and no light. The Running dot and the spinner show the static form of their animation: for the breathing dot, the core with no halo. The status line and the Session rail change to a new Session at once, still with no empty moment.
- With a contrast theme of Windows, the window takes the colors of the theme. The marks that speak by their color keep their own colors: the state dots, the spinner, the bars of the limits, the check boxes, the radio buttons, the switches, and the days of the activity grid.

### Zoom

- The General section of the Settings page has Zoom, 110% by default, in `settings.json`. It is the window zoom.
- Ctrl+Shift+. zooms the window in. Ctrl+Shift+, zooms the window out.
- Each panel has its own zoom too: the Sidebar, the main area (the chat or a page), the Diff pane, the terminal pane, the Session rail (its Info part and its Map part are one panel), and the status line. The Tab strip has only the window zoom.
- Ctrl with the mouse wheel zooms the panel under the pointer, one step at a time, in the steps of the window zoom. Over no panel, such as the Tab strip, it zooms the window.
- A panel zoom comes on top of the window zoom. Text, icons, gaps, and scroll scale inside the panel. The panel keeps its place and its width. The status line gets taller. A touch screen in the phone layout has no panel zoom ([phone UI](phone-ui.md#prompt-box)).
- The Diff pane and the terminal pane have each their own zoom.
- The xterm of the terminal pane gets a bigger font, and it fits again to its pane.
- A menu at the pointer (the Session menu, the Path menu, the Module menu, the Terminal menu) shows at the window zoom. A list that opens from a control in a panel (the View menu, the Shells menu, the slash list) zooms with its panel.
- The panel zooms are in `settings.json` (`panelZoom`). The UI writes them 400 ms after the last step, so a wheel burst writes once.
- The panel zooms are 90% by default for the Sidebar, the main area, and the Session rail, and 100% for the other panels.
- Alt+Shift+0 resets the window zoom and all panel zooms to their defaults. The "Reset panel zooms" button next to Zoom resets only the panel zooms.
- While a zoom changes, a small badge shows the percent, such as "110%". For a panel, it is in the top right corner of the panel, and it shows the panel zoom alone, not the product with the window zoom. For the window, it is in the top right corner under the Tab strip. The badge shows at once, stays 1.2 s after the last step, and then fades. It takes no focus and no clicks. At 25% or 500%, a further step shows the badge with no change.
- A scrolled list keeps its place through a zoom step, of the window and of a panel: the row at its top stays there.
- Ctrl+- is Back, so it never zooms.

### Window parts

| Part | Look |
|---|---|
| Window | Padding 0 8 8 px. Three rows: the Tab strip (50 px), the main row, and the status line. 8 px between rows, 10 px between columns. |
| Logo | A 28 px square at the left end of the Tab strip. 3 px corners, gradient fill, "H" in 13 px weight 800, glow `0 0 18px -4px rgba(245,115,59,.33)`. Margin 0 8 0 4 px. While a Session shows as running ([Busy](sessions.md#busy)), the Running dot shows at its bottom right corner, with a 2 px ring in the window background, in the animation of the Taskbar animation setting. The dot shows also when the logo is in the row of the Tab strips. **Update check:** while a check for updates runs, a soft light runs around the edge of the logo, for at least 1 s. With reduced motion, the edge shows a steady faint ring. After a check that found no update, the text "Harness is up to date" shows 4 px below the logo for 4 s and fades, in the focused window only. Its left edge is in line with the logo, and its text is 11 px. It lies in the gap between the top row and the panels, so it covers no control. It takes no room and takes no click. **Update button:** while an update is ready, the logo is an Update button: the same square with a download icon in place of the "H". It is not a drag region. The hover text names the source of the update (the branch and the repo), the new version, its date, and its number of changes. About every 30 s its glow gives one soft pulse of 1.5 s; with reduced motion, the glow is steady. A click opens a confirm dialog with the version that runs, the new version with the link What's new ([Update](architecture.md#update)), the source of the update, and what Update now does. For a channel that is not `release`, the dialog also says that the update brings the commits of that branch that the version that runs does not have yet. Update now starts the update of Settings > Updates, and Not now keeps the button. While the update runs, the square shows the running light, and the hover text names the step. A failed update shows a bar that opens Settings > Updates, where the output is. Each window shows the same state. |
| Tab | 38 px high, padding 0 12 px, 9 px gaps. A narrow Tab gives up its empty space before its text: the padding goes down to 4 px and the gaps to 2 to 4 px, and only then the label is cut. A 1 px `--line` border, `#151515` fill, 13 px muted text. The active Tab: `#1c1c1c` fill, the gradient edge, text color, and the glow. The label: the Project line in mono 10 px faint, and the Session name in 12.5 px, line height 1.2. The icons are 12 px, in one column at the right edge: the lock in the accent color, the others faint. The × is faint, on a 20 px square in the fill of the Tab. |
| + button and ▾ button | 34 px squares with a 1 px dashed `--line2` border and a faint icon. |
| Window buttons | 44 px wide each, the full height of the strip, with 14 px muted icons. |
| Sidebar Module | A 1 px `--line` border, glass fill, padding 2 6 6 px, 8 px between Modules. The header is 34 px: a 22 px icon square (accent tint, 12 px accent icon), the title, the count (mono 11 px, faint), and a 13 px faint chevron. A collapsed Module has a raised icon square with a faint icon, and a muted title. |
| Top Module of the Sidebar | Padding 8 px, 6 px gaps. The New Session button: 32 px, raised fill, a `--line2` border, weight 600, an accent plus icon. The page buttons: one row of 28 px icon buttons of equal width, muted, with no label and no border. The one of the page that shows has the gradient edge. The filter field and the view button: 28 px. |
| Session row | 30 px, padding 0 9 px, 10 px gaps (15 px after the dot, so the name starts at the edge of the Project name above it), a 1 px transparent border, muted text, the name cut with an ellipsis. The row of the active Tab's Session: `#1c1c1c` fill, the gradient edge, glow `0 0 18px -10px rgba(245,115,59,.49)`. A nested row: 22 px more indent, with an 11 px faint nest arrow. |
| Flair | Padding 0 5 px, a 1 px `--line2` border, mono weight 500, 11 px, line height 15 px, letter spacing 0.03em, faint. Last activity: mono 11 px, faint, right-aligned in 28 px. |
| "Show N more" | 24 px high, 12 px text, faint, padding 0 9 0 33 px, so it starts at the edge of the names. |
| Parts of a dialog | 12 px gaps. Check boxes and radio buttons under each other have 6 px gaps. |
| Session rail Module | A 40 px header with a bottom line, padding 0 10 px, and the header value on the right (mono 11 px, faint). A click on any place of the header folds the Module, and a drag from any place of it moves the Module. Body padding 12 14 14 px. The "Add module" spot: 40 px, a dashed `--line2` border, no fill, faint 12 px text with a 13 px plus icon. |
| Status line slot | 46 px high, padding 0 10 px, 10 px gaps, a 1 px `--line` border, glass fill, 6 px between slots. A 28 px icon square (accent tint, 14 px accent icon), then the label line and the value line. A second value in the value line is 11.5 px muted. The Session Module: a raised square with a faint pen, and the name in the UI font, weight 600, 13 px. An empty slot: a dashed `--line2` border, no fill, a dashed icon square, and faint text. |
| Meter | Segmented: the gradient shows through a mask of 3 px bars with 2 px gaps. The unused part is `#282828`. 56 × 8 px in the status line. |
| Context ring | 104 px. A conic gradient from `#e6554f` to `#f5733b` over the used part, and `#262626` over the rest. The hole is 86 px in `#151515`, with the percent in mono weight 600 24 px and "used" in 11 px muted. Glow: `drop-shadow(0 0 10px rgba(245,115,59,.3))`. |
| Buttons | Primary: gradient fill, `#1d130c` text, weight 650, glow `0 0 18px -6px rgba(245,115,59,.46)`. Secondary: a 1 px `--line2` border. Plain: muted text. A button that is off has 45% opacity. |
| Chip | 28 px high, padding 0 10 px, a 1 px `--line2` border, 12.5 px muted text. |
| Key hint | Mono weight 500, 10.5 px, padding 3 5 px, a 1 px `--line2` border, faint. It shows only a key of the key map. |
| Count | 16 px high, at least 16 px wide, gradient fill, mono weight 700 10 px in `#1d130c`, with a glow. |

### Form controls

One set of form controls is in the core UI (`ui/src/controls.tsx`), and `UiApi` gives the same parts to Extensions. The style check fails on a native select, radio button, checkbox, range, or date field outside this file. Each control has a hover state, the keyboard focus ring, and an off state at 45% opacity, at each zoom step.

| Control | Look and keys |
|---|---|
| Select | A button: at least 28 px high, padding 0 8 0 10 px, a 1 px `--line2` border, dark field fill, 12.5 px text, the chosen value, its detail in mono 11.5 px faint, and a faint chevron. Hover: `#1e1e1e` fill. Open: a `rgba(245,115,59,.28)` border. The list is the popup of the Prompt row menus: raised fill, a `--line2` border, the float shadow, and rows of padding 4 12 px in muted text. The row under the pointer or the keyboard has the accent tint and text color. The chosen row has `#1e1e1e` fill and text color, so a typed jump shows clearly. An off row has 45% opacity and its reason on the right. The list opens under the button, and over it when the room under it is short. It is at most 288 px high and scrolls. Keys: Up, Down, Enter, and Space open it. In the list, Up and Down move, Home and End go to the ends, letters typed less than 1 second apart build a text, as in a native select: the keyboard moves to the first row that starts with the text, with no regard to case, else to the first row that contains it, and scrolls into view. A repeated letter steps through the rows that start with it, and Shift does not end the text. Enter and Space pick, Tab picks and moves on, and Esc closes with no change. A press outside closes it. **Search field:** a list of Projects, of Project folders, or of Repos has a search field at all times, also with two rows, and so has each other list of more than 10 options. The field is at the top of the list, and at its bottom when the list opens upward, so it is next to the button. The field has the focus when the list opens, and a letter typed on the closed Select opens the list with the letter in the field. Each word of the text must be a part of the name, the detail, or the path, in any order, with no regard to case and accents. The best match is first: the start of the name, then the start of a word, then any part of the name, then only the path. The match is marked. Up, Down, Page Up, Page Down, and Enter work from the field. Esc clears the text first, and the next Esc closes the list. A list with no match shows "No match", and Enter leaves it open. While you type, the width of the list stays. A list that opens downward is as high as its rows. A list that opens upward keeps its height, so it does not change its side. The New Session page, the Settings page, the Stats page, the Storage page, the Diff pane, the date filter, and the MCP form use it. |
| Check mark, radio mark, and switch | The marks of the Question card ([Chat parts](#chat-parts)). The switch is 26 × 14 px with a 1 px faint border and an 8 px faint knob. On: accent fill, and a `#1d130c` knob at the right. Hover on the control or its label: a muted border, or `--acc2` when it is on. A native input lies over the mark, invisible, so it keeps its role and its keys. |
| Range | A 4 px track: accent up to the value, `--line2` after it. A 12 px accent knob with a 2 px glass ring. Hover: an `--acc2` knob. |
| Date field | A button in the look of the Select that shows the day. It opens a month in a popup of the same look: 28 × 26 px days in mono 12 px, the days of other months faint, today with a `--line2` border, and the chosen day in the accent tint with `--acc2` text. The week starts on Monday. Keys: the arrows move by a day or a week, Home and End go to the ends of the week, Page Up and Page Down go a month (with Shift, a year), and Enter or Space picks. Today and Clear are at the bottom. |
| Text field and text area | The `field` class: 34 px, padding 0 10 px, a 1 px `--line` border, dark field fill, and text color. Hover: a `--line2` border. With the caret: a `rgba(245,115,59,.28)` border. |

### Chat parts

The chat view itself is in [Chat view](session-view.md#chat-view). These are its style values.

| Part | Look |
|---|---|
| Chat pane | A 1 px `--line` border and glass fill. The chat header is 48 px, padding 0 12 0 24 px, with a bottom line. |
| Transcript view switch | A segmented chip, 28 px high. The picked part: raised fill, text color, and a 2 px accent line at its bottom. |
| Your Prompt | A box on the right, at most 76% wide, padding 10 14 px, a 1 px `--line2` border, fill `#1a1a1a`. |
| Work line | One frame for its head and its rows: a 1 px `--line` border and dark field fill. The head is 32 px: the label in 13 px weight 500, and the facts in mono 11 px, faint, with a dot between them, on the same baseline. An open Work line keeps its head at the top of the chat, on the `--well` fill with a bottom line. |
| Tool rows | Rows of the Work line with no frame of their own, 28 px each (24 px for a faint one): the icon, the name in a column of at least 56 px, the argument, and the result at the right end. The detail under a row, such as the output, the error, or the diff, is a block on the `--well` fill with 12 px at its sides. |
| Inline diff | Fill `#0c0c0c`, mono 12 px, with one column of line numbers: the number of the new file, and for a removed line the number of the old file. A removed line: fill `rgba(226,103,93,.12)`, text `#d98880`. An added line: fill `rgba(120,193,143,.10)`, text `#8bc99d`. |
| Code span | Mono 13 px in a reply and 12 px in smaller text, fill `--code-fill`, text `--code`, no border. A code span that is a link has the light accent. |
| Prompt box | Padding 10 10 8 12 px, fill `#1c1c1c`. With no caret in it, or with no text in it: a 1 px `--line` border and no glow. So an empty box that waits has no accent. The gray border responds: `--line2` under the pointer, and `--lift-line` while the caret is in the empty box. It fades in the time of the hover responses ([Motion](#motion)). With the caret in it and text in it: the gradient edge, a red-orange glow `0 0 28px -8px rgba(242,98,58,.5)` that breathes, and a faint light that runs around the edge ([Motion](#motion)). In `!` shell mode: fill `#151515` and an accent border in both states, with the same glow while the caret is in it and a command follows the `!`. The send button: 34 px, gradient fill, with a glow. While Send is off: fill `#151515`, edge `#2c2c2c`, no glow, also with the caret in it, a `#262626` send button, and a note in mono 11.5 px faint. |
| Prompt row chips | 28 px, a `--line2` border, 12.5 px muted. The mode dot is 7 px with the gradient. |
| Docked card | Padding 14 16 px, fill `#1c1c1c`, a 1 px `--line2` border, and no glow. The same frame holds the permission card, the Question card, the plan card, the MCP form, the goal proposal, the Folder trust question, the Start command card, the Continue banner, and the Limit notice. The title is 14 px, weight 600, with the step count on its right (mono 11 px, faint). A command block: mono 12 px, fill `#0c0c0c`. The accent marks only the chosen answer, the current step, and the primary button. The answers themselves are in [Chat view](session-view.md#chat-view). |
| Answer row | At least 34 px high, padding 7 10 7 12 px, 10 px gaps, a 1 px `--line` border, 13 px text, 6 px between rows. The label, then the description in 12.5 px muted, then the key hint at the right (`1` to `9`, or `Esc`). Hover: a `--line2` border and fill `rgba(255,255,255,.035)`. Chosen: an accent mark, fill `rgba(245,115,59,.06)`, a `rgba(245,115,59,.28)` border, and a 2 px accent bar at the left. Keyboard focus: a 1 px ring `rgba(235,235,232,.38)`. The "Recommended" tag is a Flair after the label. |
| Radio mark and check mark | 14 px, a 1 px faint border. The radio mark is round, and when chosen it has an accent border and a 6 px accent dot. The check mark has 2 px corners, and when checked it has an accent fill with a `#1d130c` check. The checkboxes and radio buttons of the whole app use these marks ([Form controls](#form-controls)). |
| Step chip | 22 px high, padding 0 7 px, a 1 px `--line2` border, mono weight 500 11 px, faint. A step with an answer: muted, with a 12 px check. The current step: a `rgba(245,115,59,.28)` border, fill `rgba(245,115,59,.12)`, and `#f4a683` text. The chips wrap onto more lines. |
| Card buttons | At the bottom right of the card. Back is a secondary button. Next and "Send answers" are primary buttons, and on a multi-select question they show the Enter key hint in the button color at 60% opacity. A primary button that is off: fill `#262626`, faint text, and no glow. The button that has the keyboard focus has a 1 px ring `rgba(235,235,232,.38)` 2 px outside it. |
| Read-only banner | Padding 9 18 px, a bottom line, fill `rgba(245,115,59,.07)`, 12.5 px muted text, a lock in the accent color, and 28 px buttons. |
| Find bar | 36 px high, the gradient edge over `#1a1a1a`, shadow `0 10px 30px rgba(0,0,0,.5)`. A 220 px query field, the count in mono 11.5 px faint, and 26 px buttons. |
| Final reply | A bar 14 px left of the reply text, inset 2 px top and bottom. A Final reply: 3 px, `--acc`, glow `0 0 10px rgba(245,115,59,.44)`, and after Interim replies "Final reply" in `--acc2` in the footer. An Interim reply: 2 px, `--acc-line`, `--text` text, and "Interim reply" in the footer ([Final replies](session-view.md#final-replies)). |
| Find hit | Fill `rgba(245,115,59,.28)` with a 1 px ring `rgba(245,115,59,.35)`. The current hit: fill `#f5733b`, text `#1d130c`. |

Sources: [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#12](https://github.com/HaroldasKogstas/Harness/issues/12) (the two-line label), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Zoom, Reduced motion), [ADR 0003](../../adr/0003-harness-stack.md), [v1 cut](../../v1-cut.md) (one dark theme, animate only on a state change).

## Window layout

The Harness has one main window and can have extra windows ([Windows](#windows)). The window shell is Electron with no default menu, so the window has no menu bar, no reload key, and no full screen. The Tab strip is the title bar: the window buttons Minimize, Maximize, and Close sit at its right end, and its empty space drags the window. Each empty spot of the top 52 px of the window drags the window, and a double-click on it maximizes or restores the window, as on a title bar: the space around the logo and the window buttons, between the Tab strips, after the Tabs and the buttons of a Tab strip, and above the Session rail. Only a control that you can see takes the click; its box is not larger than the control. A Tab, a button, a toggle, and a menu there keep their clicks, their hover response, and their right-click menu. The edge between two Tab groups and the width edges of the Sidebar and the Session rail drag the window in this band, and resize below it. Close and Alt+F4 hide the main window in the tray and close an extra window, and Minimize goes to the taskbar ([Startup and tray](architecture.md#startup-and-tray)). The window shell keeps the size, the position, and the maximized state of the main window in `window-state.json`, and of each extra window in `windows.json` ([Stores and files](architecture.md#stores-and-files)). It saves them half a second after each move or resize, and again before each close and window restart. The smallest window size is 1024 × 640 px.

**Merged top bar:** while more than one Tab group shows, the top bar has no row of its own (setting "Merge the top bar into the Tab row", on by default). The window then starts with the row of the Tab strips of the groups. The logo and the Sidebar button go to its left end: while the Sidebar shows, they stand left of New Session, in a row above the top Module of the Sidebar; while the Sidebar is hidden, they stand left of the Tabs of the top-left group. The logo, the Sidebar button, New Session, the status line button, the rail button, and the window buttons have the center line of the Tabs, at each zoom. The status line button, the rail button, the Tab filter button, and the window buttons go to its right end, at the top-right corner of the window: above the Session rail, or, while no rail shows, right of the Tabs of the top-right group. So the Session rail starts level with the content of the Tab groups. The empty space of this row drags the window, also the space above the Session rail. The bars, such as the Quit bar, then show above the status line. With one Tab group, or with the setting off, the top bar is the full-width row of the Tab strip. A window remembers which of the two it had, so it starts with the right one before its Tabs come.

**Panel buttons:** three buttons show and hide the panels of the window: the Sidebar button at the left end of the top row, and the status line button and the rail button at the right end, left of the window buttons. The Mute button stands left of the status line button ([Mute](inbox.md#mute)). While a Session has administrator rights, a shield with the count stands left of the Mute button ([Admin mode](session-view.md#admin-mode)). The Tab filter button, with the funnel icon, stands right of the rail button ([Tab filter](#tab-filter)). A second Settings button, with the gear icon, stands right of it, directly left of the minimize button. It opens the Settings page as the Settings button of the page buttons does, also in a new Tab with Ctrl+click or a middle click. It shows in each layout of the top row, and it is not part of the drag area of the window. The user asked for it on 2026-12-02. In a window up to 1400 px wide, the buttons at the right end are 27 px wide in place of 34 px, so the Tabs keep more room. No control of the Harness is under the window buttons: an overlay that covers the whole window, such as the large view of an image, keeps its controls below the zone of the window buttons. The large view of an image has its "Close" button, with an X and the text, in the row under the image, next to the file name. Each window keeps its own states ([Windows](#windows)); the rail has one state for a page and one for a Session ([Session rail](#session-rail)). The buttons show in each window and with each kind of Tab.

**Narrow window:** the content comes first. The chat and a page keep 640 px, and each Tab group of a row keeps 480 px, while a panel can still give way. A stored width of a panel gives way too, so a rail that you made wide on a large screen does not press the chat on a laptop. The panels give way in this order:

1. The Session rail gets narrower, down to the standard width of its columns (304 px for each column).
2. The columns of the rail stack into one column of 304 px that scrolls. This column gets narrower, down to 240 px.
3. The Session rail leaves its place. The rail button and Ctrl+Shift+] then open it as an overlay at the right side of the main area ([Frame](#frame)).
4. The Diff pane gets narrower, down to 420 px.
5. A Sidebar that is wider than its standard width (292 px) gets narrower, down to this width.
6. The chat, the page, and the Tab groups get narrower, down to 360 px each.
7. The Sidebar gets narrower, down to 200 px.
8. The Sidebar leaves its place. The Sidebar button and Ctrl+Shift+[ then open it as an overlay at the left side of the main area. Esc, the Sidebar button, a click outside it, and a click on a Session close it, and it closes when the window has room again. While the filter, a selection, or a rename in it has the focus, the first Esc clears that, and the next Esc closes the overlay. Then the focus goes back to the Prompt box. The overlay does not change the stored show state of the Sidebar.

**A panel that you hide gives its room to the content.** The rail keeps its width when you hide the Sidebar, also when it is narrower than its stored width at that moment. Only a rail that had no room beside the Sidebar comes back, at its standard width.

**A size that you set here stays:** when you drag the rail or the Sidebar so wide that the content has less than these widths, the panel keeps your size, and the content keeps the width that you left it, while the window has this size, is larger, or is up to 100 px narrower. In a much smaller window, the content takes its width back. Each window remembers this on its PC (`localStorage`), apart from the stored width.

The main area keeps its least width: 360 px with one Tab group, and with more Tab groups the least width of the groups side by side (360 px for each group in a row, with 10 px between groups). While no Tab groups stand side by side, a Diff pane that is open beside the chat adds its 420 px and the gap of 10 px, so in a small window the Sidebar gives way to it. A Tab that is too narrow for the chat and the Diff pane (790 px) shows only the Diff pane, as after its Fill button, and Back, Close, or Esc brings the chat back. Only when the window is narrower than that, the Tab groups share the width that there is. With the merged top bar, the logo and the Sidebar button stand left of the Tabs of the top-left group while the Sidebar is not in its place, and an overlay starts under the row of the Tab strips, so it does not cover a button of that row. No part of the top row lies over another part, at each window width from the smallest window size up.

### Regions

| Region | Place | What it holds | Section |
|---|---|---|---|
| Tab strip | The top row, full width, 50 px high | The logo, the Sidebar button, the Tabs, the + button, the ▾ Tab list button, the shield while a Session has administrator rights, the Mute button, the status line button, the rail button, the Tab filter button, the Settings button, and the window buttons. While more than one Tab group shows, each group has its own Tabs, + button, and ▾ button, and the title bar has none. | [Tabs](#tabs) |
| Sidebar | The left column under the Tab strip, 292 px wide by default. You drag its edge. The Sidebar button and Ctrl+Shift+[ hide or show it. | The top Module with New Session, the search box, and the page buttons. Under it, the Session Modules, which scroll. | [Sidebar](#sidebar) |
| Main area | Right of the Sidebar, above the status line | The Session view of the active Tab, or a page in its place. After a split, one Tab group for each part of the split ([Tab groups](#tab-groups)). | [Pages](#pages) |
| Chat column | The left part of the Session view. It takes the width that is left. | From the top: the chat header, a banner, the strip items of Extensions, the chat with the Queue at its end, the Task list card, the Activity line, the docked area, the Prompt box, and the terminal pane | [In the chat column](#in-the-chat-column) |
| Diff pane | Right of the chat column, left of the Session rail. You drag its edge, and a button makes it fill the Tab. | The diffs of the Session | [Diff pane](session-view.md#diff-pane) |
| Session rail | The right panel, 304 px wide for each of its columns by default. You drag its edge. | The Modules and the Map about the Session, in 1 to 6 columns | [Session rail](#session-rail) |
| Status line | The bottom row, full width, 1 to 8 rows of 46 px (2 by default). In a low window it is one row of 28 px ([Low window](#low-window)). The status line button and Ctrl+Shift+\ hide or show it. | The grid of Modules, 8 columns wide | [Status line](#status-line) |

**Resize:** drag the inner edge of the Sidebar, the Session rail, or the Diff pane, or the top edge of the terminal pane. The pointer shows the resize cursor on the edge. The edge takes the mouse in an area of 9 px, and a finger in an area of 24 px with a pill that shows where to hold. A double-click on an edge sets the default size again. The edge shows an accent line on hover, while you drag it, and while it has the focus. Tab focuses an edge, and Left and Right (Up and Down for the terminal pane) change the size in steps of 10 px. A drag ends when the window loses the focus. The limits: Sidebar at least 200 px (default 292), Session rail at least 240 px (default 304 px for each column), Diff pane 280 to 1200 px (default 480), terminal pane at least 120 px high (default 260). The Sidebar grows until the main area keeps its least width ([Narrow window](#window-layout)), and the Session rail grows until the chat column and the Diff pane keep 360 px, or, with more than one Tab group, until the Tab groups keep their least width. A drag of the Diff pane stops where the chat column would become narrower than 640 px. A drag of the terminal pane stops where the chat above it would become lower than 260 px. In a low window or a low Tab group, the terminal pane gives way to these 260 px, down to 120 px, so it never covers the Prompt box. When the window gets narrower, the side store keeps the widths, and the Sidebar, the rail, and the Diff pane show at the widest size that the order of [Narrow window](#window-layout) allows. They come back to their width when the window is wide again. The keys on a focused edge keep the same limits. The side store keeps the sizes: the Sidebar and the rail with the show state of the rail, the Diff pane width for each Session, and one terminal pane height for all Sessions.

### The Session view and pages

- The Tab strip, the Sidebar, and the status line show in every Tab and on every page.
- When a Tab shows its Session, the main area shows the Session view: the chat column, the Diff pane while it is open, and the Session rail while it shows.
- A page fills the main area in place of the Session view, left of the Session rail while the rail shows. The Diff pane does not show on a page.
- The terminal pane shows with the Session view and on the New Session page. On every other page it hides, and its Terminals keep running. One exception: while a run from the Claude Code section of the Settings page is open, the pane shows on the Settings page with that run ([Terminal pane](session-view.md#terminal-pane)).
- The Session rail hides itself when the chat column or the page would be narrower than 640 px, and, with more than one Tab group, when a Tab group of a row would be narrower than 480 px. Then the rail button opens it as an overlay ([Session rail](#session-rail)).

### In the chat column

| Part | Place | Section |
|---|---|---|
| Chat header | The top of the chat column, 48 px. Left: the name of the Session, which opens the [Session menu](#session-menu), and under it the Project and the branch. Right: the diff chip, the Transcript view switch, the Find button, and the Terminal button. | [Chat view](session-view.md#chat-view) |
| Banner | Under the chat header: the open-elsewhere banner, or the "Runs in the terminal" banner | [Read-only Tab](#read-only-tab), [Terminal pane](session-view.md#terminal-pane) |
| Strip items of Extensions | Under the chat header and the banner | [Chat view](session-view.md#chat-view) |
| Find bar (Ctrl+F) | It floats at the top right of the chat pane, 18 px from the right edge, under the chat header and the banner | [Chat view](session-view.md#chat-view) |
| Chat | The Turns, with the Queue at the end. The text width follows the Prose width setting. | [Chat view](session-view.md#chat-view) |
| Task list card | Under the chat, above the Activity line | [Chat view](session-view.md#chat-view) |
| Activity line | Under the Task list card, above the docked area and the Prompt box. It shows only while the Session does something, and it never scrolls away. | [Activity line](session-view.md#activity-line) |
| Docked area | Above the Prompt box: the open card (a permission prompt, a question, or a plan), the Folder trust question, the Continue banner of a cut-off turn, and the notes above the Prompt box. It never scrolls away. | [Chat view](session-view.md#chat-view), [Engine](architecture.md#engine), [Cut-off turns](architecture.md#cut-off-turns) |
| Prompt box | Under the chat, with the Prompt row | [Prompt box](session-view.md#prompt-box) |
| Terminal pane | At the bottom of the chat column, under the Prompt box. You drag its top edge, and a button makes it fill the chat column. | [Terminal pane](session-view.md#terminal-pane) |

### Pages

A page shows in a Tab in place of its Session. The Tab keeps its Session, and Back returns to it ([Tabs](#tabs)). A page button, a slash command, or a key opens the page in the active Tab. The button of the page that shows scrolls the page to its top: the page keeps its text and its filters. On a page with a text field for the search, such as Search, Prompts, and Settings, it also puts the cursor into that field and selects its text, so you can type at once. Ctrl+click and a middle-click on a page button open the page in a new Tab. Esc on a page other than the New Session page goes Back ([Key map](settings-and-keys.md#key-map)). On the Git page, Esc does not go Back, as in the Fork app ([Git page](git.md#place)).

| Page | It opens from | Tab label | Section |
|---|---|---|---|
| New Session | Each new Tab: the + button and Ctrl+T. The New Session button of the Sidebar, and "New Session here" in the Project menu, in the active Tab. "Fork from here" on the first Prompt of a Session (the page opens in the same folder, with that Prompt in the box). A Tab whose Session is gone and that has no history. | The picked Project, and "New Session" under it | [New Session page](#new-session-page) |
| Search | The Search button of the Sidebar. Ctrl+Enter in the Sidebar filter, with its text. Ctrl+, (the scope "Names"). Ctrl+Shift+F (the scope All). | "Search", and the query under it | [Search page](search-and-stats.md#search-page) |
| Fork tree | The Fork tree button of the Sidebar. "Show in Fork tree" in the Session menu, at the family of that Session. | "Fork tree" | [Fork tree](sessions.md#fork-tree) |
| Agents | The Agents button of the Sidebar. | "Agents", and the view (Flow or Radar) under it | [Agents page](#agents-page) |
| Git | The Git button of the Sidebar. A click on the Git Module of the status line or on the branch in the chat header. "Open in Git" in the Project menu and in the Session menu. `` Ctrl+Shift+` `` and Alt+3. `/git` ([Place](git.md#place)). | "Git", and the name of the Repo under it | [Git page](git.md) |
| Inbox | The Inbox button of the Sidebar. It shows the number of Sessions with unread Alert events. | "Inbox", and the active filter chip under it | [Inbox page](inbox.md#inbox-page) |
| Stats | The Stats button of the Sidebar. `/stats`. A click on the 5-hour or the Weekly Module. A click on a Limit event in the Inbox. | "Stats" | [Stats page](search-and-stats.md#stats-page) |
| Storage | The Storage button of the Sidebar. `/storage`. The link on the Stats page. | "Storage" | [Delete and the Storage page](sessions.md#delete-and-the-storage-page) |
| Settings | The gear next to the page buttons of the Sidebar. `/config`. `/status`, at the Claude Code section. Ctrl+Alt+S. A Harness event in the Inbox. The tray menu has no Settings item. | "Settings" | [Settings page](settings-and-keys.md#settings-page) |

- A page comes back at its scroll place when you go Back to it, when you change the Tab, and when the window loads again, such as at an update. A page that you open anew starts at its top.
- The Inbox, Stats, Storage, and Fork tree pages have no key. The Git page has two: `` Ctrl+Shift+` `` opens it at the Repo of the active Session, and Alt+3 opens it in the Local Changes view.
- The New Session page and the Settings page are core. The other pages come from Extensions. While an Extension is off, its page button hides, and its slash command and its keys do nothing ([Code layout](architecture.md#code-layout)).

### Desktop behavior

- **Text selection:** a drag over the Tab strip, the Sidebar, the status line, or a rail Module title selects no text. The chat view, the panes, the pages, and the input fields keep their text selection.
- **Context menu:** a right-click where the UI has no menu of its own opens the native menu of the window shell. Selected text gives Copy. A web link gives Open link and Copy link address. An image gives Copy image and Save image as. An input field gives Undo, Redo, Cut, Copy, Paste, and Select all, and a misspelled word adds its suggestions and Add to dictionary. A right-click with none of these shows no menu. Where the UI opens its own menu (a Sidebar row, a Tab, an image preview, a file link), the native menu does not open.
- **Menus and popups** open at the pointer or under their button. Near an edge of the window, they flip up or left, and they always stay inside the window. A menu that opens from a button near the bottom edge opens above the button, not on it. A menu that is taller than the window scrolls. Menus, dialogs, and their overlays take clicks over the title bar. A press on the title bar outside them, on its empty drag area or on a window button, closes each open menu and popup: the window shell tells the UI about each press there, because the page gets no pointer event from the drag area.
- **Hover text:** each hover text of the app is the [Hover card](../../../GLOSSARY.md) of the Harness, not the hover text of Chromium. A part gives its text in `title`, or in `data-hover` when no screen reader needs it.
  - It shows 0.5 s after the pointer comes onto the part. While a card shows, and for 0.3 s after it, the card of the next button, Tab, or chip shows at once.
  - It sits 6 px under its part: in the middle of a small button, at the left edge of a Tab or a chip, and at the pointer on a wide row. Under a high part, it sits under the pointer. With no room below, it goes above. It stays inside the window.
  - It never repeats what the part shows: a text that is the same as the label shows only while the label is cut.
  - The first line has the text color, and the next lines are muted.
  - While the pointer stays on the part, the card stays, and its text changes in place with its numbers. A move off the part, a press, the mouse wheel, a key, and a switch to another window close it. After a press, a wheel turn, or a key, it stays closed until the pointer leaves the part.
- **A menu stays still:** a Session menu, a Tab menu, or a Project menu can change while it is open, for example when Claude ends its Turn or a program becomes known. From the first move of the pointer or the first key in the menu, its entries keep their places and their names, and a new entry waits for the next opening. So a click acts on the entry that you saw.
- **Menu keys:** a menu focuses its first item. Up, Down, Home, and End move the focus, a letter moves it to the next item that starts with that letter, and Enter or Space runs the item. Esc, a click outside, a click on the button that opened it, a mouse wheel outside, a window resize, and a switch to another window close the menu. The focus then goes back to where it was.
- **Double-click:** the second click of a double-click never acts on what the first click brought under the pointer: a menu, a list, a dialog, a page, or another Session. It also never acts on what lies behind a menu or a list that the first click closed, and a double-click on a button leaves its menu open. When a click takes a row away, such as a picture of the Prompt box, the second click of a double-click never takes the next row, which moves under the pointer. In a longer series of fast clicks at one place, the clicks count again from 300 ms after the first one. In the Tab strip each click counts, so fast clicks on × close one Tab each ([Tabs](#tabs)). A click at the same place counts again 500 ms after the click before it (300 ms on the button itself, so you can close its menu again), and at least 250 ms after the change. A click after a move of the pointer or after a key counts at once. Each press of the Back and the Forward button of the mouse counts too, so fast presses go back more than one step. The rule is one for the whole window (`oneClickEach` in `ui/src/popups.ts`). A double-click that has its own job, for example on a word, a Tab, or a branch, works as before.
- **Dialogs** (Delete, Info) take the focus and keep Tab inside. A click outside closes a dialog, but not after you typed in it, and not as the second click of a double-click that opened it. In a dialog that is higher than the window, only the body scrolls: the title and the buttons stay in view. The window keys, such as Ctrl+W and Ctrl+Tab, do nothing while a dialog is open. Delete is off after the first click.
- **Errors:** an error in the Tab strip, the Sidebar, the main area, or the status line replaces only that region with the error text, "Try again", and "Reload window". "Try again" shows the region again. An error outside these regions shows the same in place of the window. A Module with an error shows "Try again", and it comes back by itself at the next good read of its data. Each Module starts fresh for each Session.

### Windows

The Harness shows one or more windows. All windows belong to one window shell, one Session host, and one engine server, so they show the same Sessions, settings, and data ([ADR 0013](../../adr/0013-windows.md)).

1. **Main window:** the window that the Harness always has. Its × and Alt+F4 hide it in the tray, as before. When its last Tab closes or leaves, a new Tab opens with the New Session page.
2. **Extra window:** each other window. It is a whole Harness window: the Sidebar, its own Tab groups with its own Tabs, the status line, and the Session rail. It has its own size and position, its own Tab group in focus, and its own show state of the Sidebar, the Session rail (one state for a page and one for a Session), and the status line. The widths of the panels, the Module layouts, and the zoom are one for all windows.
3. **Close an extra window:** its ×, Alt+F4, and the end of its last Tab close it. Its Tabs go to the closed Tabs of the main window, so "Reopen closed Tab" brings one back, and their Sessions keep running, as when a Tab closes. When a Terminal Tab of the window runs a program, the Harness asks one time for the window, as "Close other Tabs" does.
4. **One Session, one Tab:** a Tab is in one window only, and the rule holds over all windows. When you open a Session that a Tab of another window holds, that window comes to the front and shows the Tab.
5. **Title:** the title of each window is the name of its active Tab and "Harness", for example "Fix the motor - Harness". A page Tab with a page line puts it first, for example "Git: the-motor - Harness". So the taskbar and Alt+Tab tell the windows apart.
6. **Move to new window:** in the Tab menu ([Tab menu](#tab-menu)). The Tab moves into a new extra window with its Session, its page, its history, and its lock. The new window opens at the pointer, as wide as the Tab group that the Tab left and as high as the window, at least at the smallest window size, and inside the work area of the display. The Sidebar and the Session rail start hidden, so the window is the Tab. Their buttons show them. It is off for the only Tab of a window.
7. **Drag to the outside:** drag a Tab out of the window and release it where no Harness window is: it does what "Move to new window" does, at the place of the release. While the pointer is outside each Harness window, the copy of the Tab follows it, the Tab leaves its strip, and a small hint near the bottom edge of the window says: "Release outside the Harness to open the Tab in a new window. Esc stops the drag." The hint takes no pointer events. For the only Tab of a window, the hint says that the Tab stays, the slot shows it at its place, and the release does nothing. Esc stops the drag, and no window opens. A release inside the window never opens a new window.
8. **Drag into another window:** release a Tab over another Harness window: it moves into that window, with the same drop places as in its own window ([Tab groups](#tab-groups)): a place in a Tab strip, a split, or a whole group, also from the edges of the window. The Tab strip of the other window makes room for it.
9. **New window:** the tray menu item "New window" and the key map row "New window" (no default key) open an extra window with one Tab with the New Session page. It shows the Sidebar and the Session rail, and it opens a little right of and below the window in focus, 1600 px wide and 1000 px high, or as large as the work area of the display allows. So a wide Sidebar leaves room for the Tab groups.
10. **Restore:** after an apply, a restart of the window, a Full restart, and a start after Quit, each window comes back with its Tabs, its Tab groups, its size and position, and its panels. At a hidden start, no window shows, and the extra windows show when you open the Harness.
11. **One of each:** the Alert sounds and the Windows notifications come from the UI of the main window only. The tray state comes from the UI of the main window, and the taskbar icon, the count bubble, and the running dot show on each window. A Session counts as seen while it shows in the active Tab of a Tab group of a window that has the focus, while you are not away ([The seen rule](sessions.md#the-seen-rule)). The keys act on the window that has the focus.
12. **Older build:** an older build reads the Tabs of all windows, and shows them in its one window.

### Window presets

A window preset is a saved window with a name: its Tab groups with their sizes, its Tabs in order, the active Tab of each group, and which panels show (with both show states of the rail). For each Tab it keeps what a restart keeps, without the history: the Session, the page with its page state, the folder and the command line of a Terminal Tab, and the lock. The side store keeps the presets, and an older build ignores them.

1. **Save window as shortcut…:** in the ▾ Tab list, in the Tab menu, and in the key map with no default key. A dialog asks for the name ("Harness - " and the name of the active Tab at first), names the Tabs that it saves (of more than six Tabs, the first five and the number of the others), and shows the place of the shortcut: the Desktop, or a folder that you pick with Browse. Save stores the preset and writes `<name>.lnk` there. When a preset with that name exists, the button says Replace, and the save replaces that preset. Then the dialog shows where the shortcut is, with "Show in Explorer". An extra window that you save becomes the window of its preset.
2. **The shortcut:** a normal `.lnk` file with the target `Harness.exe` and the argument `--window=<preset ID>`. You can move it, copy it, or pin it to the taskbar. No preset shortcut goes into the Start menu. Each preset has its own AppUserModelID, in its shortcut and on its window, so a pinned preset shortcut is the taskbar button of its window. The Windows notifications keep the AppUserModelID of the Start menu shortcut "Harness".
3. **Open:** the shortcut, and Open in the Settings page, open the window of the preset. One window for each preset: when its window is open, it comes to the front. Else a new window opens in the saved state, with the size and the position of its last time. A Session of the preset that a Tab of another window holds moves into the preset window. A Session that is gone is left out, and a preset with no Tab left opens the New Session page. A Terminal Tab opens with a new shell in its folder, and its command line does not run by itself ("Run again"). A shortcut whose preset is gone shows the main window with a notice. When the active Tab of the main window is a page, a new Tab with the New Session page opens to show the notice.
4. **Harness - Git:** a preset that comes with the app: one Tab with the Git page, with the Sidebar, the status line, and the Session rail of a page hidden, and with the Git icon. The Harness makes it one time, and writes "Harness - Git.lnk" to the Desktop one time. At the same time, it writes "Harness.lnk" to the Desktop one time: it opens the main window, as the Start menu shortcut does, with the Harness icon. When a "Harness.lnk" is on the Desktop already, the Harness keeps it. A PC that has "Harness - Git.lnk" from an older build gets "Harness.lnk" at the next start. A preset or a shortcut that you delete does not come back. A preset "Harness - Git" from an older build gets the hidden status line one time, and so does an open or saved window of it. Its rail of a page is hidden, as in each window from an older build, so the window keeps its look. The side store marks the change with the icon of the preset, so it never runs again, also when an older build saves the preset or its window again after a roll back. After that, the buttons of that window keep your choice.
5. **Icon:** each preset has an App icon from the set ([Tray icon](architecture.md#tray-icon)). The default is the Harness icon. Save window as shortcut…, Create shortcut…, and the Windows section of the Settings page pick it. The shortcut of the preset uses the `.ico` file of its icon, and the window of the preset shows it in the taskbar, in Alt+Tab, and in its logo, while its focused Tab shows no page with its own icon. The window shell records each shortcut that it writes, in `windows.json`. When the icon of a preset changes, the window shell gives the new icon to each recorded shortcut that is still at its place and still opens that preset. It never writes a shortcut again that you deleted or moved. A build before App icons wrote "Harness - Git.lnk" with the Harness icon: the first start of a build with App icons gives that shortcut the Git icon in the same way.
6. **Settings:** the Windows section of the Settings page lists the presets, each with its icon, its Tabs, the icon choice, and Open, Create shortcut… (one more shortcut, at a place that you pick), Rename, and Delete ([Settings page](settings-and-keys.md#settings-page)).
7. **Test instance:** while `HARNESS_DATA_DIR` is set, the shortcuts go to the folder `shortcuts` of the data folder, never to the Desktop, and the window shell refuses a folder outside the data folder.

### Lists

- **Sortable column headers:** a list with more than one column has one sortable column header for each column. The core UI and the Extensions use the same header. A click on a header sorts the list by that column. A second click inverts the order. An arrow next to the name shows the sorted column and its direction: ↑ for A to Z and smallest first, ↓ for Z to A and largest or newest first. Each header keeps the place of the arrow free, so no name and no column moves when you sort by another column. In a column with its values at the right, the arrow stands before the name, and the name ends where the values end. The header is a button, so Enter and Space sort too.
- **First direction:** a text column starts from A. A number or date column starts from the largest or the newest value.
- **Order:** text sorts with no regard to case, and with the numbers in it in number order. Rows with the same value keep their own order. A row with no value goes last in both directions.
- **Own order:** a list that you did not sort shows its own order, with no arrow.
- **Kept:** the sort of each list stays across restarts, in `settings.json` (`listSorts`, by list ID). The "Reset list sorts" button in the General section of the Settings page brings each list back to its own order ([Settings](settings-and-keys.md#settings)).
- **Sort menu:** a list with no header row, where a header row does not fit its look, has a sort menu: "Sort: <column>" with the columns of the list, and an arrow button that inverts the order. With no sort chosen, the menu shows the own order of the list. It keeps its sort in `listSorts` too. Where the row has no room, the sort menu is an icon button. Its menu holds the columns and the two directions, in words where the column has them ("Newest first", "Oldest first").
- **Sort in the engine server:** a list that loads its rows in parts sends its sort with the query, and the engine server sorts all rows before it sends a part: the Inbox and the Search results.
- **Where:** the user asked on 2026-11-12 that each list with more than one column in the app gets it.

| List | Sorts by | Kind |
|---|---|---|
| Stats page lists | Their columns ([Stats page](search-and-stats.md#stats-page)) | Header |
| Storage: Session list | Name, Project, Origin, Last activity, Created, Size, Marks ([The Session list](sessions.md#the-session-list)) | Header |
| Storage: Disk use | Project, Project folder, Session files ([Disk use](sessions.md#disk-use)) | Header |
| Storage: Harness data | Part, Size ([Harness data](sessions.md#harness-data)) | Header |
| Inbox | Time, Session, Project, Kind ([Inbox page](inbox.md#list)) | Menu, engine server |
| Search results | Origin, Name, Project, Last activity, Created, Messages, Size, Hits ([Results](search-and-stats.md#results)) | Own header, engine server |
| Fork tree | Last activity, Name, Sessions of a family ([Fork tree](sessions.md#fork-tree)) | Menu |
| Settings: Updates, the builds | Build, Branch, Commit, Time, State, Mark ([Settings page](settings-and-keys.md#settings-page)) | Header |
| Settings: Keys | Key, Action, In a Terminal: one sort for all key tables ([Settings page](settings-and-keys.md#settings-page)) | Header |
| Session rail: Context | Category, Tokens, Share; each list that opens out by Name and Tokens ([Context](#context)) | Header |

- **Fixed order:** these lists keep one order, for the reason in the table.

| List | Order | Reason |
|---|---|---|
| Sidebar | Its own view menu and the Session sort setting: Last activity, Created, Last viewed, Length, Name, Device | It has its own sort, and Projects can have your drag order |
| Inbox "Waiting for you" | Oldest first | A queue of what waits for you |
| Chat view, queued Prompts, task list | Time, or your drag order | A conversation reads in time order |
| Rewind menu | Prompt order | A point in the conversation |
| Tab list (▾) | The order of the Tab strip | It mirrors the strip, which you drag |
| Background tasks, Outputs, Map feed | Start order or newest first | Short live logs |
| MCP servers | The order of the Engine | A row of buttons, not a table |
| Diff pane file list | The order of the diffs | A click jumps to the diff below |
| Info dialog, Claude Code section | Fixed rows | Facts with a label, not rows of data |
| Settings sections, Extension switches, sound list | Fixed rows | Settings, not data |
| Model list, worktree list, shell menu, slash, mention, and history menus, recent command chips | The order of the Engine, git, recency, or the match | Menus of choices |
| Delete confirm | The order of the selected Sessions | A plan to confirm |
| Stats: Words, Other stats | Fixed rows with a Total | A summary |

### Scroll bars

User feedback, 2026-12-22: not each scroll bar must be in view, so the user picks for each section how its scroll bar shows. User feedback, 2026-12-24: he looked for the choice at the Sidebar and did not find it, so a right-click has it, and the Sidebar hides its bar until he picks another choice.

1. **Look:** a scroll bar is a thin thumb with no arrows and no track: 6 px wide in 10 px of room. Under the pointer it is lighter and 8 px wide. A touch screen has the thin bars of its system, which take no room.
2. **Choices:** Shown, While you use it, and Hidden.
   - **Shown:** the thumb is in view at all times.
   - **While you use it:** the thumb fades in while the pointer is in the scroll box, or while you scroll there with the keys. A scroll box that fills its section keeps the room of the bar at all times, so the content does not move.
   - **Hidden:** the bar does not show and takes no room. The wheel, the keys, and touch still scroll.
3. **Sections:** the Sidebar, the chat, the Prompt box, each column of the Session rail by itself, the side pane, the Terminal, and each page. The default is Hidden for the Sidebar, and While you use it for the other sections. Each scroll box in a section follows the choice of the section. A menu, a dialog, and the list of a field show their thumb at all times when they scroll.
4. **Where:** a right-click on a scroll bar, or on the free space of a section, opens a menu with the three choices for that section. A long press does the same on touch, but not in the phone layout, which shows no scroll bar. In the list of the Sidebar, each place with no menu of its own is free space, and the Project menu and the group menu have "Scroll bar of the Sidebar". In the other sections, text, a control, and a selection keep the menu that they have. The menu of a rail Module and of the free space of a rail column has "Scroll bar of this column", the menu of a Tab with a Session has "Scroll bar of the chat", and the Terminal menu and the View menu of the Sidebar have "Scroll bar". Settings > Visuals > Scroll bars has a row for each section, and "All sections" sets all rows at once.
5. **Storage:** `settings.json` keeps the sections in `scrollBars`, only with the values that are not the default. A column of the rail keeps its choice in its node of `railTree` (`bar`), so the choice moves with the column. A column inside a column follows the outer one until it has its own choice.
6. **One mechanism:** the attributes `data-bar` (the choice) and `data-section` (the name) on the section. The CSS variable `--bar-room` gives the room that the bar takes there, and it is 0 with Hidden. A scroll box has one of the classes `overflow-y-auto`, `overflow-x-auto`, and `overflow-auto`: they give it the thumb.

### Waits

The user asked on 2026-11-13 that each place where something loads or works shows that it works.

- **Wait:** a place whose data comes later than the first frame shows a wait in place of the result: the spinner and a short sentence that says what happens, such as "Reading the Session files…". The wait has `role="status"`.
- **Delay:** a wait shows only 300 ms after the load starts. A load that ends sooner shows nothing, so a fast load does not flash. The place keeps its room from the first frame, so the layout does not jump when the wait shows. A wait that tells the progress of a long job, such as "Counting: 120 of 560 Sessions", shows at once.
- **Empty state:** a text such as "No events." or "No changes" shows only when the load is done, never while it runs. While the Extensions load, the free slots of the status line show their frame with no text, not "Empty slot".
- **Start of the Harness:** the Session list fills for some seconds after the start (longer on the first start after a boot of the PC). While it is not complete, the engine server does not answer the chat of a Session that the list does not hold yet. So the chat view shows "Opening the Session…" with the glyph water, and it shows the Session when the list adds it, with no flash of a notice. "This Session is not here any more. It was deleted, or its transcript file moved." shows only when the list is complete and does not hold the Session. The same applies after a restart of the engine server. While the list does not hold the Session yet, the Prompt box keeps the Draft, and Send is off with "Send is off while the Session opens".
- **Busy button:** a button that starts work is off at once, for as long as the work runs. When the work takes more than 150 ms, the button shows the spinner, and its label says what runs, such as "Importing…". So a fast action does not flash. A menu item whose action takes more than 300 ms shows the spinner until the result. A notice of work that runs, such as the write of an export, shows the spinner. It goes away when the work ends, and the notice with the result takes its place.
- **Failure:** a wait and a busy state always end. When the load or the action fails, the place shows the error in red in place of the result, never an endless spinner. A busy button whose work fails shows the error next to it. Work with no answer of its own ends at the answer of the engine server (a notice, a new card, a change of the Session state) or after a time limit, and then says what went wrong: Continue after 30 s ("The Turn did not continue. Try again, or send a new Prompt."), a yes on a card after 15 s ("The Harness did not answer. Try again."), the start of a Terminal after 15 s ("The Terminal did not start. Click + to try again."), and a jump after 10 s ("The message did not come. Try again."). When the link to the engine server breaks, Info closes, and the Delete confirm closes only while it waits for an answer. A Delete confirm that is ready stays and works after the reconnect. The Project settings stay with the text that you typed. At the same time, the Rewind menu shows the error, and the Reconnecting bar shows.
- **Old data:** while a new range or filter loads, the Stats chart dims and shows the wait over it, and the Inbox and the Search page show the wait in place of the empty state.
- **Copy button:** a button that copies a text answers in its place: it says "Copied" for 1.2 s and keeps its width. A button with only an icon shows the check mark. A menu item that copies only closes the menu.
- **Contract:** the core UI uses `Wait` and `BusyButton` of `ui/src/Wait.tsx`, and `CopyTextButton` of `ui/src/chat/CopyButton.tsx`. An Extension gets them as `api.Wait`, `api.BusyButton`, and `api.CopyButton`.
- **Test seam:** `HARNESS_TEST_SLOW_MS` holds back each Extension answer and each chat update of the engine server for that time. Only a test instance (`HARNESS_DATA_DIR` set) uses it. The smoke tests use it to find each wait.

| Place | Wait text |
|---|---|
| Main area at the start, before the Tabs come | Restoring the Tabs… |
| Sidebar while the Session list fills, at the foot of the Sidebar, so it shows below the rows that came. The list is complete when the read of the Session files, the first check of the transcripts, and the reads that they start are done. | Reading the Session list… |
| Chat view of a Session that opens | Opening the Session… |
| Chat view, a jump to a message or a find hit | Going to the message… |
| Chat view, a placeholder row that reads its part | Reading 12 Prompts and 30 replies… (the counts of the row) |
| Tool row, the output of a tool call | Reading the output… |
| Tool row, the details for a card of an Extension | Reading the details of the tool call… |
| Find bar | Finding… |
| Prompt row while the launch options of the Session load | Reading the model and the mode… The buttons after the values show together with the values, so they never move. |
| Prompt box, an attach (drop, paste, or the + button) | Attaching the files… |
| Prompt box, the @ list | Reading the files and folders… |
| Prompt box, the history search | Reading the Prompt history… |
| Large view of an image | Loading the image… |
| Audio player until it knows the length | The spinner next to "–:––" |
| Rename field after Enter, when the rename takes more than 300 ms | The spinner next to the field until the rename result |
| Session menu, Tab menu, Project menu, Path menu: an item that runs a program or waits for the engine server | The spinner in the item |
| Info dialog | Counting the words… · Reading the size… |
| Delete confirm | Reading the Session files… · Delete: "Moving…" |
| Move dialog | Checking the move… · Move: "Moving…" |
| Rewind menu | Reading the Prompts of the Session… · a restore option: "Restoring…" |
| Project settings | Reading the settings… |
| Start command card and Folder trust card, a yes answer | Starting the Session… |
| Fork, when it takes more than 300 ms | Making the Fork… (a card in the docked area) |
| Fork into a new worktree | Making the worktree for the Fork… (a card in the docked area) |
| A New Session with a new worktree, when the worktree takes more than 300 ms | Making the worktree… (a card on the New Session page) |
| Continue banner | Continuing… |
| Reconnecting bar and Quit bar | The spinner in the bar |
| New Session page, Worktree row and its list | Reading the worktrees… |
| New Session page, the Prompt row while the facts of the Folder load | Reading the model and the mode… For the first 300 ms, the page shows the values of the Folder before it, so nothing blinks. |
| New Session page, a Session or a Terminal that starts on another PC | Starting on travel-laptop… A Session shows the chat view with its Prompt and this line above the Prompt box. A Terminal shows a card on the New Session page. |
| Tab of a Session of another PC, while it opens | Connecting to travel-laptop… · Opening the Session… · after 4 s: "travel-laptop does not answer yet. Trying again…" |
| Prompt box, while the paths change for another PC | Changing the paths for travel-laptop… |
| Settings page, Claude Code section, the Account row (also after "Check again") | Checking the account… |
| A notice that needs a sign-in, while the sign-in runs | The sign-in runs in the terminal pane… |
| Terminal pane, the start of a Terminal | Starting the Terminal… |
| Terminal Tab, the start of its shell (also after Run again) | Starting the shell… · Starting the shell and the command… · after 15 s: "The shell did not start. Click Run again to try again." |
| New Session page in Terminal mode, Run and a recent command chip | Run: "Starting…" · after 15 s: "The Terminal Tab did not open. Try again." |
| Settings page, Autostart | Reading the autostart entry… |
| Settings page, Updates | Build 4 is being applied. · Roll back runs. · the buttons: "Applying…", "Rolling back…", "Updating…" |
| Prompts page, the first page of the list | Reading the Prompts… |
| Settings page, Audio, the sound of each Alert kind | Reading the files… |
| Storage page, Session list | Reading the Session files… · Delete: "Moving to the Recycle Bin…", or "Moving 15 of 90…" for more than 5 Sessions |
| Storage page, Disk use | Reading the Project folders… · Measuring the Project folders… · Reading the Session files… · Refresh: "Measuring…" · a size cell: the spinner · an open Project row: Measuring the folders of the Project… |
| Storage page, Harness data | Reading the sizes of the Harness data… |
| Stats page and the Stats summary, Limits | Reading the Limit readings… |
| Stats page and the Stats summary, Activity | Reading… |
| Stats page, Usage and Cost (also a change of the range) | Reading the usage… |
| Stats page, Totals | Reading the totals… |
| Stats page, Words | Counting the words… · Counting: 120 of 560 Sessions |
| Stats page, Other stats | Reading the stats… |
| Stats page, Plan value | Reading the cost of this month… |
| Stats page, the fill of the usage record | Reading the usage: 120 of 560 Sessions · of another PC: Reading the usage of travel-laptop: 120 of 560 Sessions |
| Stats page, the numbers of another PC that come late | Reading the numbers of travel-laptop… (in the header) |
| `/usage` and `/cost`, when the read takes more than 300 ms | Reading the usage of this Session… (a notice) |
| Search page | Searching · Reading more results… · Building the index: 120 of 560 transcripts. Search works on the built part. |
| Inbox | Reading the events… · Reading more events… · Mark all as read: "Marking…" |
| Fork tree | Reading the Fork links… |
| Agents page, Flow | Reading the live Sessions… |
| Agents page, Radar | Reading the Session states… |
| Import Session page | Reading the file… · Import: "Importing…" |
| Export | Writing the Markdown export… (a notice with the spinner) |
| Diff pane | Reading the diffs… · Reading the git diff… · Reading the rewind preview… · Send: "Sending…" |
| Diff chip of the chat header | Reading the changes… |
| Session rail, Map | Reading the map… |
| Session rail, Timeline | Reading the Turns… |
| Session rail, Context | Reading the context… · Reading the context breakdown… |
| Session rail, Environment | Reading the environment… |
| Session rail, MCP servers | Reading the MCP servers… · Reconnect and Turn on or off: the spinner in the chip |
| Session rail, Background tasks | Reading the background tasks… · Reading the output… · Stop: "Stopping…" |
| Session rail, Outputs | Reading the outputs… |
| Session rail, CPU, RAM, GPU, Network, and Disk | Reading the PC… · another PC: Reading travel-laptop… |
| Status line, each Module | Reading… |

These places need no wait:

| Place | Why |
|---|---|
| Sidebar, "Show N more", the nested rows, and the folds | The rows are in the Session list already. They show in the same frame. |
| Slash menu | The commands come with the snapshot. Skills that come later add rows. |
| Model menu | The model list comes with the snapshot, and it always has the known models. |
| New Session section of the Settings page, and the default rows of Project settings | The choices and the model list come with the snapshot. |
| Claude Code section of the Settings page | The Engine facts come with the snapshot. Sign in, Sign out, and /config open the terminal pane, which shows "Starting the Terminal…". |
| Builds list | It comes with the snapshot and with each change. |
| Thumbnails of attachments and inline image previews | Each has its box from the first frame, and the file comes from this PC. |
| A large diff | A large file starts folded, and an open file shows in the same frame. The read of the diff has its own wait. |
| The AI title of a new Session | The short form of the first Prompt shows at once. The AI title replaces it when it comes. |
| Limit notice and the Queue that waits for a Limit | They tell the reset time. They wait for the time, not for a load. |
| Play of an Alert sound | The sound is the result. |
| Open, Show in Explorer, and Rider buttons of a file card and of the Diff pane | They start another program, and its window is the result. An error shows as a notice. |
| Project settings Save, Marks, and the switches of the Settings page | The change shows in the same frame, and the engine server writes it after. |

### Other surfaces

- The Starting page and the rescue page belong to the window shell, not to the UI ([Startup and tray](architecture.md#startup-and-tray), [Crashes](architecture.md#crashes)).
- While the engine server restarts, the window keeps the last state, and after 2 s it shows "Reconnecting" ([Restarts and reattach](architecture.md#restarts-and-reattach)). Send is off, with the reason in its hover text, and nothing moves by itself. The window keeps each Prompt until the engine server confirms it. So a Prompt that you send in the last moment before the restart goes out after the reconnect, one time. A click or a key that opens a Session, a page, or a new Tab, or that shows, locks, or closes a Tab, shows its result at once, as in normal work. So the text that you type after Ctrl+T goes into the new form. The window works out the new Tabs with the same rules as the engine server, and it gives the ID of a new Tab. After the reconnect, the engine server does the same steps, and the Tabs do not move. Back and Forward, a new incognito Session, a drag of a Tab, a Mark, a setting, a Save of the Project settings, a confirmed Delete, and letters that you type in a Terminal wait up to 10 s and go out after the reconnect. A call that waits for the engine server, such as a Session menu item, shows "The Harness is reconnecting. Try again in a moment." The window stays as it is across the reconnect: the Sidebar scroll and selection, the active Terminal, and the filter of the Settings page stay. After the reconnect, the open views read their data again.
- The Quit bar lists the busy Sessions, with "Quit now" and "Cancel" ([Quit and shutdown](architecture.md#quit-and-shutdown)). It and other window-wide bars span the window under the Tab strip.
- The Continue banner of a cut-off turn shows in the docked area above the Prompt box ([Cut-off turns](architecture.md#cut-off-turns)).

Sources: [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0008](../../adr/0008-tray-and-lifecycle.md).

## Tabs

Tabs work like browser tabs, and each Session is in one Tab at most, over all windows. Each window has at least one Tab ([Windows](#windows)). The active Tab is the Tab that the window shows.

### What a Tab holds

1. A Tab holds at most one Session: the last Session that it showed. It shows that Session, or a page in its place: New Session, Search, Fork tree, Inbox, Stats, Storage, Settings, or a Terminal ([Terminal Tab](#terminal-tab)).
2. While a page shows in front, the Tab keeps its Session. The status line shows that Session (on the New Session page it shows none, as the Session rail does), Back returns to it, and its Engine counts as shown for the 15-minute idle rule ([Idle Engines](architecture.md#idle-engines)).
3. A new Tab holds no Session until you send its first Prompt.
4. Each Tab keeps a history of its pages, as a browser does, up to 50 steps. A switch to another Session counts as a step. Back and Forward bring a page back with its state, such as the query and the scroll position of the Search page. A step whose Session is gone is skipped.
5. **One Session, one Tab:** when you open a Session that another Tab holds, the Harness moves you to that Tab, also in another window, which then comes to the front. This applies to every way to open a Session: the Sidebar, the Search page, the Inbox, the Fork tree, Back and Forward, a Windows notification, and the tray menu ([Startup and tray](architecture.md#startup-and-tray)).

### The Tab label

1. The label has two lines, as the Modules of the status line do: a small Project line on top, and the Session name under it. Item 18's "environment" is the Project. The branch shows in the status line, not on the Tab. A Tab of a Session that runs in a worktree shows the worktree name after the Project name on the Project line, with a quiet dot between them. When the worktree name starts with the Project name and a separator (`-`, `_`, `.`, or a space), the Tab leaves that start out: `demo-game · worktree-03` for the worktree `demo-game-worktree-03`, so the end of the name stays readable. When the line is too narrow, the Project name is cut first. The hover card of the Tab gives the full Session name, the full Project name with the full worktree name, and the state in one line, such as `Running · Keep going`. It shows when the card has more than the Tab shows. The rule is the pure function `worktreeTail` in `ui/src/TabStrip.tsx`. Each Tab design and the rows of the ▾ Tab list show the same line. When the window loads, each Tab shows its last name from the first draw, also before the Session list and the Extensions are there.
2. The state dot shows the Session state, with the Sidebar dots ([State dots](#state-dots)). An idle Session has no dot.
3. The icons of a Tab: the robot mark of a Session that an agent started ([Sessions that an agent started](sessions.md#sessions-that-an-agent-started)), a crossed bell while the Session is muted ([Muted Session](inbox.md#muted-session)), the tasks icon while background tasks run (the turn ended, but a background command or agent of the Session still runs), a lock while the Session is read-only ([Read-only Tab](#read-only-tab)), the Keep going mark (a repeat icon) while Keep going is on, the Admin mode mark (a shield) while Admin mode is on or its helper ended, the Keep warm toggle (a flame icon: always while Keep warm is on, dim on hover while it is off, and a click turns it on or off; see [Keep warm](session-view.md#keep-warm)), and the terminal icon of a Terminal Tab. The Tab design sets their place (item 8). The Sidebar row keeps its icons in the row.
4. Each Tab shows × on hover. A middle-click, Ctrl+W, and Close in the Tab menu also close the Tab. After a click on × or a middle-click, the Tabs keep their widths and their form until the pointer leaves the row, and the next Tab takes the width that puts its × at the place of the × of the closed Tab. So you can close more Tabs with no move of the mouse, also when only some of them have a Keep warm button or a Project line. Also while the pointer moves over the Tabs, and for 10 s after its last move, each Tab keeps its width, so a new name or a new mark of one Tab does not move another Tab under the pointer. A new Tab, or a pointer that leaves the row, frees the widths.
5. The lock button of the Tab shows on hover, as an open lock. While the Tab is locked, the button always shows, as a closed lock in the accent color. A click on it locks or unlocks the Tab ([Locked Tab](#locked-tab)). In the expanded form, the button keeps its place while it is not visible, so the label does not move on hover.
   - **The buttons at the end:** the Keep warm toggle, the lock button, and × stand side by side at the end of the label, with one even gap and no empty place between them. In the expanded form, the order is Keep warm, lock, ×. In the squished form, and in design 3 in both forms, the order is ×, Keep warm, lock, so the lock button of a locked Tab keeps its place at the end. While the pointer is over a Tab, the flame of Keep warm shows in this group, dim while Keep warm is off and lit while it is on, and the flame mark among the icons is hidden. The three buttons then keep one order and one place in each Keep warm state and each lock state, and the Tab keeps its width until the pointer leaves it. So a click on a button changes only the look of that button, and never puts another button under the pointer. A button that shows only on hover lies over the end of the label, and one fade at the left of the group softens the label under it. An icon under the group is hidden under the fill of the group. No button, no fade, and no icon lies over another button.
6. The name on the Tab is the Session name itself. There is no separate Tab name. While the Session list fills at the start, a Tab whose Session the list does not hold yet shows the Project and the name that it had at the end of the last run (the window keeps them for the open Tabs), else "…". It never shows a piece of the Session ID while the Harness loads.
7. **Forms.** Each Tab has two forms: expanded and squished. The Tabs of a strip are in the expanded form while they all fit in the strip at their full expanded width. When they do not fit, all Tabs of that strip go to the squished form together. So a strip with a few Tabs and much room never shows a squished Tab. The squished form gives up the margins and the parts that the design names (item 8). In the squished form, × and the lock button of an unlocked Tab show on hover over the end of the label, so they take no width. The gap between two Tabs goes from 6 to 4 px. Then the Tabs share the width: the widest shrink first, down to 140 px, and a label that is cut ends with an ellipsis. A Tab with a short label is only as wide as its label, so its room goes to the long names. But a squished Tab is at least 96 px wide, or 132 px with the Keep warm toggle, so the buttons that show on hover lie only over its right half, and a click on the middle of a Tab opens it and never closes it. When the Tabs do not fit, the strip scrolls. The form does not depend on the pointer: the strip measures each Tab at its full expanded width, with no hover look and with no width that the pointer holds. So while the pointer rests on the strip, and no Tab, label, or window size changes, no Tab moves. A held width ends when the form or the label of that Tab changes. A change of form fades the Tabs in for a short moment. The line height of the label leaves room for letters such as g, p, and y.
8. **Tab design.** The setting "Tab design" (General) picks one of six designs for the Tabs of all strips. A change shows at once. The default is 2.
   1. **Classic:** the look before the icon column. The state dot and the icons stand left of the two-line label, and the lock button and × stand right of it, with wide margins. An idle Session keeps an empty dot place, so the label does not move when the state changes. The active Tab always shows ×. Squished: narrow margins and gaps, no empty dot place, and × and the lock button show on hover over the label.
   2. **Top row:** the top row holds the state dot, the Project, the icons, the lock button, and ×. The bottom row holds only the Session name, over the full width of the Tab. Squished: narrow margins, the Project is cut first, and × and the lock button show on hover over the end of the Project. On hover, the buttons lie over the icons and the end of the Project, and the icons are hidden.
   3. **Icons in a row:** the state dot left of the two-line label, and the lock button and the icons in one row right of it. × shows on hover over the end of the label. Squished: narrow margins and gaps, and no empty dot place.
   4. **One line:** the state dot, the Project in small type, the Session name, and the icons on one line. A thin line in a color of the Project runs along the top edge of the Tab. Squished: the Project text goes, and the color line and the hover text of the Project stay. On hover, the buttons lie over the icons, and the icons are hidden.
   5. **Marks first:** the top row starts with the state dot and the icons in a small capsule, then the Project. The bottom row holds only the Session name. Squished: the Project text goes, so the top row holds only the marks, and the buttons show at its end.
   6. **State edge:** no dot. A line along the bottom edge of the Tab shows the state in the color of the dot: it pulses while the Session runs. The top row holds the Project and the icons, and the bottom row holds the Session name. Squished: the icons become small pips in their own colors, and the hover text of each pip names it. The robot mark and the Device icon keep their form, because a pip cannot say what they say. A locked Tab keeps its full lock. The buttons show on the top row, over the pips, and the pips are hidden on hover.
   The Settings row shows the six designs as tiles. Each tile draws the real Tab part in both forms, the expanded form over the squished form, with sample data: a locked Tab with the Running dot, background tasks, Keep going, and a long Project and Session name.
6. A double-click on the Tab, or F2, edits the Session name in place in the label (`renameSession`, [ADR 0001](../../adr/0001-agent-sdk-engine.md)). So the Sidebar, search, and `claude --resume` show the same name. The Session Module of the status line renames it too. Rename is off while the Tab is read-only.
7. A page shows its own label: "Search" with the query under it, "Inbox" with the active filter chip under it, and the picked Project with "New Session" under it. The Stats, Storage, Settings, and Fork tree pages show the page name. A Terminal Tab shows its Project on the small line and its command line under it, or "Terminal" for a plain shell. A terminal icon shows with the icons.

### Open a Session

1. A click on a Session opens it in the active Tab, or in a new Tab while the active Tab is locked ([Locked Tab](#locked-tab)). The rule of one Session, one Tab comes first. This applies to a Sidebar row, a search result, an Inbox row, a Fork tree row, a row of the Continue list ([Continue mode](#continue-mode)), and a Session link in the chat view. Back returns to the page before.
2. Ctrl+click and a middle-click open the Session in a new Tab. Ctrl+Enter in the Sidebar and on the Search page, and "Open in new Tab" in the Session menu, do the same.
3. New Tabs go at the end of the row, as in Rider.
4. Ctrl+Shift+F12 and Alt+Shift+PageDown open the next Session that needs you, the longest wait first, as a click does. Each next press opens the Session that waits after the one in front, and after the last one the first comes again. A muted Session is not in this row.
5. Opening a Session starts no Engine. An Engine starts when you send a Prompt.
6. When you open a Session or change Tabs, the Prompt box gets the focus ([Prompt box](session-view.md#prompt-box)). A click on the row of the Session that shows already does the same, also when the filter of the Sidebar had the focus.
7. An imported Session opens in the active Tab ([Export and import](sessions.md#export-and-import)).

### A new Session from the held Session

1. "Fork from here", `/branch`, and `/clear` make a new Session. The Tab then holds the new Session, and Back returns to the old one. `/clear` shows the New Session page in the Tab, with the folder of the old Session and the New Session defaults of that folder ([New Session defaults](#new-session-defaults)).
2. Ctrl+click on "Fork from here" opens the Fork in a new Tab.
3. `/fork` makes a Fork that runs with no Tab.
4. A rewind keeps the same Session, so the Tab keeps it ([Forks and rewinds](sessions.md#forks-and-rewinds)).
5. When the Claude app rewinds a Session that a Tab holds, the Tab follows the new transcript, because the old transcript folds into the Session.

### Locked Tab

A Locked Tab keeps what it shows. Lock a Tab with its lock button, with "Lock Tab" in the Tab menu, or with the key map row "Lock or unlock the active Tab", which has no default key ([Key map](settings-and-keys.md#key-map)).

1. While the active Tab is locked, each action that would show another Session or page in the active Tab opens its target in a new Tab. This applies to a click on a Session in the Sidebar, an Inbox row, a search result, a Fork tree row, a Session link, the page buttons, the slash commands that open a page, New Session, New Session here, a Fork, `/branch`, `/clear`, `/resume`, and the next Session that needs you.
2. The rule of one Session, one Tab still comes first: when another Tab holds the Session, the Harness moves you to that Tab.
3. When the locked Tab already shows the page that an action opens, the page stays in the locked Tab and gets its new state, for example another section of the Settings page. When another Tab of the window shows that page, the Harness moves you to that Tab, so three clicks on Stats from a locked Tab give one Stats Tab. Ctrl+click still opens one more Tab.
4. "Approve, clear context" on a plan card in a locked Tab opens the new Session in a new Tab.
5. Back and Forward do nothing while the Tab is locked.
6. A locked Tab still sends Prompts, and its new Session page still becomes its new Session after the first Prompt.
7. You can close, move, and rename a locked Tab. The lock is part of the Tab state in the side store, so it stays after a reload, an apply, and a restart. A closed Tab that you reopen keeps its lock.
8. A Tab with no lock keeps what it shows in the same way while the Prompt of its New Session page goes out, for example while the Start command runs, and while it shows a question such as "Trust this folder?" or "The Start command failed". A Session or a page that you open in that time gets another Tab, and the new Session starts in its own Tab behind it.

### Swap out and close

1. **Swap out:** when a Tab opens another Session, the old Session continues in the background. It keeps its Draft, its scroll position, and its panes, and its terminal pane continues to run. Its Engine stops after 15 idle minutes with no Tab. Nothing asks.
2. **Close:** the × of the Tab, a middle-click, Ctrl+W, or Ctrl+F4. Closing stops nothing and never asks, also when the Session is busy. Only an [incognito Session](sessions.md#incognito-session) ends with its Tab, so its close asks one time. The Tab right of the closed active Tab becomes active, or the last one. But a new Tab that you close before you go to another Tab takes you back to the Tab that you came from, as in a web browser: Ctrl+T, then Ctrl+W, changes nothing. While the [Tab filter](#tab-filter) is on, only the Tabs that show count.
3. **Last Tab:** when you close the last Tab, a new Tab opens with the New Session page.
4. **`/exit`:** it closes the Tab and stops the Engine at once. If a turn runs, it asks first.
5. **`/background` and `/stop`:** `/background` closes the Tab, and the Session keeps running. `/stop` stops the Engine at once, and the Tab stays. The slash command table is in [Prompt box](session-view.md#prompt-box).
6. **Gone Session:** when the Session that a Tab holds is deleted, or its transcript disappears, the Tab goes Back: at once after a Delete in the Harness, else 2 seconds later. A transcript that moves to another project folder with the same Session ID is not gone: the Tab stays open, at its place and active, and its chat goes on ([Moved transcript](sessions.md#which-sessions-the-list-holds)). With no history, the Tab shows the New Session page. When the Session list is complete at the start, the same applies to each Tab whose Session the list does not hold, such as a Session that was deleted while the Harness did not run.
7. **Archived Session:** it stays in its Tab.
8. **Reopen closed Tab:** Ctrl+Shift+T and "Reopen closed Tab" in the Tab menu open the last closed Tab of the window again, as in Brave. Each next press opens the Tab that closed before it. The ▾ Tab list shows the closed Tabs of the window, and a click reopens one of them. Each window keeps its last 25 closed Tabs, each with its Session, its page, its history, and its place: its Tab group and its index in the group. A reopened Tab goes back to that place. If its Tab group is gone, it goes at the end of the active Tab group. A closed Tab whose Session is gone is skipped, and it leaves the list. If another Tab now holds its Session, the Harness moves you to that Tab. The closed Tabs are in the side store, so they stay after a reload and a restart.

### Terminal Tab

A Terminal Tab shows one Terminal at the full size of the Tab content, in place of a Session. "Run" in Terminal mode of the New Session page makes it ([Terminal mode](#terminal-mode)).

1. **Run:** the Tab changes to the Terminal Tab, and the New Session page leaves the Tab history, as at a first send. In a [Locked Tab](#locked-tab), Run opens the Terminal Tab in a new Tab, by the one rule of the Tab store. The Terminal starts in the picked folder: the main folder or the picked worktree.
2. **One Terminal part:** the Terminal Tab uses the Terminal part and the Session host rules of the terminal pane ([Terminal pane](session-view.md#terminal-pane)). It has no terminal pane, no Session rail, and no Prompt box.
3. **Shell and command line:** the Default shell starts with the command line as an argument, in the form of each shell that loads your profile, runs the line, and then stays open as an interactive shell: `powershell.exe -NoLogo -NoExit -EncodedCommand <line>`, `cmd.exe /s /k "<line>"` (it runs the AutoRun command first), and `bash.exe --login -i -c "<line>; exec bash --login -i"`. So a function of your PowerShell profile, such as `worktree-01`, runs, and the shell stays open after the command ends. The Harness types nothing into the shell. With an empty command line, the Tab shows a plain shell.
4. **Keys:** the Terminal gets the keys, also after a click on its Tab, with the kept window keys of the pane ([Terminal keys](session-view.md#terminal-keys)). So Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Alt+Left, Ctrl+Alt+Right, and Ctrl+1 to Ctrl+9 switch Tabs. Ctrl+F4 closes the Tab, and Ctrl+Shift+T opens the last closed Tab again. Ctrl+W goes to the program, as in the pane. Ctrl+` does nothing, because the Tab has no pane.
5. **Terminal menu:** Copy and Paste, as in the pane. It has no "Add to Prompt", because the Tab has no Prompt box. Links, Find (Ctrl+F), and the zoom of the terminal panel (Ctrl+mouse wheel) work as in the pane.
6. **Close:** the × of the Tab, a middle-click, Ctrl+F4, and Close in the Tab menu close the Tab and end its Terminal, as Windows Terminal does: the pseudo console closes, and the shell and the console programs that run in it end, such as the `claude` CLI or a dev server. A program that the shell started with its own window, such as a Unity editor from `Start-Process`, keeps running ([Terminals](session-view.md#terminals)). When a program runs in the shell (the shell has a child process), the Harness asks first: "A program runs in this Terminal. Close the Tab? This ends the shell and the programs that run in it. Programs with their own window keep running.", with "Close the Tab" and "Cancel". "Close other Tabs" asks one time for all of them.
7. **End of the shell:** when the shell ends with code 0 (for example, you type `exit`), the Tab closes, as a Terminal of the pane closes. For any other code, the Tab keeps the output and shows the code with "Run again".
8. **Swap out:** when the Tab shows another Session or page, its Terminal continues to run, and Back returns to it. The Terminal ends when no open Tab has the Terminal Tab in front or in its history. "Reopen closed Tab" brings the Tab back with a new shell in the same folder and "Run again".
9. **Reload, apply, and engine server restart:** the Terminal and its output stay, as in the pane.
10. **Full restart and Quit:** the Tab shows the old output under the "Harness restarted" line, and a new shell starts in the same folder when the Tab shows. The command line does not run again by itself. A bar at the top shows "Run again" with the command line. A click ends that shell and starts a new shell with the command line, under the same output.
11. **Idle rule:** a Terminal Tab in front of its Tab counts as shown, in the active Tab or in any other Tab. So its shell never ends by the 15-minute rule of idle Terminals. A Terminal Tab that is only in the history of a Tab follows that rule: a shell that runs no command ends after 15 minutes, keeps its output, and starts again with "Run again" when the Tab shows it. A shell that runs a program, such as the `claude` CLI that waits for input, never ends by itself ([Restarts and idle Terminals](session-view.md#restarts-and-idle-terminals)).
12. **Restore:** the page state of the Tab keeps the folder, the Project, the command line, and the shell. So the Tab comes back after a restart of the Harness with its folder and its command line.
13. **Sessions that the command starts:** a `claude` CLI that the command starts is a CLI Session. The Sidebar lists it, and it counts as open elsewhere, as a CLI in a shell of the terminal pane does, because the Session host owns only Engines and Terminal fallback CLIs ([Open elsewhere](sessions.md#open-elsewhere)). Its Tab is read-only.
14. **Old Session host:** an apply that changes the Session host waits for the next Full restart. A Session host from before this rule ends the whole process tree of a Terminal, also the programs with their own window. With such a host, the Terminal Tab still works, and a note under its top edge says: "When you close this Terminal, its programs end too. A Full restart of the Harness changes that." The close question then says that the shell and all programs that it started end. The engine server asks the Session host one time at its start (`keptWindows` in its status answer).
15. **Status line:** it shows the Session that the Tab holds, if the Terminal Tab is in front of one, else a dash, as the New Session page does.

### Tab menu

A right-click on a Tab opens the Tab menu. The items of the Tab come first: Close, Close other Tabs, and Reopen closed Tab; then Lock Tab (Unlock Tab while the Tab is locked), the submenu Split and move, and, on the Tab of a Session, the submenu Chat view with the check item Wrap text ([Chat view](session-view.md#chat-view)) and Scroll bar of the chat ([Scroll bars](#scroll-bars)). Split and move holds Split right, Split down, while more than one Tab group shows, Move to the next group ([Tab groups](#tab-groups)), Move to new window, and Save window as shortcut… ([Windows](#windows)). Then come the items of the Session menu of its Session, with no Open in new Tab: Rename, Pin, Mark as read or Mark as unread, Mark as completed, Stop the Turn, and Mute notifications; then Fork, Open in, Copy, and the submenu More, which holds each other item in the order of the Session menu, with Delete last. So the Tab menu stays at about 12 entries. A Tab that holds no Session shows only these items. Close other Tabs closes the other Tabs of the same Tab group, and while the [Tab filter](#tab-filter) is on, only those that show.

### Order and the Tab list

1. Drag a Tab to move it. The other Tabs make room, and an accent slot shows where the Tab lands ([Tab groups](#tab-groups)).
2. Ctrl+Tab and Ctrl+Shift+Tab go to the next and the previous Tab, in row order. Ctrl+Alt+Right and Ctrl+Alt+Left do the same, as in the user's Rider keymap.
3. Ctrl+1 to Ctrl+8 go to that Tab. Ctrl+9 goes to the last Tab.
   - These keys and a click on a Tab show the Tab at once, before the engine server answers. So keys that you type right after the switch go to the Prompt box of the new Tab. The engine server confirms each switch. Until it confirms all your switches, a Tab state that it sent before it got a switch keeps the Tab that you chose, so the old Tab never shows again for a moment and takes your keys.
4. Back and Forward: mouse buttons 4 and 5, Alt+Shift+Left and Alt+Shift+Right, and Ctrl+- and Ctrl+Shift+-. Ctrl+- does not zoom the window. They do nothing in a [Locked Tab](#locked-tab). The Session button of the Sidebar goes Back over all pages to the Session of the Tab in one move ([Top Module](#top-module)).
5. When the row is full, the Tabs get narrower, and then the row scrolls. The row shows no scrollbar: the mouse wheel scrolls it, and the active Tab always scrolls into view as a whole Tab, also when a Tab changes its width, such as with a new name, an icon, or a state dot. A row that you scrolled yourself stays where it is until another Tab becomes active. While more Tabs are on one side, an arrow button shows at that end of the row, over the Tabs. A click on it scrolls the row by almost its width. The Tab key goes past the buttons inside the Tabs and past the two arrows, because a long row has tens of them and each has a key or an item in the Tab menu.
6. The ▾ button sits right of the + button, and it always shows. It lists all Tabs. A long list scrolls under the button, and its last item stays in view at its bottom. Below them, it lists the closed Tabs, newest first. A click on a closed Tab reopens it. The two groups look different at a glance. An open Tab row has the text color and the state dot of its Session, and the row of the active Tab has the accent tint, an accent bar at its left edge, and its Project line in the accent color. The closed Tabs are a group under a divider, on a darker fill, with the title "Closed Tabs". Their rows have the muted text color and a reopen arrow at the left, and no state dot. A hover or the focus gives a row of each group the hover fill, and a closed row goes to the full text color. Its last item is "Save window as shortcut…" ([Window presets](#window-presets)).

### Tab filter

The Tab filter button, a funnel right of the rail button, switches between all Tabs and only the Tabs with something to see. The user asked for it on 2026-12-26. The setting `filterTabs` of `settings.json` holds it, so it counts for each window of the PC and stays after a restart, and Visuals of the Settings page shows it too. A window that another Device shows has its own value ([Own view](remote-window.md#own-view-of-each-device)). While the filter is on, the funnel is in the accent color, and its hover text gives the count of the hidden Tabs.

1. **What shows:** the active Tab of each Tab group, and each Tab with a state dot: Running (also while only background tasks run), Needs you, or Unread. It counts a Tab with a Session of another PC in the same way. A page, a Terminal Tab, and an idle Session show only while they are the active Tab.
2. **After a switch:** the Tab that you leave goes when it has no state dot. So an unread Tab stays while you read it, and goes when you open another Tab. A Tab comes back when its Session works again or becomes unread.
3. **Under the pointer:** while the pointer moves over the Tabs, no Tab comes or goes, so a click, a double-click, and a drag hit the Tab that you see. The row settles when the pointer leaves it, or rests for 0.7 s. A drag holds it until the release.
4. **Way to a hidden Tab:** the ▾ Tab list keeps all Tabs, and a click on the row of the Session in the Sidebar opens its Tab.
5. **What counts only the Tabs that show:** Ctrl+Tab, Ctrl+Shift+Tab, and Ctrl+1 to Ctrl+9; the Tab that becomes active when the active Tab closes or moves to another group or window; and Close other Tabs. When no other Tab of the group shows, the neighbor comes, as with the filter off.
6. **Drag:** a Tab that you drop goes directly before the Tab at its right that shows, or directly after the last one that shows. The hidden Tabs keep their order. The rule is the pure function `amongAll` in `protocol/src/tab-groups.ts`. When you drag the Sidebar row of a hidden Tab to a Tab strip, its Tab goes there and shows.

The phone has no Tab strip, so its Tabs list always shows all Tabs.

### Tab groups

The main area can show more than one Tab at a time, as the editor splits of Rider do. The area under the title bar is a split layout of Tab groups. A user who never splits sees one group, and the window looks as before.

1. **Group:** each Tab group has its own Tab strip, with the + button and the ▾ Tab list, and one active Tab that shows. A Tab is in one group only. While only one group shows, its Tab strip is the Tab strip of the title bar. While more groups show, each group shows its Tab strip at its top, and the title bar shows no Tabs.
2. **Drag a Tab:** during the drag, each point of the window gives a drop place, as in Rider, and the preview shows it at once. Release to move the Tab there. Esc stops the drag. The drag also ends when its Tab closes in the middle, for example because its Session was deleted in another window. Inside a Harness window, the pointer never shows the "not allowed" sign, and a release never opens a new window. The rule is the pure function `dropTarget` in `protocol/src/tab-groups.ts`.
   - **Strip:** the whole top band of a group: its Tabs, the gaps between them, the empty rest of the row, the + and ▾ buttons, and 8 px under the band. In the top row of groups, the band reaches up to the top edge of the window. The Tab goes before the first Tab whose middle is right of the pointer, else after the last Tab. The other Tabs make room, and an accent slot in the width of the Tab shows the place. The same rule changes the order inside the own strip. While one group shows, its strip is the whole title bar.
   - **Body:** the box of a group under its band. The outer quarter at each side splits the group there, and in the corners the nearest edge decides (the side shapes of Rider). A translucent preview in the accent color covers the exact place where the Tab will show, with its Tab strip, and left of the Session rail if the rail will show: the left, right, top, or bottom half of that group (a new group there). The middle moves the Tab into the whole group, and the preview covers that group. While one group shows, the Session rail is not part of the body.
   - **Outside the groups:** the Sidebar, the Session rail, the status line, the bars, and the rest of the title bar give the drop place of the nearest edge of the nearest group. Left of the groups splits left, right of them splits right, under them splits down, and above the body of a group is its strip. So a drag that goes past the groups still finds a drop place. The 10 px gap between two groups belongs half to each.
   - **No change:** the middle of the own group of the Tab. The slot then shows the Tab at its own place in its strip.
   - **What cannot happen:** the preview shows what happens in its place. A group splits only when both new groups get the minimum size of item 5. Else the side moves the Tab into the whole group. The only Tab of a group cannot split its own group, so there it stays where it is.
   - **No flicker:** the drop place changes only when the pointer is 6 px inside the new place, so a pointer on a border keeps the preview.
   - **Title bar:** during a Tab drag, the empty space of the title bar does not drag the window in any Harness window, so it takes the Tab.
   - A release outside each Harness window opens the Tab in a new window, and a release over another Harness window moves it there ([Windows](#windows)).
3. **Tab menu:** "Split right" and "Split down" move the Tab into a new group right of or under its group. They are off for the only Tab of a group, and for a group that is too small to split. "Move to the next group" moves the Tab to the end of the next group, in the order left to right and top to bottom, and the last group goes to the first.
4. **Close:** when the last Tab leaves a group, the group goes, and its neighbor gets its space and, if the group had the focus, the focus. Closing the last Tab of the last group opens a new Tab, as before.
5. **Resize:** the 10 px gap between two groups is a divider. Drag it to resize the groups. A double-click makes them equal. Tab focuses it, and the arrow keys move it in steps of 2%. A group is at least 360 px wide and 160 px high, so a drag stops there.
6. **Focus:** one group has the focus: the group that you clicked or typed in last. Its active Tab has the gradient edge; the active Tab of another group has a plain raised look. The Sidebar, the page buttons, the status line, the Tab keys (new, close, next, previous, Ctrl+1 to Ctrl+9, Back, Forward, lock), the terminal pane, and the Session rail act on the active Tab of the group in focus. Ctrl+Tab and Ctrl+1 to Ctrl+9 go through the Tabs of the group in focus.
7. **One Session, one Tab:** when you open a Session that a Tab of any group holds, that Tab shows and its group gets the focus. A new Tab, a reopened Tab, and a Session or page that opens in a new Tab go to the end of the group in focus.
8. **Live views:** each group that shows a Session shows its live chat view and its Prompt box with its own Draft. The Session of the active Tab of each group counts as seen, so it does not turn Unread ([Unread](sessions.md)). The Diff pane and the terminal pane show only in the group in focus. While more groups show, the Session rail shows once, right of all groups, for the Session or the New Session page of the group in focus. While the group in focus shows another page or a Terminal Tab, the rail shows the Session of the first group that shows one, so the groups keep their width.
9. **Any number:** splits nest in both directions, and the count of groups has no limit.
10. **Restart:** the side store keeps the layout: the splits and their sizes, the Tabs of each group in order, the active Tab of each group, and the group in focus. An older build still reads the Tab row, and shows all Tabs in one strip.

### Read-only Tab

The Harness never writes to a Session that is open elsewhere. The detection, the "let go" rule, and the "Open here anyway" rule are in [Open elsewhere](sessions.md#open-elsewhere). The Tab shows them as follows.

1. The Tab shows the Session live and read-only, with a lock on the Tab. The Sidebar row shows a lock too.
2. A banner under the chat header names the other program (the Claude app or a CLI) and its state. Example: "**Open in the Claude app** · it runs a Turn now. This Tab is read-only until the app closes the Session."
3. The banner has two buttons:
   - **Fork** (primary) makes a Fork at the latest message. The Tab then holds the Fork, and the Draft moves to the Fork.
   - **Open here anyway** (secondary) asks first, and it warns that the other program must not write to the Session again. It is off while the other program runs a turn or waits for an answer, and its hover says why.
4. Send and rename are off. The Prompt box keeps the Draft, and a note says why Send is off, such as "Send is off while the Claude app has this Session open" ([Prompt box](session-view.md#prompt-box)).
5. The chat shows no docked card and no Queue, because they belong to the other program.
6. When the other program stops, the Tab unlocks by itself, and Send comes back.
7. When the Harness lets go of a Session, its Tab becomes read-only at the end of the current turn. The queued Prompts that Claude did not read go back into the Draft.
8. The Terminal fallback uses the same lock and a "Runs in the terminal" banner in the same style. Its Prompt box shows "Move back" in place of Send ([Terminal pane](session-view.md#terminal-pane)).

### Restart

1. The side store keeps, for each window, the Tab row, the active Tab, the layout of the Tab groups, and for each Tab: its Session, its page with the page state (such as a search query or the launch options of the New Session page), and its history. It also keeps the scroll position of each Session and the last 25 closed Tabs of each window.
2. After a restart, all Tabs come back. Engines start only as [Restarts and reattach](architecture.md#restarts-and-reattach) says.

### Keys and mouse

| Key or mouse | Action | While a Terminal has the focus |
|---|---|---|
| Ctrl+T, the + button | New Tab with the New Session page | Ctrl+T goes to the program |
| Ctrl+Shift+N | New Tab with the New Session page and the Incognito toggle on | Kept |
| A right-click on the + button | A menu: New Session, New incognito Session, New Terminal Tab | - |
| Ctrl+Shift+T | Open the last closed Tab of the window again | Kept |
| Ctrl+W, Ctrl+F4, the × of a Tab, a middle-click on a Tab | Close the Tab | Ctrl+W goes to the program. Ctrl+F4 closes that Terminal. |
| Ctrl+Tab, Ctrl+Shift+Tab | Next and previous Tab | Kept |
| Ctrl+Alt+Right, Ctrl+Alt+Left | Next and previous Tab | Kept |
| Ctrl+1 to Ctrl+8, Ctrl+9 | That Tab; the last Tab | Kept |
| Alt+Shift+Left, Alt+Shift+Right | Back, Forward | To the program |
| Ctrl+-, Ctrl+Shift+- | Back, Forward | To the program |
| Mouse buttons 4 and 5 | Back, Forward | Kept |
| Ctrl+, | The Search page with "Names", to go to a Session by name | To the program |
| Ctrl+Shift+F | The Search page with All | To the program |
| Ctrl+Alt+S | The Settings page | Kept |
| Ctrl+Shift+F12, Alt+Shift+PageDown | Open the next Session that needs you | Kept |
| F2, a double-click on a Tab | Rename the Session of the active Tab | F2 goes to the program |
| Alt+Enter | The Session menu of the active Session | To the program |
| A right-click on a Tab | The Tab menu | - |
| Drag a Tab | Move it | - |
| Esc on a page other than the New Session page and the Git page | Back | - |

The full key map is in [Key map](settings-and-keys.md#key-map). The fixed values (50 history steps, 25 closed Tabs of each window) can change only in the code.

Sources: [#12](https://github.com/HaroldasKogstas/Harness/issues/12) (with the comments of #17 and #32), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#28](https://github.com/HaroldasKogstas/Harness/issues/28), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md), [ADR 0002](../../adr/0002-session-host.md), [ADR 0004](../../adr/0004-forks-and-rewinds.md), [GLOSSARY.md](../../../GLOSSARY.md) (Tab, Open elsewhere).

## New Session page

The New Session page is the page where you set the launch options of a new Session and write its first Prompt. Each new Tab shows it, and so does a Tab whose Session is gone and that has no history.

### Layout

1. On top: the launch options, one row for each choice with its label at the left ([Launch options](#launch-options)). Under them: the Prompt box with its Prompt row. In Terminal mode, the command box is in its place ([Terminal mode](#terminal-mode)). In Continue mode, the Continue list is one of the rows, and the page has no box ([Continue mode](#continue-mode)).
2. Below them: the summary area, with the Stats summary. It sits in the same centered column as the launch options and the Prompt box, with the same left and right edges. It comes with the first Session.
3. The terminal pane can open at the bottom, as in the Session view.
4. The page shows the Session rail with the same width, columns, and collapsed Modules as the Session view. It shows no Diff pane. A rail Module that needs a Session shows "Shows when the Session starts". While the window has no Session at all, the rail is closed: its button opens it.
5. The Tab label shows the picked Project, and "New Session" under it.
6. The status line shows the Session that the Tab holds, if the page is in front of one. A new Tab holds no Session, so the Session Modules show a dash. The 5-hour, Weekly, and Memory Modules still show.
7. On the phone, the page has another form ([New Session form](phone-ui.md#new-session-form)).

### Launch options

| Option | Default | How you set it |
|---|---|---|
| Runs on | The PC of the Tab that was active when the page opened | One button for each PC, with its icon and its name: this PC first. The row shows with another PC paired ([New Session on another PC](#new-session-on-another-pc)), and always in the whole window of another PC. |
| Start | New | Three buttons: New, Continue ([Continue mode](#continue-mode)), and Terminal ([Terminal mode](#terminal-mode)). [Import Session](#import-session) stands next to them. |
| Folder | The Project of the Tab that was active when the page opened. With none, the Project of the Session with the newest activity, until your first act on the page holds it ([New Session defaults](#new-session-defaults), point 10). | A list of the Projects, newest activity first, each with its path and, with another PC paired, the icon of its PC, and "Browse" for any folder. With no Project and no folder yet, the row has only the button "Choose a folder…". While no folder is picked, one line says what the folder is for. The search field of the list also takes a path that you type or paste, with or without quotes: the folder at that path is the first row, and a row with no folder at its path is off and says so. Enter right after a paste waits for the look at the folder and then picks it. While the look takes longer than 0.3 seconds, the list says "Looking…", never "No match". A path on a drive of another PC is a folder of that PC ([New Session on another PC](#new-session-on-another-pc), point 13). When the other PC does not say if a folder exists, because it is in no Project there, the row is on. The whole path stands under the field and wraps, so no part of it is cut. When the folder is gone, a red line under the path says "This folder is gone." The Harness does not check a [network path](devices.md#network-paths) here. |
| Model | The New Session default ([New Session defaults](#new-session-defaults)). With none set: `model` in the Claude Code settings (now `opus`). | The model picker of the Prompt row |
| Effort | The New Session default. With none set: the `modelSettings` effort of the model of the Session, else `effortLevel` ([New Session defaults](#new-session-defaults)). | The effort picker of the Prompt row |
| Permission mode | The New Session default. With none set: `permissions.defaultMode` (now `auto`). | The mode picker of the Prompt row. Shift+Tab goes to the next mode. |
| Worktree | The main folder, or the linked worktree that the Folder is | A list. The row shows only for a folder in a git repository: the main folder, each linked worktree of the repo, and "New worktree and branch" ([Worktree](#worktree)). The path of a linked worktree stands under the field. |
| Start command | On, when the Project has a Start command | A switch next to the command text, so one Session can skip it ([Start command](#start-command)) |
| Name | Empty | "+ Name" shows a text field for your Session name. A field with a name always shows. |
| Incognito | Off, in each new form | The toggle "Incognito" with the ghost icon, next to "+ Extra folder". While it is on, two lines below it say what stays and what does not ([Incognito Session](sessions.md#incognito-session)). |
| Extra folders | None | "+ Extra folder" shows a field for a path, and a row with × for each folder. With a folder in it, the list always shows. The button of the field is "Browse" while the field is empty, and "Add" when it holds a path. Enter, or a click elsewhere, adds the typed path too. A path that is not a folder shows "Not a folder on this PC", or the name of the other PC. |

- Each folder dialog of the app (the two Browse buttons of this page, the Move dialog, the shortcut place, and the Browse buttons of Extensions) starts in the folder of its field. With an empty field, it starts in the last folder that you picked in the Harness. The window shell keeps that folder in `last-folder.txt` of the data folder. A folder that no longer exists gives its nearest parent that exists. The pick of `rider64.exe` starts at the Rider that the Harness found.
- The last level of the model, effort, and mode defaults is the Engine settings in `~/.claude/settings.json`. The Harness reads them and never writes them. The Claude Code section of the Settings page shows them read-only.
- The side store keeps the launch options in the page state of the Tab, so they survive a restart.
- After the first send, the side store keeps them as the launch options of the Session, because each new Engine gets them again ([Engine](architecture.md#engine)).
- The pickers set the options of this Session only. They save no default, because the Harness never writes Engine settings in v1. They change the "Last used" value ([New Session defaults](#new-session-defaults)).
- Up in the Prompt box of this page goes through the Prompts of the picked Project ([Prompt box](session-view.md#prompt-box)).

### Modes of the new Session

User feedback, 2026-12-23: buttons such as Keep going and Admin mode must also show in the New Session form.

1. **Buttons:** the Prompt row of the form shows the buttons of an open Session, in the same order and with the same rules for a narrow row: the Auto-compact chip, the Keep going toggle, the shield, the flame, and, while Remote Control is on, the chip "Remote" ([Prompt row](session-view.md#prompt-row)). The same parts draw them. A button that is on shows no countdown, because nothing runs yet. Its hover says what comes, such as "Keep going starts with this Session".
2. **Choices:** a click sets a choice for the Session that this form starts. In the form, `/keep-going`, `/admin-mode`, `/keep-warm`, `/remote-control`, and `/autocompact` set the same choices.
3. **At the start:** the choices are on from the first Turn, as if you had clicked the buttons in the open Session. The Engine starts with the Auto-compact window of the form. Keep going counts from the end of the first Turn. Keep warm takes the defaults of the settings, or the values of `/keep-warm 5h 30m`. Remote Control takes the name of `/remote-control <name>`, else the Name field, else no name. The engine server reads the choices when the Session starts, so a click during the Start command still counts.
4. **Each new form starts with all choices off.** They never become "Last used" values, and they change no default.
5. **Store:** the page state of the Tab keeps the choices, so they survive a restart and a closed Tab that you reopen. An older version ignores them. Admin mode is never in the page state.
6. **Another PC and the phone:** the choices go along to another PC ([New Session on another PC](#new-session-on-another-pc)). A form that runs on another PC has the shield when that PC shares Terminal with this PC, and Admin mode is then on for the Session there from its first Prompt. A form on the phone has no shield. When you change "Runs on" while Admin mode is on, the mode goes off, and a line in the form says so.
7. **Admin mode** has stricter rules, because it gives administrator rights ([Admin mode](session-view.md#admin-mode)).

### New Session defaults

1. The model, the effort, and the permission mode of a new Session each have a default on two levels: the Project and the whole Harness. The Project default is a row of the Project settings dialog ([Start command](#start-command)). The global default is a row of the New Session section of the Settings page ([Settings](settings-and-keys.md#sections-and-settings)).
2. **Values:** a global default is "Claude Code setting" (the default of the row), "Last used", or a fixed value. A Project default is "Global default" (the default of the row), "Last used in this Project", or a fixed value. The fixed values are the models of the model picker of the Prompt row, the 5 efforts, and the 6 modes.
3. **Order:** for the Folder of the page, each option takes the Project default, else the global default, else the Claude Code setting. "Claude Code setting" and "Global default" go to the next level.
4. **Last used:** the value of the last Session that you started, sent a Prompt in, or changed with the Prompt row: its model or its effort ([Prompt row](session-view.md#prompt-row)). The "Last used" mode is the mode of the last Session that you started or whose mode you changed with the Prompt row. A Prompt in an older Session does not make its mode the "Last used" mode. A change in the Prompt row records only the option that it changes. User feedback, 2026-11-30: a Prompt in an older Session in the mode `default` made `default` the "Last used" mode, and the next New Sessions started in `default`, not `auto`. "Last used" counts the Sessions of all Projects. "Last used in this Project" counts only the Sessions of that Project. A mode change that the Engine makes, such as plan mode, does not count. With no such Session yet, the option goes to the next level.
5. **A value that does not fit now** goes to the next level: a fixed model that the model picker no longer lists, or an effort or a mode that is not one of the levels. The Prompt row shows all 5 efforts for each model, so each listed model fits each effort. The Settings row and the dialog row then say "Not available now. New Sessions use the next level." Before the Engine lists its models, each model fits.
6. The engine server resolves the defaults, so each way to a new Session gets the same answer. The page shows them in its Prompt row. When the Folder changes, the page shows the defaults of the new Folder. For a Folder on another PC, that PC resolves them. They read again when the window gets the focus and when a default changes, until your first act on the page (point 10).
7. **Your pick wins:** an option that you picked on this page keeps your value when the Folder or a default changes.
8. **Other ways in:** New Session, the "+" of a Project, "New Session here", `/clear`, a Fork from the first Prompt, and an Extension command open this page, so they use the same defaults. A Fork keeps the options of its source, and so does the new Session of a plan that you approve with "clear".
9. **Store:** the side store keeps the Project defaults with the Project settings, and the "Last used" values for all Projects and for each Project.
10. **Held from your first act:** a page that you did not touch follows the defaults. Your first act on the page holds them: a typed character, a paste, an attached file, or a pick of any option or of the Folder. The engine server then keeps the Folder and the resolved defaults of that Folder in the page state of the Tab. From then on, only an act on that page changes an option: a Prompt or a model change in another Session, a new "Last used" value, a change of the Claude Code settings, a new Session with newer activity, a Tab switch, a move of the Tab, and a restart change nothing. A pick of another Folder on the page holds the defaults of the new Folder for each option that you did not pick. A pick of another model still changes an effort that you did not pick, as in point 11, with the efforts of the held Claude Code setting. User feedback, 2026-12-19: the model and the Project of a New Session Tab with a half-written Prompt seemed to change while he worked in other Tabs. A Prompt in another Session made its model the "Last used" model, and a page with no Folder took the Project with the newest activity.
11. **The effort of the Claude Code setting:** Claude Code keeps an effort for each model, `modelSettings["<model ID>"].effortLevel`, next to the global `effortLevel`. The Claude Code setting of the effort is the `modelSettings` effort of the model that the Session starts with, else the global `effortLevel`. A model alias such as `opus` gets its model ID from the model list of the Engine (the list of the model picker). When the list gives no ID, the alias takes the `modelSettings` key that starts with `claude-<alias>-` and has the highest version. When you pick another model on the page and did not pick an effort, the effort follows the model. A fixed or "Last used" effort default does not follow the model. User feedback, 2026-11-14: the settings had `effortLevel` `xhigh` and `high` for `claude-opus-5-5`, so Claude Code started Opus Sessions at `high`, and the Harness started them at `xhigh`.

### New Session on another PC

User feedback, 2026-12-22: the form starts a Session on each PC. User feedback, 2026-12-24: the icons of the PCs at the top only filtered the lists, so a Prompt could run on another PC than the one that he had clicked, and the form did not say where it runs. User feedback, 2026-12-25: a new folder on `Q:` of the laptop, which is a drive of the desk PC, had the icon of the laptop, and its Session ran on the laptop.

1. **Runs on:** the button that is on is the PC that runs the Session. The Folder, its path, and the Worktree always belong to that PC, and both fields show its icon.
2. **A click on another PC** moves the form there at once: to the same Project on that PC, else to its Project with the newest activity. A PC with no Project gets the form with no folder: the list takes a path, and Browse works. Until the other PC gives the facts of the folder, at most 0.3 seconds, the form keeps its look, so no row and no button goes away and comes back. The Worktree goes back to the Main folder. An extra folder goes along when it is a Project of both PCs. The page stays the same page, so the text, the caret, the files, the undo steps, the Name, and the picks of the Prompt row stay. The paths in the text change ([Paths in the Prompt](#paths-in-the-prompt)). A click on this PC goes back in the same way, and when no Project fits, to the folder that the form had before. A click on another PC and back, with no pick in between, gives the form as it was: the picked folder, its worktree, and its extra folders, also when the folder is no Project yet. After a pick in between, the form goes to the same Project on that PC. When that PC does not have the Project, the form goes to the folder that it left there.
3. **A PC that cannot run the Session** has a dim button. A click on it changes nothing. One line under the row gives the reason, such as "travel-laptop is offline. Start its Harness, or wake the PC." or "travel-laptop does not share Control with desk-pc." A PC that does not share its Sessions counts as one that does not share Control. The line goes away when the PC is back. While the PC of the form is off or does not share, the Worktree row hides and the Prompt row does not wait, because nothing can read them. When that PC is back, the form asks it again. When the PC that is on goes offline, the line shows too, and the form keeps everything.
4. **Folder list:** it has a heading for each PC. First come the Projects of the PC that is on, then, for each other PC, the Projects that only that PC has. Each row has the icon of its PC. A picked folder that is no Project yet is the first row under the heading of its PC. So a pick in the list can also change the PC. The heading of a PC that cannot run the Session gives the reason, and its rows are off.
5. **Worktree list:** the worktrees of the folder on the PC that is on, and "New worktree and branch". This PC asks the other PC for them, for the Start command, and for the defaults of the Project, over the [channel](devices.md#channel-between-two-pcs). It asks for the same Project on each PC in advance, so a click on a PC shows no wait.
6. **Browse** also works for another PC that shares a folder with this PC ([Network paths](devices.md#network-paths)): the dialog starts in the folder of the form, as this PC sees it. For a PC that shares no folder, Browse is off, and its hover text says so. A picked extra folder gets the path that works on the PC of the form. Import Session works only on this PC, and its hover text says why.
7. **Send:** the engine server of this PC opens the New Session form of the other PC as a remote window with no picture (`p-new-session-<ID>`). It fills the form, copies the files, and sends the Prompt (`server/src/devices/forms.ts`). So the other PC checks each step with the rules of a [remote window](devices.md#access-rules). After 0.3 seconds, the page says "Starting on travel-laptop…". A question of the other PC, such as Folder trust ([First send](#first-send)), shows on this page with the name of that PC. Then the Tab becomes the [remote Tab](remote-window.md#remote-tab) of the new Session.
8. **Nothing gets lost:** the Draft stays on this PC until the other PC says that the Session started. When the start fails, the text and the files are back in the box, and a line says why, such as "Not sent: travel-laptop does not answer." Text that you type while the Session starts, and text that you put aside, go into the Prompt box of the new Session.
9. **Files:** a file larger than 20 MB, or files of more than 100 MB together, cannot go to another PC. Send then starts nothing and names the file.
10. **No answer:** when the connection breaks after the Prompt went out, this PC does not know if the Session started. The line then says "travel-laptop did not say that the Session started." A second Send with the same text opens the Session when it started, else it starts it. So no Session starts two times.
11. **Terminal and Continue:** in Terminal mode, Run opens a Terminal of the other PC in this Tab ([A Terminal of another PC](devices-ui.md#a-terminal-of-another-pc)). In Continue mode, the list shows the Sessions of the Project on that PC.
12. **In a remote window and on the phone,** the row shows the PC of the window first, and then each PC that this PC sees and that shares its Sessions with your Device. A window that comes through another PC has only the PC of the window in this row (one hop).
13. **A folder on a drive of another PC** belongs to the PC that holds it, and its Session runs there. When `Q:` of travel-laptop is the share `\\desk-pc\D`, the folder `Q:\code\demo` is `D:\code\demo` of desk-pc. This holds for Browse, for a path that you type or paste, for the default folder of a new form, and for each form that is still open. The form moves to that PC with the path that the folder has there. A Project of this PC on such a drive stands in the Folder list under that PC, one time. A click on this PC in "Runs on" still goes back to a folder of this PC. An incognito form stays, because an incognito Session runs only on this PC.

### Paths in the Prompt

User feedback, 2026-12-24: after a switch to the other PC, the paths of this PC stood in the Prompt as plain text, with no link and no preview. The path of a file on this PC, such as `C:\work\demo\shot.png`, means another place on another PC, or no place. So the Harness changes it for the PC that runs the Session.

1. **When:** at each change of the PC in a New Session form, and when you paste or drop text into a form for another PC or into the Prompt box of a [remote Tab](remote-window.md#remote-tab). One change is one step of the undo history, so Ctrl+Z brings the old paths back. Send changes nothing.
2. **What a path becomes** (the first line that fits):
   1. The same Project is on both PCs, and the file is there too: the path of that file on the PC that runs the Session.
   2. A shared folder of the PC that has the file holds it: its network path, such as `\\desk-pc\work\demo\shot.png`. When the form goes back to that PC, the network path becomes the local path again.
   3. A path on a drive of another PC, such as `Q:\code\shot.png`, is a file of that PC ([A folder on a drive of another PC](#new-session-on-another-pc), point 13): on that PC it becomes `D:\code\shot.png`, and on a third PC it becomes its network path. On the way back to this PC, a path gets the drive letter again when a drive of this PC holds it. This PC asks the other PC if the file is there, so it does not read the drive.
   4. Else the path stays, and a line under the text says so: "travel-laptop cannot open shot.png: no shared folder of desk-pc holds it." Its button "Attach the file" attaches the file and puts its name in the place of the path.
3. **Only a path of a file or a folder that is there changes.** A path that names nothing stays as it is. The paths in a paste chip change too, so ten picture paths that you paste at once work on the other PC. A paste chip of more than 20,000 characters stays as it is. A path can have the forms of a [file link](session-view.md#layout). `~`, `%TEMP%`, and `/c/...` become a full path, because the short form names another place on the other PC.
4. **Send during a change** waits for the new paths. After 0.3 seconds, the box says "Changing the paths for travel-laptop…". A PC that does not answer changes nothing after 8 seconds at the latest.
5. **Links and previews stay.** A network path has the same color, the same preview, and the same menu as a local path. A picture in the strip of previews keeps its place while its path changes. The rules of the reads are in [Network paths](devices.md#network-paths).
6. **In a remote Tab,** the frame asks this PC for the new paths, because only this PC knows its own files. The line of a path that stays shows under the frame, with the button "Copy the file": a paste then attaches the file. A text that you copied in the same frame does not change.

### Worktree

1. The Worktree list shows the main folder with its branch, one row for each linked worktree of the repo with its folder name and its branch, and "New worktree and branch". A detached HEAD shows its short commit ID. A worktree whose folder is gone shows off, with the reason. For a folder that is not in a git repository, the row does not show.
2. The engine server reads the list with `git worktree list --porcelain` through the git facts service, so the guarded git runner runs it. The list reads again when the Folder changes and when the window gets the focus.
3. An existing worktree as the pick starts the Session in that folder. The Session shows under the same Project, with its Worktree Flair. When the Folder (from Browse or the list) is itself a linked worktree, the list shows that worktree as the pick. A new Folder clears the pick.
4. With "New worktree and branch", the Session starts in a new git worktree on a new branch. At the first send, the Harness makes the worktree and its branch with git. Then the Engine starts in the worktree folder. If the Start command fails and you cancel, the next send of the same Tab uses the same new worktree.
5. The folder is `<repo>\.claude\worktrees\<name>`, on the branch `claude/<name>`, as the Claude app makes them. `<name>` is a short form of the first Prompt plus 6 hex characters.
6. The worktree starts from the commit that the picked folder has checked out. It copies no uncommitted changes and no ignored files.
7. When the line `.claude/worktrees/` is missing from `.git/info/exclude` of the repo, the Harness adds it.
8. In a Unity Project, the Harness warns first that Unity imports the full Library again.
9. Each worktree goes into the worktree record of the side store: its path, its branch, its Session, and the time ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)).
10. "Fork into a new worktree" uses the same folder and branch rule, but it copies the uncommitted changes and the new files ([Forks and rewinds](sessions.md#forks-and-rewinds)). For a Fork, `<name>` is a short form of the Fork's Session name plus 6 hex characters.
11. All worktrees of one repo are one Project ([Session list and Projects](sessions.md#session-list-and-projects)).

### Start command

1. A Project can have a Start command: one command line. You set it in the Project settings dialog, which "Project settings…" of the Project menu opens. The dialog also has the switch "Also run it when a Session resumes" (default off). The side store keeps the Project settings for each Project, so all worktrees of a repo share them.
2. The command runs at the first send: after Folder trust, after the worktree step, and before the Engine starts. Its working folder is the Session folder: the main folder, the picked worktree, or the new worktree.
3. **Shell rule:** the command runs through the Default shell of the Terminals (the `defaultShell` setting, [Terminal pane](session-view.md#terminal-pane)), as one command line: `powershell.exe -NoLogo -Command <command>`, `cmd.exe /d /s /c "<command>"`, or `bash.exe --login -c <command>`. The PowerShell rule loads your profile, as a PowerShell Terminal does. So the example `powershell -ExecutionPolicy Bypass -File .claude\tools\start-demo.ps1 -NoWait` runs the script of the Session folder. The `!` shell mode follows the shell of the Engine instead, and the Git Bash rule of that mode removes the backslashes of a Windows path.
4. While it runs, the page shows "Running the Start command…" with the tail of its output and a "Skip" button. The output shows its end: the newest line is always in view. Skip starts the Session at once. The Prompt stays in the box, and an edit counts: the text of the box at the end of the command goes out.
5. Exit code 0 starts the Session. Another exit code shows the output and two buttons: "Start the Session anyway" and "Cancel". Cancel starts no Engine, and the Prompt stays in the Draft. Send at this card tries again with the form as it is now: it runs the command again, and with the Start command switch off it starts the Session with no command.
6. After 120 seconds the page asks: "Keep waiting", "Start the Session anyway", or "Cancel". Keep waiting asks again after the next 120 seconds.
7. Skip, "Start the Session anyway", and Cancel end the shell of a command that still runs, but not the programs that it started.
8. The Session host runs the command outside its job objects and its child list, so no restart of the engine server, no apply of a build, and no Quit stops a program that the command started, such as a Unity editor ([ADR 0002](../../adr/0002-session-host.md)).
9. **Old Session host:** an apply that changes the Session host waits for the next Full restart, so a new engine server can run with an old Session host. An old host runs each command inside its job objects, so a program that it starts dies with the Harness. So the engine server asks the Session host once for each connection if it keeps commands (`keptCommands` in its status answer). When it does not, the engine server never runs a Start command. At a send, the page shows "The Start command needs a Full restart of the Harness first." with "Start the Session anyway" and "Cancel". "Run the Start command" shows the same text as a notice. A Session that resumes starts with no command and shows the notice.
10. With "Also run it when a Session resumes" on, the command also runs before the Engine starts for a Session that resumes: at the first Prompt after the Session has no Engine. The chat view shows the same progress and the same choices.
11. A Fork into a new worktree runs the command in the new worktree folder after the Harness makes it. The result shows as a short notice in the Fork.
12. "Run the Start command" in the Project menu runs it in the main folder of the Project. In the Session menu, it runs in the Session folder. The click shows "Running the Start command…" at once, and the result shows as a second short notice. The notice of a failure has the message of the error, not the lines of PowerShell or Node that say where it came from.

### Glyph water

The Glyph water is a field of code characters with faint currents. It is inspired by the animation that the Claude Code app showed on its home screen for one day in October 2026. A click drops a ripple of the accent color.

- **Places:** the field shows in five places. Each place draws only to its own box.
  1. **New Session page:** behind the content of the page only, not behind the Sidebar, the Session rail, or the terminal pane. It stays in place while the page scrolls. Each Tab group that shows a New Session page has its own.
  2. **Start ring:** when you send the first Prompt from the New Session page, a ring spreads from the Send button. It starts at the send, so it shows until the page goes. A slash command that the UI runs itself drops no ring.
  3. **Starting page:** behind "Starting…" of the window shell while the engine server starts ([Startup and tray](architecture.md#startup-and-tray)). The page shows "Starting…" at once, as before, and the field fades in over 0.4 s. A click on the page drops a ripple. The rescue page has no field, so a start error stays as readable as before.
  4. **A Tab group that shows nothing yet:** a Tab group never stays empty, because a group goes with its last Tab ([Tab groups](#tab-groups)). The nearest state is a chat view that opens a Session ("Opening the Session…"): the field fills the place of the chat rows. It fades in after the 300 ms of the wait, so a fast open shows nothing, and it goes when the rows come.
  5. **Empty search result:** on the Search page, a faint still field lies behind "No matches", and one ring spreads from its center when the result comes. A click drops no ring there.
  6. **Settings preview:** a live field of the chosen look, 600 x 200 px, in the row of the setting ([Settings](settings-and-keys.md#sections-and-settings)). A click in it drops a ring. With the setting off, it shows one still, dim frame, and a click drops no ring.
- **Field:** the characters `A-Z`, `a-z`, and `0-9` in a fixed grid of 8.5 x 17 px, in the mono font at weight 300. At rest, gray bands drift down and to the right at about 65 px/s, and about 14% of the characters show.
- **Ripple:** a click on the field, but not on a control or a field, drops a ripple at the pointer at once. The ring of `--acc` spreads at about 9 px a frame, gets a second ring at 0.3 s, breaks into arcs after about 0.7 s, and leaves patches that drift with the current. All is gone after about 3 s. The size of a ripple follows the size of its box. The Glyph water only reads the click, so the controls and the focus work as before.
- **Looks:** the Glyph water look setting picks one of 12 animations. All of them use the same grid and colors, and each one answers a click, the Start ring, and the ring of an empty search result:
  1. **Waves 2 · reveal** (the default): the field and the ripple above. The ring lights the wave peaks as it passes, so the peaks show at once behind the ring, as if the ring reveals them.
  2. **Waves 1 · late glow**: the first form. The wave peaks light 0.2 s to 0.5 s after the click, after the first flash.
  3. **Whiplash reveal**: the waves. The ring shows the [Thinking video](session-view.md#activity-line) behind the waves, from its first frame. After 2.6 s, a second ring from the same point brings the waves back. The Starting page has no clip, so it shows Waves 2.
  4. **Rain**: streams of characters fall. A click sends a pulse that lights the streams that it crosses, and a burst of fast streams.
  5. **Ripples**: a pond of real waves with small drops. A click drops a stone, and the rings cross and reflect from the edges.
  6. **Fire**: flames along the bottom edge. A click throws embers and a ball of fire that climbs. While you hold the main mouse button down on the background, the look throws a steady stream of embers at the pointer, like a flamethrower, and the stream follows the pointer. The stream starts 0.15 s after the press, so a short click throws what it threw before. It stops when the button goes up, when the pointer leaves the background, and when the window loses the focus or hides. At most 400 embers live at a time.
  7. **Life**: Conway's Game of Life, with new cells in the accent color. A click plants a seed that grows for minutes. A field that stops changing gets new seeds.
  8. **Warp**: a star field. A click jumps to warp toward the pointer.
  9. **Drift**: particles with trails on slow currents. The pointer stirs them, and a click blows them apart.
  10. **Magnet**: iron filings (`-`, `/`, `|`, `\`) around poles that move. The pointer is a pole, and a click drops a pole for 7 s.
  11. **Storm**: slanted rain, and lightning every 7 to 16 s. A click calls lightning to the pointer.
  12. **Lava**: the blobs of a lava lamp merge and part. A click adds a hot blob that climbs.
- **Readable:** a veil of the page color lies behind the text over the field (the blocks of the New Session form and its summary area, "Starting…", "Opening the Session…", "No matches") and fades out at its edges.
- **Layers:** the field and its veils make no layer above a menu, a dropdown list, a dialog, or a tooltip.
- **Cost:** 15 frames a second at rest (the Rain, Ripples, Fire, Warp, Drift, Storm, and Lava looks: 20 to 30), 60 while a click effect lives. A still field draws one frame, and frames only while its ring lives. Nothing draws while its place does not show: another Tab, a field scrolled out of view, a hidden or minimized window. With reduced motion, each field shows one still frame, and no ring spreads.
- **Setting:** "Background animation" in the Visuals section of the Settings page turns off all places. The page uses this plain name. The spec and the code keep the term Glyph water. Default: on. "Background animation look" picks the look of all places. The window shell reads `glyphWater` and `glyphWaterLook` from `settings.json` when it starts: with no file, the field shows (the default); with a file that it cannot read, the Starting page shows no field.
- The shapes and the times come from measurements of the reference video. The UI and the window shell draw with the same code module ([glyph-water.ts](../../../protocol/src/glyph-water.ts)).

### Terminal mode

The New Session page also starts a shell command in a Terminal Tab, for the commands that you keep for a Project, such as `worktree-01` of your PowerShell profile (item 3).

1. **Switch:** the button "Terminal" of the row "Start". A new page always starts on "New". The page state keeps the pick, so a page keeps it after a Tab switch and a restart.
2. **Rows:** in Terminal mode, the rows "Runs on", "Start", "Folder", and "Worktree" stay. The Worktree list shows the main folder and the existing worktrees, with no "New worktree and branch". A "New worktree and branch" pick of a Session counts as the main folder. Name, Extra folders, Start command, and the Prompt row hide.
3. **Command box:** the Prompt box changes to a command box: one command line, with the placeholder "A command line. Leave it empty for a plain shell.", the name of the Default shell of the Terminals at its side, and "Run" in place of Send. Enter runs. Run makes a Terminal Tab ([Terminal Tab](#terminal-tab)). Folder trust and the Start command do not run, because no Session starts.
4. **Recent commands:** under the command box, chips show the command lines that you ran in this Project: at most 10, newest first, with no doubles. A click on a chip runs it. The × of a chip removes it. All worktrees of a repo share the list. An empty command line goes into no list. The side store keeps the list for each Project.
5. **Other parts:** the Draft of the Prompt box stays, and it shows again with "New". Import Session, the Stats summary, and the terminal pane stay.
6. **Other ways in:** "New Terminal Tab" in the Project menu ([Project menu](#project-menu)), and the key map row "New Terminal Tab", which has no default key. The key opens a new Tab with the page in Terminal mode, with the Project of the active Tab ([Key map](settings-and-keys.md#key-map)).

### Continue mode

The New Session page also continues an older Session of a Project in the same Tab (item 5).

1. **Switch:** the button "Continue" of the row "Start". The page state keeps the pick, so a page keeps it after a Tab switch and a restart.
2. **Rows:** in Continue mode, the Folder row stays: it picks the Project. Under it, the Continue list shows the Sessions of the Project, newest activity first: the state dot, the name, the worktree Flair for a Session of a linked worktree, and the time of the last activity, as in the Sidebar. The list holds the Sessions of each worktree of the Project, and no Archived Session. It shows 15 rows, and "Show N more", or Down on the last row, adds up to 15 older ones. A Project with more than 10 Sessions has a search field above the list, with the focus: it finds a Session by its name or its worktree with the rules of the [Select](#form-controls), also one that the list does not show yet. Name, Extra folders, Worktree, Start command, the launch option line, and the Prompt box with its Prompt row hide.
3. **Open:** a click on a row, or Enter, opens the Session in this Tab, by the rule of [Open a Session](#open-a-session). So a Session that is open in another Tab shows in that Tab, and the page stays. Back returns to the page.
4. **Draft:** the Draft of the page goes into the Prompt box of the Session, so the text that you typed in New mode is not lost. When the Session has a Draft, the text of the page goes after it, after an empty line. The Prompt box of the Session gets the focus.
5. **Keys:** the Continue list gets the focus when it shows. Up and Down move the selection, and Enter opens the selected row ([Key map](settings-and-keys.md#key-map)). The mouse over a row selects it.
6. **Other parts:** Import Session, the Stats summary, and the terminal pane stay.

### First send

1. The Session starts when you send the first Prompt. Then the Tab holds the new Session, and the page changes to the Session view.
2. The New Session page leaves the Tab history at the first send. Back returns to the page before it.
3. A name goes in the SDK `title` option, so the Engine makes no AI title. With no name, the Engine writes the AI title from the first Prompt, and the Sidebar shows the first Prompt until the title comes ([Session names](sessions.md#session-names)).
4. The Draft of the page becomes the first Prompt. The New Session page of each Tab has its own Draft ([Prompt box](session-view.md#prompt-box)). Text that you type after the send, while the Session starts, goes into the Prompt box of the new Session.
5. The Terminals that you opened on the page join the Session. If you close the Tab before the first Prompt, they end ([Terminal pane](session-view.md#terminal-pane)).
6. The login guard runs before the first Prompt ([Engine](architecture.md#engine)). While you have no Session and no sign-in, a line over the Prompt box says "Sign in to your Claude plan first." and has the button "Sign in". Its Terminal shows on this page.
7. **Folder trust:** when the Project needs it, the trust question shows on this page at the first send: Trust or Cancel. It comes before the Harness makes a worktree. Cancel starts no Engine, and the Prompt stays in the Draft. The rule (which folders ask, and where the answer is kept) is in [Engine](architecture.md#engine).
8. **Start command:** when the Project has one and its switch is on, it runs after the worktree step and before the Engine starts ([Start command](#start-command)).

### Import Session

1. Import Session is an action of this page, in the row "Start". A click opens a file picker for a Session bundle (`.zip`) or a bare transcript (`.jsonl`). It is off for a form that runs on another PC, because the import goes to this PC.
2. A bundle that you drop on the page imports too. Any other file, and a bundle that you drop on the Prompt box, goes into the Draft ([Attachments](session-view.md#attachments-and-previews)). There is no drop on the Sidebar. There is no `/import` command, because Claude Code uses that name to import the config of other coding agents.
3. The imported Session opens in the active Tab, and no Engine starts until its first Prompt. The import rules are in [Export and import](sessions.md#export-and-import).
4. It is a New Session page action of the `export-import` Extension ([Code layout](architecture.md#code-layout), [ADR 0006](../../adr/0006-core-extensions-and-builds.md)). Later items such as Session presets use the same kind. While that Extension is off, the action hides.

### Stats summary

1. The summary area of the page sits below the launch options and the Prompt box. It is the fourth place of the Module kind, next to the Sidebar, the Session rail, and the status line ([Code layout](architecture.md#code-layout)).
2. In v1, the summary area holds one Module: the Stats summary of the `stats` Extension. It shows the Limits, the forecasts, the usage of today, this week, this month, this year, and all time, and the activity heatmap. Its content is in [Stats summary](search-and-stats.md#stats-summary).
3. While the `stats` Extension is off, or while no Session is there yet, the page shows no summary.

Sources: [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#17](https://github.com/HaroldasKogstas/Harness/issues/17), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [v1 cut](../../v1-cut.md) (launch options; branch prefix and names are Later), [GLOSSARY.md](../../../GLOSSARY.md) (New Session page).

## Sidebar

The Sidebar lists every Session on this PC: from the Claude app, a CLI, Rider, and the Harness. It shows in every Tab. It also takes the role of the agent view of Claude Code ([v1 cut](../../v1-cut.md), group 7). Which Sessions it lists, and their states, names, Origin, Device, Projects, and Marks, are in [sessions.md](sessions.md): [Session list and Projects](sessions.md#session-list-and-projects), [Session states](sessions.md#session-states), [Session names](sessions.md#session-names), [Origin and Device](sessions.md#origin-and-device), and [Marks](sessions.md#marks). Dialog runs never show, and CLI runs with commands only show as normal Sessions. This section says how the Sidebar shows the Sessions.

### Layout

1. The Sidebar is a stack of Modules, 292 px wide by default. Drag its right edge to set the width (200 to 600 px). The Sidebar button at the left end of the Tab strip and Ctrl+Shift+[ hide or show it. The side store keeps the width and whether it shows.
2. The top Module stays in place. Under it, the other Modules scroll as one list.
3. The order of the list: the Pinned Module, then one Module for each Project with its Sessions. First come the pinned Projects that are in no Project group, under the divider "Pinned Projects". Then come the Project groups in your order, and then the other Projects under the divider "Projects". The unimportant Projects come last, as one-line Modules. While "Show archived" is on, the Archived Module is at the end. With no pinned Project and no Project group, the list shows no divider.
4. The Pinned Module shows only while a Session is pinned.
5. A Project Module header shows a folder icon, the Project name, the number of its Sessions, a chevron, and a + button. The hover on the name shows the path. A Project whose folder is gone still shows, with a gray folder icon in a dashed frame, and the hover says that the folder is gone. The + opens the New Session page in the active Tab with the folder of that Project, as "New Session here" of the Project menu does, and it does not open or collapse the Project. When the header is too narrow, only the name shrinks. While the Sessions of an open Project scroll, its header stays at the top of the list, so you always see the Project of the rows. Pinned and Archived do the same with their titles.
6. A collapsed Project is a one-line Module. A click on a Project header opens or collapses it. While it is collapsed, the header shows the state dot of its most urgent Session: Needs you, then Running, then Unread. The header of a folded Project group does the same. When two Projects have one name, each header shows the name of its parent folder after the name, in faint text.
7. **Project groups:** a Project group is a header row with its name, the number of its Projects, a chevron, a line, and a ⋯ button. Its Project Modules show under it, with a line at their left. A click on the header folds or opens the group. The ⋯ button and a right-click on the header open the Group menu: Rename, Move up, Move down, and Delete group. Delete group moves its Projects back to the other Projects, and it deletes no Project and no Session. "New group..." of the view menu makes an empty group, and "Move to group" of the Project menu lists the groups and "New group...". A new group is named "New group", and its name field opens at once. A Project is in at most one group. Inside a group, the Projects keep your order, and the Project sort does not apply. A pinned Project in a group stays in its group.
8. **Drag to order:** drag a Project Module onto another Project Module to put it there. A drop on a Project of a group puts it into that group, and a drop on a header of a group adds it at the end of that group. A drop on another Project outside the groups, or on the divider "Projects", takes it out of its group. Drag a group header onto another group header to move the group. An accent line shows where the drop goes, and a header of a group shows the accent frame. "Move up" and "Move down" of the Project menu (for a Project in a group) and of the Group menu do the same with no drag.
9. **Drag to move:** drag a Session row onto another Project Module, on its header or its rows. While the pointer is over it, the Project shows the drop mark of the Tab groups: an accent frame with an accent tint. A drop opens the Move dialog with that Project picked ([Move to Project](sessions.md#move-to-project)). Only Move in the dialog moves the Session, so a wrong drop moves nothing. A drop on the Project of the Session, on Pinned, or on Archived does nothing. The rows of the Pinned Module also keep their drag order. A press on a row leaves the keyboard focus where it was. Past the Sidebar, the drag has the drop places of a Tab ([Tab groups](#tab-groups)): a drop opens the Session as a new Tab at that place of a Tab strip, in that group, or in a new group at that side. When the Session has a Tab in this window, the drop moves that Tab.

### Top Module

| Part | What it does |
|---|---|
| New Session | Opens the New Session page in the active Tab. Ctrl+click opens it in a new Tab. It has no key hint. |
| Page buttons | One row of icons, one for each page. The hover text of an icon gives the name of its page and its key. |
| Sidebar filter | "Filter Sessions". It filters the Session Modules as you type ([Sidebar filter](#sidebar-filter)). `/resume` with no argument puts the focus in this field ([Prompt box](session-view.md#prompt-box)). |
| Filter mode button | A funnel at the right end of the Sidebar filter. It opens the menu of the filter modes and the state filters. The funnel is in the accent color while the mode is not the default or a state filter is on. |
| View menu button | Opens the view menu. It sits right of the Sidebar filter. |

The page buttons, from the left:

| Page button | What it does |
|---|---|
| Session | It is current while the Tab shows a Session, the New Session page, or a Terminal Tab. While a page shows, a click takes the active Tab back to its Session: the newest Session step in the history of the Tab. It is one move in the history, as Back is, so Forward brings the pages back. A Tab with no Session goes back to its New Session page in the same way, or to a new New Session page when its history has none. In a locked Tab with no Session, the New Session page opens in a new Tab. |
| Git | Opens the Git page at the Repo that it showed last ([Git page](git.md)). |
| Inbox | Opens the Inbox page. It shows the number of Sessions with unread Alert events, plus each unread Limit event, as a count at the corner of its icon. With no unread event, it shows no count. A right-click opens the preview of the Inbox. |
| Search | Opens the Search page. |
| Prompts | Opens the Prompts page. |
| Agents | Opens the Agents page. |
| Fork tree | Opens the Fork tree page. |
| Stats | Opens the Stats page. |
| Storage | Opens the Storage page. |
| Devices | Opens the Devices page. |
| Settings | Opens the Settings page. |

- The page buttons are one choice, as a segmented switch: the button of what the active Tab of the group in focus shows is current, with the gradient edge and the glow. A click on the current button does nothing. Ctrl+click and a middle-click on a page button still open its page in a new Tab.
- All page buttons have the same width, and they are one row at each width of the Sidebar. A button is at least 24 px wide. When the Sidebar has no room for all, the last ones go into the menu "More pages" behind a ⋯ button, and the ⋯ button is current while one of them is.
- A page of another Extension with a page button shows the first letter of its title, left of Devices.
- At the start, the row shows the pages of the last start at once, so nothing moves when the Extensions come.
- An Extension that is off hides its page button. New Session, the view menu, Devices, and Settings are core ([Code layout](architecture.md#code-layout)).

### Rows

1. A row shows, from the left: the state dot, the robot mark of a Session that an agent started, the Session name, the Keep going mark, the Admin mode mark, the Keep warm mark, the crossed bell of a muted Session, the Flairs that are on, and the last activity at the right end.
   - The Keep going mark is a repeat icon. It shows while Keep going is on ([Keep going](session-view.md#keep-going)). It is in the light accent while the next keep-going Prompt only waits for the idle time, and faint while it waits for a Limit reset or a block. Its hover says when the next keep-going Prompt comes, which Limit it waits for, or why it waits.
   - The Admin mode mark is a shield icon. It shows while the Session has administrator rights or Windows asks for them, and in red after the helper ended ([Admin mode](session-view.md#admin-mode)).
   - The Keep warm mark is a flame icon. It shows while Keep warm is on ([Keep warm](session-view.md#keep-warm)). It is in the light accent while the next ping only waits for its time, and faint while no ping can go out. Its hover says the end time and the time of the next ping, or why no ping goes out now.
2. The name is the Session name. A name that does not fit ends with an ellipsis.
3. The name is in the text color while the Session needs you, runs, or is unread. It is muted while the Session is idle.
4. The row of the active Tab's Session has the gradient edge, also while a page shows in front of it.
5. The keyboard selection of the Sidebar has the hover fill `#1e1e1e` and a thin gray border, and so has the row whose menu is open. The selected row scrolls into view. The row of the active Tab's Session comes into view after the start and after each Tab switch, with about three rows around it, and it stays in view while the list grows or the window changes its size, until you scroll or click in the list. An update that loads the window again leaves the list at its place. When the list is shorter than before, because the rows of another PC come some moments later, it waits up to 0.6 s for them, so it shows one time and does not jump. The list does not move while the pointer is over it. The hover of a name shows its full text, the Flairs of the row, and the Limit that the Session waits for. The Sidebar keeps its scroll position while it hides and shows again.
6. No jumps: a row moves only when a turn starts or ends, not at each new line. With the sort by last activity, a Session goes to the top at the start of its turn. While the pointer moves over the list, the order of the Sessions and Projects holds, and no row goes away, so a click never lands on another row. A new row can come in: the list then scrolls by the height of that row, so the row under the pointer stays in its place. A press on a row opens its Session also when the row moves before the release. The new order comes when the pointer leaves the list or rests for 10 seconds, and a list that was at its top glides back to its top. The same hold counts while the menu of a row is open, and after a key in the list. The row that you click gets the gradient edge at once, before its Session shows.
7. Rows show no change counts.
8. A click opens the Session ([Open a Session](#open-a-session)). Ctrl+click and a middle-click open it in a new Tab. A right-click opens its Session menu.
   - **More than one row:** Shift+click selects each row from the last clicked row to this one, and Shift+Up and Shift+Down do the same with the keys. The selected rows have the accent tint. A bar at the bottom of the list says "4 selected" and has Archive, Delete, ⋯, and ×. A right-click on a selected row and ⋯ open one menu for all of them: Pin, Mark as read or Mark as unread, Unimportant, Archive, and Delete. Alt+Shift+R and Delete act on all of them. Esc, ×, a plain click, and a click elsewhere end the selection.
   - **Undo:** after Archive and Unimportant, the bar says "Archived “Fix the build”" with Undo for 8 seconds. The result of a Delete shows there too, and only a Session that could not go gives a notice in the chat. While the Sidebar is hidden, the notice of the chat shows each result.
9. **Edge notes:** when a Session that needs you has no row in view, a small note at the edge of the list says so: "1 needs you" or "3 need you", with an arrow up or down. With none that needs you, the note counts the unread Sessions of the last 24 hours: "3 unread". A click scrolls to the nearest one. The note covers no name: at the upper edge it stands in the line of the Project header, whose name gets shorter for it, and at the lower edge the list fades out behind it. A collapsed Project or a folded group counts with its Sessions. The Session of the active Tab does not count. While the filter is on, no note shows.
10. A change of one Session renders only its row. The Tab strip, the chat view, and the status line do not render again for a Session that they do not show.

### State dots

| Session state | Dot |
|---|---|
| Needs you | `#f5733b`, with a ring `0 0 0 2px rgba(245,115,59,.16)` and a glow `0 0 8px rgba(245,115,59,.5)`. The hover tells which: a permission prompt, a question, a plan to approve, or an error or a cut-off that stopped the turn. |
| Running | `--live` (`#ff5a36`), with a glow `0 0 10px rgba(242,57,43,.44)`, and the animation of the Running dot setting, by default the Morph animation of the live look ([Motion](#motion)). The halo grows to 18 px. |
| Unread | `#f2f2f5`, with a glow `0 0 8px rgba(255,255,255,.35)` |
| Idle | No dot |

- Each dot is 8 px. A Session shows one state, by the order of priority in [Session states](sessions.md#session-states). The Tabs, the Tab list, the Inbox, and every other place that shows a state dot use the same dots.
- Only the Running dot moves. The Needs-you dot stays steady, and it also differs in color (the orange `--acc`, not the red-orange `--live`) and in its ring.
- While background tasks run after the main turn ended, the Session shows as running ([Busy](sessions.md#busy)): the Running dot shows, with a tasks icon next to it.

### Row icons

| Icon | When | Click or hover |
|---|---|---|
| Tab icon | Another Tab holds the Session | A click on the row moves you to that Tab. |
| Lock | The Session is open elsewhere | The hover says "Open in the Claude app" or "Open in a CLI", as on the Tab. |
| Terminal icon | The Session runs in the terminal pane (the Terminal fallback) | - |
| Tasks icon | Background tasks run | - |
| Robot mark | An agent started the Session ([Sessions that an agent started](sessions.md#sessions-that-an-agent-started)) | The hover says which agent, and on which PC. |
| Crossed bell | The Session is muted ([Muted Session](inbox.md#muted-session)) | The hover says "Notifications are muted". |

### Flairs

Flairs are short facts after the Session name. Each Flair has an on/off switch in the view menu. The choices live in `settings.json`, and the Sidebar section of the Settings page shows them too.

| Flair | It shows | Default |
|---|---|---|
| Worktree | The worktree name, for a Session in a worktree | On |
| Origin | App, CLI, or Rider. A Session that started in the Harness shows no Origin Flair, because that is the normal case. | On |
| Project | The Project name. It shows in the None and the By Device groupings. | On |
| Device | The icon and the name of the Device of the Session. A row of another Device always shows the icon, and this Flair adds the name. In the By Device grouping, the rows show no Device Flair. | Off |
| Created | The start date | Off |
| Imported | "Imported", for a Session that came from an import | On |
| Last activity | "2h", "3d", at the right end of the row | On |

The Flairs show in the order of this table.

The name comes first. The Flairs take only the width that the whole name leaves, so a Flair never cuts the name. A Flair is at most 160 px wide. A Flair that does not fit does not show: the last Flair of the table goes first. The Worktree and Device Flairs shrink to 40 px before they go. The hover text of a row gives the whole name and each Flair, and it shows only while the row itself does not show all of it. The Project Flair always shows whole while it is on, up to 42% of the row, and the name shrinks. In a list narrower than 236 px it does not show. The last activity keeps its width, and its hover shows the full time. The same rule holds for nested, pinned, and archived rows.

### Grouping and sort

The view menu has three parts with a line between them: the grouping and the two sorts; "On each Session row" with one switch chip for each Flair, Sessions per Project, and Show archived; and the scroll bar with "New group…". The filter choices are only in the menu of the filter field, which is next to it. The choices live in `settings.json`, and the Settings page shows all of them.

1. **Grouping:** By Project (the default), By Device, or None. None is one flat list under the Pinned Module, and each row shows the Project Flair. By Device is one Module for each Device: this Device first, then the other Devices by name. A Device Module shows the icon of the Device, and "offline" while the Device does not answer. There is no grouping by date or by state.
2. **Session sort:** Last activity (the default, newest first), Created, Last viewed (by you), Length (the number of messages), Name, or Device. Each one goes up or down: the arrow button next to it turns the order around, and its hover text names the order ("Newest first"). When you pick a sort, it starts newest first, longest first, A to Z, or this Device first. Device sorts the Sessions of this Device first, then each other Device by name, and inside one Device the newest first.
3. **Sessions of:** All Devices (the default) or This Device. This Device hides the Sessions of the other Devices. [Devices UI](devices-ui.md#sidebar) gives the rows of the other Devices.
4. **Project sort,** in By Project only: Name A to Z (the default), Last activity, or your own drag order. Pinned Projects stay on top. A drag of a Project Module outside the Project groups switches the Project sort to your own drag order. The Project sort does not apply inside a Project group.
5. A family of nested rows sorts by its newest member.

### Marks

This list says how the Marks show. The Mark rules are in [Marks](sessions.md#marks).

1. **Pinned Session:** it leaves its Project for the Pinned Module at the top. You drag the rows of the Pinned Module to order them.
2. **Pinned Project:** its Module stays above the other Projects, under the divider "Pinned Projects", and its header shows an accent pin. In a Project group, it keeps its place in the group and shows the pin.
3. **Unimportant Session:** its row is dimmed (faint text). It sinks below the other Sessions of its Project, into an "N unimportant" fold. While the fold is closed, it still shows its Sessions that need you, run, are unread, or are in a Tab. In the None grouping, the unimportant rows sink to the end of the list, in one fold.
4. **Unimportant Project:** its Module moves to the bottom of the Sidebar as a one-line Module, and its rows are dimmed. A click on its header opens it.
5. **Archived Session:** it leaves the Sidebar. A Tab keeps it, and search finds it.
6. **Show archived** (off by default): the Archived Module at the end of the Sidebar lists the archived Sessions, newest first, with the Project Flair.
7. You set the Marks in the Session menu (Pin, Unimportant, Archive) and in the Project menu (Pin, Unimportant).

### Sidebar filter

1. The Sidebar filter hides the rows whose names do not have the words of its text. The words can be in any order and can be parts of words. The compare ignores case and accents ("cafe" finds "Café"). It compares the Session name as its row shows it, and the Project name as its header shows it. Spaces at the start and at the end do not count.
2. The filter mode button opens a menu with three modes. The mode lives in `settings.json`, and the Sidebar section of the Settings page shows it too.

| Mode | What shows |
|---|---|
| Projects and Sessions (the default) | The Sessions for which each word is in the Project name or in the Session name. So a Project whose name has all words shows with all its Sessions. |
| Only Projects | A Project whose name has all words, with all its Sessions. No other Project. |
| Only Sessions | Only the Sessions whose names have all words. The Project names do not count. |

3. A Project with no Session left does not show. The filter applies to the Pinned Module, the Project Modules, and the Archived Module. A Project group with no Project left does not show, and a folded group opens while the filter is on.
4. While the field has text, each Project with a row shows open, "Show more" and the folds hide no row, and each match in each name that the mode compares has a clear highlight: the `--selection` fill, an accent line under it, and the text color. This changes no saved state: when the field is empty again, the Sidebar looks as before. A click on a header or on a fold does nothing while the filter is on, so the header of a Project and of a group shows no fold arrow for that time.
5. While the field has text, the drag of a Project Module, of a group header, and of a pinned row is off, because the drag order would hold only the rows that show.
6. While the field has text, the last row of the Sidebar is "Search all text for “…”". It opens the Search page with the text of the field, as Ctrl+Enter in the field does. When no row matches, the Sidebar says "No name has “…”.", and Enter in the field searches all text too. While a state filter is on, the Sidebar says which one, for example "No Session is active now.". The row "Show all Sessions" under it clears the text and turns the state filters off.
7. The × button in the field and Esc in the field clear the text. The text does not last over a restart. Down in the field moves the focus to the first row that shows, and Enter opens the first Session.
8. Under the three modes, the menu has a separator and two check items: "Only active Sessions" and "Only unread Sessions". Each one is on or off by itself. They live in `settings.json` (`filterActive`, `filterUnread`), and the Sidebar section of the Settings page shows them too.
   - **Active** is a Session that shows the Running dot or the Needs-you dot. A Session whose background tasks still run is active.
   - **Unread** is a Session that shows the Unread dot.
   - Each item that is on shows as a chip in the field ("Active", "Unread"). A click on the chip turns it off.
   - With one item on, the Sidebar lists only the Sessions of that kind. With both on, it lists a Session that is active or unread.
   - A row shows when it passes the text rule and the state rule. The state items work with an empty field too.
   - While a state item is on, "Show more" and the folds hide no row, and the drag of a Project Module and of a pinned row is off, as with text in the field. A Project with no Session left does not show.
   - The list is live. A row appears when its Session becomes active or unread, and it goes when the Session stops.
   - A row does not vanish under the pointer. The Session of the active Tab of the Tab group in focus stays in the list while it is the open Session, if it passed the state rule when you opened it. It goes when you open another Session.

### Sessions per Project and Load more

1. Sessions per Project is a setting from 1 to 50, or All. The default is 5.
2. "Show N more" under a Project opens the rest of the Project. "Show less" closes it. "Show less" stays at the lower edge of the list while the open Project is in view, and after a click the Project is in view. The side store keeps this for each Project.
3. Rows that need you, run, are unread, or are in a Tab always show, past the count.
4. Pinned and unimportant Sessions do not count.
5. A family of nested rows counts as one row.
6. In the None grouping, all rows show, and the list scrolls.

This is the "Load more" of the [v1 cut](../../v1-cut.md).

### Nested rows

1. Forks and child Sessions show under their source or parent, one indent level deep. The Fork links and the child Session links come from [Forks and rewinds](sessions.md#forks-and-rewinds). A Fork of a Fork uses the same level.
2. They fold under the source or parent row. The fold says what is in it: "3 Forks", "1 child Session", or "2 Forks, 1 child Session".
3. While the fold is closed, it still shows its Sessions that need you, run, are unread, or are in a Tab.
4. When the source or parent is archived or in another Project, the Fork or child Session shows as a normal row.
5. A pinned Fork moves to the Pinned Module.
6. The older transcripts of a Claude app rewind are not rows. They fold into their Session as side paths ([Forks and rewinds](sessions.md#forks-and-rewinds)).

### Rename

1. F2 on the selected row, or Rename in the Session menu, edits the Session name in place in the row (`renameSession`). Enter or a click elsewhere keeps the name, and Esc cancels. After that, the focus goes back to the part that had it.
2. Rename is off while the Session is open elsewhere ([ADR 0005](../../adr/0005-open-elsewhere-read-only.md)) or runs in the Terminal fallback.

### Project menu

A right-click on a Project header opens the Project menu, in five groups: New Session here, New Terminal Tab, and, for a Project with a Start command, Run the Start command; Pin, Unimportant, and Move to group; Open in Git, Show in Explorer, and Copy path; Project settings…; Fold all Projects and Scroll bar of the Sidebar ([Scroll bars](#scroll-bars)). "Fold all Projects" closes each Project of the list. When all are closed, it is "Unfold all Projects", and it opens all but the unimportant ones. Alt+click on a Project header does the same, as on a rail Module title. "Open in Git" opens the Git page at the main folder of the Project. It hides while the `git` Extension is off. "New Session here" opens the New Session page in the active Tab, with the folder of that Project. "New Terminal Tab" opens a new Tab with the New Session page in Terminal mode, with the folder of that Project ([Terminal mode](#terminal-mode)). "Project settings…" opens the Project settings dialog with the Start command ([Start command](#start-command)) and the New Session defaults of the Project ([New Session defaults](#new-session-defaults)).

### Keys

| Key | Action |
|---|---|
| Alt+1 | Move the focus to the Sidebar, at the row of the active Tab's Session. A hidden Sidebar shows first. When the Sidebar, the Session rail, or the status line hides while it holds the focus, the focus goes to the Prompt box, else to the page |
| Up, Down | Move the selection |
| Home, End | Select the first or the last row |
| Page Up, Page Down | Move the selection by one screen |
| Enter | Open the selected Session |
| Ctrl+Enter | Open it in a new Tab |
| F2 | Rename it |
| Shift+Up, Shift+Down | Select more than one row |
| Delete | Delete the selected Sessions, after a question |
| A letter or a digit | Put it into the Sidebar filter, with the focus |
| Alt+Enter, Shift+F10, the Menu key | Its Session menu |
| Esc | End a selection of more than one row, else go back to the Prompt box |
| Esc in the Sidebar filter | Clear the filter. In an empty filter: go back to the Prompt box |
| Down in the Sidebar filter | Move the focus to the first row that shows |
| Enter in the Sidebar filter | Open the first Session that shows. With no match, search the text of all Sessions. |
| Ctrl+Enter in the Sidebar filter | Search the text of all Sessions for the text of the field |

### What the Harness keeps

- `settings.json`: the view menu choices.
- The side store: the Marks, the drag orders of the Pinned Module and of the Projects, the "Show more" state of each Project, the collapsed Projects, and the open folds.

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16) (with the comments of #27 and #21), [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [GLOSSARY.md](../../../GLOSSARY.md) (Mark, Pinned, Unimportant, Archived, Flair).

## Session menu

The Session menu is the one menu of actions on a Session. It is the same in every place that shows the Session.

### Where it opens

- A right-click on a Sidebar row, a Tab, a search result, a Fork tree row, an Inbox row, or a Session link in the chat view.
- The name of the Session in the chat header.
- Alt+Enter: the menu of the active Session. In the Sidebar, it is the menu of the selected row.
- Shift+F10 and the Menu key open the menu of the part that has the focus.

### Items

| Item | What it does | Off when | Source |
|---|---|---|---|
| Open in new Tab | Opens the Session in a new Tab at the end of the row. If another Tab holds it, the Harness moves you to that Tab. | - | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) |
| Rename | Edits the Session name in place: in the row or the Tab label where the menu opened (`renameSession`). | Open elsewhere, or in the Terminal fallback | [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [ADR 0005](../../adr/0005-open-elsewhere-read-only.md) |
| Pin | Sets or clears Pinned. A check shows while it is set. | - | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) |
| Mute notifications | Mutes the Session, or turns its notifications on again ([Muted Session](inbox.md#muted-session)). A check shows while the Session is muted, also when the setting for the Sessions of agents muted it. | - | User feedback, 2026-12-24 |
| Unimportant | Sets or clears Unimportant. A check shows while it is set. | - | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) |
| Archive | Sets or clears Archived. A check shows while it is set. | - | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) |
| Mark as read, Mark as unread | "Mark as read" shows while the Session is Unread, and while an error or a cut-off stopped it. Else "Mark as unread" shows. On a Session that an error or a cut-off stopped, "Mark as read" also clears the Needs-you dot ([Menu actions](sessions.md#menu-actions)). The key is Alt+Shift+R ([Key map](settings-and-keys.md#key-map)). | - | [#16](https://github.com/HaroldasKogstas/Harness/issues/16) |
| Mark as completed | Clears the Needs-you dot of a wait until the Session needs you again, as in the Claude app. Its Inbox events become read. The Engine still waits. | It shows only while the Session waits for you: a permission prompt, a question, or a plan | [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#21](https://github.com/HaroldasKogstas/Harness/issues/21) |
| Stop the Turn | Stops the turn of a Harness Session that waits for you, as Esc does. The open permission prompt, question, or plan ends with no answer. So you can close the Session without an answer. | It shows only while the Engine of the Harness waits for you. The Harness cannot end the wait of another program. | User feedback, 2026-11-13 |
| Keep going | Turns Keep going on or off ([Keep going](session-view.md#keep-going)). A check shows while it is on. | - | User feedback, 2026-11-14 |
| Admin mode | Turns Admin mode on or off ([Admin mode](session-view.md#admin-mode)). A check shows while the agent has the administrator rights. | - | User feedback, 2026-12-22 |
| Keep warm | Turns Keep warm on with the defaults, or off ([Keep warm](session-view.md#keep-warm)). A check shows while it is on. | - | User feedback, 2026-12-01 |
| Fork | Forks from the end of the Session. The Fork opens in the active Tab, and Ctrl+click opens it in a new Tab, as "Fork from here" does. | - | [#18](https://github.com/HaroldasKogstas/Harness/issues/18) |
| Fork into a new worktree | The same, with a new worktree and branch ([Worktree](#worktree)). In a Unity Project, it warns first. | The Project is not a git repository | [#18](https://github.com/HaroldasKogstas/Harness/issues/18) |
| Show in Fork tree | Opens the Fork tree page at the family of the Session. | - | [#18](https://github.com/HaroldasKogstas/Harness/issues/18) |
| Move to terminal | Moves the Session to the Terminal fallback ([Terminal pane](session-view.md#terminal-pane)). | The Session is not idle (a turn, a permission prompt, a question, or a background task), it is open elsewhere, or it already runs in the terminal pane. The item says why. | [#27](https://github.com/HaroldasKogstas/Harness/issues/27) |
| Move to Project… | Opens the Move dialog: pick the target Project in the Project list, or Browse for another folder, then click Move ([Move to Project](sessions.md#move-to-project)). The dialog says why a move cannot run. | The Session is Busy, open elsewhere, or in the Terminal fallback | User feedback, 2026-11-15 |
| Copy ID | Copies the Session ID. | - | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) |
| Copy resume command | Copies `cmd /c "cd /d <folder> && claude -r <id>"`, as the old searcher does. The folder is the folder where the Session runs; for an imported Session, it is the folder that you picked at the import ([Export and import](sessions.md#export-and-import)). The command has no inner quotes, so it works in PowerShell and in Command Prompt. | - | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) |
| Copy file path | Copies the path of the transcript. | - | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) |
| Show in Explorer | Runs `explorer /select,<path>` on the transcript. | - | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) |
| Open in the Claude app | Runs `claude --desktop --resume <id>` ([Open in the Claude app](search-and-stats.md#open-in-the-claude-app)). | - | [#19](https://github.com/HaroldasKogstas/Harness/issues/19) |
| Open in Git | Opens the Git page at the folder where the Session runs ([Git page](git.md#place)). | - | [Git page](git.md) |
| Run the Start command | Runs the Start command of the Project in the Session folder. The result shows as a short notice ([Start command](#start-command)). | It shows only when the Project has a Start command | brief items 3 and 14 |
| Export | A submenu: "Export as Markdown" and "Export as bundle". A save dialog opens in the last folder used, with the Session name as the file name. It works at any time, also while the Session runs or is open elsewhere ([Export and import](sessions.md#export-and-import)). | - | [#23](https://github.com/HaroldasKogstas/Harness/issues/23) |
| Info | Shows the facts of the Session (below). | - | [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#23](https://github.com/HaroldasKogstas/Harness/issues/23) |
| Delete | Asks first, then moves all Session files to the Recycle Bin. For a Claude app Session, the warning says that the app still lists it ([Delete and the Storage page](sessions.md#delete-and-the-storage-page)). | The Session is Busy, open elsewhere, or in the Terminal fallback | [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#30](https://github.com/HaroldasKogstas/Harness/issues/30) |

- The menu shows the items in groups with a line between them: Open in new Tab, Rename, and Pin; then Mark as read or Mark as unread, Mark as completed, Stop the Turn, and Modes; then Fork, Open in, Copy, Export, Run the Start command, and Info; then Mute notifications, Unimportant, Archive, and Move to Project…; then the items of other Extensions; then Delete, alone.
- Five items are submenus, so that the menu stays at about 12 entries:
  - **Modes:** the check items "Keep going", "Keep warm", and "Admin mode".
  - **Fork:** "Fork in the same folder" (Fork) and "Fork into a new worktree".
  - **Open in:** "Git" (Open in Git), "Fork tree" (Show in Fork tree), "Explorer" (Show in Explorer), "Claude app" (Open in the Claude app), and "Terminal pane" (Move to terminal).
  - **Copy:** "Session ID", "Resume command", and "File path".
  - **Export:** "Export as Markdown" and "Export as bundle".
- An item that has a key shows it at the right, in plain gray text: F2 for Rename and Alt+Shift+R for Mark as read; in the Tab menu, also Ctrl+W for Close and Ctrl+Shift+T for Reopen closed Tab.
- An item that is off stays in the menu, dimmed, and its hover says why.
- **Look of each menu:** a row is 28 px high (more on a touch screen), a line separates two groups, and an item that destroys something is last and red.
- An item that an Extension adds hides while that Extension is off: Show in Fork tree (`fork-tree`), Open in Git (`git`), and Export (`export-import`). The other items are core ([Code layout](architecture.md#code-layout)).

### Info

Info shows the facts of the Session, as the drawer of the old searcher did, in this order: the Project, the created time, the last activity (the time and how long ago), the number of messages, the Words (the words and characters of You, Claude, and Total, by the rule of [Counting rules](search-and-stats.md#counting-rules)), the size, the Marks, the Origin ("Started in"), the Starter ("Started by", with a link to that Session) of a Session that an agent started, the Device, the import time and the file name of an imported Session, the Session ID, the folder where it ran, and the transcript file. The last three have a copy button each.

### Extra items by place

| Place | Extra items | Source |
|---|---|---|
| Tab | At the start of the menu: Close, Close other Tabs, Reopen closed Tab, Lock Tab or Unlock Tab, Split and move (a submenu), and Chat view (a submenu). Open in new Tab does not show, and the less used items are in the submenu More ([Tab menu](#tab-menu)) | [#12](https://github.com/HaroldasKogstas/Harness/issues/12), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) |
| Inbox row | "Mark as read" or "Mark as unread", for the whole Session of the event, as the Session menu does | [#21](https://github.com/HaroldasKogstas/Harness/issues/21) |

Sources: [#16](https://github.com/HaroldasKogstas/Harness/issues/16), [#18](https://github.com/HaroldasKogstas/Harness/issues/18), [#19](https://github.com/HaroldasKogstas/Harness/issues/19), [#21](https://github.com/HaroldasKogstas/Harness/issues/21), [#23](https://github.com/HaroldasKogstas/Harness/issues/23), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#30](https://github.com/HaroldasKogstas/Harness/issues/30), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [Old searcher research](https://github.com/HaroldasKogstas/Harness/blob/research/chat-searcher/docs/research/chat-searcher.md) (section 9, the drawer), [GLOSSARY.md](../../../GLOSSARY.md) (Session menu).

## Path menu

The Path menu is the one menu of actions on a file or a folder path. It opens from:

- the folder in the label of the Session Module of the status line;
- each path in the Environment Module of the Session rail;
- a memory file row of the Context Module;
- "Open output file" of a background task;
- the row menu of an Outputs row;
- the file actions of the Diff pane ([Diff pane](session-view.md#diff-pane)).

A file link, a file reference, or an image preview in the chat view opens the file menu instead: the same actions, grouped as in the Claude app, with Copy image and Save image for an image ([Turn files](session-view.md#turn-files)). A right-click, the menu key, or Shift+F10 on a focused file link opens it.

| Item | What it does |
|---|---|
| Attach as context | Adds the path to the Draft of the Session as an `@path` mention pill ([Prompt box](session-view.md#prompt-box)) |
| Open in editor | Opens the file in Rider at the line: `rider64.exe --line <n> <path>`. The Rider path is a setting in the General section, by default the newest `rider64.exe` in the JetBrains folders. |
| Show in Explorer | Opens Explorer with the file or folder selected, in front, near the pointer ([Explorer windows](architecture.md)) |
| Copy path | Copies the full path |

For a folder, the menu has no "Open in editor". For a file or a folder of another PC, "Open in editor" and "Show in Explorer" work through a shared folder of that PC ([Network paths](devices.md#network-paths)).

The core action `openPathMenu(path, { line, sessionId, at })` of the contract opens it, for the core and for Extensions. "Attach as context" goes to the Draft of that Session. The `riderPath` setting holds the Rider path; `null` (the default) means the newest `rider64.exe` in the JetBrains folders of Program Files and of Toolbox, by the version in its `product-info.json`.

Sources: [#26](https://github.com/HaroldasKogstas/Harness/issues/26) (points 15, 28, 29), [#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#32](https://github.com/HaroldasKogstas/Harness/issues/32) (Rider path), [v1 cut](../../v1-cut.md) (Path menu, Open in editor).

## Status line

The status line is the grid of Modules across the bottom of the window. The Harness draws every Module itself from its own data. It never runs ccstatusline, and the ccstatusline config does not drive the grid. The colors come from H12.

### Place

1. The grid has 8 columns and 2 rows by default, as in H12. You can set 1 to 8 rows ([Rows of the status line](#rows-of-the-status-line)). Each Module takes one slot (1×1) by default. You can make a Module larger ([Module sizes](#module-sizes)).
2. It shows on every page. The status line button in the top row, left of the rail button, and Ctrl+Shift+\ hide or show it. Each window keeps its own state: the side store keeps it for the main window in `rail_state` and for each extra window in `tab_windows`, and a window preset keeps it with the other panels. A window from before this state shows the status line, but a window of the preset "Harness - Git" hides it.
3. It shows the Session of the active Tab, also while the Tab shows the Search page or another page in its place. On the New Session page it shows no Session, because that page is about a new one.
4. A Module with no data shows a dash. With no Session, the Session Modules show a dash, and the 5-hour, Weekly, and Memory Modules still show.
5. The 5-hour and Weekly Modules are the Limit indicator that is always on screen. The Prompt row has no usage ring. The Modules read the Limit readings of the core, so they work also while the `stats` Extension is off.

### Modules

10 Modules show all 22 widgets of the user's ccstatusline config. Words, Characters, Fable, Pulse line, and Pulse line · all are 5 more Modules. CPU, RAM, GPU, Network, and Disk show the numbers of the PC ([System monitor](#system-monitor)).

| Module | Slots | ccstatusline widgets | Value | Label |
|---|---|---|---|---|
| Session | 1 | current-working-dir | The Session name, with a rename pen | `Session · <folder>`, with the folder in normal case; a long path loses its start, so its last folder shows |
| Git | 1 | git-worktree, git-branch, git-changes | `feature/start-screen +146 −18` | `Git · worktree main` |
| Model | 1 | model, thinking-effort | `Opus 5.5 max`, and `Opus 5.5 max fast` while fast mode is on | `Model` |
| Memory | 1 | free-memory | `27.3G / 31.9G` | `Memory` |
| Cost | 1 | session-cost | `$36.21` | `Cost` |
| Session clock | 1 | session-clock | `8h 20m` | `Session clock` |
| 5-hour | 1 | reset-timer, session-usage | A meter and `30%` | `5-hour · resets in 2h 56m` |
| Weekly | 1 | weekly-reset-timer, weekly-usage | A meter and `55%` | `Weekly · resets in 2d 6h`: with a day or more left, the label leaves out the minutes |
| Fable | 1 | - | A meter and `25%` | `Fable · resets in 6d 3h` |
| Context | 1 | context-percentage, context-bar, context-percentage-usable, context-length, context-window | A meter and `9.3% 93k / 1M` | `Context · 9.6% of 967k usable`: the part of the room before auto-compaction. The hover gives the exact length. |
| Tokens | 1 | tokens-input, tokens-output, tokens-cached, tokens-total | `258.0M total` | `Tokens · in 1.2k · out 976.4k · cached 257.1M` |
| Words | 1 | - | `1.2k · 34.0k · 35.2k`, or `35.2k words` with one count | `Words · Me/Claude/All` with the counts that are on, or `Words`, `Words · Mine`, or `Words · Claude's` with one count |
| Characters | 1 | - | `6.4k · 190.0k · 196.4k`, or `196.4k characters` with one count | `Chars · Me/Claude/All` with the counts that are on, or `Characters`, `Characters · Mine`, or `Characters · Claude's` with one count |
| Pulse line | 1 | - | A moving line and `42 tok/s` | `Pulse`, or `Pulse · <word>` while the Session gives no output: `waiting`, `thinking`, the tool that runs, or `busy` |
| Pulse line · all | 1 | - | A moving line and `120 tok/s` | `Pulse · all`, or `Pulse · all · 2 busy` while Sessions are busy |
| CPU | 1 | - | `23%` | `CPU` |
| RAM | 1 | - | `12.4 / 31.9 GB` | `RAM` |
| GPU | 1 | - | `41%   2.4 GB` | `GPU` |
| Network | 1 | - | `↓ 1.2 MB/s   ↑ 80 kB/s` | `Network` |
| Disk | 1 | - | `3%     R 0 B/s  W 1.2 MB/s` | `Disk` |

- An empty slot shows "Add a module" (label "Empty slot").
- Model, Memory, 5-hour, and Network are not in the default layout. You add them to an empty slot.
- The 5-hour Module is never labeled "Session", although ccstatusline calls its widget session-usage ([GLOSSARY.md](../../../GLOSSARY.md), Limit).
- The default layout, row by row: Session, Git, Context, Tokens, Characters, RAM, CPU, and Pulse line in row 1. Weekly, Fable, Session clock, Cost, Words, GPU, Disk, and Pulse line · all in row 2. It fills all 16 slots.
- A text that does not fit in its slot ends with an ellipsis. The hover shows the full text.

### Data and updates

The status line reads data only for the Session of the active Tab. It also keeps the data of the Session of each other Tab group ready, so that a change of the group in focus shows the new values at once ([Motion](#motion)).

| Module | Data | Updates |
|---|---|---|
| Session | The Session name ([Session names](sessions.md#session-names)) and the folder where the Session runs | At a rename, and when the folder changes |
| Git | Git in the folder where the Session runs. The counts are staged plus unstaged lines (`git diff --shortstat` and `git diff --cached --shortstat`), with no untracked files. The label shows `main` in the main worktree, else the worktree name. The value shows the branch, or the short commit ID when HEAD is detached. | After file events |
| Model | The model and the effort of the Session, with the display name of the model, and "fast" while fast mode is on ([Prompt box](session-view.md#prompt-box)). They follow the rule of the Prompt row: `message.model` and `effort` of the last reply in the transcript, unless you picked one in the Harness after the request of that reply ([Prompt row](session-view.md#prompt-row)). Every reply line has both. | At each new reply, and at a change in the Prompt row |
| Memory | Used = `os.totalmem()` − `os.freemem()`, of `os.totalmem()`, in 1024-based units | Every 10 s |
| Cost | The Cost of the Session at API prices ([Cost and the price table](search-and-stats.md#cost-and-the-price-table)) | At each new reply |
| Session clock | The work time of the Session ([Work time](search-and-stats.md#work-time)) | It counts while a turn runs |
| 5-hour, Weekly, Fable | The newest reading of the 5-hour limit, of the weekly limit for all models (`seven_day`), and of the weekly limit for Fable (`seven_day_fable`, only from the `/usage` run) ([Limits](search-and-stats.md#limits)) | At each new reading. The reset time counts down each minute. |
| Context | Length = input + cache writes + cache reads of the last reply on the main chain. Percent = length ÷ window. Usable = length ÷ the point where auto-compaction starts. | At each new reply |
| Tokens | In, out, cached (cache reads plus cache writes), and total (in + out + cached) | At each new reply |
| Words, Characters | The word count of the Session ([Counting rules](search-and-stats.md#counting-rules)). The value shows the words or the characters of each count that is on in the Module option Count: Mine, Claude's, and Total. | At each new Prompt and reply |
| Pulse line | The output tokens per second of the Session that the Harness measures while they stream ([Pulse line](#pulse-line)) | Every 0.25 s while the Session is busy, and for 30 s after its last event |
| Pulse line · all | The output tokens per second of all Sessions together ([Pulse line](#pulse-line)) | Every 0.25 s while a Session is busy, and for 30 s after its last event |

- **Counting:** the same rules as the Stats page ([Usage record](search-and-stats.md#usage-record)). Each reply counts once per `message.id`, subagent files included. So the numbers match `/cost` and the Stats page. They do not match ccstatusline in Rider, which adds up every transcript line and skips subagent files (1.7 to 3.9 times the real counts).
- **Session clock:** it shows the work time, the time that Claude worked in the Session. The Stats page uses the same number for "hours that Claude worked". The rule for each kind of transcript is in [Work time](search-and-stats.md#work-time). ccstatusline shows the process time of Claude Code instead.
- **Usable context:** the Engine reports the auto-compaction point (`getContextUsage()`, `autoCompactThreshold`). When no Engine runs, the Harness uses the last point and window that the Engine reported for the Session, which the side store keeps. Before such a report, it uses the last point that it saw for that model with the same window. With auto-compaction off, the point is the window. Before the Harness knows a point, Usable shows a dash. A change of the [Auto-compact window](session-view.md#auto-compact-window) forgets the point of each Session that it changes, until the Engine reports again. A model change on a running Engine reads the context usage again at once (summary detail, no request to the API), so the point of the new model shows before the next Turn.
- **Git:** the git counts and the git diffs run with the Git LFS filters off, so a changed LFS file counts as a binary file, with no lines. A git read never writes the index and never takes `index.lock` (`GIT_OPTIONAL_LOCKS=0`, `diff.autoRefreshIndex=false`), so it never blocks the git of the user or of a Session. File events in `.git` count only for `HEAD`, `index`, `packed-refs`, and `refs`. File events in `.claude\worktrees` do not count, in a Unity Project the events in `Library`, `Temp`, `Logs`, and `obj` do not count, and the events in `node_modules` do not count when the `.gitignore` of the Repo names it. The core keeps the git facts and the git diffs of a folder until a file event of its watch. With no watch on the folder, it keeps them for 5 s. So a new transcript line starts no git process. One git read of a folder runs at a time: the calls during a read share one read after it. A git call stops with all its processes after 30 s. "git worktree add" and the copy of the changes into a new worktree stop after 10 minutes, and a failed copy is an error of the Fork.

### Pulse line

The `pulse-line` Extension gives the Pulse line Module, the Pulse line · all Module, and the Pulse rail part ([GLOSSARY.md](../../../GLOSSARY.md), Pulse line).

1. **Measured only:** a value on a line comes only from output that the Engine or a transcript gives: the characters of the streamed text, shown thinking, and tool input of the main agent, the live estimate of hidden thinking, and the exact counts that come late. 4 characters are one token at first. The exact count at the end of each message (`message_delta`) sets the characters for each token (2 to 6) for the next message, from the part of the count that streamed. The Harness never assumes a pace.
2. **Nothing goes back in time:** each value shows at the time when the Harness learns of it, and a step that the line has shown never changes. Output that comes late shows as a spike and a mark at the time when it comes (item 5). An exact count never scales a step. Reason: on 2026-11-30, a late count that the line drew as a falling stretch from the time when it came showed a straight fall that nobody measured. Then a late count that went evenly into the past time that it covers drew flat stretches after the fact. On 2026-12-01, the user asked again for the jumps with a mark at the top when a count comes.
3. **Waiting lasts until the model shows work:** from the start of the Turn or a tool result to the first sign of work (the first thinking estimate above 0, or the first delta of text, thinking text, or tool input), the label says "waiting". `message_start` and an empty thinking block are no sign of work. After the first sign, a thinking block with no text says "thinking", also through a long silence. While a tool call runs, the label gives the name of the tool, or "waiting for you" for a question and for a plan. While the Engine compacts the context, the label says "compacting". While more calls of one message run, the label keeps the name of the newest call that runs, and it says "waiting" only when the last call returns. The Pulse rail part shows each such time as a soft band in the color of the line, with the word at its foot when it fits. A Session outside the Harness says "busy" while it runs. The [Timeline](#timeline) and the [Activity line](session-view.md#activity-line) use the same rule.
4. **Hidden thinking:** the Engine streams no thinking text by default. It sends a live estimate of the hidden thinking (`system` `thinking_tokens`) about every 1.2 s, in steps of 50 to 200 tokens, from about 0.3 s after the thinking block starts. Each step is a live count: the line draws it from the time when it comes, at its tokens over the time since the step before, for that time but at most 1.5 s. The first step of a block counts as 1.2 s. A step gets no mark. At the end of the message, the hidden thinking of the exact count (`output_tokens_details.thinking_tokens`, else the exact count less the measured part) less the sum of the estimates is output that comes late (item 5), when it is above 0. Its time is the time of the hidden thinking: from the start of the first estimate (else the start of the block) to the end of the last hidden thinking block (else the end of the message).
5. **Output that comes late:** output that the Harness learns only after the fact shows at the time when it comes, as one short spike of the line and one mark. The spike rises and falls inside about 0.75 s: its tokens go into the step of 0.25 s when the count comes. Its height is the mean rate of the count: its tokens over the time that it covers, at least 1 s. So the area of the spike is not the count. The mark is a tick at the top of the graph at the same time, with the count, such as `+2.3k`. The counts of the marks take up to 3 rows, placed from the oldest mark, so a new mark never moves an older count. A count that does not fit shows only its tick. Marks at the same time add up. The Pulse rail part and each Module of 60 px or more show the marks; a smaller Module shows only the spike. The rules are the pure functions `spike` in `extensions/pulse-line/pulse.ts` and `markRows` in `extensions/pulse-line/draw.ts`.
6. **Subagents:** the Engine sends no stream events for a subagent, and no live estimate of its thinking. Its transcript gets the lines of each message, with the exact count, when the message ends, 0.2 to 2.5 s after the last block. So each message of a subagent transcript with a higher count is output that comes late: its tokens are the increase of the message, and it covers the time from the newest `user` line before the message (the prompt or the tool result that the request answers) to the newest line of the message. The new counts of one read of a transcript give one late count: the sum of their tokens, over the time from the start of the first to the end of the last. Each line of a message has the time when its block ended. On 2026-11-30, the newest `user` line came 0.05 to 0.3 s before the request (the `api-request` line, which the transcript reader does not keep), and the messages of a subagent gave 65 to 130 tok/s. `task_progress` is not used: its `total_tokens` holds the input tokens too. While a subagent works, the main agent runs its tool call, so the label names that tool.
7. **Sessions outside the Harness:** a Session with no Engine in the Harness draws each message of its transcript in the same way, and it is "busy" while its Session state is Running.
8. **Pulse line · all:** the sum of the lines of all Sessions of the PC. The label gives the number of busy Sessions, such as "2 busy". In a narrow Module, the label of each Pulse line Module shows only its name, such as `Pulse · all`, never a cut word.
9. **Rate:** the server half keeps the tokens of the last 30 s in steps of 0.25 s. The line shows the mean of 0.5 s at each step. Only complete steps count.
10. **The dot leads:** the dot at the right end of the line is the newest value, and the line ends in the dot in each frame: the line is the track of the dot. The number shows the value of the dot, and the label says what the Session does at the time of the dot. They follow the dot five times each second, so that you can read them, and when the dot stops, they have its last value. So the number, the dot, and the label agree, in the Modules and in the Pulse rail part. The output tokens of the [Activity line](session-view.md#activity-line) come from the same streamed characters and thinking estimates, so they grow while the line moves.
11. **Motion:** the line moves to the left at 30 ms for each pixel, 0.75 s behind the clock, and never past the newest data, so a late update makes the line wait. A thinking estimate draws forward from the time when it comes, so the end of the line does not fall toward 0 before the next estimate. The top of the scale is 60 tok/s, or the highest rate on the line, rounded up to the next round step (60, 100, 200, 300, 400, 600, 1000, and so on), in the Module and in the rail part, so the label changes only in calm steps. At its left end, the line fades out at its height. Before the 30 s of history, the line keeps the height of the first full step. Before the start of a Session that is younger than the history, it is 0. The line samples the rates at fixed points of time, on a grid of the 0.25 s steps, so a peak keeps its shape while it moves to the left. The clock of a phone or of another PC is often not the same as the clock of the PC that makes the data. So the window measures the difference from the times of the updates, and the line draws on the clock of the window. When the updates come at uneven times, the line stays up to 2.5 s more behind the clock, in place of stops.
12. **Size:** the Module has the layout of a system Module with its graph on ([System monitor](#system-monitor)): the label and the rate in the title row, and the line under them in the full width next to the icon box, on the grid of the graph. The grid has lines across and a line down every 2 s. The top of the scale shows at the top left, such as `60 tok/s`, under the faded start of the line, and a graph of 40 px or more also shows `0` at the bottom left. A label that takes more than 30% of the width does not show. A wider cell shows more time, and a taller cell draws a taller line.
13. **Cost:** the draw loop runs only while the Module shows, only while a part of the line is above 0, a mark shows, or a band shows, and only until it reaches the newest data. The server half sends new data every 0.25 s while a Session is busy, and for 30 s after its last event, so the bands move out. With `prefers-reduced-motion`, the line draws once at each data change, with no motion.
14. **Pulse rail part:** a chart of the last 30 s with both lines: this Session in amber and all Sessions in red, by default. Above the chart, each line has its name and its rate. The chart has a grid with the rate scale at the left in 4 steps and the time at the bottom every 5 s back from the dot. The header gives the word of each line: what this Session does, and the number of busy Sessions. The bands are those of the first line that shows. The word of a band stands in its own row above the lines, so it never lies over a line. It fills the height of the part, at least 150 px. It is off by default: turn it on in the strip of part toggles.
15. **Where the lines overlap:** the choice Overlap says what the Pulse rail part shows where the two lines meet (4 px or less apart, with a margin of 3 points on each side). "This Session first" (the default) draws the line of this Session on top, with its glow, and the line of all Sessions under it with no glow there. "All Sessions first" does the same with the line of all Sessions on top. "Show both" shows both lines there with no glow, so the glows do not add up to white and each line keeps its color. A line never has a hole: the line under the other line stays whole, so its drop to the other line and its rise from it show. The rule is the pure function `stretchesOf` in `extensions/pulse-line/draw.ts`.
16. **Lines:** the Pulse rail part shows the line of this Session, the line of all Sessions, or both (the default). The check items "This Session" and "All Sessions" turn each line on or off. At least one line stays on: the check item of the last line that is on is off. A line that is off shows no name and no rate, and the scale counts only the lines that show.
17. **Colors:** the line of this Session has one color, and the line of all Sessions has one color. Each color holds in the Pulse rail part, in the Pulse line Module (this Session), and in the Pulse line · all Module. The default colors are amber and red. A choice of 9 colors of the theme: Orange, Amber, Red, Pink, Violet, Blue, Teal, Green, and Lime. "Other color…" opens the Pulse part of Settings > Status line and rail, which has a field for a hex color (`#rrggbb`).
18. **Where the choices are:** the Module menu of the Pulse rail part has "Devices" when another PC is paired (item 20), the check items "This Session" and "All Sessions", "Overlap" with its 3 values, "Legend" with its 3 values, and "Color of This Session" and "Color of All Sessions" with the colors. The Module menu of each Pulse line Module has "Color" and the check item "Scale labels" (on by default) before the sizes. The one of Pulse line · all also has "Devices" at the top when another PC is paired. "Scale labels" shows or hides the labels of the scale of that Module. The Pulse part of Settings > Status line and rail has all of them, with the field for another color, but not "Devices" and "Scale labels". The `pulse-line` Extension keeps them in its settings (`lines`, `overlap`, `legend`, `sessionColor`, `allColor`, `sessionScale`, `allScale`, `pcs`, `allPcs`), with only the values that differ from the default.
19. **Legend:** the choice Legend says how the names and the rates above the chart of the Pulse rail part stand. "On separate lines" (the default) gives each line its own row, so nothing jumps. "On one line" keeps both on one row: in a narrow part, the word of the line is cut first, then the name of the line, and the rates always show. "On one line, wrap when it does not fit" puts the second entry under the first when the row is too narrow. A rate has digits of one width and a place of 10 characters (as `9999 tok/s`), so a change of the number moves nothing: the wrap depends only on the width of the part and the word of the line. The value of each Pulse line Module has the same fixed place, so its line does not change width.
20. **More than one PC:** with another PC paired, the line of all Sessions in the Pulse rail part follows the [Devices choice](devices-ui.md#devices-choice): one line for each picked PC, in the color of the PC. The names above the chart are then This Session and each PC, with the icon, the name, the number of busy Sessions, and the rate of the PC. "On one line" wraps then, and "Color of All Sessions" is off, because each line has the color of its PC. When only one picked PC gives its numbers, the chart shows all its Sessions in one line with the color of All Sessions. A PC that is off, or that does not share its stats, has no line: a row says why, such as "travel-laptop is offline". The updates of another PC come at most once a second, so the chart then draws 0.75 s more behind the clock, and all lines stay smooth and on one time. While "All Sessions" is off, the part asks no other PC, and "Devices" is off with the reason "Show All Sessions first". Pulse line · all in the status line has its own Devices choice, with the PC of the Session as its default. With more than one PC, it shows one rate and one line for each PC, its label gets short ("All"), and its "Color" is off. The Pulse line Module has no choice, because it shows the Session.

### System monitor

The `system-monitor` Extension gives 5 Modules for the status line and 5 Modules for the Session rail: CPU, RAM, GPU, Network, and Disk. They show the numbers of this PC, or of the PCs that you pick (item 15). The numbers come from the system sampler of the engine server, one sample each second ([System sampler](architecture.md#system-sampler)).

1. **Names:** the RAM Module is not called Memory, because the Memory Module of the status line already has that name.
2. **Colors:** each part has one color, the same in the status line and the rail: CPU blue (`--chart-1`), RAM violet (`--model-5`), GPU green (`--green`), Network teal (`--model-4`) for received and pink (`--model-7`) for sent, and Disk lime (`--lime`), by default. No default color of a part is the default color of another graph of a Module, also not of the two Pulse lines. The menu of each system Module, in the status line and in the rail, has "Color" with the same choice of colors as the Pulse line ([Pulse line](#pulse-line) item 17), and "Other color…" opens the System monitor part of Settings > Status line and rail, which has a field for a hex color for each part. The color of a part holds in its status line Module and its rail panel: the graph, the core bars and core graphs, the In use part of the RAM bar, the bars of the GPU and of the volumes, and the Received line of the Network. The sent line of the Network stays pink.
3. **Status line values:** CPU `23%`. RAM: in use and total, in GB (1024-based). GPU: the use and the dedicated memory in use. Network: received (↓) and sent (↑) per second. Disk: the active time, then read (R) and write (W) per second. Rates are in B/s, kB/s, MB/s, and GB/s (1000-based). Each value keeps its place, so the Module does not shake when a number changes. The free room stands between two values, never inside one.
4. **Devices:** the GPU Module shows the GPU with the most dedicated memory. The Network Module shows the sum of the hardware adapters (all adapters when none is hardware), so a VPN tunnel does not count twice. The Disk Module shows the active time of the busiest disk and the sum of the rates of all disks. The Module menu item "GPU", "Adapter", or "Disk" picks one of them. Its list comes from the PC when the menu opens. The pick is for this PC, so the item is not there while the Module shows only another PC, and it says "GPU of this PC" while the Module shows more than one.
5. **Larger sizes:** a wide or tall Module adds the next facts to its label: the speed and the temperature of the CPU, the percent of RAM in use, the name and the temperature of the GPU, the names of the adapters, or the name of the disk. A tall Module with its graph off shows the value larger.
6. **History graph:** the Module menu has History graph (on by default) and Range: 10 s, 30 s, 1 min (the default), 5 min, 15 min, 30 min, and 60 min. With the graph on, the value goes into the title row after the label, in a smaller size, and the graph takes the full width under the title row, next to the icon box. In a narrow cell the value wins over the label: the label is cut first, and it hides when fewer than about three letters would show (the icon box and the hover still name the Module). When the whole value does not fit, the Module shows a short form: RAM `12.4/31.9G`, then the percent; GPU the percent; Network both short rates `↓1.8M ↑15M`, then the larger one; Disk `66% R4.0M W262M`, then the percent; Pulse `346 t/s`, then the number. The form follows from the width of the cell and the longest text that the form can have, so a change of the digits never changes the form. Only the shortest form is cut with an ellipsis. The hover shows the whole value. With the graph off, the value under the label takes a short form by the same rule. The Context Module of the status line hides its meter and shows only the percent when the cell has no room for both. With the graph off, the Module has the look of the other status line Modules: the label, and the value under it. The Pulse line Modules have the layout with the graph. The Network graph has both lines.
7. **Grid and scale:** each history graph, in the status line and in the rail, has a faint grid behind the line: lines across at the half (in a graph under 40 px high) or at each quarter, and lines down at a round step of time (such as 15 s at a range of 1 min), at least 48 px apart. The top of the scale shows at the top left: `100%` for the CPU, the GPU, and the disk, the total in GB for RAM, and for the Network a round rate (1, 2, 2.5, or 5 times a power of ten) that follows the highest value of the range, so it changes only in steps. A graph of 40 px or more also shows `0` at the bottom left. In the rail, the top label also names the range, such as `100% · 1 min`, when it fits. The labels lie over the line with a thin edge of the color of the Module, so the line does not hide them. A label that takes more than 30% of the width of the graph does not show, so a narrow graph keeps its line. The Module menu item Scale labels (off by default) shows or hides the labels of a status line graph. The grid stays. The grid and the labels draw once, on their own still canvas, at each change of the size or of the scale, so they add no work to each frame of the line.
8. **Hover:** a few lines of details, such as the name of the CPU, its speed, the counts of processes, threads, and handles, and the up time.
9. **Rail panels:** each rail Module is one panel. Its header shows the main value. Its first line shows the main value large and the name of the device. Its Module menu ([Edit the status line and the rail](#edit-the-status-line-and-the-rail)) has the choices of the panel: History graph (on by default), Range, for the CPU, Cores, and Color.
   - **CPU:** the history graph, the cores (Cores: Bars, one bar for each logical processor in rows of the same length, the default; Graphs, one small history graph for each; or Off), the speed, the base speed, the temperature when a source gives it, the cores and logical processors, the counts of processes, threads, and handles, the up time, and the five process names with the most CPU use.
   - **RAM:** in use and total with the percent, the history graph, one bar of In use, Modified, Standby, and Free, the facts (available, committed, cached, the paged and non-paged pools, the page file), and the five process names with the most memory (private working set).
   - **GPU:** one block for each GPU, the one with the most dedicated memory first: the history graph, the use of each engine type (3D, Copy, Video Decode, Video Encode, and each other engine that works), bars of the dedicated and the shared memory, the temperature, and, for an NVIDIA GPU, the fan, the power, and the clocks.
   - **Network:** one block for each adapter that is up, the hardware adapters first: received and sent now, one graph with both lines and the value of its top line, the adapter, the link speed, the IPv4 address, the bytes since the start of the sampler, and whether it is hardware.
   - **Disk:** one history graph of the active time of the busiest disk, and one block for each physical disk: its name, its active time, and its volumes, each with the free space and a bar of its used space. A volume with little free space has a warning color: amber under 10% of its size (or under 100 GB, when that is less), and red under 5% (or under 20 GB). When a volume is red, the name of the Disk Module in the status line is red too, and its hover text names the volume and its free space. The open block also has the history graph of that disk, the read and write rates, the response time, and the kind (SSD or HDD, and the bus).
10. **Folds:** a click on the name line of a block folds it to that line. The folds stay across restarts. A network adapter that is virtual or a tunnel starts folded, so a PC with many virtual adapters has a short Network panel. Its name line still shows its rates, and a click opens it. With more than one disk, each disk starts folded: its name line and its volumes show, so the panel fits in the rail. Each GPU after the first one also starts folded.
11. **Where the choices are:** the `system-monitor` Extension keeps them in its settings (`bottom` and `rail`, with the choices of each part, such as `pcs`, `folded`, and `cpuColor`, `memoryColor`, `gpuColor`, `networkColor`, and `diskColor`), with only the values that differ from the default.
12. **Draw:** the graphs draw on a canvas, only while they show: a collapsed panel, a graph out of view, and a hidden window draw nothing. The line moves smoothly, one and a half buckets behind the clock. A long range redraws only when the line moves by one pixel. A graph of the status line redraws at most 150 times over its range, so a wide graph costs no more frames than a graph of 150 px. With `prefers-reduced-motion`, a graph moves in steps of one sample.
13. **Wait:** until the first sample comes, a Module shows the wait, not a zero. While the engine server starts again, such as at an update, each Module keeps its last numbers until the next sample, so the rail does not jump. When the sampler fails, the Module shows a dash and the hover gives the error.
14. **Cost:** the sampler runs only while a system Module shows in a window ([System core service](architecture.md#system-core-service)). A rail Module that shows another PC also runs the sampler of that PC, only while you can see the Module.
15. **More than one PC:** with another PC paired, each Module follows its own [Devices choice](devices-ui.md#devices-choice): all PCs by default in the rail, and the PC of the Session by default in the status line. There, a Module shows one value and one line for each PC. The next items are for the rail.
   - **Two or more PCs that give their numbers:** a tile for each PC with its icon, its name, its main value, and one fact (the name of the CPU or the GPU, the RAM in use of the total, the sent rate, or the rates of the disks). Under the tiles is one history graph with one line for each PC, in the color of the PC. The Network has two graphs, Received and Sent. RAM is in percent, so a PC with 16 GB and one with 64 GB fit in one graph. Under the graph is a block for each PC with its whole panel. The block of this PC starts open and the others start folded, and the folds of each PC stay.
   - **One PC:** when you pick one PC, or when only one of them gives its numbers, the panel looks as with no other PC paired. The head shows the icon of the one that you picked.
   - **A PC that is off, or that does not share its stats:** a line at the end of the panel says why, and the others stay.
   - **The time:** the other PC sends at most one update per second. The graph shows each value at its own time, on the clock of the window, so two PCs with different clocks still fit in one graph.
   - **A collapsed Module:** its header shows one value for each picked PC, with its icon.

### Formats

- Token numbers use the ccstatusline format: under 1000 a whole number, then `x.xk`, and from 999,950 `x.xM`.
- The context window in the value has no decimal on k (`93k / 1M`).
- Memory: G with one decimal. Cost: `$` with two decimals. Limits: a whole percent. Context: one decimal.
- Times: `Nd Nh Nm`, rounded down, with the zero parts left out, such as `2h 56m` and `2d 6h 26m`. The Session clock shows seconds in its first minute.
- **A narrow Module:** no number shows an ellipsis. The Module gives up its small things in this order: the icon (under 120 px), the extra parts of the label, and then the long form of the value (`120.50` becomes `121`, `12.4 / 31.9 GB` becomes `39%`). The Git Module cuts and then hides the branch, and keeps the counts. The hover gives the full text.

### Clicks and hover

| Module | Click | Hover |
|---|---|---|
| Session | The pen renames the Session (`renameSession`). The pen is off while the Tab is read-only. The folder opens the [Path menu](#path-menu). | The full name and path |
| Git | Opens the Git page at the Repo and the worktree where the Session runs, in the Local Changes view ([Git page](git.md#place)). While the `git` Extension is off, it opens the Uncommitted diff in the Diff pane, through a command of the `diff-review` Extension ([Diff pane](session-view.md#diff-pane)). | The full text |
| 5-hour, Weekly, Fable | Opens the Stats page | The "as of" time of the reading, the reset time, and the burn forecast. With no reading, "No reading yet", or the time of the last failed try of the `/usage` run. While no 5-hour limit applies, the 5-hour Module shows "No limit", and the hover gives the time of the usage check that showed it ([Limit readings](search-and-stats.md#limit-readings)). |
| Context | Shows the Context Module of the Session rail: the rail shows, the Module opens, and the rail scrolls to it | The full text |
| Cost | Opens the Stats page | "at API prices" |
| Tokens | Opens the Stats page | The full text |
| Model, Memory, Session clock | - | The full text |
| Words, Characters | Opens the Stats page | The label, and the words and characters of You, Claude, and Total |
| CPU, RAM, GPU, Network, Disk | Shows the Module of the same name in the Session rail | The details ([System monitor](#system-monitor)) |
| Pulse line, Pulse line · all | Shows the Pulse in the Session rail | Three short lines at most: what the rate counts, what a mark is, and what the word of the label says |

- If the Tab shows a page, a click on Context, or on Git while the `git` Extension is off, first shows the Session view.
- A click that needs an Extension does nothing while that Extension is off: Git needs `git` or `diff-review`, 5-hour, Weekly, Fable, Cost, Tokens, Words, and Characters need `stats`, and Context needs `session-rail`.

### Module sizes

1. The Module menu of each status line Module has 4 sizes, as check items: "1×1" (one slot), "2×1 (wide)" (2 columns, 1 row), "1×2 (tall)" (1 column, 2 rows), and "2×2 (wide and tall)". The default size has "(default)" after its name. All Modules of the `status-line` Extension are 1×1 by default.
2. The size applies to all Tabs and survives restarts. It lives in `settings.json` (`moduleSizes`), with only the sizes that differ from the default. The "Status line and rail" section of the Settings page has one Reset for all Module sizes.
3. The grid places the Modules of each row in the order of that row, from the left. A Module goes to the first free place in its row, at or after the end of the Module before it, where all its slots are free. A tall Module (1×2, 2×2) is in the upper row of the two rows that it takes. The row below places its Modules around it. A tall Module does not fit in the last row. With one row, a tall Module shows one slot high and keeps its size.
4. When a new size does not fit in the place of the Module, the Module moves to the nearest place in the rows where it fits and no other Module goes out. If no such place exists, it goes to the nearest place where it fits, and a Module after it that then does not fit goes to the "Add module" list.
5. The rule is in the frame of the status line, so it works for each Module with the place `status-line`, also for a Module of another Extension. The component of the Module gets its size in its `size` prop.
6. A larger Module uses the space. A wide Module shows more of its text. In a tall Module, the label and the value can take 2 lines each, and the value is larger.

### Rows of the status line

1. The status line has 1 to 8 rows, 2 by default. The height of the status line follows the number of rows.
2. The Module menu and the menu of an empty slot have "Add a row above", "Add a row below", and "Remove this row". A click on an empty slot or a right-click opens the menu of the slot. With 8 rows, the two Add items are off. With one row, "Remove this row" is off: the status line button hides the status line.
3. A new row is empty. The other rows keep their Modules.
4. When you remove a row, its Modules move, in their order, to the free slots of the rows that stay: the nearest row first, the row above before the row below, then the rows further out. A tall Module needs free slots in two rows. A Module that gets no free slot in any row leaves the status line, and "Add a module" lists it again.
5. The "Status line and rail" section of the Settings page has "Rows of the status line" (`statusLineRows`). A smaller number removes rows from the last row up, with the same rule. The rule applies when the status line shows, so a larger number again before the next change of the layout brings the Modules back.
6. The status line takes at most 40% of the height of the window, so the chat and the Prompt box keep their room in a low window. When its rows need more height, the status line scrolls.

### Low window

1. A window that is less than 1000 px high shows the status line as one row of 28 px, so the chat keeps its height on a laptop. In a higher window, all rows come back. The layout, the rows, and the sizes of the Modules do not change.
2. The low row shows each Module in a short form: its value, and its name when the value alone does not say what it is. The Modules of the Session stand at the left. The Modules with the same value in each Tab (the PC, the limits of the plan, and all Sessions together) stand at the right, so they do not move when you change the Tab. Each group keeps the order of the layout, and the right group takes at most 45% of the row. Only a long Session name and a long branch name are cut, and their hover text gives them in full. A long branch name loses the part before its last slash first, such as `feat…/clock`, so the part that tells the branch stays. The branch keeps room for at least six characters, and the counts of the changed lines are never cut: when the row is too narrow, a Module more goes to the list of all Modules. When the Modules of a group do not fit, the group takes its tight form first: less room between the Modules, no bars, no lines of Pulse, and short texts ("66 · 92" in place of "Me 66 · All 92"). So a laptop window shows all values. The right group is tight when its wide form needs more than 40% of the row, so its form does not change with the Tab. A group goes back to its wide form only when that form has 40 px to spare, so a value that grows does not change the form again and again. A Module that has no room in the tight form too, or that has no value, is not in the row: the last Modules leave first. Only the Context of a Session keeps its place before its first value and shows "—", so the Modules after it do not move at the first reply. The name of the Session and the branch take the free room of the row, and they are cut only when the row has none. The name of a Module stands before its value, and a value that grows keeps room for its longest usual text, so the Modules beside it do not move while a Turn runs.
3. The arrow button at the right end opens all rows above the low row, with each Module and each action as in a high window. A click in another place, the arrow button, and Esc close them.
4. The click and the hover text of a Module are the same as in a high window. A right-click opens the menu with the options of the Module, "Show all rows", and "Always show all rows".
5. "Always show all rows" turns off the setting "One low status line in a low window" (`statusLineLow`) in the "Status line and rail" section of the Settings page. With the setting off, each window shows all rows.
6. The component of a Module gets `low: true` in its `size` prop in the low row. A Module that marks its part with `data-none` has no value. A Module with `everywhere: true` stands at the right. In the tight form, a part with the class `status-wide` hides, and a part with the class `status-tight` shows.
7. At the start of the window, the Modules of the Session show together, in one step, when each of them has its data, and after 2 seconds at the latest. So no value moves when the next one comes. The same holds for a new Session: its values show together when its name and its branch are known, and after 600 ms at the latest. A Session that this window showed before does not wait.

### Module options

1. A status line Module can declare Module options. Each option has a name and a list of values. The first value is the default.
2. The Module menu shows each option with one value as one item with its name and its value. A click on it shows its values under it, with a check mark at the value that the Module shows. A click on a value picks it and closes the menu. Remove comes after the options, in the same menu.
3. An option can be a set of toggles (`multi`). Then each value is its own check item in the Module menu, and all values that are on show at the same time. By default, all values are on, unless the option gives its own default (`default`): the Count of Words and Characters has Mine and Total on. A click turns one value on or off and closes the menu. At least one value stays on: the check item of the last value that is on is off.
4. The choice applies to all Tabs and survives restarts. It lives in `settings.json` (`moduleOptions`), with only the values that differ from the default. The "Status line and rail" section of the Settings page has one Reset for all Module options ([Settings](settings-and-keys.md#settings)).
5. Words and Characters declare one option with toggles, Count: Mine, Claude's, and Total ([Counting rules](search-and-stats.md#counting-rules)). All three fit in one slot: the label holds the short names (`Words · Me/Claude/All`, and `Chars` for Characters), and the value holds the numbers in the same order (`1.2k · 34.0k · 35.2k`). With one count on, the Module shows the count with its unit, such as `3 words`, and the label names the count, such as `Words · Mine`. With only Total on, the label is only the name of the Module. A value of the older single-choice option (`all`, `mine`, or `claude`) still works.
6. In the contract, a Module gives `options` (`id`, `title`, `values`, and `multi` for toggles), and its component gets the picked values in its `options` prop. For toggles, the value is the IDs that are on, joined with commas, such as `mine,all` ([Code layout](architecture.md#code-layout)).
7. A Module or a rail part can give `pcs`: the core then puts "Devices" at the top of its menu, with the [Devices choice](devices-ui.md#devices-choice). It shows the icons of the picked PCs in the head of a rail Module, and it sets the choice of the whole status line or the whole rail. A Module can also give `menu(props)`: menu entries that the Module menu shows after the options and before the sizes. The core calls it when the menu opens, so it reads the settings of its Extension with `api.getSetting`. The Pulse line Modules use it for their color ([Pulse line](#pulse-line)).

### Edit the status line and the rail

1. Drag a Module to move it. In the rail, the title of a Module or of a rail part is the grip. In the status line, the whole Module is the grip. A text field does not start a drag, and in the rail the body of a Module and the Map do not start a drag.
2. The drag starts after 4 px of movement. A shorter press stays a click, and the click after a drag does nothing.
3. While you drag, a copy of the Module follows the pointer. It has the size and the look of the Module, it is a little transparent, and it has a soft shadow. It stays under the pointer at each window zoom and each panel zoom.
4. In the status line, the Module leaves an empty slot of its size. The slot moves to the place where the Module would land and shows the accent color there. The other Modules slide to make room. The place comes from the pointer against the middle of each Module, so it does not flicker on a border. A place in the row under the pointer comes first, so a drag into an empty row lands at the left end of that row. In the rail, the Module stays in its place, dimmed, and a drop preview shows where it lands ([Rows and columns](#rows-and-columns)).
5. A rail column scrolls by itself when the pointer is near its top or bottom edge.
6. Esc or a right-click stops the drag and puts all back, and then the release of the button does nothing: no Module folds, and no menu opens. A drop outside the rail or the status line changes nothing. The drag selects no text.
7. A right-click on a Module opens its menu, the Module menu. In the rail, the ⋯ button at the right end of the head of each Module and rail part opens the same menu, so it also works with a finger. In the status line, it has the Module options of the Module, then the menu items that the Module gives itself, then the sizes, then the row items, then Remove ([Module options](#module-options), [Module sizes](#module-sizes)). In the rail, it has:
   - The entries that the Module or the rail part gives itself (`menu` of the contract), such as its views.
   - Fold or Unfold, and Fold all or Unfold all. "Reset the height" for a rail part that has a height.
   - "Scroll bar of this column" ([Scroll bars](#scroll-bars)) and "Add module", which adds the pick at the end of the column. A right-click on the free space of a column opens a menu with these two.
   - On a touch screen, "Arrange…", also in the menus of the status line. It opens a list that moves, hides, and shows the Modules with a finger ([Status line and Arrange](phone-ui.md#status-line-and-arrange)).
   - Remove.
8. "Add module" lists the Modules that you removed. In the status line, the empty slots show "Add a module". In the rail, each column ends with an "Add module" button while something can be added, also when the rail is empty. Its menu lists the Modules and, in a second group, the rail parts that are in no column, and the pick goes to the end of that column. A rail part has the same head and the same menu as a Module.
4. Each row of the status line is its own list. When a Module leaves a row, the Modules right of it in that row move left, and the other rows do not change. The empty slots are at the right end of each row. "Add a module" in an empty slot adds the Module at the end of the row of that slot. A drag moves a Module in its row or to another row, also to an empty row, but not to a place where another Module goes out. A Module that does not fit in the free slots of its row stays in the "Add module" list.
5. The layout applies to all Tabs and survives restarts. It lives in `settings.json`. For the status line, `statusLine` is one list with `|` between two rows, and `statusLineRows` is the number of rows. An older list with no `|` keeps the row where each Module showed in the two rows, and the next change saves it with the `|`. An older build ignores `statusLineRows`, keeps the first `|`, and puts the Modules of the rows below it into its second row, so it still starts with the new list. The "Status line and rail" section of the Settings page has a Reset for each layout.
6. The frames of the status line and the Session rail are core. Their Modules come from the `status-line` and `session-rail` Extensions, and an Extension that is off hides its Modules. New kinds of Module come from code edits (brief item 6), and later from the plugin API ([Code layout](architecture.md#code-layout)).

Sources: [#20](https://github.com/HaroldasKogstas/Harness/issues/20) (with the comments of #27, #26, and #21), [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#22](https://github.com/HaroldasKogstas/Harness/issues/22), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0006](../../adr/0006-core-extensions-and-builds.md), [GLOSSARY.md](../../../GLOSSARY.md) (Status line, Module).

## Session rail

The Session rail is the stack of Modules on the right of the chat. It shows facts about the Session that the Tab shows.

### Frame

1. The rail sits right of the chat column, or right of the Diff pane while it is open. By default it is 304 px wide for each column that shows, with 10 px between columns, and in a smaller window it gives way, so that the chat keeps 640 px ([Narrow window](#window-layout)). The scroll bar of its last column is in the padding of the window, so its Modules end on the line of the status line. Drag its left edge to set the width: at least 240 px, and at most the width that leaves 360 px for the chat column and the Diff pane ([Resize](#window-layout)). The side store keeps the width.
2. The rail button at the right end of the Tab strip, left of the window buttons, and Ctrl+Shift+] hide or show the whole rail. It mirrors the Sidebar button. Each window keeps two show states of the rail: one for a page and one for a Session. While each Tab group of the window shows a page, such as the Settings page, the Stats page, or the Git page, the button, the key, and the rail follow the page state. While a Tab group shows a Session, the New Session page, or a Terminal Tab, they follow the Session state. So a hide of the rail on a page does not hide it on your Sessions. A click that opens a part of the rail, such as the CPU slot of the status line, shows the rail in the state that applies: also on a page. The page state is hidden at first, so a page has the whole width until you show the rail there. The button shows the state that applies to the Tab in focus. The side store keeps both states, for each window (`rail_state` and `tab_windows`; a state from before this rule reads as hidden for a page). A hidden rail keeps its layout.
3. Each Module and each rail part has the same head: the title with a chevron, the header value, and the ⋯ button of its menu. A click on the title collapses the element, and a second click opens it. Alt+click on a title collapses all of them. When all of them are collapsed, Alt+click opens them all. The side store keeps the collapsed elements.
4. The rail hides itself when the chat column or the page would be narrower than 640 px with the rail at its narrowest width (240 px), and, with more than one Tab group, when a Tab group of a row would be narrower than 480 px. It comes back when the window has room. Before it hides, it gets narrower than its stored width, and its columns stack ([Narrow window](#window-layout)).
   - **Overlay:** while the rail hides itself, the rail button and Ctrl+Shift+] open the rail as an overlay at the right side of the main area, over the chat. By default the overlay is one rail column wide (304 px), and the chat keeps at least 40% of the main area and at least 200 px in view. Drag the left edge of the overlay to make it wider, until the chat keeps 200 px. A double-click on the edge sets the default again. The side store keeps the overlay width apart from the width of the docked rail. While the overlay is too narrow for the rail columns side by side (240 px for each column), the columns stack into one column that scrolls. The rail button, Ctrl+Shift+], and Esc close it. The rail button shows whether the rail is open: pressed while the rail shows side by side or as the overlay. With more than one Tab group, the overlay shows at the right side of the Tab groups, under the row of the Tab strips. `/context`, `/mcp`, `/tasks`, and the Context Module of the status line open the overlay too. The overlay does not change the stored show state of the rail, and it closes when the window has room again.
5. The rail can show with each kind of Tab: a Session, the New Session page, a page such as the Git page, and a Terminal Tab (by the show state of item 2). It shows the Session of the active Tab. With no Session, each Module and rail part that needs a Session shows its empty state, and the parts that do not need one, such as the system Modules and the Pulse, work.
6. A Module or a rail part with nothing to show is only its header, with one gray word at the right, in the same words everywhere: "no Session", "not running" (the Session does not run here), "none", "none yet", "no Turn yet", and "none live" (Flow, which keeps its buttons). So an empty box never takes the room of a full one. One exception: when the last live Session ends while the Tab stays in view, the Flow keeps its height and says "No Session is live now." until the Tab changes, so the Modules below it do not jump at the end and at the start of each Turn. The other Modules move to their new place in the one move of the [Session change](#motion). The chevron of a collapsed Module points to the right, so it does not look like an empty one. In code, the Module gives one element with `data-none` and the word.
7. Each column scrolls on its own when its Modules do not fit ([Rows and columns](#rows-and-columns)).
8. The edit rules are in [Edit the status line and the rail](#edit-the-status-line-and-the-rail).
9. **No jump:** the Modules below a Module do not move while it waits for its data. For 1.5 s after the rail shows, each Module keeps at least the height that it had before (`localStorage` keeps it), and the window starts with the panel widths, the hidden panels, and the number of rail columns that it had at its last run. The same holds when the data of a new Session comes late. A Module that has nothing to show is only its header (item 6).

### Rows and columns

1. The rail layout is a tree. A split holds rows or columns, and a split can hold another split, to any depth. A leaf is one Module or one rail part. So a row can hold columns, a column can hold rows, and so on.
2. By default the rail has two columns: the Timeline, the Pulse, the Map, RAM, and Network on the left, and the other Modules on the right in their default order.
3. Drag a Module by its title. Drop zones show while you drag:
   - **On a Module:** the left or the right quarter of a Module puts the dragged Module left or right of it. In a column, the two share the place of that Module in two equal halves. In a row, the dragged Module gets the same width weight as that Module, so a run of drops gives columns of the same width. The upper or the lower half puts it above or below the Module.
   - **On an edge of the rail:** a drop strip shows at each of the four edges. The top or the bottom strip makes a full-width row at the top or the bottom of the rail. The left or the right strip makes a full-height column at that edge.
   - A drop preview in the accent color shows the place before you release: the half of the target Module, or a band at the edge of the rail. It has the look of the drop preview of the Tab groups. The layout does not move while you drag.
   - Esc stops the drag. A drop that changes nothing, or a drop outside the rail, changes nothing.
4. When a Module leaves its split, the split closes up: a split with one child becomes that child, and a split inside a split of the same direction joins it.
5. The rail has at most 6 columns side by side. A drop that makes more does not show its preview, and the left and right strips do not show at 6 columns.
6. **Widths:** drag the border between two neighbors in a row to share their width. Each column keeps at least 160 px. The border has the look and the keys of the other resize edges, and a double-click makes the two neighbors equal. The left edge of the rail still sets the width of the whole rail.
7. **Heights:** the top split fills the rail. A column with a known height, such as each column of the top row or the top column itself, scrolls on its own when its Modules do not fit. In such a column, each Module keeps its own height, and each row takes the free height that is left: from its natural height, the rows shrink in proportion, to at least 160 px, and the column scrolls when even that does not fit. A row that is the first part of such a column keeps at least half of its height, so the top row stays large when you drop tall full-width Modules under it. Each column of such a row scrolls on its own. Drag the edge under a row to give it a fixed height, and double-click the edge to let it take the free height again. A row inside a column with no known height has its natural height: the height of its tallest column. A rail part with a height edge keeps that edge.
8. **Narrow rail:** while the rail is too narrow for its columns side by side (240 px for each column on average), all rows stack into one column that scrolls. The border between two columns still lets one column go down to 160 px.
9. A split with nothing to show takes no space: for example a column that holds only a Module of an Extension that is off. It comes back when one of its elements shows again. A rail with nothing to show keeps one column with "Add module".
10. "Add module" at the end of a column adds the pick at the end of that column. While the rail is too narrow for its columns and shows them as one, one "Add module" stands at its end. `/context` and the other routes put a Module that is in no column at the end of the last column: from the top split, the last child of each row, down to the first column.
11. `settings.json` keeps the tree (`railTree`), with the widths of each row and the fixed heights of the rows. While `railTree` is not set, the rail reads the older list of columns (`railLayout`) as one row of columns, with the column widths of the side store. The first change of the layout writes `railTree`, and the rail never writes `railLayout` again. An older build ignores `railTree` and still starts: it shows `railLayout`, as it was before the first change. A flat `railLayout` of an older build becomes the right column, with the Map in a new left column.

### Rail parts

1. An Extension can give a rail part. A rail part is one more element of a column, as a Module is, and it is added and removed in the same way: "Add module" lists the rail parts that are in no column next to the Modules that are in no column, and the menu of a rail part that shows has Remove ([Edit the status line and the rail](#edit-the-status-line-and-the-rail)). The top row has no buttons for the rail parts.
2. The default layout has the Timeline, the Pulse, the Map, and Flow. Radar and Usage are not in it: add them with "Add module".
3. The layout in `settings.json` (`railTree`, or `railLayout` while `railTree` is not set) holds what shows. A rail part or a Module that is in no column does not show.
4. A rail part shows the Session of the active Tab.
5. **From an older build:** an older build kept the switches "Info" (all Modules) and one switch for each rail part in the side store, and kept all parts in the layout. The first start of the new build changes this one time, so the rail shows what it showed: with Info off, the Modules leave the layout; a part that was off leaves the layout; a column that has nothing left goes away. The side store then marks the rail as changed (`parts_in_layout`). An older build that runs on the newer side store still reads its switches.
6. `/context`, `/mcp`, `/tasks`, and a click on the Context Module of the status line show the rail with this Module in view, one time for each command; on the phone, the Session panel opens with the Module at the top. When the Module is in no column, it goes to the end of the last column.
9. **Height drag:** Flow, Radar, the Pulse, and the Timeline have a handle at their lower edge. Drag it to set the height of the part. Each part has a minimum and a maximum height, and the column scrolls when its parts do not fit. A double-click on the handle sets the default height again. The side store keeps the height of each part. The charts of Flow, Radar, and the Pulse fill the height. The Timeline has the height of its content until you drag. In a taller part, the lines of the grid and the share bar fill the height, and its rows grow up to three times their height; the bars get no thicker than 28 px. In a lower part, the rows of its lanes shrink to 75% of their height first, a Subagent row keeps its height, and then its content scrolls. Each scroll box of the rail (a column, the stacked columns, and the content of a part) keeps the room of its scrollbar at all times (`scrollbar-gutter: stable`). So a scrollbar that shows or goes never changes the width of the content, and a part whose height follows its width, such as the legend of the Timeline that wraps, cannot resize in a loop. User feedback, 2026-11-27: the Timeline switched a few times a second between a layout with a scrollbar and one with none.

### Modules in v1

| Module | Header value |
|---|---|
| Context | The length and the window, such as `93k / 1M`, only while the Module is collapsed: an open Module shows them in its first line |
| Environment | - |
| MCP servers | `3 on`, or `1 to fix` when a server failed or needs sign-in |
| Background tasks | `1 running` |
| Outputs | The number of files |
| CPU, RAM, GPU, Network, Disk | The main value, such as `23%`, only while the Module is collapsed: an open Module shows it large in its first line. With more than one PC, one value for each PC ([System monitor](#system-monitor)). |

- The default order of the right column: Context, MCP servers, Flow, Environment, Outputs, Background tasks, CPU, GPU, and Disk. The "Add module" spot follows them. RAM and Network are at the end of the left column.
- v1 has no Changes Module: the diff chip in the chat header opens the diff ([Diff pane](session-view.md#diff-pane)).
- The Servers Module waits for the Browser pane (Later).

### Context

1. It works as in the Claude app.
2. The first line shows the percent used large, with the length and the window, such as `102k of 400k`. Under it, a thin bar across the Module shows the percent used, with the accent gradient of the Limit bars. Under the bar: the free space, the percent of usable, and the compact buffer, such as `874k free`, `9.6% of 967k usable`, and `33k compact buffer`. The bar and these numbers follow the last reply, as the header does, also while a Turn runs. A context that is larger than its window shows `0 free`.
3. Under it: the breakdown by category, with a color dot, the tokens, and the percent for each category; the deferred rows; and lists that open out for each MCP tool, memory file, skill, and agent.
   - **List sort:** the breakdown sorts by Category, Tokens, and Share. Each list that opens out sorts by Name and Tokens. With no sort, the breakdown shows the used rows, then the deferred rows ([Lists](#lists)).
4. A memory file row opens the [Path menu](#path-menu).
5. Data: `getContextUsage()` with full detail, at each turn end, when the Module opens, and when an Engine starts. Its token-count requests are not billed.
6. `/context` and a click on the Context Module of the status line show the rail, open this Module, and scroll the rail to it ([Prompt box](session-view.md#prompt-box)).
7. **Auto-compact window:** a row under the bar names the point where the Session compacts, such as "Compacts at 967k", and at its right end the Auto-compact window of the Session: a chip with the value and "default" or "this Session". A click on the chip opens the same menu as the chip of the Prompt row ([Auto-compact window](session-view.md#auto-compact-window)). The bar, the free space, the percent of usable, and the compact buffer come from the Engine, so they follow the window in force.

| Category | Dot color |
|---|---|
| MCP tools | `#3987e5` |
| System tools | `#d95926` |
| Messages | `#199e70` |
| Memory files | `#c98500` |
| System prompt | `#8d8a84` |
| Skills | `#6c6a66` |
| MCP instructions | `#55534f` |
| Autocompact buffer | `#403e3b` |
| Free space | A ring of `#3d3d3d` |
| Other categories | Muted greys |

### Environment

1. The PC of the Session, with the computer name.
2. The Project folder, with its path in faint text.
3. The extra folders.
4. The branch, with `main worktree` or the name of the worktree in faint text.
5. Each path opens the [Path menu](#path-menu).
6. When an Engine runs, the Module also shows the Engine version ([Engine](architecture.md#engine)).

### MCP servers

1. Each server is a chip with a status dot, its name, and its tool count.
2. The status dot: green `#78c18f` for connected, faint for pending, red `#e6554f` for failed, the accent `#f5733b` for needs sign-in, and a hollow ring for off.
3. Each server that failed or needs sign-in also has a row under the chips: its name, the reason, and a button (Reconnect or Sign in).
4. A click on a chip opens a menu:
   - **Reconnect:** `reconnectMcpServer()`.
   - **Turn off** or **Turn on:** `toggleMcpServer()`, as `/mcp` does.
   - **Sign in,** for a server that needs it: a new Terminal of the terminal pane runs `claude mcp login <server>`. When the command succeeds, its Terminal closes, and the Harness reconnects the server with `reconnectMcpServer()`. When it fails, the Terminal stays open with the output ([Terminal pane](session-view.md#terminal-pane)).
5. Data: `mcpServerStatus()`, with the states `connected`, `pending`, `failed`, `needs-auth`, and `disabled`.

### Background tasks

1. Each running shell, subagent, workflow, monitor, and loop has a row: a live dot, its name, its run time, and Stop (`stopTask()`). The time when a loop runs next is on the [Later list](scope.md#later-list).
2. The SDK sends no start time, so the Harness records the start time of each task in the side store.
3. "N finished" opens out to the finished tasks, each with its result and its run time.
4. A click on a task opens it in place:
   - Shells and monitors show their last 8 KiB of output, live (`get_task_output`).
   - Subagents and workflows show their last tool and their summary (`task_progress`).
   - "Open output file" opens the [Path menu](#path-menu) of the task's `output_file`.
5. Data: `background_tasks_changed` and the `task_*` messages.
6. `/tasks` shows the rail, opens this Module, and scrolls the rail to it ([Prompt box](session-view.md#prompt-box)).

### Outputs

1. The files that Claude wrote (`Write`), sent (`SendUserFile`, in Claude app Sessions), or linked in a reply, newest first.
2. 5 rows show, then "N more", up to 50 rows. "Show fewer" goes back to 5 rows.
3. A file inside the git repo of the Project shows only if it is a document or a media file: md, txt, pdf, docx, xlsx, pptx, csv, tsv, html, png, jpg, gif, webp, mp4, mov, webm, mp3, wav, or zip. So code edits stay in the diff.
4. A row shows the file name and its folder in faint text. A folder inside the Project shows from the Project folder on. A click opens the file in its default app. An executable file (for example `.exe`, `.bat`, or `.lnk`) never starts from a click: Open shows it in Explorer, and its row says so. The row menu has the [Path menu](#path-menu).
5. A file that no longer exists shows faint, marked "deleted".
6. Data: the transcript. So this Module works for every Session.

### Usage rail part

The `status-line` Extension gives the Usage rail part. It shows the Limits of the plan in the rail, with the readings of the 5-hour, Weekly, and Fable Modules of the status line ([Status line](#status-line)).

1. **Views:** 5-hour (`five_hour`), Fable 5-hour (`five_hour_fable`), Weekly (`seven_day`), and Fable weekly (`seven_day_fable`). All four show by default. A plan can have no 5-hour limit, and no Fable 5-hour limit: then the `/usage` run and the Engine give no reading of it.
2. **A view:** its name and the percent, a bar of the percent with the accent gradient of the status line Modules, the reset time (the weekday and the time, or only the time when the reset is less than one day away) and the time left, such as `Resets Sat 02:00` and `in 2d 3h`, and the forecast, with the text of the hover of the status line Modules. The hover shows the "as of" time, the reset time, and the forecast. A click opens the Stats page.
3. **No reading:** a view with no reading shows "Not known yet" in the muted color. While no view has a reading, one line stands in place of the rows: "No Limits yet. Claude Code gives them after you sign in." After a failed run, it gives the time of the last try. A 5-hour view that a newer `/usage` run did not give shows "No limit", as the 5-hour Module does.
4. **Choices:** the Module menu of the part has a check item for each view. At least one view stays on. The Usage part of Settings > Status line and rail has the same choices. The `status-line` Extension keeps the views that are off in its setting `usageOff`.
5. **Size:** the part has the height of its content, and a handle at its lower edge ([Rail parts](#rail-parts)). In a narrow column, the reset time and the time left go on two lines.

### Map

The `lot-map` Extension gives the Map rail part. It ports the map of [lot-map](https://github.com/alexeyw/lot-map).

1. A ring of 10 stations surrounds a core: You, Model, Memory, Files, Shell, Network, Browser, Agents, Skills, and Hooks. You is at the top, with its label above it, so the label never stands on a line. The core shows the model name with its number on its main line, such as "Opus 5.5", the effort under it with a capital first letter, such as "Max", and the context percent above. The model name and the effort come from the same data as the Model Module of the status line. When the effort is not known, the second line is empty. When the model is not known, or its short name is longer than 12 characters, the main line shows "Claude". The text size fits the name in the core, so "Sonnet 5.5" and "Fable 5.2" fit at each zoom step of the rail. The hover text of the core says how full the context is.
2. A pulse flies from the core to a station when a call starts, and back when it ends. A refusal or an error shows red.
3. A spoke grows thicker with use. A line joins the last stations of the main loop. Two clock hands grow around a station while a call runs. `×3` marks calls at once. A red dot counts the faults of a station since the last Prompt.
4. The calls of a Subagent start from Agents. Each Subagent that still works circles Agents as a small dot. A Subagent stops at its end reply, at the result of its Agent call (not the launch result of a background Subagent), and at its task notification, also one that waits in the queue. A Subagent that works in the background after the Turn keeps its dot and its running calls until the Session has no background task. A new line in its file makes it work again, but not a line from up to 1 s after its stop: the last tool result of a Subagent that ends with a tool call can have a time just after the result of its Agent call.
5. The context ring turns amber at 70% and red at 90%. A model change rings the core and Model, and adds a feed row such as `Opus 4.5 → Sonnet 4.5`. A step that still runs has the name of the model that the Session uses now, and a step of a Subagent has the name of the model of that Subagent. One wide ring leaves the core when the answer is ready.
6. Below the map: the current action, and the last rows of the feed: 8 rows, and up to 16 with "Show more". The feed has the height of 8 rows from the start, so the Modules below the Map do not move while the first steps of a Session come. A row that runs shows the time that it has run. A click on a row of a call of the main agent goes to that call in the chat view. A step of the model runs until its message ends, also while the model writes after its thinking. Finished calls in a row at one station fold into one row with `+N`.
7. A label holds a name, never content: the last two parts of a file path, the host of a web address, the description or the name of a shell command. A change of the task list is work of Model with the label "task list", and it counts as no step. A plan that waits for your answer is at You.
8. Data: the transcript of the Session and its Subagent files, and the context percent. So the Map works for each Origin, also while the Session runs elsewhere. The engine server keeps the boards of the last 8 Sessions that you showed.
9. Colors: the theme. The accent marks a call, the red marks a fault, and Memory has a calm color of its own.
10. **Labels and stations:** the label of a station is its name and its count, in the text size of the chips (11 px) or larger, so you can read it in a column of 280 px. The hover text of a station names its calls, the calls at work now, and the faults. A click on a station that has calls shows only its rows in the feed, and a second click shows all rows again.
11. The map animates only while something moves and the map is in view, at most 30 frames each second. The pulses, the beams, the rings, the hands, and the orbit draw on two canvases, and the rest of the map is still parts that change only with the board ([Motion](#motion)). With reduced motion, no pulse flies, and the states still show.

### Timeline

The `flame-chart` Extension gives the Timeline rail part: the Turn timeline of the Session. It is a timeline, not a flame chart: a flame chart stacks calls by depth, and this view shows spans on rows over time. The stored ID of the part stays `flame-chart.flame`, so a saved rail layout keeps it.

1. It shows one Turn. The Turns are the Turns of the chat view: a Turn that a task notification or a command starts runs from that line. By default it shows the current Turn: the Turn that runs, or the last Turn when none runs. While the current Turn runs, the chart grows live, and a line marks now. A Turn whose Subagent still works in the background after the answer runs too, until that Subagent ends. A Prompt that you send in the Harness shows its new Turn at once, before the Engine writes the Prompt to the transcript. A Prompt that starts with `/` shows its Turn when the transcript gives it.
2. The header has the older and the newer arrows, the Turn number with the count and the start time, such as "Turn 12 of 40 · 14:32", and the time of the Turn. On an older Turn, "Now" goes back to the current Turn. A new Session in the Tab shows its current Turn.
3. Under a time axis, each row has its bars. The rows of the main agent come in this order, each only when it has bars: Model, Files, Shell, Web, Other, You, and Agents. The row You has the questions and the plans that wait for your answer. Model time goes from the Prompt or the last tool result to the first tool call or the answer. Each tool call is one bar from its start to its end. Calls at once in one row take their own tracks, up to 4. A fifth call shares a track, and the label of the call under it ends where the new bar starts, so two labels never lie on each other. A new Turn with fewer rows keeps the height of the last Turn (up to 360 px for the chart) while the Tab stays in view, so the Modules below do not jump at each Turn.
4. The Model row splits each step of the model in two: a dark gray "waiting" bar from the Prompt or the tool result to the first sign of work of the model, and then the accent bar of the output, with the label "thinking", "step N", or "answer". The bar that runs says what the model does now: "thinking", "writing", "compacting", or, with no stream, "working". A compaction in a Turn has its own bar, "compacting". While a Session of the Harness waits for the first sign of work, its running bar is gray. The first sign of work is the first thinking estimate above 0, or the first delta of text, thinking text, or tool input, in the reply stream of the Engine ([Pulse line](#pulse-line), item 3). `message_start` and an empty thinking block are no sign of work: the API can hold a request for minutes after them. Only a Session of the Harness has the stream. The engine server records the time of each first sign of work, so an older Turn keeps its gray bars after a restart. A Turn from before 2026-11-28 keeps its record of the start of the reply stream. A step with no record (a Turn from before the record, or a Session that ran elsewhere) shows one accent bar for its whole model time.
5. Under Agents, each Subagent has its own row with the name of its own Agent call (the engine server reads the small `.meta.json` file of the Subagent), with a nested Subagent one step further in. The name and the tool count stand one time, on the whole width of the part, above the span of the Subagent. Its tool calls are thin bars inside the span. The Agents row itself shows a bar only for an Agent call whose Subagent has no row.
6. A running bar is brighter and has a dot at its end. A failed call has a red edge.
7. The share bar at the bottom of the part shows the share of the time of each main lane on the whole width, with a legend. The hover text of a legend entry and of a part of the bar gives the time and the share of the lane. Waiting counts apart from Model.
8. A pointer on a bar shows the tool, its short label, and how long it took. A gray bar shows "Waiting for the model". With a finger, the first tap on a bar shows the same text, and a second tap does what a click does. A click on a tool bar goes to that tool call in the chat view. A click on a call of a Subagent, or on its row, goes to the Agent call that started it. A Model bar has no click.
9. A label holds a name, never content, as in the Map. A label in a bar shows whole, or cut with at least six letters. A bar with less room shows no label, never a stump of a word. The texts are 10 px (the axis), 11 px (the bars), and 12 px (the rows), and 1 px larger on the phone.
10. Empty states: "no Session", and "no Turn yet" for a Session with no Turn or no transcript.
11. Data: the transcript of the Session and its Subagent files, read one time and then kept up to date from the new lines, the Prompts that you send in the Harness, and the first signs of work from the `output` core service. The engine server keeps the Turns of the last 8 Sessions that you showed. When the Session is idle, an open Turn shows as ended at its last line.
12. The chart animates only while the Turn runs and the chart is in view, and only as often as a line moves by half a pixel. With reduced motion, it updates one time each second.

### No Engine

1. A Session has no Engine before its first Prompt in the Harness, while it runs in the Claude app or a CLI, and in the Terminal fallback.
2. Then the Context ring and header, the Environment Module, and the Outputs Module come from the transcript.
3. The MCP servers Module and the Background tasks Module are only their headers with "not running", and the Context Module leaves out the breakdown.
4. The rail never starts an Engine.

Sources: [#20](https://github.com/HaroldasKogstas/Harness/issues/20) (with the comments of #27 and #26), [#13](https://github.com/HaroldasKogstas/Harness/issues/13), [#26](https://github.com/HaroldasKogstas/Harness/issues/26), [#27](https://github.com/HaroldasKogstas/Harness/issues/27), [#32](https://github.com/HaroldasKogstas/Harness/issues/32), [ADR 0001](../../adr/0001-agent-sdk-engine.md), [GLOSSARY.md](../../../GLOSSARY.md) (Session rail).

## Agents page

The `agents` Extension gives the Agents page. It shows what all agents do now: the main agent of each live Session and its Subagents. It takes the function of [agent-flow](https://github.com/patoles/agent-flow) in the look of the Harness, with no code of it, and it adds no hook. The boxes and the connectors of the Flow view follow the flow graph of [zoetrope](https://github.com/furkankly/zoetrope).

With another PC paired, the page also shows the live Sessions of the other PCs, each with the icon of its Device ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)).

### Live Sessions

- A Session is live while its Session state is Running, while it is Busy, while it waits for a permission, a question, or a plan, or while the session registry has a live process for it (a CLI, the Claude app, or an Engine). An error or a cut-off with no process is not live.
- The Flow view shows only live Sessions. The Radar view also shows each Session with activity in the last 2 hours.

### Flow view

1. The default view. All live Sessions are on one canvas, side by side, in rows. The oldest Session comes first, so a box does not jump when a state changes.
2. One box for the main agent of each Session, and one box for each Subagent. A connector goes from a parent to each child. A Subagent that a Subagent starts sits one level lower. The children of one parent wrap into rows of 2, 4, 6, 8, 10, or 12 under it. An even count keeps the middle free, so the connectors run in the gaps between the boxes.
   **Rows and box height:** the view takes the rows and the box height that show the boxes the largest on the canvas. A tall box (168 px) also shows the last tool calls. A low box (96 px) comes when tall boxes would show at less than about 80%. The rows stay as they are until other rows show the boxes at least 10% larger, so a new Subagent rarely moves all boxes.
3. A box has one line for each of these, in this order: the state dot with the name (the Session name, or the description of the Subagent); what the agent does now (the tool, with the short names of the chat view such as "Question" and "Web search", and its short label, with the time that it runs, or "Thinking"), what it waits for in the accent color with the time that it waits ("Asks you a question: Which clock format?", "Waits for permission: Bash: npm run build"), or its state when it does not work ("Finished" while you did not look at the Session, "Idle", "Done"); the kind of agent; the size of its context with the number of tool calls; and the last other tool calls with their times. The state shows one time. An agent that is done has a check mark in place of the dot.
   **Text size:** the text of a box keeps its size on the screen at each zoom under 100%. A smaller box shows fewer lines, from the top of the list, and never smaller text. Over 100%, the text grows with the box. A hover on a box that does not show all of its text gives the whole text.
   Kind of agent: for a Subagent, its agent type, its model, and its effort, for example "Explore · Haiku 4.5 · low". For the main agent, the model and the effort of the Session, as in the Turn footer: "Fable 5.2 · max". The model and the effort of a Subagent come from its last reply. Before its first reply, they come from the `model` and `effort` inputs of its Agent call. A value that the data does not give stays hidden: the Harness does not guess the effort of an agent definition or of the parent. The values of the main agent come from the context data of the Session, so a model that you chose in the Harness shows before the next reply. The kind has its own line, so the name has the whole width of the box. The model and the effort always show in full, for a Subagent and for the main agent: when the room is short, only the agent type is cut.
4. Subagents: each Subagent that runs now, and each Subagent that started in the Turn that runs. The Turns are the Turns of the chat view, so a task notification after the end of a Turn starts a new Turn. A Subagent that ended shows dimmed until the Turn ends. After the Turn, only a Subagent that still runs stays, such as a background Subagent. A Subagent runs while its last reply is not a turn end, no Esc marker came, and its Session is Busy or Running. It also ends at the result of its Agent call (not the launch result of a background Subagent) and at its task notification, also one that waits in the queue, because the file of a Subagent often has no last reply. A new line in its file makes it run again.
5. Token count: the context size at the last reply of the agent, as on the Subagent lanes of the chat view.
6. Motion: a box that works has a glow that breathes. The connector to a child that works is dashed in the accent color, the dashes flow to the child, and a live dot travels along it with a short trail that fades. Each time the dot reaches the child, the child box blinks in brightness one time: a quick rise and a soft fall, at most 3% lighter. The Flow part does the same. The flow and the dot run at 30 frames each second, and all motion stops while the view is out of sight. With reduced motion, the glow, the flow, the dot, and the blink stop, and the colors stay.
7. Timeline: a strip under the canvas has one row per live Session with its tool calls of the last 10 minutes. A call is a bar from its start to its end: the main agent on the top half, the Subagents on the bottom half, a call that runs now in the live color, a call that waits for you as an empty bar in the accent color, and a failed call as a full-height red tick. A call that started earlier shows while it runs, and until 10 minutes after its end.
8. The canvas pans with a drag, also a drag that starts on a box, and zooms with the wheel, around the pointer, from 15% to 200%. The zoom buttons and "Fit all" are in the title row of the page. "Fit all" shows all boxes. Until you pan or zoom, the canvas fits all boxes after each change. The arrow keys go from a box to the next box in their direction, and the canvas moves so that the box is in view. Enter opens it.
9. A click on a box or on a row name of the timeline opens its Session in the active Tab. Ctrl+click and a middle-click open a new Tab.
10. With no live Session, the view shows one line, "No Session is live. One shows here while it works or waits for you.", and the button "Show the Radar".
11. On the phone, the Flow view is a list, not a canvas: one row for each agent with its name, what it does now, its kind, and its counts, and each child under its parent with a tree line. The tool calls of the last 10 minutes show as a bar under each Session. A tap on a row opens the Session. The Flow part in the Session panel of the phone has the same list.

### Radar view

1. A radar as in the Fleet radar mockup. Each Session is a blip. The distance from the center is the idle time, on rings at now, 5 min, 30 min, and 2 h. A Session that runs sits inside the "now" ring and moves a little. The angle comes from the Session ID, so a blip keeps its place.
2. A sweep turns once in 4 s. A blip and its name glow when the sweep passes. A Session that needs you sends out a ring.
3. The colors are the colors of the state dots: Running in the live color, Needs you in the accent, Unread in the Unread color, and Idle faint. A line under the radar says how to read it, and a legend with the count of each state shows under the line. A name stands at the right of its dot, else at the left, above, or below. A name that would lie over another name, a dot, or the label of a ring does not show, and a small radar shows no names. Only a name longer than 260 px is cut.
4. A hover on a dot shows the name, the model and the effort of the Session, the state, and the idle time. A click opens the Session, as on the Flow view. With the focus on the radar, the arrow keys go through the dots from the center outward, and Enter opens the Session. On the phone, a tap on a dot shows its Session in a row under the radar, and a tap on that row opens it.
5. With reduced motion, the sweep and the motion stop, and the radar draws again every 5 s.

### Refused Agent calls

1. The Engine runs at most a fixed count of Subagents at once in one Session: the setting "Subagent limit" ([Sections and settings](settings-and-keys.md#sections-and-settings)), else the limit of the Engine (20 with Engine 2.1.346). It refuses each Agent call over the limit with a failed result that starts with "Concurrent subagent limit reached" and gives the limit. A refused call starts no Subagent, so it has no box. It shows only as a failed call in the box of its parent.
2. While a live Session has refused Agent calls, the Agents page shows a notice under its title, in the Flow view and in the Radar view, so it never covers the Flow controls. One line for each such Session, with the Session name first: "demo-game · 9 subagents did not start: a Session runs at most 20 at once." The button "Change the limit" opens the Settings page at the Subagents section.
3. The count holds the refused Agent calls of all agents of the Session since its newest Prompt or slash command. A task notification or a message from another Session after the end of the Turn does not clear it, so the notice stays while the Subagents of that Prompt run. The next Prompt clears it. The engine server finds a refused call by the start of the result text, because the result has no code or field for it. The Flow part shows no notice.
4. User feedback, 2026-12-13: a lead agent made 29 Agent calls, the Flow view showed 20 Subagents, and nothing said why.

### Flow and Radar rail parts

1. The `agents` Extension also gives two rail parts: Flow and Radar. Flow is in the default layout. Radar is not: add it with "Add module" ([Rail parts](#rail-parts)).
2. Flow shows the Session of the active Tab: its main agent and its Subagents, with the rules of the Flow view. It shows the Session also when the Session is not live. A switch at the top of the part, "This Session" or "All live", shows only the Session of the active Tab or all live Sessions. "All live" is the default. The Extension keeps the switch in its `flowPart` setting.
3. The part is narrow, so the boxes stack in a list. Each child sits under its parent, one step to the right. Its connector goes down from the parent and into the left edge of the child. Each box has the same fixed width of 440 px at each level, so the name, the agent type, the model, and the effort show in full. Each box shows the last 2 tool calls. The text keeps its size at a smaller zoom, as in the Flow view. The width of the part does not change the layout: a resize moves no box, changes no box size, and changes no zoom. A wider part shows free space at the right, and a narrower part cuts the list off at its edge. The first show puts the top left of the list at 100%. When the part is narrower than the list, the first show fits the width of the list with one level of Subagents. When a deeper level comes and you did not pan or zoom, the list fits again. The wheel scrolls the list, and at the end of the list it scrolls the rail. Alt+wheel zooms, and Shift+wheel moves sideways. Pan and "Fit all" work as in the Flow view, but in the part "Fit all" fits one time, and a later resize keeps the zoom. The part has no timeline strip. User feedback, 2026-11-30: a wider Flow part made wider boxes, and the model of a Subagent showed only on hover.
4. Radar shows the Radar view at the size of the part.
5. A click on a box or a blip opens its Session, as on the page.
6. The default height is 440 px for Flow and 360 px for Radar. Both keep at least 200 px.

### Data and cost

- The engine server reads a live Session once, through the shared transcript reader, from its last Prompt (at most 3000 lines) and with its Subagent files of that Turn. After that, it applies only the new lines of the line events. A new Subagent reads its small `.meta.json` file for its name and its parent.
- The engine server does this work only while the Flow view or the Flow part shows: when no read of the data of a view comes for 30 s after a change, the view counts as closed. With no view open, the engine server drops its state and skips the line events. The Flow part of one Session reads only that Session.
- The UI gets at most about 3 updates each second.

## Later seams

| Later item | What v1 keeps |
|---|---|
| Split view: two Tabs side by side ([#12](https://github.com/HaroldasKogstas/Harness/issues/12)) | Each Tab has its own Session view and page state. The rule of one Session, one Tab already checks all Tabs. |
| Pop-out windows, each with its own Tab row ([#12](https://github.com/HaroldasKogstas/Harness/issues/12)) | The side store keeps each Tab as a row with its order, so a window column can join (migrations only add). The rule of one Session, one Tab, the seen rule, and the status line already use the active Tab of a focused window. |
| Your own Sections ([#16](https://github.com/HaroldasKogstas/Harness/issues/16)) | A Section is one more Module in the Sidebar, so the layout does not change. |
| The Scheduled section ([v1 cut](../../v1-cut.md)) | One more Sidebar Module. |
| The Servers Module, with the Browser pane ([#20](https://github.com/HaroldasKogstas/Harness/issues/20)) | Rail Modules come from Extensions, and "Add module" lists them. |
| A Changes Module with PR rows, with the PR tools ([#20](https://github.com/HaroldasKogstas/Harness/issues/20), [#26](https://github.com/HaroldasKogstas/Harness/issues/26)) | The same. The diff chip stays in the chat header. |
| The PR tools: PR status, Auto-fix, Merge when ready, Create PR, and Sync with base branch ([v1 cut](../../v1-cut.md), group 26) | They join as Extensions: PR rows in the Changes Module, Session menu items (the command kind), and chat header items (the kind of the diff chip). Auto-archive, which comes with the PR tools, sets the Archived Mark that v1 has. |
| The switches of claude.ai connectors for each Session ([v1 cut](../../v1-cut.md), group 9; the connectors already load) | The MCP servers Module shows each server as a chip with a menu. A connector is one more chip, and its switch is one more menu item, as Turn off and Turn on are. |
| The Remote Control switch (item 16) and saved environments in the Environment Module ([#20](https://github.com/HaroldasKogstas/Harness/issues/20)) | The Environment Module is an Extension Module, so a new row needs no layout change. |
| The tasks pane ([#20](https://github.com/HaroldasKogstas/Harness/issues/20)) | A task already opens in place. The pane kind that the Diff pane adds to `extension-api` can hold the full view. |
| Modules from the plugin API ([#20](https://github.com/HaroldasKogstas/Harness/issues/20), [ADR 0006](../../adr/0006-core-extensions-and-builds.md)) | `extension-api` is the plugin API. Each Module renders in its own error boundary. The layouts in `settings.json` name Modules by ID, and the Harness skips an ID that it does not know. |
| The browser, file, plan, tasks, and subagent panes ([v1 cut](../../v1-cut.md)) | They use the pane kind of the Diff pane, right of the chat. |
| The theme picker ([v1 cut](../../v1-cut.md)) | Every color is a CSS variable, so a theme is one more set of values. |
| Session color ([v1 cut](../../v1-cut.md)) | The Tab, the row, and the status line take their colors from CSS variables. A color for each Session is one more side store field. |
| The Customize page ([v1 cut](../../v1-cut.md)) | A page is an Extension kind, and a Tab shows it. |
| The command palette ([v1 cut](../../v1-cut.md)) | Ctrl+Q stays free. Each window action is one row of the key map ([Key map](settings-and-keys.md#key-map)). |
| Session presets ([#23](https://github.com/HaroldasKogstas/Harness/issues/23), [v1 cut](../../v1-cut.md)) | The New Session page action kind of the contract ([Code layout](architecture.md#code-layout)). |
| The other launch flags ([v1 cut](../../v1-cut.md)) | The side store keeps the launch options of each Session, so a new option is one more field. |
| Branch prefix and names of worktrees ([v1 cut](../../v1-cut.md)) | One place names the worktree folder and its branch ([Worktree](#worktree)). |
| Saved local environments ([v1 cut](../../v1-cut.md)) | The New Session page and the Environment Module are their places. |
| Child Sessions that the Harness starts ([#18](https://github.com/HaroldasKogstas/Harness/issues/18), [v1 cut](../../v1-cut.md)) | Nested rows and the Fork tree show child Sessions with no change. |
| Multi-device (item 16) | The Device Flair is in v1 (off by default), and each Session has a Device. |
| The animated agent view (item 9) | It can be a page or a Module of an Extension. The `task_*` messages and the Session states can feed it. |

## Check before coding

| Fact to check | If it fails |
|---|---|
| Whether the token-count requests of `getContextUsage()` with full detail count against the Limits. | Use `getContextUsage()` with summary detail at each turn end: it sends no requests and estimates. Use full detail only while the Context Module is open. |
| Whether `toggleMcpServer()` lasts after the Session ends, as `/mcp` does. | The side store keeps the servers that you turned off in each Session, and the Harness turns them off again in each new Engine. |
| `get_task_output` is a control request. `getTaskOutput()` is in `sdk.mjs`, but not in the public types. | Show the end of the task's `output_file` in place of the live output. |
| The end of a Turn for the work time of the Session clock when no `end_turn` or `stop_sequence` reply ends the Turn (Esc, an API error, a cut-off). | [Check before coding](search-and-stats.md#check-before-coding) |
| The context window of a Session with no Engine. ccstatusline reads it from the CLI status input, else from a `[1m]` model ID, else it uses 200k. | The side store keeps the last window that `getContextUsage()` reported for each Session. With none, the Harness uses the default window of the model in its price table. |
| How often `rate_limit_event` comes, and whether it always has `utilization`. | [Limits](search-and-stats.md#limits) |
| Whether Windows 11 keeps its snap layouts on the window buttons of a window with no frame. | Use the window buttons that Electron's `titleBarOverlay` draws, in the H12 colors. |
