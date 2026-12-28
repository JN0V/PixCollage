import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import i18n from '../../i18n/config';
import { useExport } from '../useExport';

// The export is run through its hook, in a browser (not native), on a
// stand-in for the Konva stage holding two photos (Image nodes), in grid
// mode. Its toDataURL fails as many times as a test asks, throwing ("the
// image cannot be made"; a canvas too large gives `data:,` in Chromium
// instead, see useExport.emptyImage.test.ts), then gives the
// PNG `data:image/png;base64,QUJD`. The element selected before the
// export is "photo-2". Messages go through the app's own translations.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }

function photo(box: Box) {
  let shown = true;
  const node = {
    className: 'Image',
    getClassName: () => 'Image',
    getType: () => 'Shape',
    name: () => '',
    hasName: () => false,
    id: () => '',
    visible: (v?: boolean) => {
      if (v === undefined) return shown;
      shown = v;
      return node;
    },
    isVisible: () => shown,
    getClientRect: () => ({ ...box }),
  };
  return node;
}

type Photo = ReturnType<typeof photo>;

const t = (key: string, options?: Record<string, unknown>) =>
  i18n.t(key, options as never) as unknown as string;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A collage whose image fails `failures` times, then can be made.
function collage(failures: number) {
  const photos: Photo[] = [
    photo({ x: 0, y: 0, width: 540, height: 1080 }),
    photo({ x: 540, y: 0, width: 540, height: 1080 }),
  ];
  let left = failures;
  const toDataURL = vi.fn((options: unknown) => {
    void options;
    if (left > 0) {
      left -= 1;
      throw new Error('canvas too large');
    }
    return 'data:image/png;base64,QUJD';
  });
  const find = (selector: string) => {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    return photos.filter((n) =>
      parts.some((p) => (p.startsWith('.') ? n.hasName() : n.className === p)),
    );
  };
  const stage = { toDataURL, find, width: () => 1080, height: () => 1080 };
  const stageRef = { current: stage as unknown as Konva.Stage };
  const setToast = vi.fn();
  const setSelectedId = vi.fn();
  const progress: number[] = [];
  const hook = renderHook(() => {
    const r = useExport({
      stageRef,
      canvasSize: { width: 1080, height: 1080 },
      gridMode: '2x2' as never,
      selectedId: 'photo-2',
      setSelectedId,
      setToast,
      t,
    });
    progress.push(r.exportProgress);
    return r;
  });
  const tapExport = async () => {
    await act(async () => {
      await hook.result.current.handleExport();
    });
  };
  return { photos, toDataURL, setToast, setSelectedId, progress, result: hook.result, tapExport };
}

// The key, in a language's translations, whose text is `text`.
function keyOf(bundle: Record<string, unknown>, text: string, prefix = ''): string | undefined {
  for (const [k, v] of Object.entries(bundle)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string' && v === text) return path;
    if (v && typeof v === 'object') {
      const found = keyOf(v as Record<string, unknown>, text, path);
      if (found) return found;
    }
  }
  return undefined;
}

// Messages already said for another thing than a failed export.
const OTHER_MESSAGES = [
  'toast.exportReady',
  'toast.exportSaved',
  'toast.exportUnavailable',
  'toast.exportDownloaded',
  'toast.cropFailed',
  'export.inProgress',
];

// On the code before the change, a failing image is left as an
// unhandled rejection of the timer's callback: caught here, not
// counted, so each test fails on its own assertion.
let savedListeners: NodeJS.UnhandledRejectionListener[] = [];
const swallow = () => {};

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  savedListeners = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', swallow);
});

afterEach(async () => {
  await sleep(50);
  process.off('unhandledRejection', swallow);
  savedListeners.forEach((listener) => process.on('unhandledRejection', listener));
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

describe('useExport when the image cannot be made', () => {
  // The window closes
  // Given a collage whose image cannot be made, When I tap "Export",
  // Then the "Export in progress..." window closes by itself.
  // Clauses: a collage (two photos on the stage); its image cannot be
  // made (toDataURL throws, once called); I tap "Export" (handleExport,
  // once); the window shown first (isExporting true once the export
  // started); it closes by itself (isExporting false, nothing else
  // done) and its progress is back to 0.
  // Cheapest wrong change: catch the error and do nothing; the window
  // stays open (isExporting true) and the test fails.
  it('closes the export window when making the image fails', async () => {
    const c = collage(1);

    await c.tapExport();
    expect(c.result.current.isExporting).toBe(true);
    await waitFor(() => expect(c.toDataURL).toHaveBeenCalledTimes(1), { timeout: 3000 });

    await waitFor(() => expect(c.result.current.isExporting).toBe(false), { timeout: 3000 });
    expect(c.result.current.exportProgress).toBe(0);
  }, 10000);

  // It is said
  // Given the same failure, When the window closes, Then a message
  // says the export failed, in the app's language.
  // Clauses: the same failure (toDataURL throws); a message: exactly
  // one message shown, the window closed; it says the export failed:
  // in English its text is one of the app's translations (not a raw
  // key), none of the messages said for something else (export
  // ready, saved, unavailable, downloaded, crop failed, in
  // progress), and it tells of a failure (fail, could not, unable,
  // error...); in the app's language: in each other language the
  // app has (French), the message is that same key's text in that
  // language, not the English one.
  // Cheapest wrong change: say "Export ready. Save/share
  // unavailable", or a message in English only, or the raw key:
  // each fails.
  it('says the export failed, in the app language', async () => {
    const en = collage(1);
    await en.tapExport();
    await waitFor(() => expect(en.setToast).toHaveBeenCalled(), { timeout: 3000 });
    await sleep(100);

    expect(en.setToast).toHaveBeenCalledTimes(1);
    const english = en.setToast.mock.calls[0][0] as string;
    const key = keyOf(i18n.getResourceBundle('en', 'translation') as Record<string, unknown>, english);
    expect(key, `"${english}" is one of the app's English texts`).toBeDefined();
    expect(OTHER_MESSAGES).not.toContain(key);
    expect(english).toMatch(/fail|could not|couldn't|cannot|can't|unable|error/i);
    await waitFor(() => expect(en.result.current.isExporting).toBe(false), { timeout: 3000 });

    const languages = Object.keys(i18n.options.resources ?? {}).filter((l) => l !== 'en');
    expect(languages.length).toBeGreaterThan(0);
    for (const language of languages) {
      await i18n.changeLanguage(language);
      const c = collage(1);
      await c.tapExport();
      await waitFor(() => expect(c.setToast).toHaveBeenCalled(), { timeout: 3000 });
      await sleep(100);

      const expected = i18n.getResource(language, 'translation', key as string);
      expect(typeof expected, `${key} translated in ${language}`).toBe('string');
      expect(expected).not.toBe(english);
      expect(c.setToast.mock.calls).toEqual([[expected]]);
      await waitFor(() => expect(c.result.current.isExporting).toBe(false), { timeout: 3000 });
    }
  }, 20000);

  // I can go on
  // Given the same failure, When the window has closed, Then the
  // photos are where they were, the element I had selected is
  // selected again, and a second "Export" starts.
  // Clauses: the same failure (toDataURL throws the first time); the
  // window has closed (isExporting false); the photos where they
  // were (each photo's box unchanged and shown); the element selected
  // again: the selection was cleared for the image (setSelectedId
  // null), then given back "photo-2", the last call; a second
  // "Export" starts: tapping again opens the window (isExporting
  // true), makes the image (toDataURL a second time) and ends as an
  // export does (PNG export downloaded, window closed).
  // Cheapest wrong change: close the window but leave the selection
  // cleared; the selection assertion fails.
  it('gives back the selection and lets a second export start after a failure', async () => {
    const c = collage(1);
    const boxes = c.photos.map((p) => p.getClientRect());

    await c.tapExport();
    await waitFor(() => expect(c.result.current.isExporting).toBe(false), { timeout: 3000 });

    c.photos.forEach((p, i) => {
      expect(p.getClientRect(), `photo ${i} where it was`).toEqual(boxes[i]);
      expect(p.isVisible(), `photo ${i} shown`).toBe(true);
    });
    expect(c.setSelectedId).toHaveBeenCalledWith(null);
    expect(c.setSelectedId).toHaveBeenLastCalledWith('photo-2');

    await c.tapExport();
    expect(c.result.current.isExporting).toBe(true);
    await waitFor(() => expect(c.toDataURL).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await waitFor(() => expect(c.setToast).toHaveBeenLastCalledWith('PNG export downloaded'), { timeout: 3000 });
    await waitFor(() => expect(c.result.current.isExporting).toBe(false), { timeout: 3000 });
  }, 15000);
});

describe('useExport when the image can be made', () => {
  // An export that works
  // Given a collage whose image can be made, When I tap "Export",
  // Then the image, the progress and the message are as today.
  // Clauses: an image that can be made (toDataURL returns the PNG);
  // the image as today: toDataURL called once with exactly today's
  // options (PNG, pixel ratio 2, 0,0 1080×1080) and downloaded (a
  // link clicked, its href that PNG); the progress as today: it rises
  // to 100, then the window closes with progress 0; the message as
  // today: exactly "PNG export downloaded", the only one; the
  // selection given back ("photo-2").
  // Cheapest wrong change: wrap the whole export in a catch that
  // says the failure message; the message assertion fails.
  it('saves, shows its progress and says PNG export downloaded as today', async () => {
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    const c = collage(0);

    await c.tapExport();
    await waitFor(() => expect(c.setToast).toHaveBeenCalled(), { timeout: 3000 });
    await waitFor(() => expect(c.result.current.isExporting).toBe(false), { timeout: 3000 });

    expect(c.toDataURL).toHaveBeenCalledTimes(1);
    expect(c.toDataURL.mock.calls[0][0]).toEqual({
      pixelRatio: 2,
      mimeType: 'image/png',
      x: 0,
      y: 0,
      width: 1080,
      height: 1080,
    });
    expect(clicked).toHaveLength(1);
    expect(clicked[0].href).toBe('data:image/png;base64,QUJD');
    expect(c.setToast.mock.calls).toEqual([['PNG export downloaded']]);
    expect(c.progress).toContain(100);
    expect(c.result.current.exportProgress).toBe(0);
    expect(c.setSelectedId).toHaveBeenLastCalledWith('photo-2');
  }, 10000);
});
