import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport } from '../useExport';

// The export is run through its hook, on a stand-in for the Konva stage
// (jsdom draws no canvas), as in useExport.test.ts, the canvas's size
// given by each scenario. toDataURL is spied: the rectangle it receives
// (x, y, width, height, a side not given read as the canvas's own) and
// its pixelRatio give the saved image's size, width × pixelRatio by
// height × pixelRatio, as Konva draws it.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }
interface Size { width: number; height: number }
interface ExportOptions extends Partial<Box> { pixelRatio?: number }

function fakeNode(className: 'Image' | 'Text', box: Box) {
  return {
    className,
    getClassName: () => className,
    getType: () => 'Shape',
    visible: () => true,
    isVisible: () => true,
    name: () => '',
    id: () => '',
    getClientRect: () => ({ ...box }),
  };
}

type FakeNode = ReturnType<typeof fakeNode>;

// Runs one export on a canvas of the given size, in the given mode, and
// returns the size in px of the image saved.
async function savedSize(nodes: FakeNode[], gridMode: 'free' | 'grid', canvas: Size): Promise<Size> {
  const toDataURL = vi.fn((_options: ExportOptions) => 'data:image/png;base64,QUJD');
  const find = (selector: string | ((node: FakeNode) => boolean)) => {
    if (typeof selector === 'function') return nodes.filter((n) => selector(n));
    const classes = selector.split(',').map((s) => s.trim());
    return nodes.filter((n) => classes.includes(n.className));
  };
  const stage = {
    toDataURL,
    find,
    width: () => canvas.width,
    height: () => canvas.height,
  };
  const stageRef = { current: stage as unknown as Konva.Stage };
  const { result } = renderHook(() =>
    useExport({
      stageRef,
      canvasSize: { ...canvas },
      gridMode,
      selectedId: null,
      setSelectedId: vi.fn(),
      setToast: vi.fn(),
      t: (key: string) => key,
    }),
  );
  await act(async () => {
    await result.current.handleExport();
  });
  await waitFor(() => expect(toDataURL).toHaveBeenCalledTimes(1), { timeout: 3000 });
  const options = toDataURL.mock.calls[0][0];
  const ratio = options.pixelRatio ?? 1;
  const width = options.width ?? canvas.width;
  const height = options.height ?? canvas.height;
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

beforeEach(() => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useExport, the saved image size', () => {
  // One photo
  // Given free mode on a 1080×1080 canvas and one 4000×3000 photo shown
  // 360×270, When I export, Then the saved image is 2160×1620 px.
  // Clauses: free mode (gridMode 'free'); a 1080×1080 canvas (the
  // stage's size); one photo shown 360×270 (one Image node, its box
  // 360,405 360×270; its own 4000 px are not read: the Scope sets no
  // check on the photo's size); the saved image 2160 wide and 1620 high
  // (width × pixelRatio and height × pixelRatio, both checked exactly).
  // Cheapest wrong change: keep pixelRatio 2 (720×540 saved), or a fixed
  // ratio of 4 (1440×1080); either fails the exact size. Saving the
  // whole canvas at 2 gives 2160×2160 and fails the height.
  it('saves one photo shown 360×270 at 2160×1620 px', async () => {
    const size = await savedSize(
      [fakeNode('Image', { x: 360, y: 405, width: 360, height: 270 })],
      'free',
      { width: 1080, height: 1080 },
    );

    expect(size).toEqual({ width: 2160, height: 1620 });
  }, 10000);

  // Two photos
  // Given free mode and two photos whose common box on the canvas is
  // 360×360, When I export, Then the saved image is 2160×2160 px.
  // Clauses: free mode; two photos (two 180×180 Image nodes, at
  // 300,300 and at 480,480, on a 1080×1080 canvas); their common box
  // 360×360 (300,300 to 660,660), while each photo's own longest side
  // is 180; the saved image exactly 2160×2160.
  // Cheapest wrong change: scale by one photo's own box (2160 ÷ 180 =
  // 12: 4320×4320 saved), or keep pixelRatio 2 (720×720). Each fails
  // the exact size.
  it('saves two photos with a common box of 360×360 at 2160×2160 px', async () => {
    const size = await savedSize(
      [
        fakeNode('Image', { x: 300, y: 300, width: 180, height: 180 }),
        fakeNode('Image', { x: 480, y: 480, width: 180, height: 180 }),
      ],
      'free',
      { width: 1080, height: 1080 },
    );

    expect(size).toEqual({ width: 2160, height: 2160 });
  }, 10000);

  // Full square canvas unchanged
  // Given free mode and photos covering the whole 1080×1080 canvas, When
  // I export, Then the saved image is 2160×2160 px, as today.
  // Clauses: free mode; photos covering the whole canvas (four Image
  // nodes, each a 540×540 quarter of the 1080×1080 canvas); the saved
  // image exactly 2160×2160, as today.
  // Cheapest wrong change: a ratio of 2160 ÷ the longest side with no
  // floor of 2 still gives 2 here; a fixed ratio of 6 for free mode
  // gives 6480×6480 and fails.
  it('saves photos covering the whole square canvas at 2160×2160 px', async () => {
    const size = await savedSize(
      [
        fakeNode('Image', { x: 0, y: 0, width: 540, height: 540 }),
        fakeNode('Image', { x: 540, y: 0, width: 540, height: 540 }),
        fakeNode('Image', { x: 0, y: 540, width: 540, height: 540 }),
        fakeNode('Image', { x: 540, y: 540, width: 540, height: 540 }),
      ],
      'free',
      { width: 1080, height: 1080 },
    );

    expect(size).toEqual({ width: 2160, height: 2160 });
  }, 10000);

  // Tall canvas unchanged
  // Given free mode and photos covering the whole 1080×1920 canvas, When
  // I export, Then the saved image is 2160×3840 px, as today.
  // Clauses: free mode; a 1080×1920 canvas (the stage's size); photos
  // covering it whole (two Image nodes, 0,0 1080×960 and 0,960
  // 1080×960); the saved image exactly 2160×3840, as today: not grown.
  // Cheapest wrong change: scale by 2160 ÷ the shortest side (2 here
  // too), or by 3840 ÷ the longest side with no cap; dropping the
  // larger of 2 and the ratio for the smaller gives 1080 wide and fails.
  it('saves photos covering the whole tall canvas at 2160×3840 px', async () => {
    const size = await savedSize(
      [
        fakeNode('Image', { x: 0, y: 0, width: 1080, height: 960 }),
        fakeNode('Image', { x: 0, y: 960, width: 1080, height: 960 }),
      ],
      'free',
      { width: 1080, height: 1920 },
    );

    expect(size).toEqual({ width: 2160, height: 3840 });
  }, 10000);

  // Grid unchanged
  // Given grid mode on a 1080×1920 canvas, When I export, Then the saved
  // image is 2160×3840 px, as today.
  // Clauses: grid mode (gridMode 'grid'); a 1080×1920 canvas (stage and
  // canvasSize); a small photo in a cell (an Image node 0,0 360×270,
  // so a scale read from content would grow it); the saved image
  // exactly 2160×3840, as today.
  // Cheapest wrong change: apply the free-mode scale in grid mode too;
  // with the whole canvas it gives 2 still, but scaling by the photo's
  // box gives 6 and 6480×11520, which fails.
  it('saves a grid on the tall canvas at 2160×3840 px', async () => {
    const size = await savedSize(
      [fakeNode('Image', { x: 0, y: 0, width: 360, height: 270 })],
      'grid',
      { width: 1080, height: 1920 },
    );

    expect(size).toEqual({ width: 2160, height: 3840 });
  }, 10000);
});
