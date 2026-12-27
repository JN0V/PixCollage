import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport, freeExportRatio } from '../useExport';

// The export is run through its hook, on a stand-in for the Konva stage
// (jsdom draws no canvas), as in useExport.test.ts. The stage holds the
// nodes a case places, each with its class (Image for photos and
// stickers, Text for texts) and its box on the canvas. toDataURL is
// spied: its argument holds the pixelRatio and the rectangle saved.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }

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

function fakeText(words: string, fontSize: number, box: Box) {
  return {
    ...fakeNode('Text', box),
    text: () => words,
    fontSize: () => fontSize,
    fontFamily: () => 'Arial',
    lineHeight: () => 1,
    padding: () => 0,
    width: () => box.width,
    height: () => box.height,
    getAbsoluteScale: () => ({ x: 1, y: 1 }),
  };
}

function fakeStage(nodes: FakeNode[]) {
  const toDataURL = vi.fn(() => 'data:image/png;base64,QUJD');
  const find = (selector: string | ((node: FakeNode) => boolean)) => {
    if (typeof selector === 'function') return nodes.filter((n) => selector(n));
    const classes = selector.split(',').map((s) => s.trim());
    return nodes.filter((n) => classes.includes(n.className));
  };
  const stage = {
    toDataURL,
    find,
    width: () => 1080,
    height: () => 1080,
  };
  return { stage, toDataURL };
}

// Runs one export on the stage, in the given mode, and returns the
// argument toDataURL received.
async function exportOn(nodes: FakeNode[], gridMode: 'free' | 'grid') {
  const { stage, toDataURL } = fakeStage(nodes);
  const stageRef = { current: stage as unknown as Konva.Stage };
  const { result } = renderHook(() =>
    useExport({
      stageRef,
      canvasSize: { width: 1080, height: 1080 },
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
  // The export ends on a timer: none may outlive the test.
  await waitFor(() => expect(result.current.isExporting).toBe(false), { timeout: 3000 });
  return toDataURL.mock.calls[0][0] as unknown as Box;
}

beforeEach(() => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// The pixelRatio given to toDataURL: in free mode, the larger of 2 and
// 2160 ÷ the longest side of the rectangle saved; in grid mode, 2.
describe('useExport, the pixel ratio', () => {
  const ratioOf = async (nodes: FakeNode[], gridMode: 'free' | 'grid') =>
    ((await exportOn(nodes, gridMode)) as unknown as { pixelRatio: number }).pixelRatio;

  it('draws one photo shown 360×270 in free mode at pixelRatio 6', async () => {
    expect(await ratioOf([fakeNode('Image', { x: 360, y: 405, width: 360, height: 270 })], 'free')).toBe(6);
  }, 10000);

  it('keeps pixelRatio 2 for content covering the whole 1080×1080 canvas', async () => {
    expect(await ratioOf([fakeNode('Image', { x: 0, y: 0, width: 1080, height: 1080 })], 'free')).toBe(2);
  }, 10000);

  it('keeps pixelRatio 2 for the whole canvas when there is no photo', async () => {
    expect(await ratioOf([fakeText('Bonjour', 60, { x: 400, y: 500, width: 300, height: 60 })], 'free')).toBe(2);
  }, 10000);

  it('keeps pixelRatio 2 in grid mode, whatever the photos', async () => {
    expect(await ratioOf([fakeNode('Image', { x: 0, y: 0, width: 360, height: 270 })], 'grid')).toBe(2);
  }, 10000);
});

// The saved image's size as Konva makes it: its canvas is side × pixelRatio,
// cut to a whole number by the browser.
describe('useExport, the saved size of small content', () => {
  const savedOf = async (nodes: FakeNode[]) => {
    const o = (await exportOn(nodes, 'free')) as unknown as {
      pixelRatio: number; width: number; height: number;
    };
    return { width: Math.floor(o.width * o.pixelRatio), height: Math.floor(o.height * o.pixelRatio) };
  };

  // A rule reading the width only would draw it at ratio 8: 2160×2880.
  it('saves a portrait photo shown 270×360 at 1620×2160, its height 2160', async () => {
    expect(await savedOf([fakeNode('Image', { x: 405, y: 360, width: 270, height: 360 })]))
      .toEqual({ width: 1620, height: 2160 });
  }, 10000);

  // 2160 ÷ 535 × 535 is 2159.99… in floating point: saved 2159 if not raised.
  it('saves a photo 535 px wide 2160 px wide, not 2159', async () => {
    const size = await savedOf([fakeNode('Image', { x: 100, y: 100, width: 535, height: 401.25 })]);
    expect(size.width).toBe(2160);
  }, 10000);

  it('gives 2160 exactly on the longest side, whatever its size below 1080', () => {
    for (let side = 1; side < 1080; side += 0.25) {
      expect(Math.floor(side * freeExportRatio(side))).toBe(2160);
    }
  });
});
