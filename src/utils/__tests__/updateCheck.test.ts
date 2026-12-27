import { describe, it, expect, vi } from 'vitest';
import {
  LATEST_RELEASE_API,
  checkForUpdate,
  checkForUpdateShared,
  compareVersions,
  onReturnToApp,
  parseVersion,
  snoozeUpdates,
  type UpdateCheckDeps,
} from '../updateCheck';

// Stand-ins for the network, the clock, the platform and the storage.
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 2, 1, 10);

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function release(tag: string, assets = ['PixCollage.apk']) {
  return new Response(JSON.stringify({ tag_name: tag, assets: assets.map((name) => ({ name })) }), { status: 200 });
}

function deps(overrides: Partial<UpdateCheckDeps> = {}): UpdateCheckDeps & { fetch: ReturnType<typeof vi.fn> } {
  return {
    currentVersion: '1.2.2',
    isAndroid: () => true,
    fetch: vi.fn(async () => release('v1.2.3')),
    now: () => T0,
    storage: memoryStorage(),
    ...overrides,
  } as UpdateCheckDeps & { fetch: ReturnType<typeof vi.fn> };
}

describe('versions', () => {
  it('parses 1.2.3 and v1.2.3, refuses anything else', () => {
    expect(parseVersion('1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('v1.2.10')).toEqual([1, 2, 10]);
    expect(parseVersion('1.2.3-beta')).toBeNull();
    expect(parseVersion('')).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
  });

  it('compares as numbers, not text', () => {
    expect(compareVersions([1, 2, 10], [1, 2, 9])).toBeGreaterThan(0);
    expect(compareVersions([1, 2, 3], [1, 2, 3])).toBe(0);
    expect(compareVersions([1, 2], [1, 2, 0])).toBe(0);
    expect(compareVersions([1, 2, 2], [1, 2, 3])).toBeLessThan(0);
  });
});

describe('checkForUpdate', () => {
  it('offers a newer release holding PixCollage.apk', async () => {
    const d = deps();
    expect(await checkForUpdate(d)).toBe('1.2.3');
    expect(d.fetch).toHaveBeenCalledWith(LATEST_RELEASE_API, expect.anything());
  });

  it('never asks without a version handed over, nor on the website', async () => {
    const noVersion = deps({ currentVersion: undefined });
    expect(await checkForUpdate(noVersion)).toBeNull();
    expect(noVersion.fetch).not.toHaveBeenCalled();

    const web = deps({ isAndroid: () => false });
    expect(await checkForUpdate(web)).toBeNull();
    expect(web.fetch).not.toHaveBeenCalled();
  });

  it('offers nothing for a release without PixCollage.apk', async () => {
    const d = deps({ fetch: vi.fn(async () => release('v1.2.3', ['other.apk'])) });
    expect(await checkForUpdate(d)).toBeNull();
  });

  it('gives null on no network, an error or garbage, and asks again next launch', async () => {
    for (const fail of [
      async () => {
        throw new TypeError('Failed to fetch');
      },
      async () => new Response('{}', { status: 500 }),
      async () => new Response('<html>', { status: 200 }),
    ]) {
      const d = deps({ fetch: vi.fn(fail) });
      expect(await checkForUpdate(d)).toBeNull();
      expect(await checkForUpdate(d)).toBeNull();
      expect(d.fetch).toHaveBeenCalledTimes(2);
    }
  });

  it('asks once a day, still offering the version found within the day', async () => {
    let now = T0;
    const d = deps({ now: () => now });
    expect(await checkForUpdate(d)).toBe('1.2.3');
    now = T0 + 23 * HOUR;
    expect(await checkForUpdate(d)).toBe('1.2.3');
    expect(d.fetch).toHaveBeenCalledTimes(1);
    now = T0 + 25 * HOUR;
    await checkForUpdate(d);
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it('offers nothing once the app is up to date, even from the day-old answer', async () => {
    const storage = memoryStorage();
    expect(await checkForUpdate(deps({ storage }))).toBe('1.2.3');
    expect(await checkForUpdate(deps({ storage, currentVersion: '1.2.3' }))).toBeNull();
  });

  it('offers nothing for seven days after Later', async () => {
    let now = T0;
    const d = deps({ now: () => now });
    snoozeUpdates(d);
    now = T0 + 7 * DAY - HOUR;
    expect(await checkForUpdate(d)).toBeNull();
    now = T0 + 7 * DAY + HOUR;
    expect(await checkForUpdate(d)).toBe('1.2.3');
  });
});

describe('checking again when back in the app (#46)', () => {
  it('shares the check in flight, then asks anew past the day', async () => {
    let now = T0;
    const storage = memoryStorage();
    const d = deps({ now: () => now, storage });
    const [a, b] = await Promise.all([checkForUpdateShared(d), checkForUpdateShared(d)]);
    expect([a, b]).toEqual(['1.2.3', '1.2.3']);
    expect(d.fetch).toHaveBeenCalledTimes(1);

    now = T0 + 2 * HOUR;
    await checkForUpdateShared(d);
    expect(d.fetch).toHaveBeenCalledTimes(1);

    now = T0 + 25 * HOUR;
    d.fetch.mockImplementation(async () => release('v1.2.4'));
    expect(await checkForUpdateShared(d)).toBe('1.2.4');
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it('asks again within the day when the last ask failed', async () => {
    let now = T0;
    const d = deps({ now: () => now });
    d.fetch.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await checkForUpdateShared(d)).toBeNull();
    now = T0 + 10 * 60 * 1000;
    expect(await checkForUpdateShared(d)).toBe('1.2.3');
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it('calls back only when the page turns visible, until stopped', () => {
    let state: DocumentVisibilityState = 'visible';
    const doc = new EventTarget() as unknown as Document;
    Object.defineProperty(doc, 'visibilityState', { get: () => state });
    const callback = vi.fn();
    const stop = onReturnToApp(callback, doc);

    state = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(callback).not.toHaveBeenCalled();
    state = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(1);

    stop();
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('keeps "Later" tapped while GitHub is being asked', async () => {
    let now = T0;
    const storage = memoryStorage();
    let answer!: (r: Response) => void;
    const d = deps({
      now: () => now,
      storage,
      fetch: vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
    });
    const result = checkForUpdate(d);
    await Promise.resolve();
    now = T0 + 300;
    snoozeUpdates(d);
    now = T0 + 800;
    answer(release('v1.2.3'));
    expect(await result).toBeNull();
  });

  it('gives up on an ask GitHub never answers, and asks again on a later return', async () => {
    let now = T0;
    const d = deps({ now: () => now, timeoutMs: 20 });
    d.fetch.mockImplementationOnce(() => new Promise<Response>(() => {}));
    expect(await checkForUpdateShared(d)).toBeNull();
    expect(d.fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);

    now = T0 + DAY + HOUR;
    expect(await checkForUpdateShared(d)).toBe('1.2.3');
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });
});
