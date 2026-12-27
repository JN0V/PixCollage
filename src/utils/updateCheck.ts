import { Capacitor } from '@capacitor/core';

// Update check for the Android app installed by hand (issue #39).
// At start and each time the app comes back to the screen, once a day
// at most (a failed ask, as with no network or no answer within 30 s,
// does not count), it asks GitHub for the latest release; when that
// release is newer than the app and holds PixCollage.apk, it offers it.
// "Later" puts every offer off for seven days, even when tapped while
// GitHub is being asked. It never runs on the website, nor in a build
// made without VITE_APP_VERSION.

export const LATEST_RELEASE_API = 'https://api.github.com/repos/JN0V/PixCollage/releases/latest';
export const LATEST_APK_URL = 'https://github.com/JN0V/PixCollage/releases/latest/download/PixCollage.apk';
export const APK_NAME = 'PixCollage.apk';

export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
/** An ask GitHub has not answered by then counts as failed: the next return asks again. */
export const FETCH_TIMEOUT_MS = 30 * 1000;

const KEY_LAST_CHECK = 'pixcollage.update.lastCheck';
const KEY_LATEST = 'pixcollage.update.latest';
const KEY_SNOOZED_AT = 'pixcollage.update.snoozedAt';

export interface UpdateCheckDeps {
  /** The app's version handed over at build time; none: never checks. */
  currentVersion: string | undefined;
  /** True on the Android app, false on the website. */
  isAndroid: () => boolean;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  now: () => number;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** How long an ask may wait for GitHub; FETCH_TIMEOUT_MS when left out. */
  timeoutMs?: number;
}

/** Parses `1.2.3` or `v1.2.3` into its numbers; anything else is null. */
export function parseVersion(text: unknown): number[] | null {
  if (typeof text !== 'string') return null;
  const match = /^v?(\d+(?:\.\d+)*)$/.exec(text.trim());
  if (!match) return null;
  return match[1].split('.').map(Number);
}

/** Compares two versions as numbers: >0 when a is newer, <0 when older, 0 when equal. */
export function compareVersions(a: number[], b: number[]): number {
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function readNumber(storage: UpdateCheckDeps['storage'], key: string): number | null {
  try {
    const text = storage.getItem(key);
    if (text === null) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function safeSet(storage: UpdateCheckDeps['storage'], key: string, value: string | null) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // storage full or refused: the check simply runs again next time
  }
}

/**
 * Asks GitHub for the latest release. Returns its version when it holds
 * PixCollage.apk, null when it does not, undefined when the answer could
 * not be had or read, or did not come within the time allowed.
 */
async function fetchLatest(deps: UpdateCheckDeps): Promise<string | null | undefined> {
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller?.abort();
      resolve(undefined);
    }, deps.timeoutMs ?? FETCH_TIMEOUT_MS);
  });
  try {
    return await Promise.race([askLatest(deps, controller?.signal), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

async function askLatest(deps: UpdateCheckDeps, signal: AbortSignal | undefined): Promise<string | null | undefined> {
  try {
    const response = await deps.fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) return undefined;
    const release: unknown = await response.json();
    if (!release || typeof release !== 'object') return undefined;
    const { tag_name: tag, assets } = release as { tag_name?: unknown; assets?: unknown };
    const version = parseVersion(tag);
    if (!version) return undefined;
    const hasApk =
      Array.isArray(assets) &&
      assets.some((asset) => asset && typeof asset === 'object' && (asset as { name?: unknown }).name === APK_NAME);
    return hasApk ? version.join('.') : null;
  } catch {
    return undefined;
  }
}

function isSnoozed(deps: UpdateCheckDeps): boolean {
  const now = deps.now();
  const snoozedAt = readNumber(deps.storage, KEY_SNOOZED_AT);
  return snoozedAt !== null && now >= snoozedAt && now - snoozedAt < SNOOZE_MS;
}

/**
 * The version to offer, or null. Never throws: any failure gives null,
 * so the app works as without the check.
 */
export async function checkForUpdate(deps: UpdateCheckDeps): Promise<string | null> {
  try {
    const current = parseVersion(deps.currentVersion);
    if (!current || !deps.isAndroid()) return null;

    const { storage } = deps;
    const now = deps.now();

    if (isSnoozed(deps)) return null;

    const lastCheck = readNumber(storage, KEY_LAST_CHECK);
    let latest: string | null;
    if (lastCheck !== null && now >= lastCheck && now - lastCheck < CHECK_INTERVAL_MS) {
      latest = storage.getItem(KEY_LATEST);
    } else {
      const answer = await fetchLatest(deps);
      if (answer === undefined) return null; // offline or unreadable: try again next time
      latest = answer;
      safeSet(storage, KEY_LAST_CHECK, String(now));
      safeSet(storage, KEY_LATEST, answer);
    }

    // "Later" may have been tapped while GitHub was being asked: it still holds.
    if (isSnoozed(deps)) return null;

    const latestVersion = parseVersion(latest);
    if (!latestVersion || compareVersions(latestVersion, current) <= 0) return null;
    return latestVersion.join('.');
  } catch {
    return null;
  }
}

/** "Later": no version is offered again for seven days. */
export function snoozeUpdates(deps: Pick<UpdateCheckDeps, 'now' | 'storage'>) {
  safeSet(deps.storage, KEY_SNOOZED_AT, String(deps.now()));
}

/** The real platform, network, clock and storage. */
export function defaultDeps(): UpdateCheckDeps {
  return {
    currentVersion: import.meta.env.VITE_APP_VERSION as string | undefined,
    isAndroid: () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android',
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    storage: window.localStorage,
  };
}

let pending: Promise<string | null> | null = null;

/**
 * Runs the check, sharing the one in flight: a start and a return to
 * the app at the same moment ask GitHub once. Each later call checks
 * again, within the bounds of checkForUpdate (once a day, Later, the
 * platform).
 */
export function checkForUpdateShared(deps?: UpdateCheckDeps): Promise<string | null> {
  if (!pending) {
    let started: Promise<string | null>;
    try {
      started = checkForUpdate(deps ?? defaultDeps());
    } catch {
      started = Promise.resolve(null);
    }
    pending = started.finally(() => {
      pending = null;
    });
  }
  return pending;
}

/**
 * Calls back each time the page turns visible again: on Android, the
 * app coming back to the screen (issue #46). Returns the unsubscribe.
 */
export function onReturnToApp(callback: () => void, doc: Document = document): () => void {
  const listener = () => {
    if (doc.visibilityState === 'visible') callback();
  };
  doc.addEventListener('visibilitychange', listener);
  return () => doc.removeEventListener('visibilitychange', listener);
}
