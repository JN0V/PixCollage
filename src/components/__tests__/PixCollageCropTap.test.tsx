import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, in English, as in
// PixCollageTexts.test.tsx. Stand-ins:
// - the canvas: react-konva's Stage is a plain element; a click on the
//   element itself (not on a shape in it) is a tap on the empty canvas
//   (Konva gives the stage itself as target).
// - a photo (an Image named "image-<id>") is a span showing its angle,
//   place, size, scale and picture (its image's src); a click on it is
//   a tap; its "turn" field reports a turn to the angle typed (the
//   transform's end, the node then at that angle). A sticker's image is
//   the same span, marked as a sticker.
// - a Text shape is a span holding its `text`, tapped with a click.
// - a Transformer (drawn by an element only while it is selected) is
//   an empty marker right after its element's span.
// - the red box (the draggable Rect of crop mode) is a span showing its
//   place and size; its "resize" field reports the box let go after a
//   resize by the factor typed (the transform's end).
// - images: the browser's Image loads at once, 400×300; each
//   URL.createObjectURL gives a new fake address, so a new picture
//   (the cropped one) is told from the one before; a canvas turned into
//   a picture gives a blob, its context draws nothing.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: vi.fn() },
}));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: vi.fn() },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
}));

vi.mock('react-konva', async () => {
  const React = await import('react');
  const stage: Record<string, unknown> = {
    toDataURL: () => 'data:image/png;base64,QUJD',
    find: () => [],
    findOne: () => null,
    width: () => 1080,
    height: () => 1080,
  };
  stage.getStage = () => stage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Stage = React.forwardRef((props: any, ref) => {
    React.useImperativeHandle(ref, () => stage);
    return React.createElement(
      'div',
      {
        'data-testid': 'stage',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onClick: (e: any) => {
          if (e.target === e.currentTarget) props.onClick?.({ target: stage });
        },
      },
      props.children,
    );
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Container = (props: any) => React.createElement(React.Fragment, null, props.children);
  const Nothing = () => null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Image = React.forwardRef((props: any, ref) => {
    const turn = React.useRef<number | null>(null);
    React.useImperativeHandle(ref, () => ({
      x: () => props.x,
      y: () => props.y,
      rotation: () => (turn.current ?? props.rotation),
      scaleX: () => props.scaleX,
      scaleY: () => props.scaleY,
      clearCache: () => {},
      cache: () => {},
      filters: () => {},
      brightness: () => {},
      contrast: () => {},
      blurRadius: () => {},
      saturation: () => {},
      getLayer: () => null,
    }));
    const isPhoto = typeof props.name === 'string' && props.name.startsWith('image-');
    return React.createElement(
      'span',
      {
        'data-testid': isPhoto ? 'canvas-photo' : 'canvas-sticker',
        'data-x': String(props.x),
        'data-y': String(props.y),
        'data-rotation': String(props.rotation),
        'data-width': String(props.width),
        'data-height': String(props.height),
        'data-scale-x': String(props.scaleX),
        'data-scale-y': String(props.scaleY),
        'data-src': props.image?.src ?? '',
        onClick: () => props.onClick?.(),
      },
      React.createElement('input', {
        'aria-label': 'turn',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onChange: (e: any) => {
          turn.current = Number(e.target.value);
          props.onTransformEnd?.();
          turn.current = null;
        },
      }),
    );
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Rect = (props: any) => {
    if (!props.draggable) return null;
    return React.createElement(
      'span',
      {
        'data-testid': 'crop-box',
        'data-x': String(props.x),
        'data-y': String(props.y),
        'data-width': String(props.width),
        'data-height': String(props.height),
      },
      React.createElement('input', {
        'aria-label': 'resize',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onChange: (e: any) => {
          const factor = Number(e.target.value);
          const node = {
            x: () => props.x,
            y: () => props.y,
            width: () => props.width,
            height: () => props.height,
            scaleX: () => factor,
            scaleY: () => factor,
          };
          props.onTransformEnd?.({ target: node });
        },
      }),
    );
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Text = React.forwardRef((props: any, _ref) =>
    React.createElement(
      'span',
      {
        'data-testid': 'canvas-text',
        onClick: () => props.onClick?.(),
        onDoubleClick: () => props.onDblClick?.(),
      },
      props.text,
    ),
  );
  const Transformer = React.forwardRef((_props: unknown, _ref) =>
    React.createElement('span', { 'data-testid': 'selection' }),
  );
  return {
    Stage,
    Layer: Container,
    Group: Container,
    Image,
    Transformer,
    Rect,
    Text,
    Line: Nothing,
  };
});

class FakeImage {
  width = 400;
  height = 300;
  crossOrigin = '';
  onload: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private source = '';
  get src() {
    return this.source;
  }
  set src(value: string) {
    this.source = value;
    setTimeout(() => this.onload?.(), 0);
  }
}

const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
const saved = {
  image: window.Image,
  globalImage: globalThis.Image,
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
  scrollTo: Element.prototype.scrollTo,
  getContext: canvasProto.getContext,
  toBlob: canvasProto.toBlob,
};

beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).Image = FakeImage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).Image = FakeImage;
  let pictures = 0;
  URL.createObjectURL = vi.fn(() => `blob:picture-${++pictures}`);
  URL.revokeObjectURL = vi.fn();
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
  canvasProto.getContext = () => ({ drawImage: () => {} });
  canvasProto.toBlob = (cb: (b: Blob | null) => void) => {
    setTimeout(() => cb(new Blob(['x'])), 0);
  };
});

afterEach(() => {
  window.Image = saved.image;
  globalThis.Image = saved.globalImage;
  URL.createObjectURL = saved.createObjectURL;
  URL.revokeObjectURL = saved.revokeObjectURL;
  Element.prototype.scrollTo = saved.scrollTo;
  canvasProto.getContext = saved.getContext;
  canvasProto.toBlob = saved.toBlob;
  vi.restoreAllMocks();
});

// The photos on the canvas, in drawing order (the first picked first).
const photos = () => screen.getAllByTestId('canvas-photo');

// What the canvas shows of a photo: its place, angle, size, scale and
// picture.
function shown(el: HTMLElement) {
  const n = (key: string) => Number(el.getAttribute(`data-${key}`));
  return {
    x: n('x'),
    y: n('y'),
    rotation: n('rotation'),
    width: n('width'),
    height: n('height'),
    scaleX: n('scale-x'),
    scaleY: n('scale-y'),
    src: el.getAttribute('data-src'),
  };
}

// Renders the app in English with `count` photos picked at once in the
// file input, and waits until they are all on the canvas.
async function renderWithPhotos(count: number) {
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const files = Array.from(
    { length: count },
    (_, i) => new File(['png'], `photo-${i + 1}.png`, { type: 'image/png' }),
  );
  fireEvent.change(input, { target: { files } });
  await waitFor(() => expect(screen.queryAllByTestId('canvas-photo')).toHaveLength(count));
}

// Taps the first photo, turns it to 50°, and taps "Crop": crop mode on
// it, its red box shown. Gives what the canvas showed of every photo
// just before "Crop" (the first at 50°).
async function cropFirstPhotoTurnedTo50() {
  fireEvent.click(photos()[0]);
  fireEvent.change(within(photos()[0]).getByLabelText('turn'), { target: { value: '50' } });
  expect(shown(photos()[0]).rotation).toBe(50);
  const before = photos().map(shown);
  fireEvent.click(screen.getByRole('button', { name: 'Crop' }));
  await screen.findByTestId('crop-box');
  return before;
}

// Makes the red box half its size, its top-left corner kept, and lets
// it go.
function shrinkRedBoxByHalf() {
  const box = screen.getByTestId('crop-box');
  const width = Number(box.getAttribute('data-width'));
  fireEvent.change(within(box).getByLabelText('resize'), { target: { value: '0.5' } });
  expect(Number(screen.getByTestId('crop-box').getAttribute('data-width'))).toBeCloseTo(width / 2, 5);
}

// Crop mode has ended: the toolbar shows "Crop" again.
const cropModeEnded = () => screen.findByRole('button', { name: 'Crop' }, { timeout: 5000 });

// Cancel after a tap on another photo
// Given a photo turned to 50° in crop mode and a straight one beside
// it, When I tap the straight one, then "Cancel", Then the first is at
// 50° at its place and the other is still straight.
// Clauses: two photos (picked together, both straight); the first
// tapped and turned to 50° (its angle shows 50), then "Crop" (its red
// box shown); a tap on the second, the straight one; "Cancel" (crop
// mode ended: "Crop" is back); the first at 50° (rotation 50, not 0)
// at its place (x, y as before "Crop"); the other still straight
// (rotation 0, not 50).
// Cheapest wrong change: giving the angle back to whatever is selected
// when "Cancel" runs, as today: the first stays at 0, the other turns
// to 50; fails on the first's angle.
it('gives the first photo its 50° back and leaves the other straight when Cancel follows a tap on the other photo', async () => {
  await renderWithPhotos(2);
  const before = await cropFirstPhotoTurnedTo50();

  fireEvent.click(photos()[1]);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

  await cropModeEnded();
  const first = shown(photos()[0]);
  const other = shown(photos()[1]);
  expect(first.rotation).toBe(50);
  expect(other.rotation).toBe(0);
  expect(first.x).toBeCloseTo(before[0].x, 5);
  expect(first.y).toBeCloseTo(before[0].y, 5);
}, 15000);

// Apply after a tap on another photo
// Given the same two photos and the red box made smaller, When I tap
// the straight one, then "Apply", Then the first is cropped to the red
// box and at 50°, and the other has its size, angle and picture as
// before.
// Clauses: the same two photos (the first at 50° in crop mode, the
// second straight); the red box made half its size (shown 360×270,
// now 180×135, its top-left corner on the photo's); a tap on the
// straight one; "Apply", waited until crop mode ends; the first
// cropped to the red box (shown 180×135, a new picture, its corner
// where it was) and at 50°; the other as before: place, size, scale,
// angle 0 and picture all unchanged.
// Cheapest wrong change: cropping whatever is selected when "Apply"
// runs, as today: the other is cut and turned, the first left whole
// at 0°; fails on the first's size.
it('crops the first photo to the red box at 50° and leaves the other as it was when Apply follows a tap on the other photo', async () => {
  await renderWithPhotos(2);
  const before = await cropFirstPhotoTurnedTo50();
  shrinkRedBoxByHalf();

  fireEvent.click(photos()[1]);
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

  await cropModeEnded();
  await waitFor(() => expect(shown(photos()[0]).src).not.toBe(before[0].src));
  const first = shown(photos()[0]);
  expect(first.width * first.scaleX).toBeCloseTo(180, 3);
  expect(first.height * first.scaleY).toBeCloseTo(135, 3);
  expect(first.rotation).toBe(50);
  expect(first.x).toBeCloseTo(before[0].x, 5);
  expect(first.y).toBeCloseTo(before[0].y, 5);
  expect(shown(photos()[1])).toEqual(before[1]);
}, 15000);

// A tap on the empty canvas
// Given a photo turned to 50° in crop mode, When I tap the empty
// canvas, Then the red box is still there; and "Cancel" gives the 50°
// back.
// Clauses: a photo turned to 50° in crop mode (the first of two, as
// set up above; its red box shown); a tap on the empty canvas (the
// stage itself clicked, target the stage); the red box still there
// (in the document after the tap); then "Cancel" (crop mode ended);
// the photo at 50° again (rotation 50, not 0).
// Cheapest wrong change: keeping the red box but forgetting which
// photo it was on, so "Cancel" turns nothing back; fails on 50.
it('keeps the red box when the empty canvas is tapped in crop mode, and Cancel then gives the 50° back', async () => {
  await renderWithPhotos(2);
  await cropFirstPhotoTurnedTo50();

  fireEvent.click(screen.getByTestId('stage'));

  expect(screen.queryByTestId('crop-box')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await cropModeEnded();
  expect(shown(photos()[0]).rotation).toBe(50);
}, 15000);

// A tap on a text, an emoji or a sticker
// Given a photo in crop mode, When I tap a text, an emoji or a
// sticker, Then the red box stays and "Apply" crops the photo.
// Clauses: a photo (one, 400×300 shown 360×270) with a text ("New
// Text", its editor cancelled), an emoji (😀) and a sticker on the
// canvas, all added before; the photo tapped and "Crop" (red box
// shown), the box made half its size; a tap on each kind, one row
// each; the red box stays (in the document, still half size);
// "Apply", waited until crop mode ends; the photo cropped (shown
// 180×135, a new picture, its corner where it was, still straight).
// The text editor is found by its placeholder: the photo stand-in's
// own "turn" input is a textbox too.
// Cheapest wrong change: ignoring taps on texts only: the emoji and
// sticker rows fail on the red box.
const textEditor = () => screen.queryByPlaceholderText('Enter your text...');
const tapped: [string, () => HTMLElement][] = [
  ['text', () => screen.getAllByTestId('canvas-text').find((n) => n.textContent === 'New Text')!],
  ['emoji', () => screen.getAllByTestId('canvas-text').find((n) => n.textContent === '😀')!],
  ['sticker', () => screen.getByTestId('canvas-sticker')],
];
it.each(tapped)(
  'keeps the red box and crops the photo on Apply when a %s is tapped in crop mode',
  async (_kind, target) => {
    await renderWithPhotos(1);
    fireEvent.click(screen.getByRole('button', { name: /^T\s*Texte?$/ }));
    await waitFor(() => expect(textEditor()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(textEditor()).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Emoji$/ }));
    fireEvent.click(screen.getByRole('button', { name: '😀' }));
    fireEvent.click(screen.getByRole('button', { name: /Sticker$/ }));
    fireEvent.click(screen.getByTitle('Groupe étoiles'));
    await screen.findByTestId('canvas-sticker');
    expect(target()).toBeTruthy();

    fireEvent.click(photos()[0]);
    const before = shown(photos()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Crop' }));
    await screen.findByTestId('crop-box');
    shrinkRedBoxByHalf();

    fireEvent.click(target());

    const box = screen.queryByTestId('crop-box');
    expect(box).not.toBeNull();
    expect(Number(box!.getAttribute('data-width'))).toBeCloseTo(180, 3);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await cropModeEnded();
    await waitFor(() => expect(shown(photos()[0]).src).not.toBe(before.src));
    const after = shown(photos()[0]);
    expect(after.width * after.scaleX).toBeCloseTo(180, 3);
    expect(after.height * after.scaleY).toBeCloseTo(135, 3);
    expect(after.x).toBeCloseTo(before.x, 5);
    expect(after.y).toBeCloseTo(before.y, 5);
    expect(after.rotation).toBe(0);
  },
  15000,
);

// Out of crop mode (kept as today)
// Given crop mode has ended, When I tap the other photo, Then it is
// selected, as today.
// Clauses: two photos, the first turned to 50° and cropped; crop mode
// ended either way it can end, one row each: by "Cancel" ("Crop"
// back, the first at 50° again) or by "Apply" ("Crop" back, the
// first at 50° with its new picture); the first still the selected
// one; a tap on the other photo; it is selected (its selection frame
// follows it) and the first no longer is.
// Cheapest wrong change: ignoring every tap on a photo after a crop,
// not only during it, or forgetting to end that on one of the two
// ways out (as "Apply" ends crop mode on its own); fails on the
// other's frame in that row.
it.each(['Cancel', 'Apply'])(
  'selects the other photo when it is tapped after crop mode has ended by %s',
  async (endButton) => {
    await renderWithPhotos(2);
    const before = await cropFirstPhotoTurnedTo50();
    fireEvent.click(screen.getByRole('button', { name: endButton }));
    await cropModeEnded();
    if (endButton === 'Apply') {
      await waitFor(() => expect(shown(photos()[0]).src).not.toBe(before[0].src));
    }
    expect(screen.queryByTestId('crop-box')).toBeNull();
    expect(shown(photos()[0]).rotation).toBe(50);
    expect(photos()[0].nextElementSibling?.getAttribute('data-testid')).toBe('selection');

    fireEvent.click(photos()[1]);

    await waitFor(() =>
      expect(photos()[1].nextElementSibling?.getAttribute('data-testid')).toBe('selection'),
    );
    expect(photos()[0].nextElementSibling?.getAttribute('data-testid') ?? null).not.toBe('selection');
  },
  15000,
);
