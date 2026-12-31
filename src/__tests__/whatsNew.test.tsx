import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';

// "What's new" after an update of the Android app.
//
// The app starts here the way the phone starts it, as in
// updateCheck.test.tsx: a #root element, then the app's entry module
// (main.tsx), imported fresh each time the app opens. Stand-ins:
// - the platform: Capacitor reports Android (native) or the website;
// - the storage: localStorage. It is emptied before each test and kept
//   between the openings of one test, as a phone keeps it between two
//   launches;
// - the network: the global fetch, either answering (a 404) or offline;
// - the sentences shipped in the APK: the list of changes the app holds,
//   assumed to be WHATS_NEW in src/data/whatsNew.ts. It is newest first,
//   and each change has an id and its sentence in English and in French.
//   Each opening gets the list that version ships, so "an earlier
//   version" is the same app opened before with a shorter list. No change
//   holds a version number: the version passed at build time only goes
//   up between openings. No test imports the module itself, so code
//   without it fails on the window the scenario expects, not on a
//   missing file. A module mocked once with vi.mock is built once and
//   keeps the list of the first opening, so each opening registers its
//   own stand-in with vi.doMock after resetting the modules: WHATS_NEW is
//   then a plain array, the list that opening's APK ships.
// - the canvas: react-konva draws nothing, as in the app's other tests.

type Change = { id: string; en: string; fr: string };

const platform = vi.hoisted(() => ({ native: true }));
const roots = vi.hoisted(() => [] as Array<{ unmount: () => void }>);

vi.mock('react-dom/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('react-dom/client')>();
  return {
    ...original,
    createRoot: (...args: Parameters<typeof original.createRoot>) => {
      const root = original.createRoot(...args);
      roots.push(root);
      return root;
    },
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => platform.native,
    getPlatform: () => (platform.native ? 'android' : 'web'),
    isPluginAvailable: () => false,
  },
}));

vi.mock('react-konva', async () => {
  const React = await import('react');
  const stage = {
    toDataURL: () => 'data:image/png;base64,QUJD',
    find: () => [],
    width: () => 1080,
    height: () => 1080,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Stage = React.forwardRef((props: any, ref) => {
    React.useImperativeHandle(ref, () => stage);
    return React.createElement('div', null, props.children);
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Container = (props: any) => React.createElement(React.Fragment, null, props.children);
  const Nothing = () => null;
  return {
    Stage,
    Layer: Container,
    Group: Container,
    Image: Nothing,
    Transformer: Nothing,
    Rect: Nothing,
    Text: Nothing,
    Line: Nothing,
  };
});

function unmountApps() {
  while (roots.length) roots.pop()!.unmount();
}

const A: Change = {
  id: 'grid-keeps-photos',
  en: 'Changing the layout keeps your photos.',
  fr: 'Changer de disposition garde vos photos.',
};
const B: Change = {
  id: 'crop-keeps-angle',
  en: 'A turned photo keeps its angle after a crop.',
  fr: "Une photo tournée garde son angle après un recadrage.",
};
const C: Change = {
  id: 'texts-whole-export',
  en: 'Exported texts keep all their letters.',
  fr: 'Les textes exportés gardent toutes leurs lettres.',
};
const D: Change = {
  id: 'new-asks-first',
  en: 'New asks before emptying your collage.',
  fr: 'Nouveau demande avant de vider votre collage.',
};
const ALL = [A, B, C, D];

let online = true;
const fetchMock = vi.fn();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Opens the app on Android or on the website, with the version passed
// at build time, in a language, shipping the given changes (newest first).
async function openApp(options: { version: string; changes: Change[]; android?: boolean; lang?: 'en' | 'fr' }) {
  const { version, changes, android = true, lang = 'en' } = options;
  unmountApps();
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.id = 'root';
  document.body.appendChild(root);
  platform.native = android;
  const list = changes.map((change) => ({ ...change }));
  vi.stubEnv('VITE_APP_VERSION', version);
  vi.resetModules();
  // This opening's APK ships exactly this list. The new stand-in replaces
  // the last opening's: no vi.doUnmock before it, as vitest resolves the
  // queued unmock and mock of one module at the same time and applies
  // them in the order they resolve, so on a busy machine the unmock could
  // land last and the app would read the real list.
  vi.doMock('../data/whatsNew', async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return { ...actual, WHATS_NEW: list };
  });
  const { default: i18n } = await import('../i18n/config');
  await i18n.changeLanguage(lang);
  await import('../main');
}

// The window is the smallest element around the sentence that holds a
// button, and at most two buttons (its close button, perhaps a cross).
// It is never the app's own toolbar.
async function findWindow(sentence: string): Promise<HTMLElement> {
  const named = await screen.findByText(
    (_, el) =>
      !!el &&
      el.tagName !== 'SCRIPT' &&
      (el.textContent ?? '').includes(sentence) &&
      !Array.from(el.children).some((child) => (child.textContent ?? '').includes(sentence)),
    undefined,
    { timeout: 4000 },
  );
  let node: HTMLElement | null = named;
  while (node && node.id !== 'root' && node.querySelectorAll('button, [role="button"]').length < 1) {
    node = node.parentElement;
  }
  expect(node, `no button stands beside "${sentence}"`).not.toBeNull();
  expect(node!.id, `no button stands beside "${sentence}" but the app's own`).not.toBe('root');
  expect(
    node!.querySelectorAll('button, [role="button"]').length,
    `the buttons beside "${sentence}" are the app's toolbar, not a window's`,
  ).toBeLessThanOrEqual(2);
  return node!;
}

function buttonLabels(win: HTMLElement) {
  return Array.from(win.querySelectorAll('button, [role="button"]'))
    .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter((label) => /\p{L}/u.test(label));
}

function closeWindow(win: HTMLElement) {
  const button = win.querySelector('button, [role="button"]') as HTMLElement;
  fireEvent.click(button);
}

// Setup only: lets the app settle, and closes the window telling the
// sentence if one shows. It never fails: whether the window shows here
// is another test's Then.
async function closeIfShown(sentence: string) {
  await sleep(1500);
  if (!(document.body.textContent ?? '').includes(sentence)) return;
  try {
    closeWindow(await findWindow(sentence));
    await waitFor(() => expect(document.body.textContent).not.toContain(sentence));
  } catch {
    // no window to close: the setup goes on
  }
}

// No window: no change's sentence in either language, and no "What's new".
function expectNoWindow() {
  const text = document.body.textContent ?? '';
  expect(text, 'a "What\'s new" title shows').not.toMatch(/what['’]s new/i);
  for (const change of ALL) {
    expect(text, `the page tells "${change.en}"`).not.toContain(change.en);
    expect(text, `the page tells "${change.fr}"`).not.toContain(change.fr);
  }
}

beforeEach(() => {
  localStorage.clear();
  online = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => {
    if (!online) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
});

afterEach(async () => {
  unmountApps();
  await new Promise((resolve) => setTimeout(resolve, 50));
  document.body.innerHTML = '';
  // No vi.doUnmock here: it would be resolved with the next opening's
  // vi.doMock, in either order (see openApp).
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// shown once after an update
// Given an app that already ran an earlier version holding this feature,
// When it starts for the first time in a version that brings a change its
// user sees, Then a "What's new" window lists that change in one short
// sentence, And once closed, it does not come back at the next start.
// Clauses:
// - the earlier version holding the feature: 1.2.20 opened first,
//   shipping change A;
// - the first start in 1.2.21, which ships B too;
// - the window says "What's new";
// - it lists B's sentence as written, and not A's, which the earlier
//   version brought;
// - closed with its button, it goes;
// - started again in 1.2.21, no window shows.
// Cheapest wrong change: listing every shipped change (fails on A), or
// telling them at every start (fails at the next start).
it('shows the new change once after an update, and not again once closed', async () => {
  await openApp({ version: '1.2.20', changes: [A] });
  await sleep(800);

  await openApp({ version: '1.2.21', changes: [B, A] });
  const win = await findWindow(B.en);
  expect(win.textContent).toMatch(/what['’]s new/i);
  expect(win.textContent).not.toContain(A.en);

  closeWindow(win);
  await waitFor(() => expect(document.body.textContent).not.toContain(B.en));

  await openApp({ version: '1.2.21', changes: [B, A] });
  await sleep(800);
  expectNoWindow();
}, 40000);

// versions skipped
// Given two versions were published since the one last opened, each with
// its own change, When the app starts in the newest, Then the window lists
// the changes of both, the newest first, And none the user was already
// shown.
// Clauses:
// - 1.2.20 opened with A, then 1.2.21 bringing B, its window closed if
//   it shows (setup that never fails: B is the change already shown);
// - 1.2.22 (bringing C) and 1.2.23 (bringing D) published, 1.2.22 never
//   opened;
// - the start in 1.2.23;
// - the window lists D and C, with D before C;
// - B (already shown) and A are not in it.
// Cheapest wrong change: listing only the newest version's change (fails
// on C), or listing in reverse order (fails on the order).
it('lists the changes of every skipped version, newest first, and none already shown', async () => {
  await openApp({ version: '1.2.20', changes: [A] });
  await sleep(800);
  await openApp({ version: '1.2.21', changes: [B, A] });
  await closeIfShown(B.en);

  await openApp({ version: '1.2.23', changes: [D, C, B, A] });
  const win = await findWindow(D.en);
  expect(win.textContent).toContain(C.en);
  const text = win.textContent ?? '';
  expect(text.indexOf(D.en), 'the newest change comes first').toBeLessThan(text.indexOf(C.en));
  expect(text).not.toContain(B.en);
  expect(text).not.toContain(A.en);
}, 40000);

// nothing to tell
// Given a new version that changed nothing its user sees, When the app
// starts, Then no window shows.
// Clauses:
// - the app ran 1.2.20, shipping A;
// - a new version 1.2.21 ships the same changes, none new;
// - the start;
// - no window shows, and no sentence.
// Cheapest wrong change: telling the shipped changes at each new version
// (fails: A shows).
// A guard: the base shows no window either.
it('shows no window when the new version brings no new change', async () => {
  await openApp({ version: '1.2.20', changes: [A] });
  await sleep(800);

  await openApp({ version: '1.2.21', changes: [A] });
  await sleep(1500);
  expectNoWindow();
}, 40000);

// first install
// Given a phone where the app keeps no record of what was shown, When it
// starts, Then no window shows, and the next version's changes will be
// told.
// Clauses:
// - an empty storage;
// - the start in 1.2.21, shipping B and A;
// - no window shows;
// - the next version 1.2.22 brings C: its window lists C, and not B
//   nor A, which came with the install.
// Cheapest wrong change: telling everything shipped on a first start
// (fails first), or telling nothing ever after a first start (fails on C).
it('shows no window at first install, and tells the next version its change', async () => {
  await openApp({ version: '1.2.21', changes: [B, A] });
  await sleep(800);
  expectNoWindow();

  await openApp({ version: '1.2.22', changes: [C, B, A] });
  const win = await findWindow(C.en);
  expect(win.textContent).not.toContain(B.en);
  expect(win.textContent).not.toContain(A.en);
}, 40000);

// the app's language
// Given the app is in French, When the window shows, Then its title, its
// sentences and its button are in French; in English, all in English.
// Clauses:
// - English: the title "What's new", B's English sentence and not its
//   French one, a labelled button;
// - French (same steps, storage emptied): B's French sentence and not
//   its English one; no "What's new"; a title (the window's text beside
//   its sentence and button) other than the English one; no button
//   label that is one of the English ones.
// Cheapest wrong change: French sentences under an English title or
// button (fails on the title or the button).
it('shows the window all in French in French, and all in English in English', async () => {
  await openApp({ version: '1.2.20', changes: [A], lang: 'en' });
  await sleep(800);
  await openApp({ version: '1.2.21', changes: [B, A], lang: 'en' });
  const english = await findWindow(B.en);
  const englishText = english.textContent ?? '';
  const englishLabels = buttonLabels(english);
  expect(englishText).toMatch(/what['’]s new/i);
  expect(englishText).not.toContain(B.fr);
  expect(englishLabels.length, 'the English window has no labelled button').toBeGreaterThan(0);
  let englishTitle = englishText.replace(B.en, '');
  for (const label of englishLabels) englishTitle = englishTitle.replace(label, '');

  localStorage.clear();
  await openApp({ version: '1.2.20', changes: [A], lang: 'fr' });
  await sleep(800);
  await openApp({ version: '1.2.21', changes: [B, A], lang: 'fr' });
  const french = await findWindow(B.fr);
  const frenchText = french.textContent ?? '';
  const frenchLabels = buttonLabels(french);
  expect(frenchText).not.toContain(B.en);
  expect(frenchText).not.toMatch(/what['’]s new/i);
  expect(frenchLabels.length, 'the French window has no labelled button').toBeGreaterThan(0);
  for (const label of frenchLabels) {
    expect(englishLabels, `the French button reads "${label}", as in English`).not.toContain(label);
  }
  let frenchTitle = frenchText.replace(B.fr, '');
  for (const label of frenchLabels) frenchTitle = frenchTitle.replace(label, '');
  expect(frenchTitle, 'the French window has no title').toMatch(/\p{L}/u);
  expect(frenchTitle.trim()).not.toBe(englishTitle.trim());
}, 60000);

// the app's language: a missing sentence fails a test.
// Given the changes the APK ships, When each is read, Then it has its
// sentence in English and in French.
// Clauses:
// - at least one change (this feature's own);
// - each change has its own id;
// - each has an English sentence and a French one, neither empty, and
//   the French is not the English copied.
// The module is looked up with a glob: on code without it, the lookup
// finds nothing and the first assertion fails ("ships no change").
// Cheapest wrong change: a change with its English sentence only; fails.
it('ships every change with its sentence in English and in French', async () => {
  const found = import.meta.glob('../data/whatsNew.ts');
  const load = Object.values(found)[0];
  expect(load, 'the app ships no list of changes with their sentences').toBeDefined();
  const actual = (await vi.importActual(Object.keys(found)[0])) as { WHATS_NEW?: Change[] };
  const WHATS_NEW = actual.WHATS_NEW ?? [];
  expect(WHATS_NEW.length, 'the app ships no change').toBeGreaterThan(0);
  const ids = WHATS_NEW.map((change) => change.id);
  expect(new Set(ids).size, 'two changes share an id').toBe(ids.length);
  for (const change of WHATS_NEW) {
    expect(typeof change.id === 'string' && change.id.trim() !== '', 'a change has no id').toBe(true);
    expect(typeof change.en === 'string' && change.en.trim() !== '', `${change.id} has no English sentence`).toBe(true);
    expect(typeof change.fr === 'string' && change.fr.trim() !== '', `${change.id} has no French sentence`).toBe(true);
    expect(change.fr.trim(), `${change.id}: the French sentence is the English one`).not.toBe(change.en.trim());
  }
});

// no network
// Given a phone with no network, When the updated app starts, Then the
// window shows all the same.
// Clauses:
// - every fetch fails and the phone reports it is offline, from the
//   earlier version on;
// - the start in 1.2.21, whose APK ships B (its own stand-in, set up
//   by that opening);
// - the window lists B, under "What's new".
// Cheapest wrong change: reading the changes from GitHub's release
// notes (fails: nothing to read).
it('shows the window with no network', async () => {
  online = false;
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await openApp({ version: '1.2.20', changes: [A] });
  await sleep(800);

  await openApp({ version: '1.2.21', changes: [B, A] });
  const win = await findWindow(B.en);
  expect(win.textContent).toMatch(/what['’]s new/i);
}, 40000);

// the website
// Given PixCollage opened in a browser, When a new version is online, Then
// no window shows.
// Clauses:
// - the website (not native), opened in 1.2.20, then in 1.2.21 that
//   brings B, so only the platform stops the window;
// - no window shows, and no sentence.
// Cheapest wrong change: telling on every platform; it fails.
it('shows no window on the website', async () => {
  await openApp({ version: '1.2.20', changes: [A], android: false });
  await sleep(800);
  await openApp({ version: '1.2.21', changes: [B, A], android: false });
  await sleep(800);
  expectNoWindow();
}, 40000);
