import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// Stand-ins for the browser, as in useElementActions.cropResolution.test.ts:
// - the canvas context draws nothing; each canvas turned into a picture
//   (toBlob) is recorded with its size, the pixels the picture holds;
// - URL.createObjectURL gives a fake address, and an image loads as soon
//   as its src is set.
// `failure` makes the browser unable to make the crop, the way a browser
// fails on a canvas too large for it: no 2D context, a drawImage that
// throws, or a toBlob that gives no blob.

type Failure = 'none' | 'no-context' | 'draw-throws' | 'no-blob';
let failure: Failure;
let blobs: { width: number; height: number }[];
const saved: Record<string, unknown> = {};

beforeEach(() => {
  failure = 'none';
  blobs = [];
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  saved.toBlob = canvasProto.toBlob;
  saved.create = url.createObjectURL;
  saved.revoke = url.revokeObjectURL;
  saved.src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  canvasProto.getContext = function () {
    if (failure === 'no-context') return null;
    // Any context method is a no-op; drawImage throws when the browser fails.
    return new Proxy({}, {
      get: (_target, prop) => {
        if (prop === 'drawImage') {
          return () => {
            if (failure === 'draw-throws') {
              throw new DOMException('The canvas is too large', 'InvalidStateError');
            }
          };
        }
        return () => {};
      },
    });
  };
  canvasProto.toBlob = function (this: HTMLCanvasElement, cb: (b: Blob | null) => void) {
    const size = { width: this.width, height: this.height };
    setTimeout(() => {
      if (failure === 'no-blob') {
        cb(null);
        return;
      }
      blobs.push(size);
      cb(new Blob(['x']));
    }, 0);
  };
  url.createObjectURL = () => 'blob:cropped';
  url.revokeObjectURL = () => {};
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get() { return ''; },
    set(this: HTMLImageElement) { setTimeout(() => this.dispatchEvent(new Event('load')), 0); },
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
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

// A 4000 × 3000 photo at 100,50, shown at its size times `scale`.
function photo(scale: number): ImageElement {
  return {
    id: 'photo', type: 'image', image: document.createElement('img'),
    x: 100, y: 50, width: 4000, height: 3000,
    scaleX: scale, scaleY: scale, rotation: 0, zIndex: 1,
  };
}

function setup(scale: number, setToast: (message: string) => void = vi.fn()) {
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>([photo(scale)]);
    const [selectedId, setSelectedId] = useState<string | null>('photo');
    const [isCropping, setIsCropping] = useState(false);
    const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
    const actions = useElementActions({
      elements, setElements, selectedId, setSelectedId,
      setIsCropping, tempCropData, setTempCropData, setToast,
    } as Parameters<typeof useElementActions>[0]);
    return { elements, isCropping, setTempCropData, actions };
  });
  return result;
}

// Starts the crop, sets the red box, presses Apply.
function startAndApply(
  result: ReturnType<typeof setup>,
  box: { x: number; y: number; width: number; height: number },
) {
  act(() => { result.current.actions.startCrop(); });
  expect(result.current.isCropping).toBe(true);
  act(() => { result.current.setTempCropData((p) => ({ ...(p as TempCropData), ...box })); });
  act(() => { result.current.actions.applyCrop(); });
}

// Box far outside
// Given a 4000×3000 photo shown at 120×90, When I stretch the crop box
// to the canvas edge and press Apply, Then the crop ends and the picture
// holds no more pixels than the photo has in the box.
// Clauses: the photo is 4000 × 3000 (the element's own size); shown at
// 120 × 90 (scale 0.03, at 100..220 × 50..140); the box stretched to
// the canvas edge on three sides (x 160 to 1080, y 0 to 1080), its left
// edge in the middle of the photo, so the photo has 2000 × 3000 =
// 6,000,000 pixels in the box; the crop ends (isCropping back to false,
// waited for); the picture holds at most those 6,000,000 pixels (the
// element's pixel size, and every canvas turned into the picture).
// Cheapest wrong changes: ending the crop and leaving the photo whole
// (12,000,000 pixels) fails on the pixel count; capping at the whole
// photo's pixel count fails too; keeping today's 30667 × 36000 picture
// fails; leaving the crop stuck fails on the wait.
it('ends the crop with no more pixels than the photo has when the box goes far outside it', async () => {
  const result = setup(0.03);
  startAndApply(result, { x: 160, y: 0, width: 920, height: 1080 });

  await waitFor(() => expect(result.current.isCropping).toBe(false));
  const el = result.current.elements[0] as ImageElement;
  expect(el.width * el.height).toBeLessThanOrEqual(2000 * 3000);
  for (const blob of blobs) {
    expect(blob.width * blob.height).toBeLessThanOrEqual(2000 * 3000);
  }
});

// Sharp as today
// Given a 4000×3000 photo shown at 360×270, When I crop it to a quarter,
// Then the picture keeps about 2000×1500 pixels, at the same place and
// size on the canvas.
// Clauses: shown at 360 × 270 (scale 0.09, at 100,50); a quarter (the
// box 180 × 135 at 190,117.5, the photo's middle); about 2000 × 1500
// pixels (within one pixel each way); the same place (x 190, y 117.5)
// and size (180 × 135 shown) as the box; the crop ends.
// Cheapest wrong change: capping every crop at the shown size (180 ×
// 135 pixels) fails on the pixel size.
it('keeps about 2000 × 1500 pixels at the box place and size when a quarter is cropped', async () => {
  const result = setup(0.09);
  startAndApply(result, { x: 190, y: 117.5, width: 180, height: 135 });

  await waitFor(() => expect(result.current.isCropping).toBe(false));
  const el = result.current.elements[0] as ImageElement;
  expect(Math.abs(el.width - 2000)).toBeLessThanOrEqual(1);
  expect(Math.abs(el.height - 1500)).toBeLessThanOrEqual(1);
  expect(el.x).toBeCloseTo(190);
  expect(el.y).toBeCloseTo(117.5);
  expect(el.width * el.scaleX).toBeCloseTo(180);
  expect(el.height * el.scaleY).toBeCloseTo(135);
});

// Too large for the browser
// Given a crop the browser cannot make, When I press Apply, Then a
// message says the crop failed, crop mode ends and the photo is
// unchanged.
// Clauses: the browser cannot make it (each way a browser fails on a
// canvas: no 2D context, drawImage throws, toBlob gives no blob); a
// message says it failed (the toast setter, as useExport and
// useImageHandlers take it, called with a non-empty text; its wording
// is not given by the issue); crop mode ends (isCropping back to
// false, waited for); the photo unchanged (the same image, place,
// pixel size, scale and rotation as before).
// Cheapest wrong changes: ending crop mode with no message fails on
// the toast; ending it only on one failure fails the other rows;
// putting a half-made picture in fails on the photo.
it.each(['no-context', 'draw-throws', 'no-blob'] as const)(
  'ends crop mode and leaves the photo unchanged when the browser cannot make the crop (%s)',
  async (how) => {
    failure = how;
    const setToast = vi.fn();
    const result = setup(0.09, setToast);
    const before = result.current.elements[0] as ImageElement;
    startAndApply(result, { x: 190, y: 117.5, width: 180, height: 135 });

    await waitFor(() => expect(result.current.isCropping).toBe(false));
    expect(setToast).toHaveBeenCalled();
    const message = setToast.mock.calls[setToast.mock.calls.length - 1][0];
    expect(typeof message).toBe('string');
    expect((message as string).trim().length).toBeGreaterThan(0);
    const el = result.current.elements[0] as ImageElement;
    expect(el.image).toBe(before.image);
    expect({
      x: el.x, y: el.y, width: el.width, height: el.height,
      scaleX: el.scaleX, scaleY: el.scaleY, rotation: el.rotation,
    }).toEqual({
      x: 100, y: 50, width: 4000, height: 3000,
      scaleX: 0.09, scaleY: 0.09, rotation: 0,
    });
  },
);
