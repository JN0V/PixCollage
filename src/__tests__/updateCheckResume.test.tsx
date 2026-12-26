import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';

// Coming back to the Android app while it stays open: the update check
// runs again on the page's own visibilitychange event, at most once a
// day, never on the website, and "Later" still holds.
//
// The app is started the way the phone starts it: a #root element, then
// main.tsx, imported fresh, as in updateCheck.test.tsx. Stand-ins:
// - the platform: Capacitor says Android (native) or the website;
// - the network: the global fetch, which answers for GitHub's latest release;
// - the clock: only Date is faked, so the app's timers run as usual;
// - "back in the app": document.visibilityState is set to hidden, then
//   to visible, with a visibilitychange event each time, as the WebView does;
// - the canvas: react-konva draws nothing, as in the app's other tests.
//
// main.tsx mounts the app with no way to unmount it. So a spy that calls
// through records each listener added on document or window during a
// test, and the test removes them afterwards through the same target's
// own removeEventListener. That way an earlier test's app never asks
// for a version in a later test.

const platform = vi.hoisted(() => ({ native: true }));

// main.tsx keeps its React root to itself: record each one, so that the
// tests can unmount the app and leave none of its timers running.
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

const API = 'https://api.github.com/repos/JN0V/PixCollage/releases/latest';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const T0 = new Date('2026-03-01T10:00:00Z').getTime();

type Answer = { kind: 'release'; tag: string } | { kind: 'offline' };

let answer: Answer = { kind: 'release', tag: 'v1.2.3' };
const fetchMock = vi.fn();
let visibility: DocumentVisibilityState = 'visible';

// The call-through spies on document's and window's addEventListener.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let listenerSpies: Array<{ target: any; spy: MockInstance<any> }> = [];

function urlOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return (input as { url?: string })?.url ?? String(input);
}

// How many times GitHub's latest release was asked for.
function apiCalls() {
  return fetchMock.mock.calls.filter((call) => urlOf(call[0]).startsWith(API)).length;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function versionPattern(version: string) {
  return new RegExp(`(^|[^0-9.])${version.replace(/\./g, '\\.')}(?![0-9])`);
}

// Opens the app on Android (or the website) in a given version, in English.
async function openApp(options: { version: string; android?: boolean }) {
  const { version, android = true } = options;
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.id = 'root';
  document.body.appendChild(root);
  platform.native = android;
  vi.stubEnv('VITE_APP_VERSION', version);
  vi.resetModules();
  const { default: i18n } = await import('../i18n/config');
  await i18n.changeLanguage('en');
  await import('../main');
}

// I leave the app now and come back to it at the given time: the page
// turns hidden, then visible again, with a visibilitychange each time.
async function comeBackAt(time: number) {
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  await sleep(50);
  vi.setSystemTime(time);
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

// The banner shows: a text naming the version, with Update and Later.
async function expectBanner(version: string) {
  const pattern = versionPattern(version);
  await screen.findByText(
    (_, el) =>
      !!el &&
      el.tagName !== 'SCRIPT' &&
      pattern.test(el.textContent ?? '') &&
      !Array.from(el.children).some((child) => pattern.test(child.textContent ?? '')),
    undefined,
    { timeout: 4000 },
  );
  expect(screen.getByText('Update')).toBeTruthy();
  expect(screen.getByText('Later')).toBeTruthy();
}

// No banner: no Update or Later action, and no text naming the versions.
function expectNoBanner(...versions: string[]) {
  expect(screen.queryByText('Update'), 'an Update action shows').toBeNull();
  expect(screen.queryByText('Later'), 'a Later action shows').toBeNull();
  const text = document.body.textContent ?? '';
  for (const version of versions) {
    expect(text, `the page names version ${version}`).not.toMatch(versionPattern(version));
  }
}

beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  listenerSpies = ([document, window] as any[]).map((target) => ({
    target,
    // Calls through to the real method, with the caller's own `this`.
    spy: vi.spyOn(target, 'addEventListener'),
  }));
  localStorage.clear();
  answer = { kind: 'release', tag: 'v1.2.3' };
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => visibility === 'hidden' });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: unknown) => {
    if (!urlOf(input).startsWith(API)) throw new TypeError('Failed to fetch');
    if (answer.kind === 'offline') throw new TypeError('Failed to fetch');
    const tag = answer.tag;
    return new Response(
      JSON.stringify({
        tag_name: tag,
        assets: [{ name: 'PixCollage.apk', browser_download_url: `https://github.com/JN0V/PixCollage/releases/download/${tag}/PixCollage.apk` }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  vi.spyOn(window, 'open').mockImplementation(() => null);
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
});

afterEach(async () => {
  for (const root of roots.splice(0)) root.unmount();
  // React ends its work in tasks of its own: let them run.
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const { target, spy } of listenerSpies) {
    for (const args of spy.mock.calls) {
      try {
        target.removeEventListener(...args);
      } catch {
        // a listener that cannot be removed was never one of the app's
      }
    }
  }
  listenerSpies = [];
  document.body.innerHTML = '';
  Reflect.deleteProperty(document, 'visibilityState');
  Reflect.deleteProperty(document, 'hidden');
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Back in the app
// Given the app open since more than 24 hours, When I come back to it
// and a newer version is out, Then the banner shows.
// Clauses: the app is open (started at T0, never reopened) on Android
// in 1.2.2. Its start check finds nothing newer (v1.2.2), so no banner
// then. More than 24 hours pass (back at T0 + 25 hours). A newer
// version is out by then (v1.2.3). The banner shows, naming 1.2.3 with
// Update and Later, without reopening the app.
// Cheapest wrong change: checking only at start, as today. No banner
// shows, so the test fails.
it('shows the banner when I come back to the app open for more than 24 hours and a newer version is out', async () => {
  answer = { kind: 'release', tag: 'v1.2.2' };
  await openApp({ version: '1.2.2' });
  await waitFor(() => expect(apiCalls()).toBe(1), { timeout: 4000 });
  await sleep(300);
  expectNoBanner('1.2.3');

  answer = { kind: 'release', tag: 'v1.2.3' };
  await comeBackAt(T0 + 25 * HOUR);

  await expectBanner('1.2.3');
}, 30000);

// Not too often
// Given a check done 2 hours ago, When I come back to the app, Then it
// does not ask again.
// Clauses: a check done 2 hours ago (the start check at T0, which
// reached GitHub and found v1.2.2). A newer v1.2.3 is out by the
// return, so only the bound stops an ask. I come back at T0 + 2 hours.
// It does not ask again: the count of asks to GitHub stays at 1, and
// no banner shows.
// This is a guard: today no return ever asks. It turns red if a
// change asks on every return.
// Cheapest wrong change: asking on every return. The count goes to 2
// and the test fails.
it('does not ask again when I come back 2 hours after a check', async () => {
  answer = { kind: 'release', tag: 'v1.2.2' };
  await openApp({ version: '1.2.2' });
  await waitFor(() => expect(apiCalls()).toBe(1), { timeout: 4000 });

  answer = { kind: 'release', tag: 'v1.2.3' };
  await comeBackAt(T0 + 2 * HOUR);
  await sleep(800);

  expect(apiCalls()).toBe(1);
  expectNoBanner('1.2.3');
}, 30000);

// Network back
// Given the app started with no network, When I come back to it with
// the network on, Then it asks, and the banner shows if a newer
// version is out.
// Clauses: the app starts with no network, so the start ask fails and
// no banner shows. I come back 10 minutes later, well within a day,
// with the network on and v1.2.3 out. It asks: one more ask to GitHub.
// The banner shows, naming 1.2.3 with Update and Later.
// Cheapest wrong change: asking on a return only once a day has passed
// since the start, whether that check failed or not. No ask, so the
// test fails.
it('asks and shows the banner when I come back with the network on after starting offline', async () => {
  answer = { kind: 'offline' };
  await openApp({ version: '1.2.2' });
  await waitFor(() => expect(apiCalls()).toBe(1), { timeout: 4000 });
  await sleep(300);
  expectNoBanner('1.2.3');

  answer = { kind: 'release', tag: 'v1.2.3' };
  await comeBackAt(T0 + 10 * MINUTE);

  await waitFor(() => expect(apiCalls()).toBe(2), { timeout: 4000 });
  await expectBanner('1.2.3');
}, 30000);

// "Later" still holds
// Given I tapped "Later" 3 days ago, When I come back to the app, Then
// no banner shows.
// Clauses: the banner for 1.2.3 shows at T0, "Later" is tapped, and the
// app stays open. 3 days later, an even newer v1.2.4 is out. That is
// also past the day between checks, so only Later stops the banner.
// I come back. No banner shows for 1.2.3 or 1.2.4. This is a guard:
// today no return ever shows a banner.
// Cheapest wrong change: a return check that ignores Later. It fails.
it('shows no banner when I come back 3 days after tapping Later', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2' });
  await expectBanner('1.2.3');
  fireEvent.click(screen.getByText('Later'));
  await waitFor(() => expectNoBanner('1.2.3'));

  answer = { kind: 'release', tag: 'v1.2.4' };
  await comeBackAt(T0 + 3 * DAY);
  await sleep(800);

  expectNoBanner('1.2.3', '1.2.4');
}, 30000);

// Website
// Given PixCollage opened as a website, When I come back to its tab,
// Then it never asks for a version.
// Clauses: the website (not native), with a version handed over and a
// newer v1.2.3 out, so only the platform stops the ask. I come back to
// the tab more than a day later. GitHub is never asked (no fetch to the
// API), and no banner shows. This is a guard: the website never asks
// today.
// Cheapest wrong change: a return check that skips the platform test.
it('never asks for a version when I come back to the website tab', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2', android: false });
  await sleep(500);

  await comeBackAt(T0 + 25 * HOUR);
  await sleep(800);

  expect(apiCalls()).toBe(0);
  expectNoBanner('1.2.3');
}, 30000);
