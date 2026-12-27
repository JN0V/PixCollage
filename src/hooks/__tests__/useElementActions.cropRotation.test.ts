import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// A turned photo keeps its angle through crop mode, even once the red box
// was resized: the red box's onTransformEnd hands the hook back
// { x, y, width, height } only, with no other field, as these tests do.
// Each test waits for crop mode to end before reading the photo.

const saved: Record<string, unknown> = {};

beforeEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  saved.toBlob = canvasProto.toBlob;
  saved.create = url.createObjectURL;
  saved.revoke = url.revokeObjectURL;
  saved.src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  canvasProto.getContext = () => ({ drawImage: () => {} });
  canvasProto.toBlob = (cb: (b: Blob | null) => void) => setTimeout(() => cb(new Blob(['x'])), 0);
  url.createObjectURL = () => 'blob:cropped';
  url.revokeObjectURL = () => {};
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get() { return ''; },
    set(this: HTMLImageElement) { setTimeout(() => this.dispatchEvent(new Event('load')), 0); },
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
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

// The photo: corner at x=100, y=50, shown 360×270, turned by `rotation`.
function setup(rotation: number) {
  const setToast = vi.fn();
  const photo: ImageElement = {
    id: 'photo', type: 'image', image: document.createElement('img'),
    x: 100, y: 50, width: 4000, height: 3000,
    scaleX: 0.09, scaleY: 0.09, rotation, zIndex: 1,
  };
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>([photo]);
    const [selectedId, setSelectedId] = useState<string | null>('photo');
    const [isCropping, setIsCropping] = useState(false);
    const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
    const actions = useElementActions({
      elements, setElements, selectedId, setSelectedId,
      setIsCropping, tempCropData, setTempCropData, setToast,
    });
    return { elements, isCropping, setTempCropData, actions };
  });
  return { result, setToast, photo };
}

type Result = ReturnType<typeof setup>['result'];

// Crop mode, then the box handed back as a resize of the red box does.
function startAndResize(result: Result, box: { x: number; y: number; width: number; height: number }) {
  act(() => { result.current.actions.startCrop(); });
  expect(result.current.isCropping).toBe(true);
  act(() => { result.current.setTempCropData({ x: box.x, y: box.y, width: box.width, height: box.height }); });
}

async function photoAfterCropMode(result: Result) {
  await waitFor(() => expect(result.current.isCropping).toBe(false));
  return result.current.elements[0] as ImageElement;
}

describe('a turned photo keeps its angle through a crop', () => {
  // Apply after a resize
  // Given a photo turned to 52° whose red box I made smaller,
  // When I tap "Apply", Then the cropped photo is at 52°.
  // Clauses: turned to 52° (setup(52)); box made smaller (box handed back
  // with x, y, width, height only); cropped (width becomes the 2000 px of
  // the box's area, the image is the new one); at 52° (rotation is 52).
  // Cheapest wrong change: keep 0° or the photo uncropped; both fail.
  it('applies a crop of a resized box at the photo angle', async () => {
    const { result, photo } = setup(52);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => { result.current.actions.applyCrop(); });

    const el = await photoAfterCropMode(result);
    expect(el.rotation).toBe(52);
    expect(el.image).not.toBe(photo.image);
    expect([el.width, el.height]).toEqual([2000, 1500]);
  });

  // Cancel after a resize
  // Given a photo turned to 52° whose red box I made smaller,
  // When I tap "Cancel", Then the photo is at 52°, at the place and size
  // it had before "Crop".
  // Clauses: at 52° (rotation 52); place before Crop (x 100, y 50);
  // size before Crop (4000×3000 at 0.09); same picture (image untouched).
  // Cheapest wrong change: restore the angle but move the photo; fails x, y.
  it('gives the photo its angle, place and size back on cancel after a resize', async () => {
    const { result, photo } = setup(52);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => { result.current.actions.cancelCrop(); });

    const el = await photoAfterCropMode(result);
    expect(el.rotation).toBe(52);
    expect(el.x).toBeCloseTo(100, 2);
    expect(el.y).toBeCloseTo(50, 2);
    expect([el.width, el.height, el.scaleX, el.scaleY]).toEqual([4000, 3000, 0.09, 0.09]);
    expect(el.image).toBe(photo.image);
  });

  // Failed crop
  // Given a photo turned to 52° whose red box I pulled wholly off the
  // photo, When I tap "Apply", Then the app says the crop failed and the
  // photo is at 52°, at the place and size it had before "Crop".
  // Clauses: box wholly off (600,400 50×50, the photo spans 100..460,
  // 50..320); says it failed (toast cropFailed); at 52° (rotation);
  // place (x 100, y 50) and size (4000×3000 at 0.09) before Crop.
  // Cheapest wrong change: toast without restoring the angle; fails rotation.
  it('says the crop failed and gives the photo its angle, place and size back', async () => {
    const { result, setToast, photo } = setup(52);
    startAndResize(result, { x: 600, y: 400, width: 50, height: 50 });
    act(() => { result.current.actions.applyCrop(); });

    const el = await photoAfterCropMode(result);
    expect(setToast).toHaveBeenCalledWith('toast.cropFailed');
    expect(el.rotation).toBe(52);
    expect(el.x).toBeCloseTo(100, 2);
    expect(el.y).toBeCloseTo(50, 2);
    expect([el.width, el.height, el.scaleX, el.scaleY]).toEqual([4000, 3000, 0.09, 0.09]);
    expect(el.image).toBe(photo.image);
  });

  // The kept part does not jump
  // Given a photo turned to 90°, its corner at x=100, y=50, shown
  // 360×270, and in crop mode a red box of 180×135 whose corner is 36 px
  // right of and 27 px below the photo's corner,
  // When I tap "Apply",
  // Then the cropped photo is at 90° with its corner at x=73, y=86.
  // Clauses: at 90° (rotation); corner x = 100 + 36·cos90 − 27·sin90 = 73;
  // corner y = 50 + 36·sin90 + 27·cos90 = 86 (to 0.01 px); shown at the
  // box's size (180×135).
  // Cheapest wrong change: restore 90° but keep x: left, y: top (136, 77);
  // fails x and y.
  it('draws the kept part of a 90° photo where it was before crop mode', async () => {
    const { result } = setup(90);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => { result.current.actions.applyCrop(); });

    const el = await photoAfterCropMode(result);
    expect(el.rotation).toBe(90);
    expect(el.x).toBeCloseTo(73, 2);
    expect(el.y).toBeCloseTo(86, 2);
    expect(el.width * el.scaleX).toBeCloseTo(180, 2);
    expect(el.height * el.scaleY).toBeCloseTo(135, 2);
  });

  // Straight photo unchanged (kept as today)
  // Given a photo at 0°, When I crop it, Then it is cropped as today, at 0°.
  // Clauses: at 0° (rotation 0); cropped as today (corner at the box's
  // corner 190, 117.5; 2000×1500 px shown 180×135).
  it('crops a straight photo as today, at 0°', async () => {
    const { result } = setup(0);
    startAndResize(result, { x: 190, y: 117.5, width: 180, height: 135 });
    act(() => { result.current.actions.applyCrop(); });

    const el = await photoAfterCropMode(result);
    expect(el.rotation).toBe(0);
    expect(el.x).toBeCloseTo(190, 2);
    expect(el.y).toBeCloseTo(117.5, 2);
    expect([el.width, el.height]).toEqual([2000, 1500]);
    expect(el.width * el.scaleX).toBeCloseTo(180, 2);
    expect(el.height * el.scaleY).toBeCloseTo(135, 2);
  });
});
