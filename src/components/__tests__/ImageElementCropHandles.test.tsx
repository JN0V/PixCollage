import { useRef, useState } from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { Stage, Layer } from 'react-konva';
import { ImageElement } from '../canvas/ImageElement';
import { useElementActions } from '../../hooks/useElementActions';
import type { CanvasElement, ImageElement as Photo, TempCropData } from '../../types/canvas';

// The photo in crop mode, drawn by the real react-konva and konva (not
// the stand-ins the other tests use, which do not show this fault):
// - the canvas context draws nothing (getContext gives a stand-in whose
//   every method is a no-op);
// - a canvas turned into a picture gives a blob, URL.createObjectURL a
//   fake address, and an image loads as soon as its src is set, so
//   "Apply" can finish;
// - a finger on a handle is a mousedown on the transformer's anchor at
//   the point where the anchor is, then a move and a release on the
//   window, the events the transformer listens to while it is held.

const saved: Record<string, unknown> = {};

function fakeContext() {
  return new Proxy({}, {
    get: (_target, prop) => {
      if (typeof prop !== 'string' || prop.endsWith('BackingStorePixelRatio')) return undefined;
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

// A photo of `width` × `height` pixels shown at its own size at x, y.
function photo(x: number, y: number, width: number, height: number): Photo {
  return {
    id: 'photo', type: 'image', image: document.createElement('img'),
    x, y, width, height, scaleX: 1, scaleY: 1, rotation: 0, zIndex: 1,
  };
}

// The app's crop flow: the photo selected on an 800 × 600 canvas, crop
// mode and "Apply" from useElementActions, the red box from ImageElement.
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
  Object.assign(h, { stageRef, elements, isCropping, tempCropData, setTempCropData, actions });
  return (
    <Stage ref={stageRef} width={800} height={600}>
      <Layer>
        <ImageElement
          imageData={elements[0] as Photo}
          isSelected={selectedId === start.id}
          onSelect={() => {}}
          onTransform={() => {}}
          isCropping={isCropping}
          tempCropData={tempCropData}
          onCropChange={setTempCropData}
        />
      </Layer>
    </Stage>
  );
}

// Taps "Crop" (and sets the red box to `box` if given), then waits for
// the crop transformer to hold the red box as it now is.
async function cropMode(box?: TempCropData): Promise<Konva.Transformer> {
  act(() => { h.actions.startCrop(); });
  if (box) act(() => { h.setTempCropData(box); });
  let tr: Konva.Transformer | undefined;
  await waitFor(() => {
    const want = h.tempCropData as TempCropData;
    tr = h.stageRef.current!.find('Transformer').find((t) => {
      const n = (t as Konva.Transformer).nodes()[0];
      return !!n && n.getClassName() === 'Rect' && !!n.getStage()
        && n.x() === want.x && n.y() === want.y;
    }) as Konva.Transformer | undefined;
    expect(tr).toBeTruthy();
  });
  return tr as Konva.Transformer;
}

function mouse(type: string, x: number, y: number) {
  return new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
}

// Presses a finger on the handle where it is, moves it by dx, dy, lets go.
function dragHandle(tr: Konva.Transformer, name: string, dx: number, dy: number) {
  const stage = tr.getStage() as Konva.Stage;
  const anchor = tr.findOne('.' + name) as Konva.Node;
  const start = anchor.getAbsolutePosition();
  const end = { x: start.x + dx, y: start.y + dy };
  act(() => {
    stage.setPointersPositions(mouse('mousedown', start.x, start.y));
    anchor.fire('mousedown', { evt: mouse('mousedown', start.x, start.y) });
    for (const type of ['mousemove', 'pointermove']) window.dispatchEvent(mouse(type, end.x, end.y));
    for (const type of ['mouseup', 'pointerup']) window.dispatchEvent(mouse(type, end.x, end.y));
  });
  return end;
}

// The other corner stays
// Given a photo shown 120×90 in crop mode, When I drag the bottom-right
// handle out to the edge of the canvas and let go, Then the top-left
// corner of the red box is where it was, to the nearest unit.
// Clauses: shown 120 × 90 (a 120 × 90 photo at scale 1, at 100,100, the
// red box on the whole photo, as "Crop" sets it); the bottom-right
// handle dragged to the canvas edge (800, 600) and let go (the
// transformer's transformend, the box the app then holds); the top-left
// corner where it was (box x and y 100, within half a unit); the drag
// took effect (the box grew far past 120 wide).
// Cheapest wrong change: leaving the drag to do nothing fails on the
// growth; today's box, its corner at about 111.5, 108.6, fails on x, y.
it('keeps the top-left corner of the red box when the bottom-right handle is dragged to the canvas edge', async () => {
  render(<Harness start={photo(100, 100, 120, 90)} />);
  const tr = await cropMode();
  const before = h.tempCropData as TempCropData;
  expect(before).toEqual({ x: 100, y: 100, width: 120, height: 90 });
  const anchor = (tr.findOne('.bottom-right') as Konva.Node).getAbsolutePosition();

  dragHandle(tr, 'bottom-right', 800 - anchor.x, 600 - anchor.y);

  const box = h.tempCropData as TempCropData;
  expect(box.x).toBeCloseTo(100, 0);
  expect(box.y).toBeCloseTo(100, 0);
  expect(box.width).toBeGreaterThan(600);
  expect(box.height).toBeGreaterThan(400);
});

// Each handle
// Given a photo in crop mode, When I drag any of the eight handles and
// let go, Then the sides I did not drag are where they were, to the
// nearest unit.
// Clauses: a photo in crop mode (120 × 90 at 300,200, the box on it:
// left 300, top 200, right 420, bottom 290); each of the eight handles
// (one row each, dragged outward by 60 across and 45 down or up, a side
// handle only along its own axis); let go (transformend); the sides
// not dragged (each one listed for the row) where they were, within
// half a unit; the drag took effect (the box grew).
// Cheapest wrong change: fixing only the bottom-right corner fails the
// other rows; today's box, its kept sides off by about 0.8 to 1.2,
// fails on them.
type Side = 'left' | 'top' | 'right' | 'bottom';
const handles: [string, number, number, Side[]][] = [
  ['top-left', -60, -45, ['right', 'bottom']],
  ['top-center', 0, -45, ['left', 'right', 'bottom']],
  ['top-right', 60, -45, ['left', 'bottom']],
  ['middle-left', -60, 0, ['top', 'right', 'bottom']],
  ['middle-right', 60, 0, ['left', 'top', 'bottom']],
  ['bottom-left', -60, 45, ['top', 'right']],
  ['bottom-center', 0, 45, ['left', 'right', 'top']],
  ['bottom-right', 60, 45, ['left', 'top']],
];
it.each(handles)(
  'keeps the sides not dragged where they were when the %s handle is let go',
  async (name, dx, dy, kept) => {
    render(<Harness start={photo(300, 200, 120, 90)} />);
    const tr = await cropMode();

    dragHandle(tr, name, dx, dy);

    const box = h.tempCropData as TempCropData;
    const sides: Record<Side, number> = {
      left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height,
    };
    const was: Record<Side, number> = { left: 300, top: 200, right: 420, bottom: 290 };
    for (const side of kept) {
      expect({ side, at: Math.round(sides[side] * 1) }).toEqual({ side, at: was[side] });
      expect(sides[side]).toBeCloseTo(was[side], 0);
    }
    expect(box.width * box.height).toBeGreaterThan(120 * 90);
  },
);

// Apply keeps what the box frames
// Given the box dragged as in the first scenario, When I tap "Apply",
// Then no strip is cut off the photo's left nor top side.
// Clauses: the box dragged as in the first scenario (the 120 × 90 photo
// at 100,100, its bottom-right handle to the canvas edge, let go); tap
// "Apply" (applyCrop, waited until crop mode ends); no strip off the
// left (the cropped photo still starts at x 100 and keeps all 120
// pixels across) nor the top (still at y 100, all 90 pixels down).
// Cheapest wrong change: clamping the box only in the view leaves the
// box Apply reads off; today's crop starts near 111.5, 108.6 and keeps
// about 109 × 81 pixels, failing every check.
it('keeps the whole photo when Apply follows a bottom-right handle dragged to the canvas edge', async () => {
  render(<Harness start={photo(100, 100, 120, 90)} />);
  const tr = await cropMode();
  const anchor = (tr.findOne('.bottom-right') as Konva.Node).getAbsolutePosition();
  dragHandle(tr, 'bottom-right', 800 - anchor.x, 600 - anchor.y);

  act(() => { h.actions.applyCrop(); });

  await waitFor(() => expect(h.isCropping).toBe(false));
  const el = h.elements[0] as Photo;
  expect(el.x).toBeCloseTo(100, 0);
  expect(el.y).toBeCloseTo(100, 0);
  expect(el.width).toBe(120);
  expect(el.height).toBe(90);
});

// A small drag
// Given a photo shown 360×270, When I drag a handle a few units and let
// go, Then the box is where my finger left it, to the nearest unit.
// Clauses: shown 360 × 270 (a 360 × 270 photo at scale 1 at 100,100, the
// box on it); a few units (the bottom-right handle, pressed where it is
// drawn, moved 6 across and 4 down); let go (transformend); where the
// finger left it (the box's bottom-right corner at the finger's last
// point, and its top-left still at 100,100, each within half a unit).
// Cheapest wrong change: keeping the top-left but leaving the dragged
// corner 2.5 inside the finger, as today (about 466 for 468.5), fails.
it('puts the red box corner where the finger left it after a small drag of the bottom-right handle', async () => {
  render(<Harness start={photo(100, 100, 360, 270)} />);
  const tr = await cropMode();

  const end = dragHandle(tr, 'bottom-right', 6, 4);

  const box = h.tempCropData as TempCropData;
  expect(box.x + box.width).toBeCloseTo(end.x, 0);
  expect(box.y + box.height).toBeCloseTo(end.y, 0);
  expect(box.x).toBeCloseTo(100, 0);
  expect(box.y).toBeCloseTo(100, 0);
});

// Moving the box
// Given a red box smaller than the photo, When I drag the box itself,
// Then it moves and keeps its size, as today.
// Clauses: a box smaller than the photo (100 × 80 at 150,150 on a
// 360 × 270 photo at 100,100); drag the box itself (pressed at 200,190,
// moved by 30, 20, let go: its dragend); it moves (x 180, y 170) and
// keeps its size (100 × 80).
// Cheapest wrong change: ignoring the box's own drag fails on x, y;
// resizing it with the stroke counted fails on the size.
it('moves the red box by the drag and keeps its size when the box itself is dragged', async () => {
  render(<Harness start={photo(100, 100, 360, 270)} />);
  const tr = await cropMode({ x: 150, y: 150, width: 100, height: 80 });
  const rect = tr.nodes()[0];
  const stage = rect.getStage() as Konva.Stage;

  act(() => {
    stage.setPointersPositions(mouse('mousedown', 200, 190));
    rect.fire('mousedown', { evt: mouse('mousedown', 200, 190) });
    for (const type of ['mousemove', 'pointermove']) window.dispatchEvent(mouse(type, 230, 210));
    for (const type of ['mouseup', 'pointerup']) window.dispatchEvent(mouse(type, 230, 210));
  });

  const box = h.tempCropData as TempCropData;
  expect(box.x).toBeCloseTo(180, 0);
  expect(box.y).toBeCloseTo(170, 0);
  expect(box.width).toBeCloseTo(100, 5);
  expect(box.height).toBeCloseTo(80, 5);
});
