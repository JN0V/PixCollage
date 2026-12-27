import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, as in PixCollageMessages.test.tsx.
// Stand-ins:
// - the canvas: react-konva's Stage is a plain element carrying its
//   width and height, whose handle gives what the export reads
//   (toDataURL, find, width, height); its props are kept, so a tap on
//   the stage can be sent to its onClick. Each shape (Rect, Image,
//   Text, Line, Group, Layer) is a plain element carrying its kind and
//   the props that tell a background apart (x, y, width, height, fill,
//   name, listening, draggable), its children inside: the elements'
//   order is the drawing order. A Group's onClick is a click on it.
// - images: the browser's Image loads at once, 400×300, and
//   URL.createObjectURL gives a fake address.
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

interface Box { x: number; y: number; width: number; height: number }
interface StageNode { className: 'Image' | 'Text' | 'Rect'; box: Box }
const canvas = vi.hoisted(() => ({
  // The nodes the stage's find returns, each with its box.
  nodes: [] as StageNode[],
  toDataURL: vi.fn((_options?: unknown) => 'data:image/png;base64,QUJD'),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stageProps: null as any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stage: null as any,
}));

vi.mock('react-konva', async () => {
  const React = await import('react');
  const stage = {
    toDataURL: (options?: unknown) => canvas.toDataURL(options),
    find: (selector: string) => {
      const classes = selector.split(',').map((s) => s.trim());
      return canvas.nodes
        .filter((n) => classes.includes(n.className))
        .map((n) => ({
          getClassName: () => n.className,
          visible: () => true,
          getClientRect: () => ({ ...n.box }),
        }));
    },
    width: () => 1080,
    height: () => 1080,
    getStage: () => stage,
    getClassName: () => 'Stage',
    name: () => '',
  };
  canvas.stage = stage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Stage = React.forwardRef((props: any, ref) => {
    canvas.stageProps = props;
    React.useImperativeHandle(ref, () => stage);
    return React.createElement(
      'div',
      { 'data-kind': 'Stage', 'data-width': String(props.width), 'data-height': String(props.height) },
      props.children,
    );
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const str = (v: any) => (v === undefined || v === null ? '' : String(v));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shape = (kind: string) => (props: any) =>
    React.createElement(
      'div',
      {
        'data-kind': kind,
        'data-x': str(props.x),
        'data-y': str(props.y),
        'data-width': str(props.width),
        'data-height': str(props.height),
        'data-fill': str(props.fill),
        'data-name': str(props.name),
        'data-listening': str(props.listening),
        'data-draggable': str(props.draggable),
        onClick:
          kind === 'Group' && typeof props.onClick === 'function'
            ? () => props.onClick({ cancelBubble: false })
            : undefined,
      },
      props.children,
    );
  const Nothing = () => null;
  return {
    Stage,
    Layer: shape('Layer'),
    Group: shape('Group'),
    Image: shape('Image'),
    Transformer: Nothing,
    Rect: shape('Rect'),
    Text: shape('Text'),
    Line: shape('Line'),
  };
});

class FakeImage {
  width = 400;
  height = 300;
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

const saved = {
  image: window.Image,
  globalImage: globalThis.Image,
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
  innerWidth: window.innerWidth,
  innerHeight: window.innerHeight,
  scrollTo: Element.prototype.scrollTo,
};

function setWindowSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
}

beforeEach(() => {
  canvas.nodes = [];
  canvas.toDataURL.mockClear();
  canvas.stageProps = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).Image = FakeImage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).Image = FakeImage;
  URL.createObjectURL = vi.fn(() => 'blob:fake-image');
  URL.revokeObjectURL = vi.fn();
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  // Portrait phone: a grid started here is 1080×1920.
  setWindowSize(390, 844);
});

afterEach(() => {
  window.Image = saved.image;
  globalThis.Image = saved.globalImage;
  URL.createObjectURL = saved.createObjectURL;
  URL.revokeObjectURL = saved.revokeObjectURL;
  Element.prototype.scrollTo = saved.scrollTo;
  setWindowSize(saved.innerWidth, saved.innerHeight);
  vi.restoreAllMocks();
});

const stageEl = () => document.querySelector('[data-kind="Stage"]') as HTMLElement | null;
const stageShapes = (kind: string) =>
  Array.from(stageEl()?.querySelectorAll<HTMLElement>(`[data-kind="${kind}"]`) ?? []);

// Starts a new collage in free mode, in English, and adds photos as a
// person picks them in the app's file input.
async function startFreeWithPhotos(count: number) {
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));
  await addPhotos(container, count);
  return container;
}

async function addPhotos(container: HTMLElement, count: number) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const files = Array.from(
    { length: count },
    (_, i) => new File(['png'], `photo-${i + 1}.png`, { type: 'image/png' }),
  );
  fireEvent.change(input, { target: { files } });
  await waitFor(() => expect(stageShapes('Image')).toHaveLength(count), { timeout: 3000 });
}

// The rectangles drawn at 0,0 with the stage's own width and height,
// not an empty cell's mark (x or y left out counts as Konva's 0).
function backgroundRects(): HTMLElement[] {
  const stage = stageEl();
  if (!stage) return [];
  const atZero = (v?: string) => v === '' || v === '0';
  return stageShapes('Rect').filter(
    (r) =>
      atZero(r.dataset.x) &&
      atZero(r.dataset.y) &&
      r.dataset.width === stage.dataset.width &&
      r.dataset.height === stage.dataset.height &&
      !(r.dataset.name ?? '').split(/\s+/).includes('empty-cell-mark'),
  );
}

// The one background: its fill, taking no touch, drawn before every
// photo and text on the stage.
function expectBackground(fill: string): HTMLElement {
  const rects = backgroundRects();
  expect(rects, 'one rectangle of the canvas size').toHaveLength(1);
  const [bg] = rects;
  expect(bg.dataset.fill, 'the background colour').toBe(fill);
  expect(bg.dataset.listening, 'the background takes no touch').toBe('false');
  for (const shape of [...stageShapes('Image'), ...stageShapes('Text')]) {
    expect(
      bg.compareDocumentPosition(shape) & Node.DOCUMENT_POSITION_FOLLOWING,
      `the background is drawn before a ${shape.dataset.kind}`,
    ).toBeTruthy();
  }
  return bg;
}

const openSizeMenu = () => fireEvent.click(screen.getByRole('button', { name: /^\d+×\d+$/ }));

async function exportCollage() {
  const exportButton = screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement;
  await waitFor(() => expect(exportButton.disabled).toBe(false));
  fireEvent.click(exportButton);
  await waitFor(() => expect(canvas.toDataURL).toHaveBeenCalledTimes(1), { timeout: 3000 });
  // Let the export finish before the next check.
  await screen.findByText('PNG export downloaded', undefined, { timeout: 3000 });
}

// White by default
// Given a new collage in free mode with two photos that do not touch,
// When I export, Then the space between them in the saved image is
// white, not transparent.
// Clauses: a new collage (started with "Free Mode", no colour picked);
// two photos (two files picked; the stage's nodes give two boxes apart,
// 100,100 and 600,600, 300×200 each); export (the Export button);
// the space between them saved (the rectangle toDataURL receives holds
// both boxes, the gap included) and white (one rectangle at 0,0 of the
// stage's width and height, fill #FFFFFF, taking no touch, drawn before
// every photo, so it fills what the photos leave).
// Cheapest wrong change: a white rectangle drawn over the photos, or one
// that takes touches, or of a fixed 1080 size; each fails.
it('saves white between two photos of a new free collage', async () => {
  const left = { x: 100, y: 100, width: 300, height: 200 };
  const right = { x: 600, y: 600, width: 300, height: 200 };
  canvas.nodes = [
    { className: 'Image', box: left },
    { className: 'Image', box: right },
  ];
  await startFreeWithPhotos(2);

  await exportCollage();

  expectBackground('#FFFFFF');
  const rect = canvas.toDataURL.mock.calls[0][0] as Box;
  expect(rect.x).toBeLessThanOrEqual(left.x);
  expect(rect.y).toBeLessThanOrEqual(left.y);
  expect(rect.x + rect.width).toBeGreaterThanOrEqual(right.x + right.width);
  expect(rect.y + rect.height).toBeGreaterThanOrEqual(right.y + right.height);
}, 15000);

// Pick a colour
// Given a collage, When I open the size menu (the button showing
// "1080×1080") and tap the black swatch under "Background", Then the
// canvas shows black behind the photos at once, and the saved image is
// black wherever there is no photo.
// Clauses: a collage (free, one photo); the size menu (the button
// named 1080×1080); the black swatch (titled #000000) under
// "Background" (that English title shown in the menu, the swatch
// after it in the page); at once (read right after the tap, no wait);
// black behind the photos (the canvas rectangle's fill #000000, drawn
// before the photo, taking no touch); in the saved image (the same
// rectangle still black once exported).
// Cheapest wrong change: a swatch that changes nothing until the next
// export, a fill applied to the photo, or the section titled in
// another language; each fails.
it('shows and saves black behind the photos once the black swatch is tapped', async () => {
  await startFreeWithPhotos(1);

  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
  const section = screen.getByText('Background');
  const swatch = screen.getByTitle('#000000');
  expect(
    section.compareDocumentPosition(swatch) & Node.DOCUMENT_POSITION_FOLLOWING,
    'the black swatch stands under "Background"',
  ).toBeTruthy();
  fireEvent.click(swatch);

  expectBackground('#000000');
  await exportCollage();
  expectBackground('#000000');
}, 15000);

// Grid
// Given "Grille 2×2" with two empty cells and the pink background
// chosen, When I export, Then the empty cells are pink in the saved
// image.
// Clauses: "Grille 2×2" (Grid Mode, then that template); two empty
// cells (two cells filled through their own tap and file picker, two
// photos on the stage, two left empty); pink chosen (swatch #FFC0CB in
// the size menu); export; the empty cells pink in the saved image (a
// rectangle of the whole 1080×1920 canvas, fill #FFC0CB, before the
// photos, not an empty cell's mark, and the whole canvas saved).
// Cheapest wrong change: a background drawn in free mode only; fails.
it('saves the empty cells of a 2×2 grid pink', async () => {
  await i18n.changeLanguage('en');
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
  fireEvent.click(screen.getByRole('button', { name: /Grille 2×2/ }));
  await waitFor(() => expect(stageEl()?.dataset.height).toBe('1920'));

  // A cell's tap opens a file picker: the chosen file goes in it.
  const pickers: HTMLInputElement[] = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    pickers.push(this);
  });
  for (let n = 1; n <= 2; n++) {
    const tint = stageShapes('Rect').find(
      (r) => r.dataset.name === 'empty-cell-mark' && r.dataset.width === '540',
    ) as HTMLElement;
    fireEvent.click(tint.parentElement as HTMLElement);
    const picker = pickers[pickers.length - 1];
    Object.defineProperty(picker, 'files', {
      configurable: true,
      value: [new File(['png'], `cell-${n}.png`, { type: 'image/png' })],
    });
    await act(async () => {
      await (picker.onchange as unknown as (e: unknown) => Promise<void>)({ target: picker });
    });
    await waitFor(() => expect(stageShapes('Image')).toHaveLength(n));
  }

  openSizeMenu();
  fireEvent.click(screen.getByTitle('#FFC0CB'));
  await exportCollage();

  expectBackground('#FFC0CB');
  const rect = canvas.toDataURL.mock.calls[0][0] as Box;
  expect(rect).toMatchObject({ x: 0, y: 0, width: 1080, height: 1920 });
}, 15000);

// None
// Given a collage, When I choose "None" under "Background" and
// export, Then the saved image is transparent wherever there is no
// photo, as before this change.
// Clauses: a collage (free, one photo); "None" (the button of that
// name in the size menu); export; transparent (no rectangle of the
// canvas size on the stage once exported, the photo still there).
// Cheapest wrong change: "None" drawing a white or transparent-named
// rectangle anyway, or not existing; each fails.
it('draws no background once None is chosen', async () => {
  await startFreeWithPhotos(1);

  openSizeMenu();
  fireEvent.click(screen.getByRole('button', { name: 'None' }));
  await exportCollage();

  expect(backgroundRects()).toHaveLength(0);
  expect(stageShapes('Image')).toHaveLength(1);
}, 15000);

// Not an element
// Given a collage with a background colour, When I tap the
// background, Then the selected photo is unselected as on an empty
// canvas; the background cannot be moved or deleted and is not counted
// in "N elements".
// Clauses: a background colour (the default white, present); a
// selected photo (the photo just added, "Selected" shown); the tap on
// the background (taking no touch, it lands on the stage: the stage's
// click with the stage as target); unselected ("Selected" gone, Delete
// disabled); not moved (the background not draggable, not listening);
// not deleted (Delete disabled with nothing selected); not counted
// ("1 element", the photo alone).
// Cheapest wrong change: the background added as an element (counted
// 2, selectable); fails.
it('unselects on a tap of the background, which is not an element', async () => {
  await startFreeWithPhotos(1);
  expect(screen.getByText('1 element • 1080×1080px • Selected')).toBeTruthy();

  const event = { target: canvas.stage, currentTarget: canvas.stage, cancelBubble: false, evt: new MouseEvent('click') };
  act(() => {
    (canvas.stageProps.onClick ?? canvas.stageProps.onTap)(event);
  });

  expect(screen.queryByText('1 element • 1080×1080px • Selected')).toBeNull();
  expect(screen.getByText('1 element • 1080×1080px')).toBeTruthy();
  const bg = expectBackground('#FFFFFF');
  expect(bg.dataset.draggable, 'the background cannot be moved').not.toBe('true');
  expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
}, 15000);

// Same cut in free mode
// Given free mode with one photo in the middle of the canvas, When I
// export, Then the saved image is cut to the photo as today; the
// background does not make it larger.
// Clauses: free mode (Free Mode chosen); one photo in the middle (an
// Image node 360,405 360×270); the background as the stage holds it (a
// Rect node 0,0 1080×1080); the saved rectangle exactly the photo's box.
// Cheapest wrong change: the export counting Rect nodes; fails.
it('cuts a free mode export to the photo, not to the background', async () => {
  const photo = { x: 360, y: 405, width: 360, height: 270 };
  canvas.nodes = [
    { className: 'Rect', box: { x: 0, y: 0, width: 1080, height: 1080 } },
    { className: 'Image', box: photo },
  ];
  await startFreeWithPhotos(1);

  await exportCollage();

  const rect = canvas.toDataURL.mock.calls[0][0] as Box;
  expect(rect).toMatchObject(photo);
}, 15000);

// New collage
// Given a collage with a black background, When I tap "New" and start
// again, Then the background is white.
// Clauses: black (swatch #000000, seen black first); "New" (the
// toolbar's Nouveau); start again (Free Mode, then a photo, which
// shows the canvas); white (the canvas rectangle's fill #FFFFFF).
// Cheapest wrong change: the colour kept across "New"; fails.
it('starts a new collage with a white background', async () => {
  const container = await startFreeWithPhotos(1);
  openSizeMenu();
  fireEvent.click(screen.getByTitle('#000000'));
  expectBackground('#000000');

  fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
  fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));
  await waitFor(() => expect(stageEl()).toBeNull());
  await addPhotos(container, 1);

  expectBackground('#FFFFFF');
}, 15000);

// In French
// Given the app in French, When I open the size menu, Then the section
// reads "Fond" and the transparent choice "Aucun".
// Clauses: French (changeLanguage('fr')); the size menu (the button
// named 1080×1080); the section "Fond" (that text exactly); the choice
// "Aucun" (a button of that name, no "None").
// Cheapest wrong change: English words whatever the language; fails.
it('names the background section Fond and its transparent choice Aucun in French', async () => {
  await i18n.changeLanguage('fr');
  render(<PixCollage />);

  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));

  expect(screen.getByText('Fond')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Aucun' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'None' })).toBeNull();
}, 15000);
