import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

// The banner as the app shows it, on Android, with the clock, the
// platform and GitHub's answer faked (review of #46).

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: () => false,
  },
}));

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = new Date('2026-03-01T10:00:00Z').getTime();

let visibility: DocumentVisibilityState = 'visible';
const fetchMock = vi.fn();

function release(tag: string) {
  return new Response(JSON.stringify({ tag_name: tag, assets: [{ name: 'PixCollage.apk' }] }), { status: 200 });
}

async function openBanner() {
  vi.resetModules();
  const { default: i18n } = await import('../../i18n/config');
  await i18n.changeLanguage('en');
  const { UpdateBanner } = await import('../UpdateBanner');
  render(<UpdateBanner isLandscape={false} />);
}

async function comeBackAt(time: number) {
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  vi.setSystemTime(time);
  visibility = 'visible';
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  localStorage.clear();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  vi.stubEnv('VITE_APP_VERSION', '1.2.2');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('keeps Later tapped while a check runs: no banner when its answer lands', async () => {
  fetchMock.mockImplementation(async () => release('v1.2.3'));
  await openBanner();
  await flush();
  expect(screen.getByText('Later')).toBeTruthy();

  // Back more than a day later: a check starts, GitHub answers after 800 ms.
  fetchMock.mockImplementation(
    () => new Promise<Response>((resolve) => setTimeout(() => resolve(release('v1.2.3')), 800)),
  );
  await comeBackAt(T0 + DAY + HOUR);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  fireEvent.click(screen.getByText('Later'));
  expect(screen.queryByText('Later')).toBeNull();

  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(screen.queryByText('Later')).toBeNull();
  expect(screen.queryByText('Update')).toBeNull();
});

it('asks again on a later return when the first ask got no answer at all', async () => {
  fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
  await openBanner();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(60 * 1000); });

  fetchMock.mockImplementation(async () => release('v1.2.3'));
  await comeBackAt(T0 + DAY + HOUR);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Update')).toBeTruthy();
});
