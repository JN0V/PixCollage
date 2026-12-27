import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, as in PixCollageMessages.test.tsx.
// Stand-ins:
// - the canvas: react-konva's Stage is a plain element; a click on it is
//   a tap on the empty canvas (Konva gives the stage itself as target);
//   the shapes draw nothing.
// - images: the browser's Image loads at once, 400×300, and
//   URL.createObjectURL gives a fake address.
// jsdom draws nothing: these tests prove which parts are rendered, not
// that nothing overlaps on a real screen.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

vi.mock('react-konva', async () => {
  const React = await import('react');
  const stage: Record<string, unknown> = {
    toDataURL: () => 'data:image/png;base64,QUJD',
    find: () => [],
    width: () => 1080,
    height: () => 1080,
  };
  stage.getStage = () => stage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Stage = React.forwardRef((props: any, ref) => {
    React.useImperativeHandle(ref, () => stage);
    return React.createElement(
      'div',
      { 'data-testid': 'stage', onClick: () => props.onClick?.({ target: stage }) },
      props.children,
    );
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Container = (props: any) => React.createElement(React.Fragment, null, props.children);
  const Nothing = () => null;
  return {
    Stage,
    Layer: Container,
    Group: Container,
    Image: Nothing,
    Transformer: Nothing,
    Rect: Nothing,
    Text: Nothing,
    Line: Nothing,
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).Image = FakeImage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).Image = FakeImage;
  URL.createObjectURL = vi.fn(() => 'blob:fake-image');
  URL.revokeObjectURL = vi.fn();
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => {};
  }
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

// Given a window of this size, the app in English and one photo added
// through the file input (the app selects it), When "Effects" is
// tapped once it can be.
async function openEffectsWithOnePhoto(width: number, height: number) {
  setWindowSize(width, height);
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(['png'], 'photo-1.png', { type: 'image/png' })] },
  });
  await waitFor(() =>
    expect((screen.getByRole('button', { name: 'Effects' }) as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Effects' }));
  await screen.findByText('Brightness');
}

// The toolbar, open: its buttons (Export among them) and its fold arrow.
const FOLD_ARROW = 'Réduire la barre';
const UNFOLD_BUTTON = "Afficher la barre d'outils";

function expectToolbarGone() {
  expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  expect(screen.queryByTitle(FOLD_ARROW)).toBeNull();
  expect(screen.queryByTitle(UNFOLD_BUTTON)).toBeNull();
}

function expectToolbarBackOpen() {
  expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  expect(screen.getByTitle(FOLD_ARROW)).toBeTruthy();
}

describe('PixCollage effects panel on a phone', () => {
  // Panel in reach
  // Given a phone held upright (412×915) with a photo selected,
  // When I tap "Effects", Then the toolbar buttons and its fold arrow
  // leave the screen and the whole panel shows: four sliders, "B&W",
  // "Sepia", "Reset", "Apply", ✕.
  // Clauses: upright (window 412×915); a photo selected (one added, the
  // app selects it; Effects enabled); the toolbar buttons gone (Export
  // not in the document); its fold arrow gone (no "Réduire la barre"),
  // and not swapped for the folded toolbar's button; the whole panel:
  // four sliders, B&W, Sepia, Reset, Apply and the ✕ titled Close.
  // Cheapest wrong change: folding the toolbar instead of hiding it
  // (the unfold button stays); hiding the buttons but not the arrow;
  // each fails.
  it('hides the toolbar and shows the whole panel when Effects is tapped upright', async () => {
    await openEffectsWithOnePhoto(412, 915);

    expectToolbarGone();
    expect(screen.getAllByRole('slider')).toHaveLength(4);
    for (const label of ['Brightness', 'Contrast', 'Saturation', 'Blur']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    for (const name of ['B&W', 'Sepia', 'Reset', 'Apply']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByTitle('Close')).toBeTruthy();
  }, 15000);

  // Toolbar back on Apply
  // Given the panel open, When I tap "Apply" or ✕, Then the panel
  // closes and the toolbar is back, open or folded as it was before.
  // Clauses: the panel open upright (the toolbar gone, as decided);
  // either way to close: Apply, ✕ (one run each); the panel closes
  // (Brightness gone); the toolbar back (Export in the document); as it
  // was: open (its fold arrow, not the folded button). The folded case
  // is the next test.
  // Cheapest wrong change: never bringing the toolbar back, or bringing
  // it back folded; each fails.
  it.each([
    ['Apply', () => screen.getByRole('button', { name: 'Apply' })],
    ['✕', () => screen.getByTitle('Close')],
  ])('brings the toolbar back open when the panel is closed with %s', async (_how, closer) => {
    await openEffectsWithOnePhoto(412, 915);
    expectToolbarGone();

    fireEvent.click(closer());

    await waitFor(() => expect(screen.queryByText('Brightness')).toBeNull());
    expectToolbarBackOpen();
    expect(screen.queryByTitle(UNFOLD_BUTTON)).toBeNull();
  }, 15000);

  // Toolbar back on Apply, folded as it was
  // Given the panel open upright with the toolbar folded, When I tap
  // "Apply" or ✕, Then the panel closes and the toolbar is back folded.
  // Setup: folded, the toolbar has no Effects button, so the panel is
  // opened sideways (915×412), the toolbar folded with its arrow, then
  // the phone turned upright (412×915 and a resize event, which the
  // app listens to).
  // Clauses: the panel open upright with the toolbar folded (Brightness
  // shown; toolbar, arrow and unfold button all gone); Apply or ✕ (one
  // run each); the panel closes (Brightness gone); the toolbar back
  // folded (the unfold button in the document; Export and the fold
  // arrow not).
  // Cheapest wrong change: unfolding the toolbar when the panel closes;
  // fails.
  it.each([
    ['Apply', () => screen.getByRole('button', { name: 'Apply' })],
    ['✕', () => screen.getByTitle('Close')],
  ])('brings the toolbar back folded when the panel is closed with %s', async (_how, closer) => {
    await openEffectsWithOnePhoto(915, 412);
    fireEvent.click(screen.getByTitle(FOLD_ARROW));
    await screen.findByTitle(UNFOLD_BUTTON);
    setWindowSize(412, 915);
    fireEvent(window, new Event('resize'));
    await waitFor(() => expect(screen.queryByTitle(UNFOLD_BUTTON)).toBeNull());
    expect(screen.getByText('Brightness')).toBeTruthy();
    expectToolbarGone();

    fireEvent.click(closer());

    await waitFor(() => expect(screen.queryByText('Brightness')).toBeNull());
    expect(screen.getByTitle(UNFOLD_BUTTON)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    expect(screen.queryByTitle(FOLD_ARROW)).toBeNull();
  }, 15000);

  // Toolbar back on unselect
  // Given the panel open, When I tap the empty canvas so no photo is
  // selected, Then the panel closes and the toolbar is back.
  // Clauses: the panel open upright (the toolbar gone); a tap on the
  // empty canvas (the stage clicked, target the stage); the panel
  // closes (Brightness gone); the toolbar back (Export and its fold
  // arrow in the document).
  // Cheapest wrong change: restoring the toolbar on Apply only; fails.
  it('brings the toolbar back when the empty canvas is tapped', async () => {
    await openEffectsWithOnePhoto(412, 915);
    expectToolbarGone();

    fireEvent.click(screen.getByTestId('stage'));

    await waitFor(() => expect(screen.queryByText('Brightness')).toBeNull());
    expectToolbarBackOpen();
  }, 15000);

  // Phone on its side
  // Given a phone held sideways (915×412) with a photo selected, When I
  // tap "Effects", Then the panel shows on the left and the toolbar
  // stays on the right, as today.
  // Clauses: sideways (window 915×412); the panel shows (Brightness,
  // B&W); the toolbar stays (Export and its fold arrow in the document).
  // Which side each sits on is CSS jsdom does not draw.
  // Cheapest wrong change: hiding the toolbar at every orientation;
  // fails.
  it('keeps the toolbar beside the panel when held sideways', async () => {
    await openEffectsWithOnePhoto(915, 412);

    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(screen.getByTitle(FOLD_ARROW)).toBeTruthy();
    expect(screen.getByText('Brightness')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'B&W' })).toBeTruthy();
  }, 15000);
});
