type Letter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O' | 'P' | 'Q' | 'R' | 'S' | 'T' | 'U' | 'V' | 'W' | 'X' | 'Y' | 'Z';
type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
type FunctionKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8' | 'F9' | 'F10' | 'F11' | 'F12';
type Sign = '`' | '-' | '=' | '[' | ']' | '\\' | ';' | "'" | ',' | '.' | '/';
type Named = 'Enter' | 'Esc' | 'Tab' | 'Space' | 'Backspace' | 'Delete' | 'Insert' | 'Home' | 'End' | 'PageUp' | 'PageDown' | 'Up' | 'Down' | 'Left' | 'Right' | 'Menu';
type Mouse = 'Mouse4' | 'Mouse5' | 'WheelUp' | 'WheelDown';
type Modifiers = '' | 'Ctrl+' | 'Alt+' | 'Shift+' | 'Ctrl+Alt+' | 'Ctrl+Shift+' | 'Alt+Shift+' | 'Ctrl+Alt+Shift+';

export type Key = `${Modifiers}${Letter | Digit | FunctionKey | Sign | Named | Mouse}`;

export type KeyContext =
  | 'Whole window'
  | 'Prompt box'
  | 'Card'
  | 'Session view'
  | 'Chat view'
  | 'Find bar'
  | 'Diff pane'
  | 'Diff comment'
  | 'Terminal'
  | 'Sidebar'
  | 'Sidebar filter'
  | 'Continue list'
  | 'Menu'
  | 'Pages'
  | 'Search page'
  | 'Git page'
  | 'Image preview'
  | 'Large view';

export type TerminalRule = 'kept' | 'program' | { action: string; title: string };

type Row = { action: string; title: string; keys: readonly Key[]; keysText?: string; windowShell?: true; extension?: string; alone?: true; when?(): boolean };

export type KeyRow = (Row & { context: 'Whole window'; terminal: TerminalRule }) | (Row & { context: Exclude<KeyContext, 'Whole window'>; terminal?: undefined });

const typingKeys = ['', 'Shift+'].flatMap((held) => [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789`-=[]\\;\',./'].map((name) => `${held}${name}` as Key));

const coreRows = [
  {
    action: 'menu',
    title: 'The menu of the part that has the focus',
    keys: ['Shift+F10', 'Menu'],
    context: 'Whole window',
    terminal: { action: 'terminal.menu', title: 'The Terminal menu' },
  },
  { action: 'zoom.in', title: 'Zoom in', keys: ['Ctrl+Shift+.', 'Ctrl+WheelUp'], context: 'Whole window', terminal: 'kept' },
  { action: 'zoom.out', title: 'Zoom out', keys: ['Ctrl+Shift+,', 'Ctrl+WheelDown'], context: 'Whole window', terminal: 'kept' },
  { action: 'preview.bigger', title: 'Make the image previews bigger', keys: ['Ctrl+WheelUp'], context: 'Image preview' },
  { action: 'preview.smaller', title: 'Make the image previews smaller', keys: ['Ctrl+WheelDown'], context: 'Image preview' },
  { action: 'picture.zoomIn', title: 'Zoom in on the picture; the mouse wheel does it at the mouse pointer', keys: ['=', 'Shift+=', 'Ctrl+WheelUp'], context: 'Large view' },
  { action: 'picture.zoomOut', title: 'Zoom out of the picture; the mouse wheel does it at the mouse pointer', keys: ['-', 'Shift+-', 'Ctrl+WheelDown'], context: 'Large view' },
  { action: 'picture.fit', title: 'Fit the picture to the window', keys: ['0'], context: 'Large view' },
  { action: 'picture.actual', title: 'Show the picture at 100%: one picture pixel on one screen pixel', keys: ['1'], context: 'Large view' },
  { action: 'picture.previous', title: 'Previous picture', keys: ['Left'], context: 'Large view' },
  { action: 'picture.next', title: 'Next picture', keys: ['Right'], context: 'Large view' },
  { action: 'picture.up', title: 'Move up on a large picture', keys: ['Up', 'WheelUp'], context: 'Large view' },
  { action: 'picture.down', title: 'Move down on a large picture', keys: ['Down', 'WheelDown'], context: 'Large view' },
  { action: 'picture.left', title: 'Move left on a large picture', keys: ['Shift+Left', 'Shift+WheelUp'], context: 'Large view' },
  { action: 'picture.right', title: 'Move right on a large picture', keys: ['Shift+Right', 'Shift+WheelDown'], context: 'Large view' },
  { action: 'zoom.reset', title: 'Zoom reset', keys: ['Alt+Shift+0'], context: 'Whole window', terminal: 'kept' },
  { action: 'devtools', title: 'DevTools', keys: ['Ctrl+Alt+I'], context: 'Whole window', terminal: 'kept', windowShell: true },
  { action: 'window.hide', title: 'Hide the main window in the tray, or close an extra window', keys: ['Alt+F4'], context: 'Whole window', terminal: 'kept', windowShell: true },
  { action: 'tab.new', title: 'New Tab, with the New Session page', keys: ['Ctrl+T'], context: 'Whole window', terminal: 'program' },
  { action: 'tab.newIncognito', title: 'New incognito Session: a new Tab with the New Session page, and nothing of the Session stays on this PC', keys: ['Ctrl+Shift+N'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.reopen', title: 'Open the last closed Tab again', keys: ['Ctrl+Shift+T'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.close', title: 'Close the Tab', keys: ['Ctrl+W'], context: 'Whole window', terminal: 'program' },
  { action: 'tab.close', title: 'Close the Tab', keys: ['Ctrl+F4'], context: 'Whole window', terminal: { action: 'terminal.close', title: 'Close that Terminal' } },
  { action: 'tab.next', title: 'Next Tab, in row order', keys: ['Ctrl+Tab', 'Ctrl+Alt+Right'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.previous', title: 'Previous Tab, in row order', keys: ['Ctrl+Shift+Tab', 'Ctrl+Alt+Left'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.1', title: 'Go to Tab 1', keys: ['Ctrl+1'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.2', title: 'Go to Tab 2', keys: ['Ctrl+2'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.3', title: 'Go to Tab 3', keys: ['Ctrl+3'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.4', title: 'Go to Tab 4', keys: ['Ctrl+4'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.5', title: 'Go to Tab 5', keys: ['Ctrl+5'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.6', title: 'Go to Tab 6', keys: ['Ctrl+6'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.7', title: 'Go to Tab 7', keys: ['Ctrl+7'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.8', title: 'Go to Tab 8', keys: ['Ctrl+8'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.last', title: 'Go to the last Tab', keys: ['Ctrl+9'], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.lock', title: 'Lock or unlock the active Tab', keys: [], context: 'Whole window', terminal: 'kept' },
  { action: 'tab.newTerminal', title: 'New Terminal Tab: a new Tab with the New Session page in Terminal mode', keys: [], context: 'Whole window', terminal: 'kept' },
  { action: 'window.new', title: 'New window, with one Tab with the New Session page', keys: [], context: 'Whole window', terminal: 'kept' },
  { action: 'window.save', title: 'Save the window as a shortcut: a window preset and a .lnk file', keys: [], context: 'Whole window', terminal: 'kept' },
  { action: 'sounds.mute', title: 'Mute sounds: mute them until you turn them on, or turn them on', keys: [], context: 'Whole window', terminal: 'kept' },
  { action: 'settings.open', title: 'The Settings page', keys: ['Ctrl+Alt+S'], context: 'Whole window', terminal: 'kept' },
  { action: 'devices.open', title: 'Open the Devices page', keys: ['Ctrl+Alt+D'], context: 'Whole window', terminal: 'kept' },
  { action: 'session.rename', title: 'Rename the Session in the label of the active Tab', keys: ['F2'], context: 'Whole window', terminal: 'program' },
  { action: 'session.nextNeedsYou', title: 'Open the next Session that needs you, the longest wait first', keys: ['Ctrl+Shift+F12', 'Alt+Shift+PageDown'], context: 'Whole window', terminal: 'kept' },
  { action: 'sidebar.focus', title: 'Focus the Sidebar, at the row of the Session of the active Tab', keys: ['Alt+1'], context: 'Whole window', terminal: 'program' },
  { action: 'history.back', title: 'Back', keys: ['Ctrl+-', 'Alt+Shift+Left'], context: 'Whole window', terminal: 'program' },
  { action: 'history.back', title: 'Back', keys: ['Mouse4'], context: 'Whole window', terminal: 'kept' },
  { action: 'history.forward', title: 'Forward', keys: ['Ctrl+Shift+-', 'Alt+Shift+Right'], context: 'Whole window', terminal: 'program' },
  { action: 'history.forward', title: 'Forward', keys: ['Mouse5'], context: 'Whole window', terminal: 'kept' },
  { action: 'session.menu', title: 'Open the menu of the active Session', keys: ['Alt+Enter'], context: 'Whole window', terminal: 'program' },
  { action: 'session.sideChat', title: 'Open the Side chat of the active Session, and put the caret in its field', keys: ['Ctrl+Shift+/'], context: 'Whole window', terminal: 'program' },
  { action: 'session.markRead', title: 'Mark the selected Session as read, else the Session of the active Tab', keys: ['Alt+Shift+R'], context: 'Whole window', terminal: 'program' },
  { action: 'rail.toggle', title: 'Show or hide the Session rail', keys: ['Ctrl+Shift+]'], context: 'Whole window', terminal: 'kept' },
  { action: 'sidebar.toggle', title: 'Show or hide the Sidebar', keys: ['Ctrl+Shift+['], context: 'Whole window', terminal: 'kept' },
  { action: 'status.toggle', title: 'Show or hide the status line', keys: ['Ctrl+Shift+\\'], context: 'Whole window', terminal: 'kept' },
  { action: 'palette', title: 'No action. It stays free for the Later command palette.', keys: ['Ctrl+Q'], context: 'Whole window', terminal: 'program' },
  {
    action: 'terminal.toggle',
    title: 'Open the terminal pane and focus the last Terminal. With no Terminal, start one with the default shell.',
    keys: ['Ctrl+`'],
    context: 'Whole window',
    terminal: { action: 'terminal.hide', title: 'Hide the pane, and focus the Prompt box' },
  },
  { action: 'prompt.send', title: 'Send', keys: ['Enter'], context: 'Prompt box' },
  { action: 'prompt.stop', title: 'Stop the running Turn, after a question. Two times on an empty box: the rewind menu', keys: ['Esc'], context: 'Prompt box' },
  { action: 'prompt.clear', title: 'With no selection: clear the Prompt box. With a selection: copy.', keys: ['Ctrl+C'], context: 'Prompt box' },
  { action: 'prompt.undo', title: 'Undo', keys: ['Ctrl+Z'], context: 'Prompt box' },
  { action: 'prompt.redo', title: 'Redo', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], context: 'Prompt box' },
  { action: 'prompt.pageUp', title: 'Scroll the chat view up one page', keys: ['PageUp'], context: 'Prompt box' },
  { action: 'prompt.pageDown', title: 'Scroll the chat view down one page', keys: ['PageDown'], context: 'Prompt box' },
  { action: 'prompt.start', title: 'In an empty box: go to the start of the Session', keys: ['Ctrl+Home'], context: 'Prompt box' },
  { action: 'prompt.end', title: 'In an empty box: go to the end of the Session', keys: ['Ctrl+End'], context: 'Prompt box' },
  { action: 'prompt.sendNow', title: 'Send the Draft and the Queue at once', keys: ['Ctrl+Enter'], context: 'Prompt box' },
  { action: 'prompt.takeBack', title: 'On the first line: take back a queued Prompt, else show an older Prompt', keys: ['Up'], context: 'Prompt box' },
  { action: 'prompt.search', title: 'Search your earlier Prompts. In the list, Ctrl+S changes where it looks.', keys: ['Ctrl+R'], context: 'Prompt box' },
  { action: 'prompt.stash', title: 'Stash the Draft. On an empty box: bring the stash back.', keys: ['Ctrl+S'], context: 'Prompt box' },
  { action: 'prompt.menuDown', title: 'On the last line: show a newer Prompt, then the Draft', keys: ['Down'], context: 'Prompt box' },
  { action: 'prompt.complete', title: 'In a list of the Prompt box: put the selected row in the box', keys: ['Tab'], context: 'Prompt box' },
  { action: 'prompt.slash', title: 'At the start of the box: open the slash menu', keys: ['/'], context: 'Prompt box' },
  { action: 'prompt.shell', title: 'In an empty box: shell mode. Enter runs the command in the folder of the Session.', keys: ['Shift+1'], context: 'Prompt box' },
  { action: 'prompt.endShell', title: 'In an empty box in shell mode: end shell mode', keys: ['Backspace'], context: 'Prompt box' },
  { action: 'prompt.pasteFiles', title: 'Paste the images of the clipboard (Ctrl+V does it too)', keys: ['Alt+V'], context: 'Prompt box' },
  { action: 'prompt.mention', title: 'Open the list of the files and folders of the Project', keys: ['Shift+2'], context: 'Prompt box' },
  { action: 'prompt.nextMode', title: 'Go to the next permission mode', keys: ['Shift+Tab'], context: 'Prompt box' },
  { action: 'prompt.modeMenu', title: 'Open the permission mode menu', keys: ['Ctrl+Shift+M'], context: 'Prompt box' },
  { action: 'prompt.modelMenu', title: 'Open the model menu', keys: ['Ctrl+Shift+I', 'Alt+P'], context: 'Prompt box' },
  { action: 'prompt.effortMenu', title: 'Open the effort menu', keys: ['Ctrl+Shift+E'], context: 'Prompt box' },
  { action: 'card.up', title: 'Move to the answer above, with an empty Prompt box', keys: ['Up'], context: 'Card' },
  { action: 'card.down', title: 'Move to the answer below, with an empty Prompt box', keys: ['Down'], context: 'Card' },
  { action: 'card.pick', title: 'Pick the selected answer, with an empty Prompt box', keys: ['Enter'], context: 'Card' },
  { action: 'card.number', title: 'Pick the answer with that number, with an empty Prompt box', keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], keysText: '1 to 9', context: 'Card' },
  { action: 'card.no', title: 'Say No and stop the Turn, with an empty Prompt box', keys: ['Esc'], context: 'Card' },
  { action: 'card.edit', title: 'Make the plan text editable, on a plan card', keys: ['Ctrl+G'], context: 'Card' },
  { action: 'chat.view', title: 'Switch the Transcript view of this Session: Normal, Thinking, Verbose', keys: ['Ctrl+O'], context: 'Session view' },
  { action: 'chat.find', title: 'Open the Find bar', keys: ['Ctrl+F'], context: 'Session view' },
  { action: 'chat.findNext', title: 'Next hit, while the Find bar is open', keys: ['F3'], context: 'Session view' },
  { action: 'chat.findPrevious', title: 'Previous hit, while the Find bar is open', keys: ['Shift+F3'], context: 'Session view' },
  { action: 'chat.nextFinalReply', title: 'Go to the next Final reply', keys: ['Alt+PageDown'], context: 'Session view' },
  { action: 'chat.previousFinalReply', title: 'Go to the previous Final reply', keys: ['Alt+PageUp'], context: 'Session view' },
  { action: 'chat.lineUp', title: 'Scroll the chat view up', keys: ['Up'], context: 'Chat view' },
  { action: 'chat.lineDown', title: 'Scroll the chat view down', keys: ['Down'], context: 'Chat view' },
  { action: 'chat.pageUp', title: 'Scroll the chat view up one page', keys: ['PageUp', 'Shift+Space'], context: 'Chat view' },
  { action: 'chat.pageDown', title: 'Scroll the chat view down one page', keys: ['PageDown', 'Space'], context: 'Chat view' },
  { action: 'chat.start', title: 'Go to the start of the Session', keys: ['Home', 'Ctrl+Home'], context: 'Chat view' },
  { action: 'chat.end', title: 'Go to the end of the Session', keys: ['End', 'Ctrl+End'], context: 'Chat view' },
  { action: 'chat.stop', title: 'Ask to stop the running Turn, as Esc in the Prompt box does', keys: ['Esc'], context: 'Chat view' },
  { action: 'chat.selectAll', title: 'Select the text of the chat view', keys: ['Ctrl+A'], context: 'Chat view' },
  { action: 'chat.toBox', title: 'Typing goes to the Prompt box, and Ctrl+V pastes into it', keys: [...typingKeys, 'Ctrl+V'], keysText: 'Typing, Ctrl+V', context: 'Chat view' },
  { action: 'terminal.copy', title: 'With a selection: copy. Else: to the program.', keys: ['Ctrl+C'], context: 'Terminal' },
  { action: 'terminal.paste', title: 'Paste text. Alt+V goes to the program.', keys: ['Ctrl+V'], context: 'Terminal' },
  { action: 'terminal.copyAlways', title: 'Always copy', keys: ['Ctrl+Shift+C'], context: 'Terminal' },
  { action: 'terminal.pasteAlways', title: 'Always paste', keys: ['Ctrl+Shift+V'], context: 'Terminal' },
  { action: 'terminal.find', title: 'Find in the output', keys: ['Ctrl+F'], context: 'Terminal' },
  { action: 'find.next', title: 'Next hit', keys: ['F3', 'Enter'], context: 'Find bar' },
  { action: 'find.previous', title: 'Previous hit', keys: ['Shift+F3', 'Shift+Enter'], context: 'Find bar' },
  { action: 'find.close', title: 'Close the find bar', keys: ['Esc'], context: 'Find bar' },
  { action: 'sidebar.up', title: 'Move the selection up', keys: ['Up'], context: 'Sidebar' },
  { action: 'sidebar.down', title: 'Move the selection down', keys: ['Down'], context: 'Sidebar' },
  { action: 'sidebar.pickUp', title: 'Select more than one row, upward', keys: ['Shift+Up'], context: 'Sidebar' },
  { action: 'sidebar.pickDown', title: 'Select more than one row, downward', keys: ['Shift+Down'], context: 'Sidebar' },
  { action: 'sidebar.first', title: 'Select the first row', keys: ['Home'], context: 'Sidebar' },
  { action: 'sidebar.last', title: 'Select the last row', keys: ['End'], context: 'Sidebar' },
  { action: 'sidebar.pageUp', title: 'Move the selection up by one screen', keys: ['PageUp'], context: 'Sidebar' },
  { action: 'sidebar.pageDown', title: 'Move the selection down by one screen', keys: ['PageDown'], context: 'Sidebar' },
  { action: 'sidebar.open', title: 'Open the selected Session', keys: ['Enter'], context: 'Sidebar' },
  { action: 'sidebar.open-new-tab', title: 'Open the selected Session in a new Tab', keys: ['Ctrl+Enter'], context: 'Sidebar' },
  { action: 'sidebar.menu', title: 'Open the menu of the selected Session', keys: ['Alt+Enter', 'Shift+F10', 'Menu'], context: 'Sidebar' },
  { action: 'sidebar.leave', title: 'End a selection of more than one row, else go back to the Prompt box', keys: ['Esc'], context: 'Sidebar' },
  { action: 'pane.leave', title: 'Move the focus back to the Prompt box', keys: ['Esc'], context: 'Diff pane' },
  { action: 'comment.add', title: 'Add the comment', keys: ['Enter'], context: 'Diff comment' },
  { action: 'comment.newLine', title: 'New line', keys: ['Shift+Enter'], context: 'Diff comment' },
  { action: 'comment.close', title: 'Close the field', keys: ['Esc'], context: 'Diff comment' },
  { action: 'sidebar.rename', title: 'Rename the selected Session in place', keys: ['F2'], context: 'Sidebar' },
  { action: 'sidebar.delete', title: 'Delete the selected Sessions, after a question', keys: ['Delete'], context: 'Sidebar' },
  { action: 'filter.clear', title: 'Clear the filter, else go back to the Prompt box', keys: ['Esc'], context: 'Sidebar filter' },
  { action: 'filter.list', title: 'Move the focus to the first row that the filter shows', keys: ['Down'], context: 'Sidebar filter' },
  { action: 'filter.open', title: 'Open the first Session that the filter shows. With no match, search the text of all Sessions.', keys: ['Enter'], context: 'Sidebar filter' },
  { action: 'filter.search', title: 'Search the text of all Sessions for the filter text', keys: ['Ctrl+Enter'], context: 'Sidebar filter' },
  { action: 'continue.up', title: 'Select the Session above', keys: ['Up'], context: 'Continue list' },
  { action: 'continue.down', title: 'Select the Session below', keys: ['Down'], context: 'Continue list' },
  { action: 'continue.open', title: 'Continue the selected Session in this Tab', keys: ['Enter'], context: 'Continue list' },
  { action: 'menu.close', title: 'Close the open menu, list, or dialog, the last one first, and do nothing else', keys: ['Esc'], context: 'Menu' },
  { action: 'menu.up', title: 'Focus the item above', keys: ['Up'], context: 'Menu' },
  { action: 'menu.down', title: 'Focus the item below', keys: ['Down'], context: 'Menu' },
  { action: 'menu.first', title: 'Focus the first item', keys: ['Home'], context: 'Menu' },
  { action: 'menu.last', title: 'Focus the last item', keys: ['End'], context: 'Menu' },
  { action: 'menu.open', title: 'Open the submenu of the focused item', keys: ['Right'], context: 'Menu' },
  { action: 'menu.back', title: 'Close the submenu and focus its item', keys: ['Left'], context: 'Menu' },
  { action: 'page.back', title: 'Back', keys: ['Esc'], context: 'Pages' },
  { action: 'page.search', title: 'Focus the search or filter box of the page', keys: ['Ctrl+F'], context: 'Pages' },
] as const satisfies readonly KeyRow[];

type CoreRow = (typeof coreRows)[number];

export type KeyAction = CoreRow['action'] | Extract<CoreRow, { terminal: { action: string } }>['terminal']['action'];

export const keyMap: readonly KeyRow[] = coreRows;

export type MouseRow = { place: string; click: string; action: string };

export const mouseRows: readonly MouseRow[] = [
  { place: 'a Tab', click: 'Middle-click', action: 'Close the Tab' },
  { place: 'a Tab', click: 'Double-click', action: 'Rename the Session' },
  { place: 'a Tab', click: 'Right-click', action: 'Open the Tab menu' },
  { place: 'a Session link', click: 'Click; Ctrl+click or middle-click', action: 'Open it in the active Tab; open it in a new Tab' },
  { place: 'a Session link', click: 'Right-click', action: 'Open the Session menu' },
  { place: 'a rail Module title', click: 'Click; Alt+click', action: 'Collapse or open the Module; collapse all Modules, or open all when all are collapsed' },
  { place: 'a rail Module', click: 'Right-click', action: 'The Module menu: the options of the Module, Fold, Add module, and Remove' },
  { place: 'a status line Module', click: 'Right-click', action: 'The Module menu: the options of the Module, and Remove' },
  { place: 'a page button of the Sidebar', click: 'Click; Ctrl+click or middle-click', action: 'Open the page in the active Tab; open it in a new Tab' },
  { place: 'the Inbox button', click: 'Right-click; Shift+F10 or the Menu key with the focus on it', action: 'The Inbox preview: the unread events, Mark as read, Mark all as read, and Open the Inbox' },
];

type Held = { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };
type KeyEvent = Held & ({ code: string } | { deltaY: number } | { button: number });

const names: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Escape: 'Esc',
  Tab: 'Tab',
  Space: 'Space',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ContextMenu: 'Menu',
};

function nameOf(event: KeyEvent): string | undefined {
  if ('deltaY' in event) return event.deltaY < 0 ? 'WheelUp' : event.deltaY > 0 ? 'WheelDown' : undefined;
  if ('code' in event) return /^(?:Key([A-Z])|Digit(\d)|(F(?:[1-9]|1[0-2])))$/.exec(event.code)?.slice(1).find((part) => part !== undefined) ?? names[event.code];
  return event.button === 3 ? 'Mouse4' : event.button === 4 ? 'Mouse5' : undefined;
}

export function keyOf(event: KeyEvent): Key | null {
  const name = nameOf(event);
  if (name === undefined || event.metaKey) return null;
  return `${event.ctrlKey ? 'Ctrl+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${name}` as Key;
}

export type TerminalRoute = { to: 'program' } | { to: 'kept'; row: KeyRow } | { to: 'terminal'; action: string };

export function routeInTerminal(rows: readonly KeyRow[], key: Key | null): TerminalRoute {
  const matches = (row: KeyRow): boolean => key !== null && row.keys.includes(key);
  const own = rows.find((row) => row.context === 'Terminal' && matches(row));
  if (own !== undefined) return own.extension === undefined ? { to: 'terminal', action: own.action } : { to: 'kept', row: own };
  const row = rows.find((item) => item.context === 'Whole window' && matches(item));
  if (row?.terminal === undefined || row.terminal === 'program') return { to: 'program' };
  return row.terminal === 'kept' ? { to: 'kept', row } : { to: 'terminal', action: row.terminal.action };
}

const altGrKey = /^Ctrl\+Alt\+(?:Shift\+)?[E7890]$/;

export function keyConflicts(rows: readonly KeyRow[]): string[] {
  const problems: string[] = [];
  const owners = new Map<string, KeyRow>();
  for (const row of rows) {
    for (const key of new Set(row.keys)) {
      const owner = owners.get(`${row.context}|${key}`);
      if (owner === undefined) owners.set(`${row.context}|${key}`, row);
      else problems.push(`${key} is in two rows of ${row.context}: ${owner.action} and ${row.action}`);
      if (altGrKey.test(key)) problems.push(`${key} of ${row.action}: AltGr types a character with this key on the Lithuanian layout`);
    }
  }
  for (const row of rows.filter((item) => item.context === 'Whole window')) {
    for (const key of row.keys) {
      const promptBox = owners.get(`Prompt box|${key}`);
      if (promptBox !== undefined) problems.push(`${key} of ${row.action} takes a key of the Prompt box (${promptBox.action})`);
    }
  }
  return problems;
}
