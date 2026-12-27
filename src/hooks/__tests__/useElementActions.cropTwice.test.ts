import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// Whatever is pressed while a crop is being made ("Apply" again, or
// "Cancel"), a turned photo ends with the angle it had before "Crop", at
// the right place (#50, review). The stand-ins are those of
// useElementActions.cropRotation.test.ts: the cropped picture loads a
// tick after "Apply", so a second press lands before it.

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

// Crop mode ended, then every timer of the crop (picture made, loaded)
// has run: nothing changes the photo after this.
async function photoWhenSettled(result: Result) {
  await waitFor(() => expect(result.current.isCropping).toBe(false));
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  expect(result.current.isCropping).toBe(false);
  return result.current.elements[0] as ImageElement;
}

describe('a second press while a crop is being made', () => {
  it('keeps the angle and the place when "Apply" is pressed twice after a resize', async () => {
    const { result, photo } = setup(90);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => {
      result.current.actions.applyCrop();
      result.current.actions.applyCrop();
    });

    const el = await photoWhenSettled(result);
    expect(el.rotation).toBe(90);
    expect(el.x).toBeCloseTo(73, 2);
    expect(el.y).toBeCloseTo(86, 2);
    expect(el.image).not.toBe(photo.image);
    expect(el.width * el.scaleX).toBeCloseTo(180, 2);
    expect(el.height * el.scaleY).toBeCloseTo(135, 2);
  });

  it('keeps the angle when "Apply" is pressed twice on an untouched box', async () => {
    const { result } = setup(52);
    act(() => { result.current.actions.startCrop(); });
    act(() => {
      result.current.actions.applyCrop();
      result.current.actions.applyCrop();
    });

    const el = await photoWhenSettled(result);
    expect(el.rotation).toBe(52);
    expect(el.x).toBeCloseTo(100, 2);
    expect(el.y).toBeCloseTo(50, 2);
  });

  it('keeps the angle when "Apply" is pressed again after a re-render, before the picture loaded', async () => {
    const { result } = setup(52);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => { result.current.actions.applyCrop(); });
    // The button is still there: pressed again, from the new render
    expect(result.current.isCropping).toBe(true);
    act(() => { result.current.actions.applyCrop(); });

    const el = await photoWhenSettled(result);
    expect(el.rotation).toBe(52);
    const a = (52 * Math.PI) / 180;
    expect(el.x).toBeCloseTo(100 + 36 * Math.cos(a) - 27 * Math.sin(a), 2);
    expect(el.y).toBeCloseTo(50 + 36 * Math.sin(a) + 27 * Math.cos(a), 2);
  });

  it('gives the angle, place and size back when "Cancel" follows "Apply" before the picture loaded', async () => {
    const { result, photo } = setup(52);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => {
      result.current.actions.applyCrop();
      result.current.actions.cancelCrop();
    });

    const el = await photoWhenSettled(result);
    expect(el.rotation).toBe(52);
    expect(el.x).toBeCloseTo(100, 2);
    expect(el.y).toBeCloseTo(50, 2);
    expect([el.width, el.height, el.scaleX, el.scaleY]).toEqual([4000, 3000, 0.09, 0.09]);
    expect(el.image).toBe(photo.image);
  });

  it('gives the angle back when "Cancel" follows "Apply" on an untouched box', async () => {
    const { result, photo } = setup(52);
    act(() => { result.current.actions.startCrop(); });
    act(() => { result.current.actions.applyCrop(); });
    act(() => { result.current.actions.cancelCrop(); });

    const el = await photoWhenSettled(result);
    expect(el.rotation).toBe(52);
    expect([el.x, el.y]).toEqual([100, 50]);
    expect(el.image).toBe(photo.image);
  });

  it('a press after the crop ended changes nothing', async () => {
    const { result } = setup(52);
    startAndResize(result, { x: 136, y: 77, width: 180, height: 135 });
    act(() => { result.current.actions.applyCrop(); });
    const cropped = await photoWhenSettled(result);
    act(() => {
      result.current.actions.applyCrop();
      result.current.actions.cancelCrop();
    });

    const el = await photoWhenSettled(result);
    expect(el).toBe(cropped);
  });
});
