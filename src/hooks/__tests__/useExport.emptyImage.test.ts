import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import i18n from '../../i18n/config';
import { useExport } from '../useExport';

// The export is run through its hook, as tapping "Export" does, on a
// stand-in for the Konva stage (jsdom draws no canvas). Its toDataURL
// gives the image a scenario's Given says: a PNG, an empty one
// (`data:,` or an empty string, as a browser gives for a canvas it
// cannot draw), or it throws. Its photos are Image nodes that keep
// their own position and visible state, so a test can read where they
// are after the export. Stand-ins, as in the share tests:
// - Capacitor says whether the app runs native (Android) or in a browser.
// - Share and Filesystem stand in for Android's plugins.
// - A link's click is spied: a click is the browser's download.
// Messages are read through the app's own translations.
const env = vi.hoisted(() => ({
  platform: false,
  clickFails: false,
  share: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.platform },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: (...args: unknown[]) => env.share(...args) },
}));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: (...args: unknown[]) => env.writeFile(...args) },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
}));

interface Box { x: number; y: number; width: number; height: number }

// A photo on the canvas: its position and its visible state are its own,
// read and set as Konva does; measureFails makes measuring it throw.
function photoNode(box: Box) {
  let shown = true;
  const pos = { x: box.x, y: box.y };
  const node = {
    className: 'Image',
    measureFails: false,
    getClassName: () => 'Image',
    name: () => '',
    hasName: () => false,
    visible: (v?: boolean): boolean | unknown => {
      if (v === undefined) return shown;
      shown = v;
      return node;
    },
    isVisible: () => shown,
    x: () => pos.x,
    y: () => pos.y,
    position: () => ({ ...pos }),
    getClientRect: () => {
      if (node.measureFails) throw new Error('measuring failed');
      return { x: pos.x, y: pos.y, width: box.width, height: box.height };
    },
  };
  return node;
}

type Photo = ReturnType<typeof photoNode>;

// Mounts the export on a stage holding two photos, the second one
// selected, and returns what its caller sees: the messages, the
// selection set, the progress at each render, the window's state.
function mountExport() {
  const photos: Photo[] = [
    photoNode({ x: 100, y: 120, width: 400, height: 300 }),
    photoNode({ x: 560, y: 500, width: 300, height: 400 }),
  ];
  const image = { uri: 'data:image/png;base64,QUJD' as string, fails: false };
  const toDataURL = vi.fn(() => {
    if (image.fails) throw new Error('making the image failed');
    return image.uri;
  });
  const find = (selector: string) => {
    const parts = selector.split(',').map((s) => s.trim());
    return photos.filter((n) => parts.includes(n.className));
  };
  const stage = { toDataURL, find, width: () => 1080, height: () => 1080 };
  const stageRef = { current: stage as unknown as Konva.Stage };
  const setToast = vi.fn();
  const setSelectedId = vi.fn();
  const progress: number[] = [];
  const t = (key: string, options?: Record<string, unknown>) =>
    i18n.t(key, options as never) as unknown as string;
  const { result } = renderHook(() => {
    const r = useExport({
      stageRef,
      canvasSize: { width: 1080, height: 1080 },
      gridMode: 'free',
      selectedId: 'photo-2',
      setSelectedId,
      setToast,
      t,
    });
    progress.push(r.exportProgress);
    return r;
  });
  return { photos, image, toDataURL, setToast, setSelectedId, progress, result };
}

// The app's own text for a failed export in a language, read from its
// translations: it must be there, in that very language.
function failedText(lang: 'en' | 'fr'): string {
  const text = i18n.getResource(lang, 'translation', 'toast.exportFailed');
  expect(typeof text, `toast.exportFailed has a ${lang} text`).toBe('string');
  expect(text).not.toBe('');
  return text as string;
}

const clicked: HTMLAnchorElement[] = [];
let savedListeners: NodeJS.UnhandledRejectionListener[] = [];
const swallow = () => {};

beforeEach(async () => {
  await i18n.changeLanguage('en');
  env.platform = false;
  env.clickFails = false;
  env.share.mockReset();
  env.share.mockResolvedValue({ activityType: 'com.example.messages' });
  env.writeFile.mockReset();
  env.writeFile.mockResolvedValue({ uri: 'file:///cache/collage.png' });
  clicked.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (env.clickFails) throw new Error('saving the file failed');
    clicked.push(this);
  });
  // A failure the code leaves unhandled is caught here, so that each
  // test fails on its own assertion, not on the stray error.
  savedListeners = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', swallow);
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 600));
  process.off('unhandledRejection', swallow);
  savedListeners.forEach((listener) => process.on('unhandledRejection', listener));
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

describe('useExport, an image that comes out empty', () => {
  // An empty image is a failure
  // Given a collage whose image comes out empty, When I tap "Export",
  // Then no file is saved nor shared and the message says the export
  // failed, in the app's language.
  // Clauses: a collage (two photos, free mode); its image empty
  // (toDataURL gives `data:,` or an empty string, each a row); in a
  // browser and on Android (each a row); tap "Export" (handleExport,
  // once); no file saved: no link clicked in a browser, no file
  // written on Android; nor shared: Share never called; the message
  // says it failed: the one message is exactly toast.exportFailed's
  // text, no "downloaded" nor "ready" before or after it; in the app's
  // language: rows in English and in French, the text read from that
  // language's own translations.
  // Cheapest wrong change: still save the empty file and say it failed,
  // or refuse `data:,` but not an empty string, or a message in English
  // only: each fails a row.
  it.each([
    { uri: 'data:,', native: false, lang: 'fr' as const },
    { uri: '', native: false, lang: 'en' as const },
    { uri: 'data:,', native: true, lang: 'en' as const },
    { uri: '', native: true, lang: 'fr' as const },
  ])('says the export failed and saves nothing when the image is empty ($uri, native $native, $lang)', async ({ uri, native, lang }) => {
    await i18n.changeLanguage(lang);
    env.platform = native;
    const run = mountExport();
    run.image.uri = uri;

    await act(async () => {
      await run.result.current.handleExport();
    });
    await waitFor(() => expect(run.toDataURL).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await waitFor(() => expect(run.setToast).toHaveBeenCalled(), { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(clicked, 'no file downloaded').toHaveLength(0);
    expect(env.writeFile, 'no file written').not.toHaveBeenCalled();
    expect(env.share, 'nothing shared').not.toHaveBeenCalled();
    expect(run.setToast.mock.calls).toEqual([[failedText(lang)]]);
  }, 15000);
});

type Step = 'measuring the content' | 'making the image' | 'saving the file';

function failAt(run: ReturnType<typeof mountExport>, step: Step, fails: boolean) {
  if (step === 'measuring the content') run.photos.forEach((p) => { p.measureFails = fails; });
  if (step === 'making the image') run.image.fails = fails;
  if (step === 'saving the file') env.clickFails = fails;
}

describe('useExport, a failure at a step of the export', () => {
  // No window left behind
  // Given a failure at any step of the export (measuring the content,
  // making the image, saving the file), When it happens, Then the
  // export window closes by itself and the message says it failed.
  // Clauses: each step a row: measuring (a photo's getClientRect
  // throws, free mode measures it), making the image (toDataURL
  // throws), saving the file (the download link's click throws, in a
  // browser); it happens on one tap of "Export"; the window closes by
  // itself: isExporting goes back to false with no other call; the
  // message says it failed: the last message is exactly
  // toast.exportFailed's English text, and no "downloaded" is said.
  // Cheapest wrong change: catch only toDataURL's throw (as before);
  // the measuring and saving rows stay open and fail.
  it.each<Step>(['measuring the content', 'making the image', 'saving the file'])(
    'closes the export window and says it failed when %s fails',
    async (step) => {
      const run = mountExport();
      failAt(run, step, true);

      await act(async () => {
        await run.result.current.handleExport();
      });
      await waitFor(() => expect(run.setToast).toHaveBeenCalled(), { timeout: 3000 });
      await waitFor(() => expect(run.result.current.isExporting).toBe(false), { timeout: 3000 });

      expect(run.setToast).toHaveBeenLastCalledWith(failedText('en'));
      expect(run.setToast).not.toHaveBeenCalledWith('PNG export downloaded');
    },
    15000,
  );

  // I can go on
  // Given one of these failures, When the window has closed, Then the
  // photos are where they were, the element I had selected is selected
  // again, and a second "Export" starts.
  // Clauses: each failure a row, as above; the window closed
  // (isExporting false); photos where they were: each photo's position
  // and visible state as before the export; the element I had selected
  // ('photo-2', the selection when "Export" was tapped) selected again:
  // the last selection set is 'photo-2', after the export's own
  // deselection; a second "Export" starts: with the failure gone, a
  // second tap makes an image again (toDataURL called once more) and
  // its file is downloaded.
  // Cheapest wrong change: close the window but leave the selection
  // empty; the selection assertion fails.
  it.each<Step>(['measuring the content', 'making the image', 'saving the file'])(
    'gives the photos, the selection and a second export back after %s fails',
    async (step) => {
      const run = mountExport();
      const before = run.photos.map((p) => ({ ...p.position(), shown: p.isVisible() }));
      failAt(run, step, true);

      await act(async () => {
        await run.result.current.handleExport();
      });
      await waitFor(() => expect(run.result.current.isExporting).toBe(false), { timeout: 3000 });
      await waitFor(() => expect(run.setSelectedId).toHaveBeenLastCalledWith('photo-2'), { timeout: 3000 });

      expect(run.setSelectedId).toHaveBeenCalledWith(null);
      expect(run.photos.map((p) => ({ ...p.position(), shown: p.isVisible() }))).toEqual(before);

      failAt(run, step, false);
      const images = run.toDataURL.mock.calls.length;
      await act(async () => {
        await run.result.current.handleExport();
      });
      await waitFor(() => expect(run.toDataURL).toHaveBeenCalledTimes(images + 1), { timeout: 3000 });
      await waitFor(() => expect(clicked).toHaveLength(1), { timeout: 3000 });
      await waitFor(() => expect(run.result.current.isExporting).toBe(false), { timeout: 3000 });
    },
    20000,
  );
});

describe('useExport, an export that works', () => {
  // An export that works
  // Given a collage whose image can be made, When I tap "Export", Then
  // the image, the progress and the message are as today.
  // Clauses: a collage (two photos, free mode) whose image is a PNG
  // (`data:image/png;base64,QUJD`); in a browser; one tap; the image as
  // today: one link clicked, its href that very PNG, named
  // collage-<time>.png; the progress as today: it rises without going
  // back, reaches 100, then the window closes and it is 0 again; the
  // message as today: exactly "PNG export downloaded", the only one;
  // the selection given back ('photo-2'). Android's share is guarded
  // by the share tests.
  // Cheapest wrong change: take a good PNG for an empty one; no link is
  // clicked and it fails.
  it('downloads the image with its progress and message as today', async () => {
    const run = mountExport();

    await act(async () => {
      await run.result.current.handleExport();
    });
    await waitFor(() => expect(run.setToast).toHaveBeenCalled(), { timeout: 3000 });
    await waitFor(() => expect(run.result.current.isExporting).toBe(false), { timeout: 3000 });

    expect(clicked).toHaveLength(1);
    expect(clicked[0].href).toBe('data:image/png;base64,QUJD');
    expect(clicked[0].download).toMatch(/^collage-\d+\.png$/);
    expect(run.setToast.mock.calls).toEqual([['PNG export downloaded']]);
    const top = run.progress.indexOf(100);
    expect(top, 'progress reaches 100').toBeGreaterThan(0);
    const rising = run.progress.slice(0, top + 1);
    rising.forEach((value, i) => {
      if (i > 0) expect(value, `progress step ${i}`).toBeGreaterThanOrEqual(rising[i - 1]);
    });
    expect(run.result.current.exportProgress).toBe(0);
    expect(run.setSelectedId).toHaveBeenLastCalledWith('photo-2');
  }, 15000);
});
