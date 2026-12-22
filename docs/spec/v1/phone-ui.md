# Phone layout

The phone app shows the normal UI of the Harness in a WebView. A browser on a phone shows the same UI. This file gives the rules of the UI in a narrow window and on a touch screen. A window that is 1024 CSS px or wider does not change.

## Layout modes

The width of the window (`innerWidth`) sets the layout mode. The kind of device never sets it. The mode is on `<html data-layout>`, and `useLayoutMode()` in `ui/src/compact/mode.ts` gives it to the code.

| Mode | Width (CSS px) | Layout |
|---|---|---|
| `one` | less than 600 | One pane: the Session list or the view of the active Tab. |
| `two` | 600 to 1023 | The normal structure: the Sidebar next to the view when it fits, with the touch rules. |
| `wide` | 1024 and more | The normal layout. |

- Measured on a fold phone: the cover screen is about 360 x 840 CSS px (mode `one`), and the inner screen is about 720 x 790 CSS px (mode `two`: the Session list and the chat side by side). Both screens have the same pixel ratio.
- The smallest width that the UI must fit is 320 CSS px.
- `(pointer: coarse)` turns on the touch sizes. `(hover: hover)` turns on the hover styles.
- The viewport tag has `width=device-width`, `viewport-fit=cover`, and `interactive-widget=resizes-content`. The window uses `100dvh` and keeps out of the safe areas (`env(safe-area-inset-*)`) on each edge.

## One pane

The window shows one of two screens:

- **The Session list:** the Sidebar on the full width, with the Tabs of the window as a list on top. The phone bar shows the logo, "Sessions", Mute, and Settings.
- **The view:** the active Tab (a Session, the New Session page, or a page) on the full width. The phone bar shows Back, the state dot, the name of the Tab (a page with a filter shows both, such as "Inbox · All"), the rail button, and the Session menu. The rail shows its columns one under the other. A Session of another PC looks the same: the phone bar shows the icon of its Device before the name, and no status line shows.

A tap on a Session row, a page button, New Session, or a Tab row shows the view. A search that you type in the Search box of the Session list shows the Search page. The Session list is an overlay on the view, so the view stays: its Draft, scroll place, and dialogs stay when you go to the list and back.

A modal dialog fills the width (a sheet). A menu is never wider than the window. The page notices show at the top of the window, so they never cover the Prompt box.

## Back

In a browser or a WebView, each open menu, dialog, or popup, and the view in one pane, adds one history entry. Back closes the top one. When nothing is open, Back leaves the page. The window shell of the PC has no Back history.

The phone app calls `goBack()` when the WebView can go back. Else the app goes to the background.

## Fold and size changes

A size change keeps all state: the Draft, the scroll place of the chat, an open menu, an open dialog, and the screen of one pane.

- On a touch screen, a size change never closes a menu. The menu moves inside the window.
- Below 600 px, CSS hides the Sidebar next to the view at once. So the chat does not get narrow for one frame before the UI changes its mode, and it keeps its scroll place.
- A fold can lock the phone, so the page can go hidden and then visible. The page does not load again. When the socket closes, the UI connects again, and it reads the state again.

## Touch

- A long press (500 ms, at most 10 px of movement) opens the menu of a right click. It does not open a menu in a text field or a terminal. After a long press that opens a menu, the UI stops the text selection and the click that follow it. A long press on text with no menu keeps the text selection of the phone.
- Buttons, menu items, Session rows, and Module heads are at least 44 px high on a touch screen. Chips are at least 36 px high. The small buttons of a row of the Prompts page keep their size, because the list has a fixed row height.
- An action that shows only on hover shows at all times on a screen with no hover.

## Phone keyboard

- The window gets shorter when the phone keyboard opens. The Prompt box stays above the keyboard, and the chat keeps its end in view.
- In a window that is less than 560 px high, such as with the open keyboard or a phone on its side, the status line hides, and the whole Sidebar scrolls as one list.
- On a touch screen, Enter adds a new line. Send sends the Prompt.
- On a touch screen, a Tab change does not put the focus in the Prompt box, so the keyboard opens only when you tap the box.

## Pages

The pages show the data of all PCs, as on a PC ([Pages of all PCs](devices-ui.md#pages-of-all-pcs)).

| Page | On the phone |
|---|---|
| Search | Each result is a row of two lines. The sort header scrolls sideways. |
| Inbox | Each event is a row of two lines. |
| Prompts, Settings, Stats, Agents | They fit. |
| Storage | The table of Sessions scrolls sideways. |
| Git | The toolbar scrolls sideways. The page works, but it is not good on a phone yet. |

## Screen facts

The setting `screenFacts` (off by default) shows the window size, the device pixel ratio, the visual viewport, the layout mode, the pointer, the build number, and the user agent on top of the window. Five taps on the version text in Settings > Updates switch it on or off.
