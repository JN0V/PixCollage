import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport } from '../useExport';

// The free mode export grows a text's box on every side the canvas allows,
// by a share of its font size as drawn (scale included), never past the canvas.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }

function node(className: 'Image' | 'Text', box: Box, fontSize = 0, scale = 1) {
  return {
    getClassName: () => className,
    visible: () => true,
    getClientRect: () => ({ ...box }),
    ...(className === 'Text'
      ? { fontSize: () => fontSize, getAbsoluteScale: () => ({ x: scale, y: scale }) }
      : {}),
  };
}

async function exportOn(nodes: ReturnType<typeof node>[]) {
  const toDataURL = vi.fn(() => 'data:image/png;base64,QUJD');
  const stage = { toDataURL, find: () => nodes, width: () => 1080, height: () => 1080 };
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

describe('useExport, a text box grown on every side', () => {
  it('goes past the left and right of a text wider than the photo', async () => {
    const photo = { x: 400, y: 400, width: 200, height: 200 };
    const title = { x: 200, y: 650, width: 600, height: 64 };

    const rect = await exportOn([node('Image', photo), node('Text', title, 64)]);

    expect(rect.x).toBeLessThanOrEqual(title.x - 6);
    expect(rect.x + rect.width).toBeGreaterThanOrEqual(title.x + title.width + 6);
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(title.y + title.height + 6);
    expect(rect.y).toBe(photo.y);
  }, 10000);

  it('grows by the font size as drawn, scale included', async () => {
    const photo = { x: 400, y: 200, width: 200, height: 200 };
    const title = { x: 300, y: 500, width: 400, height: 128 };

    const rect = await exportOn([node('Image', photo), node('Text', title, 64, 2)]);

    expect(rect.y + rect.height).toBeGreaterThanOrEqual(title.y + title.height + 13);
  }, 10000);

  it('never goes past the canvas for a text at its edges', async () => {
    const photo = { x: 400, y: 400, width: 200, height: 200 };
    const title = { x: 0, y: 1016, width: 1080, height: 64 };

    const rect = await exportOn([node('Image', photo), node('Text', title, 64)]);

    expect(rect).toMatchObject({ x: 0, y: 400, width: 1080, height: 680 });
  }, 10000);
});
