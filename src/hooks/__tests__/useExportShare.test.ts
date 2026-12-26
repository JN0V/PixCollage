import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import i18n from '../../i18n/config';
import { useExport } from '../useExport';

// The export is run through its hook, on a stand-in for the Konva stage
// whose toDataURL gives the PNG `data:image/png;base64,QUJD`.
// Stand-ins, as in the app's messages tests:
// - Capacitor says whether the app runs native (Android) or in a browser.
// - Share stands in for Android's share plugin: as Android does, it
//   refuses a `data:` url (Android shares files and web links, not a
//   data url); given files, it resolves or rejects as each scenario's
//   Given says (an app took the image, or the sheet was closed).
// - Filesystem's writeFile resolves `{ uri: 'file:///cache/collage.png' }`;
//   Directory holds Documents and Cache.
// Messages are read in English, through the app's own translations.
const native = vi.hoisted(() => ({
  platform: false,
  sheet: 'taken' as 'taken' | 'closed',
  share: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.platform },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: (...args: unknown[]) => native.share(...args) },
}));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: (...args: unknown[]) => native.writeFile(...args) },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
}));

interface ShareOptions { title?: string; url?: string; files?: string[] }
interface WriteOptions { path: string; data: string; directory: string }

function androidShare(options: ShareOptions) {
  if (typeof options?.url === 'string' && options.url.startsWith('data:')) {
    return Promise.reject(new Error('Unsupported url'));
  }
  if (native.sheet === 'closed') return Promise.reject(new Error('Share canceled'));
  return Promise.resolve({ activityType: 'com.example.messages' });
}

function fakeStage() {
  const node = {
    className: 'Image',
    getClassName: () => 'Image',
    visible: () => true,
    getClientRect: () => ({ x: 0, y: 0, width: 540, height: 540 }),
  };
  return {
    toDataURL: vi.fn(() => 'data:image/png;base64,QUJD'),
    find: () => [node],
    width: () => 1080,
    height: () => 1080,
  };
}

const t = (key: string, options?: Record<string, unknown>) =>
  i18n.t(key, options as never) as unknown as string;

// Runs one export, as tapping "Export" does, and waits for its message.
async function exportOnce() {
  const stage = fakeStage();
  const stageRef = { current: stage as unknown as Konva.Stage };
  const setToast = vi.fn();
  const { result } = renderHook(() =>
    useExport({
      stageRef,
      canvasSize: { width: 1080, height: 1080 },
      gridMode: 'grid',
      selectedId: null,
      setSelectedId: vi.fn(),
      setToast,
      t,
    }),
  );
  await act(async () => {
    await result.current.handleExport();
  });
  await waitFor(() => expect(setToast).toHaveBeenCalled(), { timeout: 3000 });
  // Let a later message, if any, come too.
  await new Promise((resolve) => setTimeout(resolve, 100));
  return setToast;
}

function writesIn(directory: string) {
  return native.writeFile.mock.calls
    .map((call) => call[0] as WriteOptions)
    .filter((options) => options.directory === directory);
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  native.platform = true;
  native.sheet = 'taken';
  native.share.mockReset();
  native.share.mockImplementation(androidShare);
  native.writeFile.mockReset();
  native.writeFile.mockResolvedValue({ uri: 'file:///cache/collage.png' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useExport on Android, the share sheet', () => {
  // Share sheet opens
  // Given the Android app with a collage, When I tap "Export", Then
  // Android's share sheet opens and offers the collage as one PNG image
  // file.
  // Clauses: Android (isNativePlatform true); a collage (the stage
  // stand-in, its PNG base64 `QUJD`); the sheet opens: Share.share called
  // exactly once; with the collage as one file: `files` is exactly
  // ['file:///cache/collage.png'], the uri the cache write returned; not
  // as a data url: no `url` starting with `data:`; a PNG image file: the
  // file was written before the share, in the cache directory, named
  // `collage-<time>.png`, holding the image's base64 `QUJD`.
  // Cheapest wrong change: keep `url: uri`, or add `files` beside the
  // data url, or share a file never written: each fails.
  it('opens the share sheet with the collage as one PNG file written in the cache', async () => {
    await exportOnce();

    expect(native.share).toHaveBeenCalledTimes(1);
    const options = native.share.mock.calls[0][0] as ShareOptions;
    expect(options.files).toEqual(['file:///cache/collage.png']);
    expect(typeof options.url === 'string' && options.url.startsWith('data:')).toBe(false);
    const cacheWrites = writesIn('CACHE');
    expect(cacheWrites).toHaveLength(1);
    expect(cacheWrites[0].data).toBe('QUJD');
    expect(cacheWrites[0].path).toMatch(/^collage-\d+\.png$/);
    const cacheCall = native.writeFile.mock.calls.findIndex(
      (call) => (call[0] as WriteOptions).directory === 'CACHE',
    );
    expect(native.writeFile.mock.invocationCallOrder[cacheCall]).toBeLessThan(
      native.share.mock.invocationCallOrder[0],
    );
  }, 10000);

  // Shared
  // Given the share sheet open, When I choose an app and it takes the
  // image, Then PixCollage says "Export ready: use share to save the
  // image".
  // Clauses: the sheet open (Android, share given the collage as a
  // file); an app takes it (Share.share resolves for files, refusing a
  // data url as Android does); the one message shown is exactly
  // toast.exportReady's English text; nothing written in Documents.
  // Cheapest wrong change: keep the data url (Android refuses it, the
  // app falls back to Documents and says "Saved"): fails; showing
  // "Saved" after a share: fails.
  it('says the export is ready when an app takes the image', async () => {
    native.sheet = 'taken';

    const setToast = await exportOnce();

    expect(setToast.mock.calls).toEqual([['Export ready: use share to save the image']]);
    expect(writesIn('DOCUMENTS')).toEqual([]);
  }, 10000);

  // Sheet closed
  // Given the share sheet open, When I close it without choosing, Then
  // the collage is written in Documents and the app says so, as today.
  // Clauses: closed without choosing (Share.share rejects); written in
  // Documents: one writeFile in the Documents directory, holding the
  // image's base64 `QUJD`, named `collage-<time>.png`; the app says so:
  // the last message is exactly `Saved: Documents/` and that very name.
  // Cheapest wrong change: saying "Save/share unavailable" when the
  // sheet is closed, or writing only in the cache: each fails.
  it('writes the collage in Documents and says so when the sheet is closed', async () => {
    native.sheet = 'closed';

    const setToast = await exportOnce();

    const documentWrites = writesIn('DOCUMENTS');
    expect(documentWrites).toHaveLength(1);
    expect(documentWrites[0].data).toBe('QUJD');
    expect(documentWrites[0].path).toMatch(/^collage-\d+\.png$/);
    expect(setToast).toHaveBeenLastCalledWith(`Saved: Documents/${documentWrites[0].path}`);
  }, 10000);
});

describe('useExport in a browser', () => {
  // Web unchanged
  // Given the app in a browser, When I click "Export", Then the PNG is
  // downloaded and the app says "PNG export downloaded", as today.
  // Clauses: a browser (isNativePlatform false); downloaded: one link
  // clicked, its download name `collage-<time>.png`, its href the PNG
  // data url; neither Share nor Filesystem used; the message exactly
  // `PNG export downloaded`, the only one.
  // Cheapest wrong change: sending the browser through the cache write
  // and share: fails.
  it('downloads the PNG and says PNG export downloaded', async () => {
    native.platform = false;
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });

    const setToast = await exportOnce();

    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toMatch(/^collage-\d+\.png$/);
    expect(clicked[0].href).toBe('data:image/png;base64,QUJD');
    expect(native.share).not.toHaveBeenCalled();
    expect(native.writeFile).not.toHaveBeenCalled();
    expect(setToast.mock.calls).toEqual([['PNG export downloaded']]);
  }, 10000);
});
