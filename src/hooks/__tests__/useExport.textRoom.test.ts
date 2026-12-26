import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport } from '../useExport';

// A free mode export keeps room around a text only on the sides where the
// text goes past the photos: a text inside a photo adds no empty strip,
// a text below or above a photo keeps its tails and accents whole.
// The export runs through its hook, on a stand-in for the Konva stage
// (jsdom draws no canvas); toDataURL is spied, and the rectangle it
// receives is the part of the canvas the saved image holds.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }

// A photo (Image node) or a text (Text node, Arial, its client box one
// font size high, no scale), with the getters a Konva node answers.
function node(className: 'Image' | 'Text', box: Box, words = '', fontSize = 0) {
  return {
    className,
    getClassName: () => className,
    getType: () => 'Shape',
    visible: () => true,
    isVisible: () => true,
    name: () => '',
    id: () => '',
    getClientRect: () => ({ ...box }),
    ...(className === 'Text'
      ? {
          text: () => words,
          fontSize: () => fontSize,
          fontFamily: () => 'Arial',
          fontStyle: () => 'normal',
          lineHeight: () => 1,
          padding: () => 0,
          width: () => box.width,
          height: () => box.height,
          getAbsoluteScale: () => ({ x: 1, y: 1 }),
        }
      : {}),
  };
}

type FakeNode = ReturnType<typeof node>;

// Runs one free mode export on a 1080×1080 stage holding the nodes, and
// returns the rectangle the saved image was cut to (a side not given
// read as the canvas's own, as Konva reads it).
async function exportOn(nodes: FakeNode[]): Promise<Box> {
  const toDataURL = vi.fn(() => 'data:image/png;base64,QUJD');
  const find = (selector: string | ((n: FakeNode) => boolean)) => {
    if (typeof selector === 'function') return nodes.filter((n) => selector(n));
    const classes = selector.split(',').map((s) => s.trim());
    return nodes.filter((n) => classes.includes(n.className));
  };
  const stage = { toDataURL, find, width: () => 1080, height: () => 1080 };
  const { result } = renderHook(() =>
    useExport({
      stageRef: { current: stage as unknown as Konva.Stage },
      canvasSize: { width: 1080, height: 1080 },
      gridMode: 'free',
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
  const r = toDataURL.mock.calls[0][0] as unknown as Partial<Box>;
  return { x: r.x ?? 0, y: r.y ?? 0, width: r.width ?? 1080, height: r.height ?? 1080 };
}

beforeEach(() => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useExport, room kept only where a text goes past the photos', () => {
  // Text inside a photo
  // Given "HELLO" in Arial 64 inside a photo, 4 px from its bottom,
  // When I export, Then the image has the photo's size, with no empty
  // row under it.
  // Clauses: a photo (an Image node, 340,300 400×400, bottom at 700);
  // "HELLO" in Arial 64 inside it (a Text node, font size 64, box
  // 400,632 200×64, its bottom at 696: 4 px above the photo's bottom,
  // inside the photo on every side); export in free mode; the photo's
  // size: the rectangle is exactly 340,300 400×400, so no row under
  // the photo (bottom exactly 700), nor a column or row on another side.
  // Second case, room kept per side: the same "HELLO", its box
  // 300,632 480×64, passes the photo left and right but its bottom is
  // still 4 px above the photo's: the bottom is exactly 700 and the
  // top exactly 300 (no strip where the text does not pass), while
  // the left is at most 294 and the right at least 786 (room kept
  // where it does pass).
  // Cheapest wrong change: shrink the room to a few pixels; the text's
  // grown box still passes the photo's bottom and the exact rectangle
  // fails. Dropping the room only for a text wholly inside a photo
  // fails the second case's bottom. Exporting the whole canvas fails
  // both.
  it('cuts the export to the photo when a text lies inside it near its bottom', async () => {
    const photo = { x: 340, y: 300, width: 400, height: 400 };
    const hello = { x: 400, y: 632, width: 200, height: 64 };

    const rect = await exportOn([node('Image', photo), node('Text', hello, 'HELLO', 64)]);

    expect(rect).toEqual({ x: 340, y: 300, width: 400, height: 400 });

    const wide = { x: 300, y: 632, width: 480, height: 64 };
    const rect2 = await exportOn([node('Image', photo), node('Text', wide, 'HELLO', 64)]);

    expect(rect2.y + rect2.height, 'no empty row under the photo').toBe(700);
    expect(rect2.y, 'top at the photo').toBe(300);
    expect(rect2.x, 'room left of the text').toBeLessThanOrEqual(300 - 6);
    expect(rect2.x + rect2.width, 'room right of the text').toBeGreaterThanOrEqual(780 + 6);
  }, 15000);

  // No letter cut
  // Given "Happy birthday" in Arial 120 below a photo, When I export,
  // Then no part of a letter is cut.
  // Clauses: a photo (an Image node, 300,200 400×300, bottom at 500);
  // "Happy birthday" in Arial 120 below it (a Text node, font size 120,
  // box 140,560 800×120, bottom at 680, wider than the photo); export
  // in free mode; no letter cut: the tails of p and y hang below the
  // box, so the rectangle's bottom goes past the box's bottom by at
  // least a tenth of the font size (12 px); the text's box and the
  // photo held whole; the rectangle never past the canvas.
  // Cheapest wrong change: drop the room on every side, to fix the
  // strip under a text inside a photo; the bottom margin fails.
  it('keeps room under a text below the photo so its tails are not cut', async () => {
    const photo = { x: 300, y: 200, width: 400, height: 300 };
    const title = { x: 140, y: 560, width: 800, height: 120 };

    const rect = await exportOn([
      node('Image', photo),
      node('Text', title, 'Happy birthday', 120),
    ]);

    expect(rect.y + rect.height, 'bottom edge past the text box').toBeGreaterThanOrEqual(
      title.y + title.height + 12,
    );
    expect(rect.x, 'left edge').toBeLessThanOrEqual(title.x);
    expect(rect.x + rect.width, 'right edge').toBeGreaterThanOrEqual(title.x + title.width);
    expect(rect.y, 'top edge').toBeLessThanOrEqual(photo.y);
    expect(rect.x, 'within the canvas').toBeGreaterThanOrEqual(0);
    expect(rect.y, 'within the canvas').toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width, 'within the canvas').toBeLessThanOrEqual(1080);
    expect(rect.y + rect.height, 'within the canvas').toBeLessThanOrEqual(1080);
  }, 10000);

  // Accents above
  // Given "ÉTÉ À LA MER" in Arial 64 above a photo, When I export, Then
  // no accent is cut.
  // Clauses: a photo (an Image node, 300,400 400×300, top at 400);
  // "ÉTÉ À LA MER" in Arial 64 above it (a Text node, font size 64, box
  // 350,300 300×64, its top at 300, its bottom above the photo's top);
  // export in free mode; no accent cut: the accents stand above the
  // box, so the rectangle's top goes above the box's top by at least a
  // tenth of the font size (6 px); the text's box and the photo held
  // whole; the rectangle never past the canvas.
  // Cheapest wrong change: drop the room on every side, or keep it only
  // below a text; the top margin fails.
  it('keeps room above a text above the photo so its accents are not cut', async () => {
    const photo = { x: 300, y: 400, width: 400, height: 300 };
    const title = { x: 350, y: 300, width: 300, height: 64 };

    const rect = await exportOn([
      node('Image', photo),
      node('Text', title, 'ÉTÉ À LA MER', 64),
    ]);

    expect(rect.y, 'top edge above the text box').toBeLessThanOrEqual(title.y - 6);
    expect(rect.x, 'left edge').toBeLessThanOrEqual(photo.x);
    expect(rect.x + rect.width, 'right edge').toBeGreaterThanOrEqual(photo.x + photo.width);
    expect(rect.y + rect.height, 'bottom edge').toBeGreaterThanOrEqual(photo.y + photo.height);
    expect(rect.x, 'within the canvas').toBeGreaterThanOrEqual(0);
    expect(rect.y, 'within the canvas').toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width, 'within the canvas').toBeLessThanOrEqual(1080);
    expect(rect.y + rect.height, 'within the canvas').toBeLessThanOrEqual(1080);
  }, 10000);
});
