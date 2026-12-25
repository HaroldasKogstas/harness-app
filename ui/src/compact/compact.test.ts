import { expect, test } from 'vitest';
import { idleTrap, trapPop, trapStep, type Trap } from './back.ts';
import { framedMode, keyboardOpen, layoutMode, nextRoom } from './mode.ts';
import { navStart, navStep, phoneViewOf, type NavEvent, type NavState } from './nav.ts';
import { panelAfter, type PanelLeft } from './panelBack.ts';
import { pullCloses } from './Sheet.tsx';
import { controlOf } from './TermKeys.tsx';

test.each([
  [320, 900, false, 'one'],
  [599, 900, false, 'one'],
  [600, 900, false, 'two'],
  [800, 340, false, 'two'],
  [1023, 900, false, 'two'],
  [1024, 900, false, 'wide'],
  [360, 800, true, 'one'],
  [800, 340, true, 'one'],
  [720, 790, true, 'pair'],
  [1099, 800, true, 'pair'],
  [1100, 800, true, 'wide'],
])('a window of %i x %i px (touch: %s) gets the layout mode %s', (width, height, touch, mode) => {
  expect(layoutMode(width, height, touch)).toBe(mode);
});

test('a narrow remote Tab of a desktop window keeps the desktop look, and the phone gives it the phone look', () => {
  expect(framedMode('one', false, false)).toBe('two');
  expect(framedMode('one', false, true)).toBe('one');
  expect(framedMode('one', true, false)).toBe('one');
  expect(framedMode('wide', false, false)).toBe('wide');
});

test('the open phone keyboard makes the window lower but does not change the layout mode, and a turn or a fold measures the height again', () => {
  const open = nextRoom(null, { width: 720, height: 790, screen: 870, touch: true }, false);
  const typing = nextRoom(open, { width: 720, height: 430, screen: 870, touch: true }, true);
  expect(typing.tall).toBe(790);
  expect(layoutMode(typing.width, typing.tall, true)).toBe('pair');
  expect([open, typing].map(keyboardOpen)).toEqual([false, true]);
  expect(nextRoom(typing, { width: 800, height: 340, screen: 360, touch: true }, true).tall).toBe(340);
  expect(nextRoom(open, { width: 720, height: 430, screen: 870, touch: true }, false).tall).toBe(430);
});

test('a fold with the keyboard open knows that the keyboard is still open, in the first size and after it', () => {
  const typing = nextRoom(nextRoom(null, { width: 720, height: 790, screen: 870, touch: true }, false), { width: 720, height: 510, screen: 870, touch: true }, true);
  const folded = nextRoom(typing, { width: 360, height: 584, screen: 920, touch: true }, true);
  expect(keyboardOpen(folded)).toBe(true);
  expect(keyboardOpen(nextRoom(folded, { width: 360, height: 840, screen: 920, touch: true }, true))).toBe(false);
  const full = nextRoom(typing, { width: 360, height: 840, screen: 920, touch: true }, true);
  expect([full, nextRoom(full, { width: 360, height: 584, screen: 920, touch: true }, true)].map(keyboardOpen)).toEqual([false, true]);
});

test('a page over a Session is the view of its Tab, and Back shows the Session again', () => {
  const device = '6f1c1f5e-1111-4111-8111-111111111111';
  const session = '6f1c1f5e-2222-4222-8222-222222222222';
  expect(phoneViewOf({ sessionId: 's1', page: null })).toBe('s1');
  expect(phoneViewOf({ sessionId: 's1', page: { id: 'search.main' } })).toBe('search.main');
  expect(phoneViewOf({ sessionId: null, page: null })).toBe('new-session');
  expect(phoneViewOf({ sessionId: null, page: { id: 'remote', state: { device, view: 'session', sessionId: session } } })).toBe(`peer:${device}:${session}`);
  for (const place of [{ sessionId: session, at: 'changes' }, {}]) expect(phoneViewOf({ sessionId: null, page: { id: 'remote', state: { device, view: 'page', page: 'git', ...place } } })).toBe(`${device}:git`);
});

test('a sheet closes after a long pull or a short fast one, and goes back up after a short slow one', () => {
  expect(pullCloses(200, 400, 0)).toBe(true);
  expect(pullCloses(170, 700, 0)).toBe(true);
  expect(pullCloses(60, 400, 1.2)).toBe(true);
  expect(pullCloses(60, 400, 0.1)).toBe(false);
  expect(pullCloses(10, 400, 3)).toBe(false);
});

function walk(depths: number[]): { history: string[]; trap: Trap } {
  let trap = idleTrap;
  const history: string[] = [];
  for (const depth of depths) {
    const step = trapStep(trap, depth);
    trap = step.trap;
    if (step.history !== null) history.push(step.history);
  }
  return { history, trap };
}

test('the Back stack adds one history entry while a screen, a menu, or a dialog is open, and takes it back when the last one closes', () => {
  expect(walk([0, 1, 2, 3, 2, 1])).toEqual({ history: ['push'], trap: { armed: true, leaving: false } });
  expect(walk([0, 1, 0])).toEqual({ history: ['push', 'back'], trap: { armed: true, leaving: true } });
});

test('a Back press closes the top layer once, and the next layer arms the trap again', () => {
  const armed = walk([2]).trap;
  const popped = trapPop(armed);
  expect(popped).toEqual({ trap: idleTrap, close: true });
  expect(trapStep(popped.trap, 1)).toEqual({ trap: { armed: true, leaving: false }, history: 'push' });
  expect(trapStep(popped.trap, 0)).toEqual({ trap: idleTrap, history: null });
});

test('the pop of a history entry that the trap took back itself closes nothing, and a layer that opened meanwhile arms the trap again', () => {
  const leaving = walk([1, 0]).trap;
  expect(trapStep(leaving, 1)).toEqual({ trap: leaving, history: null });
  const popped = trapPop(leaving);
  expect(popped).toEqual({ trap: idleTrap, close: false });
  expect(trapStep(popped.trap, 1).history).toBe('push');
});

test('a fold that removes the screen layer keeps the stack of the open menus', () => {
  expect(walk([2, 1]).history).toEqual(['push']);
  expect(walk([1, 2, 1, 0]).history).toEqual(['push', 'back']);
});

const go = (to: string): NavEvent => ({ do: 'open', pending: { title: to, sub: null, to, nav: false }, jump: true });

const shows = (key: string): NavEvent => ({ do: 'key', key });

function steps(...events: NavEvent[]): Pick<NavState, 'screen' | 'trail'> & { waits: boolean } {
  const { screen, trail, pending } = events.reduce(navStep, { screen: 'list', key: 't1|s1', pending: null, trail: [], next: null, turn: 0, entry: false });
  return { screen, trail, waits: pending !== null };
}

test('a tap on a Session shows its screen at once and waits until the Tab shows it, and Back goes to the Session list', () => {
  expect(steps(go('s2'))).toEqual({ screen: 'view', trail: [], waits: true });
  expect(steps(go('s2'), shows('t1|s2'))).toEqual({ screen: 'view', trail: [], waits: false });
  expect(steps(go('s2'), shows('t1|s2'), { do: 'back' })).toEqual({ screen: 'list', trail: [], waits: false });
  expect(steps(go('s2'), { do: 'back' })).toEqual({ screen: 'list', trail: [], waits: false });
});

test('Back before the Tab shows the Session keeps the Session list, also when the Tab shows it later', () => {
  expect(steps(go('s2'), { do: 'back' }, shows('t1|s2'))).toEqual({ screen: 'list', trail: [], waits: false });
  expect(steps(go('s2'), { do: 'list' }, shows('t1|s2'))).toEqual({ screen: 'list', trail: [], waits: false });
  expect(steps(go('s2'), { do: 'back' }, go('s3'), shows('t1|s3'))).toEqual({ screen: 'view', trail: [], waits: false });
});

test('a new Session that starts after Back from its form leaves the Session list in front, and a Tab that opens after it still shows', () => {
  const sent = [go('new-session'), shows('t1|new-session')];
  expect(steps(...sent, shows('t1|s9')).screen).toBe('view');
  expect(steps(...sent, { do: 'back' }, shows('t1|s9'))).toEqual({ screen: 'list', trail: [], waits: false });
  expect(steps(...sent, { do: 'back' }, shows('t1|s9'), shows('t2|s4')).screen).toBe('view');
  expect(steps(...sent, { do: 'back' }, shows('t2|s4')).screen).toBe('view');
});

test('Back from a Session that a page opened goes to the page first, and then to the Session list', () => {
  const opened = [go('search.main'), shows('t1|search.main'), shows('t1|s2')];
  expect(steps(...opened)).toEqual({ screen: 'view', trail: ['t1|search.main'], waits: false });
  expect(steps(...opened, { do: 'back' }, shows('t1|search.main'))).toEqual({ screen: 'view', trail: [], waits: false });
  expect(steps(...opened, { do: 'back' }, shows('t1|search.main'), { do: 'back' })).toEqual({ screen: 'list', trail: [], waits: false });
});

test('the New Session form and a closed Tab are no step for Back', () => {
  expect(steps(go('new-session'), shows('t1|new-session'), shows('t1|s3')).trail).toEqual([]);
  expect(steps(go('s2'), shows('t1|s2'), { do: 'stay' }, shows('t2|s4'))).toEqual({ screen: 'view', trail: [], waits: false });
  expect(steps({ do: 'stay' }, shows('t2|s4'))).toEqual({ screen: 'list', trail: [], waits: false });
  const again: NavEvent = { do: 'open', pending: null, jump: false };
  expect(steps(again)).toEqual({ screen: 'view', trail: [], waits: false });
  expect(steps(go('search.main'), shows('t1|search.main'), shows('t1|s2'), again)).toEqual({ screen: 'view', trail: ['t1|search.main'], waits: false });
});

test('the delete of the Session that shows goes to the Session list and stays there when the Tab shows another Session, and a deleted Session is no step for Back', () => {
  const gone = (...views: string[]): NavEvent => ({ do: 'gone', views });
  expect(steps(go('s2'), shows('t1|s2'), gone('s2'), shows('t1|s1'))).toEqual({ screen: 'list', trail: [], waits: false });
  expect(steps(go('search.main'), shows('t1|search.main'), shows('t1|s2'), shows('t1|s3'), gone('s2'))).toEqual({ screen: 'view', trail: ['t1|search.main'], waits: false });
});

test('beside the open list, a pick in the list is no step for Back, and a Session that a page opened is one', () => {
  const pick: NavEvent = { do: 'open', pending: null, jump: true };
  expect(steps(pick, shows('t1|s2'), pick, shows('t1|search.main')).trail).toEqual([]);
  expect(steps(pick, shows('t1|search.main'), shows('t1|s2')).trail).toEqual(['t1|search.main']);
});

test('a page that an entry of the Session list opened knows it, so its first Back goes to the list, and a page from the bar does not', () => {
  const start: NavState = { screen: 'list', key: 't1|s1', pending: null, trail: [], next: null, turn: 0, entry: false };
  const entry = (...events: NavEvent[]): NavState => events.reduce(navStep, start);
  const git: NavEvent = { do: 'open', pending: { title: 'shop', sub: null, to: 'git.main', nav: true }, jump: false, deep: true };
  const again: NavEvent = { do: 'open', pending: null, jump: false, deep: true };
  expect(entry(git, shows('t1|git.main'))).toMatchObject({ screen: 'view', trail: [], entry: true });
  expect(entry(git, shows('t1|git.main'), { do: 'back' })).toMatchObject({ screen: 'list', entry: false });
  expect(entry(git, shows('t1|git.main'), shows('t1|s2'), { do: 'back' }, shows('t1|git.main'))).toMatchObject({ screen: 'view', trail: [], entry: true });
  expect(entry(shows('t1|git.main')).entry).toBe(true);
  expect(entry(again).entry).toBe(true);
  expect(entry(again, again).entry).toBe(true);
  expect(entry(go('git.main'), shows('t1|git.main'), again).entry).toBe(false);
  expect(entry(git, shows('t1|git.main'), go('inbox.main'), shows('t1|inbox.main')).entry).toBe(false);
});

test('a tap on a notification starts with its Session, waits until the Tab shows it, and Back goes to the Session list', () => {
  const start = navStart(true, null, 's2', null);
  expect([start, ...['t1|s1', 't1|s2'].map((key) => navStep(start, shows(key)))].map(({ screen, pending }) => [screen, pending?.to ?? null])).toEqual([
    ['view', 's2'],
    ['view', 's2'],
    ['view', null],
  ]);
  const opened = [shows('t1|s1'), shows('t1|s2')].reduce(navStep, start);
  expect(opened).toMatchObject({ screen: 'view', pending: null, trail: [] });
  expect(navStep(opened, { do: 'back' }).screen).toBe('list');
});

test('the phone starts with the Session list, and a page that loads again starts with the screen that it showed', () => {
  expect([navStart(true, null, null, null), navStart(true, null, null, 'list'), navStart(true, null, null, 'view'), navStart(false, null, null, 'list')].map(({ screen }) => screen)).toEqual(['list', 'list', 'view', 'view']);
});

test('the Ctrl key of the phone makes a control character of the next letter, and leaves longer text as it is', () => {
  expect(['c', 'C', 'd', '['].map(controlOf)).toEqual(['\x03', '\x03', '\x04', '\x1b']);
  expect(['ls', '\x1b[A', '1'].map(controlOf)).toEqual(['ls', '\x1b[A', '1']);
});

test('Back opens the Session panel again when a tap in the panel led away from it: a page or another Session opens it at once, and a jump in the same chat keeps the chat until the next Back', () => {
  const chat = 't1|s1';
  const git = 't1|git.page';
  const away = panelAfter(null, { from: chat, to: git, open: true, back: false });
  expect(away).toEqual({ left: { view: chat, how: 'away' }, opens: false });
  expect(panelAfter(away.left, { from: git, to: chat, open: false, back: true })).toEqual({ left: null, opens: true });
  expect(panelAfter(away.left, { from: git, to: chat, open: false, back: false })).toEqual({ left: null, opens: false });
  const jumped: PanelLeft = { view: chat, how: 'jump' };
  expect(panelAfter(jumped, { from: chat, to: git, open: false, back: false })).toEqual({ left: jumped, opens: false });
  expect(panelAfter(jumped, { from: git, to: chat, open: false, back: true })).toEqual({ left: jumped, opens: false });
  expect(panelAfter(null, { from: chat, to: git, open: false, back: false })).toEqual({ left: null, opens: false });
});
