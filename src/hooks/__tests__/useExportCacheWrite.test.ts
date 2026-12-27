import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type Konva from 'konva';
import i18n from '../../i18n/config';
import { useExport } from '../useExport';

// On Android, when the PNG cannot be written in the cache, the export goes
// straight to its fallback: no share sheet, the PNG written in Documents.
const native = vi.hoisted(() => ({
  share: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: (...args: unknown[]) => native.share(...args) },
}));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: (...args: unknown[]) => native.writeFile(...args) },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
}));

const t = (key: string, options?: Record<string, unknown>) =>
  i18n.t(key, options as never) as unknown as string;

async function exportOnce() {
  const stage = {
    toDataURL: () => 'data:image/png;base64,QUJD',
    find: () => [],
    width: () => 1080,
    height: () => 1080,
  };
  const setToast = vi.fn();
  const { result } = renderHook(() =>
    useExport({
      stageRef: { current: stage as unknown as Konva.Stage },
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
  return setToast;
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  native.share.mockReset();
  native.share.mockResolvedValue({});
  native.writeFile.mockReset();
});

describe('useExport on Android, the cache write refused', () => {
  it('opens no share sheet and saves the collage in Documents', async () => {
    native.writeFile.mockImplementation((options: { directory: string }) =>
      options.directory === 'CACHE'
        ? Promise.reject(new Error('No space left'))
        : Promise.resolve({ uri: 'file:///Documents/collage.png' }),
    );

    const setToast = await exportOnce();

    expect(native.share).not.toHaveBeenCalled();
    const directories = native.writeFile.mock.calls.map((call) => call[0].directory);
    expect(directories).toEqual(['CACHE', 'DOCUMENTS']);
    const name = native.writeFile.mock.calls[1][0].path as string;
    expect(setToast.mock.calls).toEqual([[`Saved: Documents/${name}`]]);
  }, 10000);

  it('says save and share are unavailable when Documents refuses too', async () => {
    native.writeFile.mockRejectedValue(new Error('Permission denied'));

    const setToast = await exportOnce();

    expect(native.share).not.toHaveBeenCalled();
    expect(setToast.mock.calls).toEqual([['Export ready. Save/share unavailable']]);
  }, 10000);
});
