import { useCallback, useRef, useState } from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { Stage, Layer } from 'react-konva';
import { ImageElement } from '../canvas/ImageElement';
import { useElementActions } from '../../hooks/useElementActions';
import type { CanvasElement, ImageElement as Photo, TempCropData } from '../../types/canvas';

// A photo turned with two fingers, drawn by the real react-konva and
// konva, as ImageElementCropHandles.test.tsx does:
// - the canvas context draws nothing (a stand-in whose methods are
//   no-ops; drawImage calls are recorded), so konva's hit test finds no
//   shape under any point: a DOM touch event on the stage lands on the
//   stage itself, as when the fingers are lifted off the photo;
// - the fingers placed on the photo and turning it are touch events
//   fired on the photo's own konva node;
// - a canvas turned into a picture gives a blob, URL.createObjectURL a
//   fake address, and an image loads as soon as its src is set, so
//   "Apply" can finish.

const saved: Record<string, unknown> = {};
let draws: unknown[][] = [];

function fakeContext() {
  return new Proxy({}, {
    get: (_target, prop) => {
      if (typeof prop !== 'string' || prop.endsWith('BackingStorePixelRatio')) return undefined;
      if (prop === 'drawImage') return (...args: unknown[]) => { draws.push(args); };
      if (prop === 'measureText') return () => ({ width: 0 });
      if (prop === 'getImageData' || prop === 'createImageData') {
        return () => ({ data: new Uint8ClampedArray(4) });
      }
      if (prop.startsWith('create')) return () => ({ addColorStop: () => {} });
      return () => {};
    },
    set: () => true,
  });
}

beforeEach(() => {
  draws = [];
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  saved.toBlob = canvasProto.toBlob;
  saved.create = url.createObjectURL;
  saved.revoke = url.revokeObjectURL;
  saved.src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  canvasProto.getContext = () => fakeContext();
  canvasProto.toBlob = (cb: (b: Blob | null) => void) => {
    setTimeout(() => cb(new Blob(['x'])), 0);
  };
  url.createObjectURL = () => 'blob:cropped';
  url.revokeObjectURL = () => {};
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get() { return ''; },
    set(this: HTMLImageElement) { setTimeout(() => this.dispatchEvent(new Event('load')), 0); },
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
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

interface Handle {
  stageRef: { current: Konva.Stage | null };
  elements: CanvasElement[];
  isCropping: boolean;
  tempCropData: TempCropData | null;
  setTempCropData: (box: TempCropData | null) => void;
  actions: ReturnType<typeof useElementActions>;
}
const h = {} as Handle;

// The photo: 400 × 300 pixels shown at its own size, its corner at
// 100,100, straight. Its middle is at 300,250.
const picture = document.createElement('img');
function photo(): Photo {
  return {
    id: 'photo', type: 'image', image: picture,
    x: 100, y: 100, width: 400, height: 300, scaleX: 1, scaleY: 1, rotation: 0, zIndex: 1,
  };
}

// The app's flow: the photo selected on an 800 × 600 canvas, its
// gestures saved by onTransform as PixCollage's handleTransform does,
// crop mode and "Apply" from useElementActions.
function Harness({ start }: { start: Photo }) {
  const stageRef = useRef<Konva.Stage>(null);
  const [elements, setElements] = useState<CanvasElement[]>([start]);
  const [selectedId, setSelectedId] = useState<string | null>(start.id);
  const [isCropping, setIsCropping] = useState(false);
  const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
  const actions = useElementActions({
    elements, setElements, selectedId, setSelectedId,
    setIsCropping, tempCropData, setTempCropData, setToast: () => {},
  });
  const onTransform = useCallback((id: string, attrs: Partial<CanvasElement>) => {
    setElements((prev) => prev.map((el) => (el.id === id ? { ...el, ...attrs } as CanvasElement : el)));
  }, []);
  Object.assign(h, { stageRef, elements, isCropping, tempCropData, setTempCropData, actions });
  return (
    <Stage ref={stageRef} width={800} height={600}>
      <Layer>
        <ImageElement
          imageData={elements[0] as Photo}
          isSelected={selectedId === start.id}
          onSelect={() => {}}
          onTransform={onTransform}
          isCropping={isCropping}
          tempCropData={tempCropData}
          onCropChange={setTempCropData}
        />
      </Layer>
    </Stage>
  );
}

type Finger = { identifier: number; clientX: number; clientY: number };
const finger = (identifier: number, x: number, y: number): Finger => ({ identifier, clientX: x, clientY: y });

function photoNode(): Konva.Image {
  return h.stageRef.current!.findOne('.image-photo') as Konva.Image;
}

// Two fingers placed on the photo's middle (250,250 and 350,250, a
// line at 0°), turned to a line at 50° about that middle, the distance
// kept (100): the photo turns by 50° at the same scale. Then both are
// lifted at 650,100 and 714,177, far off the turned photo (which spans
// about x -130..357, y 100..599): the touchend is a DOM event on the
// stage, which konva hands to the stage, not to the photo.
function turnBy50WithFingersLiftedOff() {
  const node = photoNode();
  const touches = [finger(1, 250, 250), finger(2, 350, 250)];
  act(() => {
    node.fire('touchstart', { evt: { touches, changedTouches: touches, preventDefault: () => {} } });
  });
  const a = (50 * Math.PI) / 180;
  const moved = [
    finger(1, 300 - 50 * Math.cos(a), 250 - 50 * Math.sin(a)),
    finger(2, 300 + 50 * Math.cos(a), 250 + 50 * Math.sin(a)),
  ];
  act(() => {
    node.fire('touchmove', { evt: { touches: moved, changedTouches: moved, preventDefault: () => {} } });
  });
  expect(node.rotation()).toBeCloseTo(50, 6);
  const lifted = [finger(1, 650, 100), finger(2, 714, 177)];
  const end = new Event('touchend', { bubbles: true, cancelable: true });
  Object.defineProperty(end, 'touches', { value: [] });
  Object.defineProperty(end, 'targetTouches', { value: [] });
  Object.defineProperty(end, 'changedTouches', { value: lifted });
  act(() => { h.stageRef.current!.content.dispatchEvent(end); });
}

describe('a photo turned with two fingers lifted off it', () => {
  // Two-finger turn, fingers lifted off the photo (the turn itself)
  // Given a photo I turned by 50° with two fingers placed on its
  // middle, the fingers ending off the photo,
  // When the fingers are lifted,
  // Then the photo's stored angle is 50°, its place as before (the
  // turn is around its top-left corner, so x 100, y 100) and its scale 1.
  // Clauses: turned by 50° with two fingers on its middle (touchstart and
  // touchmove on the photo, the node at 50°); ending off the photo (the
  // touchend lands on the stage at points off the photo); stored angle
  // (elements[0].rotation 50); stored place (x 100, y 100); scale kept (1).
  // Cheapest wrong change: saving on the stage's touchend a rotation of
  // 0 or the angle without the place; rotation and x, y fail.
  it('saves the angle, place and scale when the fingers are lifted off the photo', () => {
    render(<Harness start={photo()} />);

    turnBy50WithFingersLiftedOff();

    const el = h.elements[0] as Photo;
    expect(el.rotation).toBeCloseTo(50, 6);
    expect(el.x).toBeCloseTo(100, 6);
    expect(el.y).toBeCloseTo(100, 6);
    expect(el.scaleX).toBeCloseTo(1, 6);
    expect(el.scaleY).toBeCloseTo(1, 6);
  });

  // Two-finger turn, fingers lifted off the photo
  // Given a photo I turned by 50° with two fingers placed on its
  // middle, the fingers ending off the photo,
  // When I tap "Crop", Then the photo is shown straight under the red box;
  // and When I then move a corner of the red box and tap "Apply",
  // Then the kept part is what was in the box, at 50°, where it was
  // before "Crop".
  // Clauses: turned 50° with fingers lifted off (as above); shown
  // straight (the konva node's rotation 0 in crop mode); under the red
  // box (the box is the photo's whole shown area 100,100 400×300, the
  // node at 100,100); a corner moved (the box handed back as the red
  // box does after a resize: top-left to 140,130, bottom-right kept,
  // { x, y, width, height } only); what was in the box (the crop draws
  // the photo's pixels 40,30 360×270, the new picture 360×270); at 50°
  // (rotation 50); where it was (the corner turned with the photo:
  // x 100 + 40·cos50 − 30·sin50 ≈ 102.73, y 100 + 40·sin50 + 30·cos50
  // ≈ 149.93).
  // Cheapest wrong change: setting the node straight in crop mode but
  // keeping the stored angle at 0; Apply then gives rotation 0 and the
  // corner 140,130, failing rotation, x and y.
  it('shows the turned photo straight under the red box and keeps the boxed part at 50° where it was', async () => {
    render(<Harness start={photo()} />);
    turnBy50WithFingersLiftedOff();

    act(() => { h.actions.startCrop(); });

    await waitFor(() => expect(h.isCropping).toBe(true));
    const node = photoNode();
    expect(node.rotation()).toBeCloseTo(0, 6);
    expect(h.tempCropData!.x).toBeCloseTo(100, 6);
    expect(h.tempCropData!.y).toBeCloseTo(100, 6);
    expect(h.tempCropData!.width).toBeCloseTo(400, 6);
    expect(h.tempCropData!.height).toBeCloseTo(300, 6);
    expect(node.x()).toBeCloseTo(100, 6);
    expect(node.y()).toBeCloseTo(100, 6);

    act(() => { h.setTempCropData({ x: 140, y: 130, width: 360, height: 270 }); });
    draws = [];
    act(() => { h.actions.applyCrop(); });

    await waitFor(() => expect(h.isCropping).toBe(false));
    const el = h.elements[0] as Photo;
    const a = (50 * Math.PI) / 180;
    expect(el.rotation).toBeCloseTo(50, 6);
    expect(el.x).toBeCloseTo(100 + 40 * Math.cos(a) - 30 * Math.sin(a), 2);
    expect(el.y).toBeCloseTo(100 + 40 * Math.sin(a) + 30 * Math.cos(a), 2);
    expect([el.width, el.height]).toEqual([360, 270]);
    expect(el.width * el.scaleX).toBeCloseTo(360, 2);
    expect(el.height * el.scaleY).toBeCloseTo(270, 2);
    const crop = draws.filter((d) => d[0] === picture && d.length === 9).pop() as number[] | undefined;
    expect(crop).toBeDefined();
    const [, sx, sy, sw, sh] = crop as number[];
    expect(sx).toBeCloseTo(40, 2);
    expect(sy).toBeCloseTo(30, 2);
    expect(sw).toBeCloseTo(360, 2);
    expect(sh).toBeCloseTo(270, 2);
  });
});
