import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// These tests wait for the crop to be finished (isCropping back to false)
// before reading the element, so a photo left untouched by a crop that
// never ends cannot pass them.

interface Drawn { canvas: { width: number; height: number }; args: number[] }
let drawn: Drawn[];
const saved: Record<string, unknown> = {};

beforeEach(() => {
  drawn = [];
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  saved.toBlob = canvasProto.toBlob;
  saved.create = url.createObjectURL;
  saved.revoke = url.revokeObjectURL;
  saved.src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  canvasProto.getContext = function (this: HTMLCanvasElement) {
    return {
      drawImage: (_src: unknown, ...args: number[]) => {
        drawn.push({ canvas: { width: this.width, height: this.height }, args });
      },
    };
  };
  canvasProto.toBlob = (cb: (b: Blob | null) => void) => setTimeout(() => cb(new Blob(['x'])), 0);
  url.createObjectURL = () => 'blob:cropped';
  url.revokeObjectURL = () => {};
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get() { return ''; },
    set(this: HTMLImageElement) { setTimeout(() => this.dispatchEvent(new Event('load')), 0); },
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  canvasProto.getContext = saved.getContext;
  canvasProto.toBlob = saved.toBlob;
  url.createObjectURL = saved.create;
  url.revokeObjectURL = saved.revoke;
  Object.defineProperty(HTMLImageElement.prototype, 'src', saved.src as PropertyDescriptor);
  vi.restoreAllMocks();
});

function photo(): ImageElement {
  return {
    id: 'photo', type: 'image', image: document.createElement('img'),
    x: 100, y: 50, width: 4000, height: 3000,
    scaleX: 0.09, scaleY: 0.09, rotation: 0, zIndex: 1,
  };
}

function setup() {
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>([photo()]);
    const [selectedId, setSelectedId] = useState<string | null>('photo');
    const [isCropping, setIsCropping] = useState(false);
    const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
    const actions = useElementActions({
      elements, setElements, selectedId, setSelectedId,
      setIsCropping, tempCropData, setTempCropData,
    });
    return { elements, isCropping, setTempCropData, actions };
  });
  return result;
}

async function crop(result: ReturnType<typeof setup>, box?: { x: number; y: number; width: number; height: number }) {
  act(() => { result.current.actions.startCrop(); });
  if (box) act(() => { result.current.setTempCropData((p) => ({ ...(p as TempCropData), ...box })); });
  act(() => { result.current.actions.applyCrop(); });
  expect(result.current.isCropping).toBe(true);
  await waitFor(() => expect(result.current.isCropping).toBe(false));
  return result.current.elements[0] as ImageElement;
}

describe('applyCrop keeps the photo resolution', () => {
  it('keeps 4000 × 3000 px and the shown size when the box is applied untouched', async () => {
    const result = setup();
    const el = await crop(result);

    expect(drawn).toHaveLength(1);
    expect(drawn[0].canvas).toEqual({ width: 4000, height: 3000 });
    expect(drawn[0].args).toEqual([0, 0, 4000, 3000, 0, 0, 4000, 3000]);
    expect(el.width).toBe(4000);
    expect(el.height).toBe(3000);
    expect(el.width * el.scaleX).toBeCloseTo(360);
    expect(el.height * el.scaleY).toBeCloseTo(270);
    expect(el.x).toBe(100);
    expect(el.y).toBe(50);
  });

  it('draws the area of the red box at full resolution, at its place and size', async () => {
    const result = setup();
    const el = await crop(result, { x: 190, y: 117.5, width: 180, height: 135 });

    expect(drawn[0].canvas).toEqual({ width: 2000, height: 1500 });
    const [sx, sy, sw, sh, dx, dy, dw, dh] = drawn[0].args;
    expect(sx).toBeCloseTo(1000);
    expect(sy).toBeCloseTo(750);
    expect(sw).toBeCloseTo(2000);
    expect(sh).toBeCloseTo(1500);
    expect([dx, dy, dw, dh]).toEqual([0, 0, 2000, 1500]);
    expect(el.width).toBe(2000);
    expect(el.height).toBe(1500);
    expect(el.x).toBe(190);
    expect(el.y).toBe(117.5);
    expect(el.width * el.scaleX).toBeCloseTo(180);
    expect(el.height * el.scaleY).toBeCloseTo(135);
  });
});
