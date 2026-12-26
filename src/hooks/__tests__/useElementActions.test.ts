import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// The crop runs through the hook, on the state PixCollage gives it.
// jsdom draws nothing, so the canvas, its export and image loading are
// replaced by a model of pixels: each picture knows its size in pixels
// and which part of the original photo those pixels come from. A
// picture drawn on a canvas keeps that from the drawImage call, so a
// small canvas holds few of the original's pixels, as in a browser.
// What a photo element "holds" is read as Konva shows it: its crop
// (in its picture's pixels) when it has one, else its whole picture.
// Either fix passes: a new picture drawn at the photo's resolution, or
// the original kept with a crop on it.

interface Pic { w: number; h: number; ax: number; ay: number; kx: number; ky: number }
interface Box { x: number; y: number; width: number; height: number }
interface Draw { src: Pic; sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }

const imgPics = new WeakMap<object, Pic>();
const canvasDraws = new WeakMap<object, Draw>();
const blobPics = new WeakMap<Blob, Pic>();
const urlPics = new Map<string, Pic>();
let urlCount = 0;

function givePic(img: HTMLImageElement, pic: Pic) {
  imgPics.set(img, pic);
  for (const [name, value] of [
    ['naturalWidth', pic.w], ['width', pic.w],
    ['naturalHeight', pic.h], ['height', pic.h],
    ['complete', true],
  ] as const) {
    Object.defineProperty(img, name, { configurable: true, get: () => value, set: () => {} });
  }
}

function snapshot(canvas: HTMLCanvasElement): Pic {
  const d = canvasDraws.get(canvas);
  if (!d) throw new Error('a canvas was exported with nothing drawn on it');
  const kx = (d.src.kx * d.sw) / d.dw;
  const ky = (d.src.ky * d.sh) / d.dh;
  return {
    w: canvas.width,
    h: canvas.height,
    kx,
    ky,
    ax: d.src.ax + d.src.kx * d.sx - d.dx * kx,
    ay: d.src.ay + d.src.ky * d.sy - d.dy * ky,
  };
}

function picFor(source: unknown): Pic {
  const pic = imgPics.get(source as object);
  if (pic) return pic;
  if (source instanceof HTMLCanvasElement) return snapshot(source);
  throw new Error('the photo holds a picture that was not made from the original');
}

function fakeContext(canvas: HTMLCanvasElement) {
  const target: Record<string | symbol, unknown> = {
    canvas,
    drawImage: (src: unknown, ...n: number[]) => {
      const pic = picFor(src);
      let d: Draw;
      if (n.length === 2) d = { src: pic, sx: 0, sy: 0, sw: pic.w, sh: pic.h, dx: n[0], dy: n[1], dw: pic.w, dh: pic.h };
      else if (n.length === 4) d = { src: pic, sx: 0, sy: 0, sw: pic.w, sh: pic.h, dx: n[0], dy: n[1], dw: n[2], dh: n[3] };
      else d = { src: pic, sx: n[0], sy: n[1], sw: n[2], sh: n[3], dx: n[4], dy: n[5], dw: n[6], dh: n[7] };
      canvasDraws.set(canvas, d);
    },
  };
  return new Proxy(target, {
    get: (t, p) => (p in t ? t[p] : () => undefined),
    set: (t, p, v) => { t[p] = v; return true; },
  });
}

function original(): HTMLImageElement {
  const img = document.createElement('img');
  givePic(img, { w: 4000, h: 3000, ax: 0, ay: 0, kx: 1, ky: 1 });
  return img;
}

// What the element holds: its pixels, and the area of the original
// photo those pixels come from.
function held(el: CanvasElement) {
  const img = el as ImageElement;
  const pic = picFor(img.image);
  const c = img.crop ?? { x: 0, y: 0, width: pic.w, height: pic.h };
  return {
    pixels: { width: c.width, height: c.height },
    area: { x: pic.ax + c.x * pic.kx, y: pic.ay + c.y * pic.ky, width: c.width * pic.kx, height: c.height * pic.ky },
  };
}

function expectNear(actual: number, expected: number, what: string) {
  expect(Math.abs(actual - expected), `${what}: ${actual}, expected ${expected}`).toBeLessThanOrEqual(1.5);
}

function expectHolds(el: CanvasElement, pixels: { width: number; height: number }, area: Box) {
  const h = held(el);
  expectNear(h.pixels.width, pixels.width, 'pixels held across');
  expectNear(h.pixels.height, pixels.height, 'pixels held down');
  expectNear(h.area.x, area.x, 'left of the area kept, in the original');
  expectNear(h.area.y, area.y, 'top of the area kept, in the original');
  expectNear(h.area.width, area.width, 'width of the area kept, in the original');
  expectNear(h.area.height, area.height, 'height of the area kept, in the original');
}

// A 4000 × 3000 photo shown at 0.09, 360 × 270 on the canvas, at 100,50.
function photo(rotation = 0): ImageElement {
  return {
    id: 'photo', type: 'image', image: original(),
    x: 100, y: 50, width: 4000, height: 3000,
    scaleX: 0.09, scaleY: 0.09, rotation, zIndex: 1,
  };
}

function setup(initial: ImageElement) {
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>([initial]);
    const [selectedId, setSelectedId] = useState<string | null>(initial.id);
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

type Result = ReturnType<typeof setup>;

// Press Crop, move the red box to the given place (none: untouched),
// press Apply.
function crop(result: Result, box?: Box) {
  act(() => { result.current.actions.startCrop(); });
  if (box) {
    act(() => {
      result.current.setTempCropData((prev) => ({ ...(prev as TempCropData), ...box }));
    });
  }
  act(() => { result.current.actions.applyCrop(); });
}

const current = (result: Result) => result.current.elements[0];

let savedSrc: PropertyDescriptor | undefined;
let savedGetContext: unknown;
let savedToBlob: unknown;
let savedToDataURL: unknown;
let savedDecode: unknown;
let savedCreate: unknown;
let savedRevoke: unknown;

beforeEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const imgProto = HTMLImageElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  savedSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  savedGetContext = canvasProto.getContext;
  savedToBlob = canvasProto.toBlob;
  savedToDataURL = canvasProto.toDataURL;
  savedDecode = imgProto.decode;
  savedCreate = url.createObjectURL;
  savedRevoke = url.revokeObjectURL;

  const contexts = new WeakMap<object, unknown>();
  canvasProto.getContext = function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, fakeContext(this));
    return contexts.get(this);
  };
  canvasProto.toBlob = function (this: HTMLCanvasElement, cb: (b: Blob | null) => void, type?: string) {
    const blob = new Blob(['picture'], { type: type ?? 'image/png' });
    blobPics.set(blob, snapshot(this));
    setTimeout(() => cb(blob), 0);
  };
  canvasProto.toDataURL = function (this: HTMLCanvasElement) {
    const u = `data:image/png;base64,UElD${++urlCount}`;
    urlPics.set(u, snapshot(this));
    return u;
  };
  imgProto.decode = () => Promise.resolve();
  url.createObjectURL = (blob: Blob) => {
    const u = `blob:picture/${++urlCount}`;
    const pic = blobPics.get(blob);
    if (pic) urlPics.set(u, pic);
    return u;
  };
  url.revokeObjectURL = () => {};
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get(this: HTMLImageElement) { return this.getAttribute('src') ?? ''; },
    set(this: HTMLImageElement, value: string) {
      this.setAttribute('src', value);
      const pic = urlPics.get(value);
      if (pic) givePic(this, pic);
      setTimeout(() => this.dispatchEvent(new Event(pic ? 'load' : 'error')), 0);
    },
  });
});

afterEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const imgProto = HTMLImageElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  if (savedSrc) Object.defineProperty(HTMLImageElement.prototype, 'src', savedSrc);
  canvasProto.getContext = savedGetContext;
  canvasProto.toBlob = savedToBlob;
  canvasProto.toDataURL = savedToDataURL;
  imgProto.decode = savedDecode;
  url.createObjectURL = savedCreate;
  url.revokeObjectURL = savedRevoke;
});

describe('useElementActions crop', () => {
  // Sharp after a crop
  // Given a photo of 4000 × 3000 px shown 360 px wide, When I crop it to
  // its top-left quarter, Then the cropped photo still holds the
  // 2000 × 1500 px of that area.
  // Clauses: a 4000 × 3000 photo (the original picture's size); shown
  // 360 px wide (scale 0.09); the top-left quarter (the red box at the
  // photo's corner, 180 × 135 on the canvas); holds 2000 × 1500 px (the
  // pixels across and down it holds); of that area (the area of the
  // original they come from: 0,0 2000 × 1500); its shown size stays the
  // box's (width × scaleX 180, height × scaleY 135).
  // Cheapest wrong change: draw the area at its size on the canvas, as
  // today: it holds 180 × 135 px and the test fails; drawing it at full
  // size but from the wrong area fails the area.
  it('keeps the 2000 × 1500 px of the top-left quarter after cropping to it', async () => {
    const result = setup(photo());

    crop(result, { x: 100, y: 50, width: 180, height: 135 });

    await waitFor(() => {
      expectHolds(current(result), { width: 2000, height: 1500 }, { x: 0, y: 0, width: 2000, height: 1500 });
    });
    const el = current(result) as ImageElement;
    expectNear(el.width * el.scaleX, 180, 'shown width');
    expectNear(el.height * el.scaleY, 135, 'shown height');
  });

  // Box untouched
  // Given the same photo, When I press Crop then Apply without moving the
  // box, Then the photo keeps its 4000 × 3000 px.
  // Clauses: the same photo (4000 × 3000 at 0.09); Crop then Apply
  // (startCrop then applyCrop, the box as startCrop sets it); keeps its
  // 4000 × 3000 px (pixels held 4000 × 3000, the whole original).
  // Cheapest wrong change: redraw at the shown size: 360 × 270 px held,
  // the test fails.
  it('keeps 4000 × 3000 px when the crop box is applied untouched', async () => {
    const result = setup(photo());

    crop(result);

    await waitFor(() => {
      expectHolds(current(result), { width: 4000, height: 3000 }, { x: 0, y: 0, width: 4000, height: 3000 });
    });
  });

  // Same place, same size
  // Given a photo I cropped, When the crop is applied, Then the area kept
  // is the one in the red box, at the same place and size on the canvas.
  // Clauses: the red box off the photo's corner (canvas 190,117.5,
  // 180 × 135, the original's 1000,750 2000 × 1500); the area kept is
  // that one (the original's area its pixels come from); at the same
  // place (x 190, y 117.5) and size (width × scaleX 180, height × scaleY
  // 135) on the canvas.
  // Cheapest wrong change: a fix that keeps the photo's place or shown
  // size, or crops from the photo's corner; each fails one assertion.
  it('keeps the area in the red box, at its place and size on the canvas', async () => {
    const result = setup(photo());
    const box = { x: 190, y: 117.5, width: 180, height: 135 };

    crop(result, box);

    await waitFor(() => {
      const h = held(current(result));
      expectNear(h.area.x, 1000, 'left of the area kept, in the original');
      expectNear(h.area.y, 750, 'top of the area kept, in the original');
      expectNear(h.area.width, 2000, 'width of the area kept, in the original');
      expectNear(h.area.height, 1500, 'height of the area kept, in the original');
    });
    const el = current(result) as ImageElement;
    expectNear(el.x, box.x, 'x on the canvas');
    expectNear(el.y, box.y, 'y on the canvas');
    expectNear(el.width * el.scaleX, box.width, 'shown width');
    expectNear(el.height * el.scaleY, box.height, 'shown height');
  });

  // Cropped twice
  // Given a photo already cropped, When I crop it again, Then it holds the
  // original's pixels of the smaller area.
  // Clauses: already cropped (to the top-left quarter, applied and done);
  // cropped again (a box 27,27 inside it, 90 × 54 on the canvas: the
  // original's 300,300 1000 × 600); holds the original's pixels (1000 ×
  // 600 px held) of the smaller area (they come from 300,300 1000 × 600
  // of the original).
  // Cheapest wrong change: keep the first crop sharp but redraw the
  // second at shown size, or crop the second from the original's corner;
  // either fails.
  it('holds the original pixels of the smaller area when cropped twice', async () => {
    const result = setup(photo());
    crop(result, { x: 100, y: 50, width: 180, height: 135 });
    await waitFor(() => expect(result.current.isCropping).toBe(false));

    crop(result, { x: 127, y: 77, width: 90, height: 54 });

    await waitFor(() => {
      expectHolds(current(result), { width: 1000, height: 600 }, { x: 300, y: 300, width: 1000, height: 600 });
    });
  });

  // Turned photo
  // Given a photo turned by 30°, When I crop it, Then it stays sharp and
  // gets its turn back, as today.
  // Clauses: turned by 30° (rotation 30); cropped (Crop, the box to the
  // top-left quarter, Apply); stays sharp (2000 × 1500 px held, from
  // the original's 0,0 2000 × 1500); its turn back (rotation 30).
  // Cheapest wrong change: sharp but the turn dropped (rotation 0), or
  // the turn kept but redrawn at shown size; either fails.
  it('stays sharp and gets its 30° turn back after a crop', async () => {
    const result = setup(photo(30));

    crop(result, { x: 100, y: 50, width: 180, height: 135 });

    await waitFor(() => {
      expectHolds(current(result), { width: 2000, height: 1500 }, { x: 0, y: 0, width: 2000, height: 1500 });
    });
    expect(current(result).rotation).toBe(30);
  });
});
