import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

// The app is started the way the phone starts it: a #root element, then
// the app's entry module (main.tsx), imported fresh for every opening so
// that the version handed over at build time (VITE_APP_VERSION) is read
// anew. Stand-ins:
// - the platform: Capacitor says Android (native) or the website;
// - the network: the global fetch, answering GitHub's latest release as
//   each scenario's Given says (a release, an error, garbage, offline);
// - the clock: only Date is faked, so the app's timers run as usual;
// - the browser: window.open and anchor clicks are recorded, not followed;
// - the canvas: react-konva draws nothing, as in the app's other tests.
// localStorage is emptied before each test; it is kept between the
// openings of one test, as a phone keeps it between two launches.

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

// The app's React roots, recorded above, are unmounted before each opening
// and at the end of each test: emptying the document leaves them mounted,
// and a timer of theirs (the filters' debounce) would then fire once the
// test environment is torn down ("window is not defined").
function unmountApps() {
  while (roots.length) roots.pop()!.unmount();
}

const API = 'https://api.github.com/repos/JN0V/PixCollage/releases/latest';
const LATEST_APK = 'https://github.com/JN0V/PixCollage/releases/latest/download/PixCollage.apk';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = new Date('2026-03-01T10:00:00Z').getTime();

type Answer =
  | { kind: 'release'; tag: string; assets?: string[] }
  | { kind: 'offline' }
  | { kind: 'error' }
  | { kind: 'garbage' };

let answer: Answer = { kind: 'release', tag: 'v1.2.3' };
const fetchMock = vi.fn();

function assetUrl(tag: string, name: string) {
  return `https://github.com/JN0V/PixCollage/releases/download/${tag}/${name}`;
}

function respond(status: number, text: string) {
  return new Response(text, { status, headers: { 'content-type': 'application/json' } });
}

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

// Opens the app: Android or the website, the version handed over at
// build time (none: no VITE_APP_VERSION), in a language.
async function openApp(options: { version?: string; android?: boolean; lang?: 'en' | 'fr' }) {
  const { version, android = true, lang = 'en' } = options;
  unmountApps();
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.id = 'root';
  document.body.appendChild(root);
  platform.native = android;
  vi.stubEnv('VITE_APP_VERSION', version);
  vi.resetModules();
  const { default: i18n } = await import('../i18n/config');
  await i18n.changeLanguage(lang);
  await import('../main');
}

function versionPattern(version: string) {
  return new RegExp(`(^|[^0-9.])${version.replace(/\./g, '\\.')}(?![0-9])`);
}

// The banner: the smallest element around the text naming the version
// that holds two actions (buttons or links) beside it.
async function findBanner(version: string): Promise<HTMLElement> {
  const pattern = versionPattern(version);
  const named = await screen.findByText(
    (_, el) =>
      !!el &&
      el.tagName !== 'SCRIPT' &&
      pattern.test(el.textContent ?? '') &&
      !Array.from(el.children).some((child) => pattern.test(child.textContent ?? '')),
    undefined,
    { timeout: 4000 },
  );
  let node: HTMLElement | null = named;
  while (node && node.id !== 'root' && node.querySelectorAll('button, a, [role="button"]').length < 2) {
    node = node.parentElement;
  }
  expect(node, `no element around "${version}" holds two actions`).not.toBeNull();
  expect(node!.id, `the actions beside "${version}" are the whole app's, not a banner's`).not.toBe('root');
  return node!;
}

function actionLabels(banner: HTMLElement) {
  return Array.from(banner.querySelectorAll('button, a, [role="button"]')).map(
    (el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
  );
}

// No banner: no Update nor Later action, and no text naming the version.
function expectNoBanner(...versions: string[]) {
  expect(screen.queryByText('Update'), 'an Update action shows').toBeNull();
  expect(screen.queryByText('Later'), 'a Later action shows').toBeNull();
  const text = document.body.textContent ?? '';
  for (const version of versions) {
    expect(text, `the page names version ${version}`).not.toMatch(versionPattern(version));
  }
}

const opened: string[] = [];

beforeEach(() => {
  localStorage.clear();
  answer = { kind: 'release', tag: 'v1.2.3' };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: unknown) => {
    if (!urlOf(input).startsWith(API)) throw new TypeError('Failed to fetch');
    switch (answer.kind) {
      case 'offline':
        throw new TypeError('Failed to fetch');
      case 'error':
        return respond(500, JSON.stringify({ message: 'Server Error' }));
      case 'garbage':
        return respond(200, '<html>not json');
      case 'release': {
        const tag = answer.tag;
        const assets = (answer.assets ?? ['PixCollage.apk']).map((name) => ({
          name,
          content_type: 'application/vnd.android.package-archive',
          browser_download_url: assetUrl(tag, name),
        }));
        return respond(
          200,
          JSON.stringify({
            tag_name: tag,
            name: tag,
            draft: false,
            prerelease: false,
            html_url: `https://github.com/JN0V/PixCollage/releases/tag/${tag}`,
            assets,
          }),
        );
      }
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  opened.length = 0;
  vi.spyOn(window, 'open').mockImplementation((url?: string | URL) => {
    opened.push(urlOf(url));
    return null;
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    opened.push(this.href);
  });
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
});

afterEach(async () => {
  unmountApps();
  // React ends its work in tasks of its own: let them run.
  await new Promise((resolve) => setTimeout(resolve, 50));
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// New version
// Given the Android app in version 1.2.2 and a latest release v1.2.3
// that holds PixCollage.apk, When I open the app, Then a small banner
// says that version 1.2.3 is available, with "Update" and "Later".
// Clauses: Android (native platform); version 1.2.2 (VITE_APP_VERSION);
// the latest release v1.2.3 holding PixCollage.apk (the GitHub answer);
// the banner names 1.2.3, exactly (not 1.2.2, not 1.2.30); it says it is
// available (its text, around the version); its two actions read exactly
// "Update" and "Later". "Small" is a look, read by a person.
// Cheapest wrong change: a banner naming the app's own version, or with
// other words on its actions; each fails.
it('shows a banner saying version 1.2.3 is available, with Update and Later', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2' });

  const banner = await findBanner('1.2.3');
  expect(banner.textContent).toMatch(/available/i);
  expect(banner.textContent).not.toMatch(versionPattern('1.2.2'));
  const labels = actionLabels(banner);
  expect(labels).toContain('Update');
  expect(labels).toContain('Later');
}, 30000);

// Update
// Given the banner, When I tap "Update", Then the phone's browser opens
// the link of the new APK.
// Clauses: the banner (version 1.2.2 on Android, release v1.2.3 with
// PixCollage.apk); the tap on "Update"; the browser opens (window.open,
// a link clicked, or the action being a link) the APK's link: the
// latest download address the Scope names, or the release's own
// PixCollage.apk address, and nothing else.
// Cheapest wrong change: opening the release page, or nothing; each fails.
it('opens the new APK link in the browser when Update is tapped', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2' });
  const banner = await findBanner('1.2.3');

  const update = within(banner).getByText('Update');
  const link = update.closest('a');
  fireEvent.click(update);
  if (link?.href) opened.push(link.href);

  const allowed = [LATEST_APK, assetUrl('v1.2.3', 'PixCollage.apk')];
  expect(allowed).toContain(opened.find((url) => allowed.includes(url)) ?? opened[0]);
}, 30000);

// Later
// Given the banner, When I tap "Later", Then it closes, and no version
// is offered again for seven days.
// Two tests, both with Later tapped at T0, each with a single opening
// after it, so no check made in between can stand in the way.
// This one: within the seven days.
// Clauses: the banner (1.2.2, release v1.2.3); the tap on "Later"; it
// closes (no Update action, no 1.2.3 left); no version offered again:
// opened 6 days 23 hours later, with an even newer v1.2.4 out, no
// banner for 1.2.3 nor 1.2.4.
// Cheapest wrong change: hiding the banner for this launch only, or
// for that version only (fails on 1.2.4).
it('closes the banner on Later and offers no version again within seven days', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2' });
  const banner = await findBanner('1.2.3');

  fireEvent.click(within(banner).getByText('Later'));
  await waitFor(() => expectNoBanner('1.2.3'));

  answer = { kind: 'release', tag: 'v1.2.4' };
  vi.setSystemTime(T0 + 6 * DAY + 23 * HOUR);
  await openApp({ version: '1.2.2' });
  await sleep(800);
  expectNoBanner('1.2.3', '1.2.4');
}, 40000);

// Later, after the seven days.
// Clauses: Later tapped at T0 on the 1.2.3 banner; the next opening,
// 7 days and 1 hour later, with v1.2.4 out: the banner offers 1.2.4.
// Cheapest wrong change: hiding the banner forever after Later; it fails.
it('offers a version again once seven days have passed since Later', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2' });
  const banner = await findBanner('1.2.3');

  fireEvent.click(within(banner).getByText('Later'));
  await waitFor(() => expectNoBanner('1.2.3'));

  answer = { kind: 'release', tag: 'v1.2.4' };
  vi.setSystemTime(T0 + 7 * DAY + HOUR);
  await openApp({ version: '1.2.2' });
  const again = await findBanner('1.2.4');
  const labels = actionLabels(again);
  expect(labels).toContain('Update');
  expect(labels).toContain('Later');
}, 40000);

// Up to date
// Given the Android app in version 1.2.3 and a latest release v1.2.3,
// or an older one, When I open the app, Then no banner shows.
// Clauses: Android, version 1.2.3; the release asked for (GitHub was
// asked: the check did run); the same v1.2.3, and an older v1.2.2; no
// banner in either (no Update or Later, no version named).
// Cheapest wrong change: offering any release that differs from the
// app's version (fails on v1.2.2).
it('shows no banner when the latest release is the same version', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.3' });

  await waitFor(() => expect(apiCalls()).toBeGreaterThan(0), { timeout: 4000 });
  await sleep(500);
  expectNoBanner('1.2.3');
}, 30000);

it('shows no banner when the latest release is older', async () => {
  answer = { kind: 'release', tag: 'v1.2.2' };
  await openApp({ version: '1.2.3' });

  await waitFor(() => expect(apiCalls()).toBeGreaterThan(0), { timeout: 4000 });
  await sleep(500);
  expectNoBanner('1.2.2', '1.2.3');
}, 30000);

// Numbers, not text
// Given the app in version 1.2.9 and a latest release v1.2.10, When I
// open the app, Then the banner shows.
// Clauses: version 1.2.9; release v1.2.10 (larger as numbers, smaller
// as text); the banner shows, naming 1.2.10 with Update and Later.
// Cheapest wrong change: comparing the versions as strings; it fails.
it('shows the banner for 1.2.10 when the app is 1.2.9', async () => {
  answer = { kind: 'release', tag: 'v1.2.10' };
  await openApp({ version: '1.2.9' });

  const banner = await findBanner('1.2.10');
  const labels = actionLabels(banner);
  expect(labels).toContain('Update');
  expect(labels).toContain('Later');
}, 30000);

// Offline
// Given no network, or an answer that is an error or cannot be read,
// When I open the app, Then no banner and no message shows, and the app
// works as today.
// Clauses: each of the three failures (fetch rejects; a 500 answer; a
// 200 answer that is not JSON); the check ran (GitHub was asked); no
// banner and no message: the page reads exactly as the same app built
// without a version (which never checks), word for word; works as
// today: the same page, and no unhandled error (the runner fails on one).
// Cheapest wrong change: an error toast or a banner with no version on
// failure; each fails the page comparison.
const failures: Array<[string, Answer]> = [
  ['no network', { kind: 'offline' }],
  ['an error answer', { kind: 'error' }],
  ['an answer that cannot be read', { kind: 'garbage' }],
];
for (const [label, failure] of failures) {
  it(`shows no banner and no message and works as today on ${label}`, async () => {
    await openApp({});
    await sleep(500);
    const today = document.body.textContent;
    expect(today).toMatch(/Export/);

    answer = failure;
    await openApp({ version: '1.2.2' });
    await waitFor(() => expect(apiCalls()).toBeGreaterThan(0), { timeout: 4000 });
    await sleep(500);

    expect(document.body.textContent).toBe(today);
  }, 30000);
}

// Release without the file
// Given a latest release that does not hold PixCollage.apk, When I open
// the app, Then no banner shows.
// Clauses: a newer release v1.2.3 (so only the missing file stops it),
// holding another file but not PixCollage.apk; the check ran; no banner.
// Cheapest wrong change: offering any newer release; it fails.
it('shows no banner when the latest release does not hold PixCollage.apk', async () => {
  answer = { kind: 'release', tag: 'v1.2.3', assets: ['PixCollage-debug.apk', 'checksums.txt'] };
  await openApp({ version: '1.2.2' });

  await waitFor(() => expect(apiCalls()).toBeGreaterThan(0), { timeout: 4000 });
  await sleep(500);
  expectNoBanner('1.2.3');
}, 30000);

// Once a day
// Given a check made less than 24 hours ago, When I open the app again,
// Then GitHub is not asked again.
// Clauses: a check made (first opening asks GitHub); less than 24 hours
// ago (opened again 23 hours later); not asked again (the count of
// asks unchanged); and a day is the bound: 25 hours after the check,
// it is asked again.
// Cheapest wrong change: asking on every launch (fails at 23 hours), or
// asking once ever (fails at 25 hours).
it('does not ask GitHub again within 24 hours of a check', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2' });
  await waitFor(() => expect(apiCalls()).toBeGreaterThan(0), { timeout: 4000 });
  await sleep(500);
  const afterFirst = apiCalls();

  vi.setSystemTime(T0 + 23 * HOUR);
  await openApp({ version: '1.2.2' });
  await sleep(800);
  expect(apiCalls()).toBe(afterFirst);

  vi.setSystemTime(T0 + 25 * HOUR);
  await openApp({ version: '1.2.2' });
  await waitFor(() => expect(apiCalls()).toBeGreaterThan(afterFirst), { timeout: 4000 });
}, 40000);

// On the website
// Given the website, When I open it, Then GitHub is never asked and no
// banner shows.
// Clauses: the website (not native) with a version handed over and a
// newer release out, so only the platform stops it; GitHub never asked
// (no fetch to the API); no banner.
// Cheapest wrong change: checking on every platform; it fails.
it('never asks GitHub and shows no banner on the website', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2', android: false });
  await sleep(800);

  expect(apiCalls()).toBe(0);
  expectNoBanner('1.2.3');
}, 30000);

// French and English
// Given the app in French, When the banner shows, Then its text is in
// French.
// Clauses: French (the language set to fr); the banner shows (1.2.2,
// release v1.2.3); its text in French: its message and both actions
// differ from the English banner's, shown to the same app in English,
// and none reads "Update", "Later" or "available".
// Cheapest wrong change: the banner's words written in English only;
// it fails.
it('shows the banner in French when the app is in French', async () => {
  answer = { kind: 'release', tag: 'v1.2.3' };
  await openApp({ version: '1.2.2', lang: 'en' });
  const english = await findBanner('1.2.3');
  const englishText = english.textContent;
  const englishLabels = actionLabels(english);

  localStorage.clear();
  await openApp({ version: '1.2.2', lang: 'fr' });
  const french = await findBanner('1.2.3');

  const frenchLabels = actionLabels(french);
  expect(french.textContent).not.toBe(englishText);
  expect(french.textContent).not.toMatch(/available/i);
  expect(frenchLabels).not.toContain('Update');
  expect(frenchLabels).not.toContain('Later');
  for (const label of englishLabels) {
    expect(frenchLabels).not.toContain(label);
  }
}, 40000);
