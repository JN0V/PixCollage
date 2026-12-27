import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, as in PixCollageMessages.test.tsx:
// react-konva's shapes draw nothing, Capacitor says the app is on the
// web, the browser's Image loads at once (400×300). Photos are added
// the way a person picks them: files chosen in the app's file input.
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
  const stage = {
    toDataURL: () => 'data:image/png;base64,QUJD',
    find: () => [],
    width: () => 1080,
    height: () => 1080,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Stage = React.forwardRef((props: any, ref) => {
    React.useImperativeHandle(ref, () => stage);
    return React.createElement('div', null, props.children);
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
  setWindowSize(1280, 900);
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

// Renders the app in a language and leaves the first window by its
// free mode button.
async function renderAndStartFree(lang: 'en' | 'fr') {
  await i18n.changeLanguage(lang);
  const { container } = render(<PixCollage />);
  const free = lang === 'en' ? /Free Mode/ : /Mode Libre/;
  fireEvent.click(screen.getByRole('button', { name: free }));
  return container;
}

// A collage of two photos and a text, in English, free mode, square
// canvas 1080×1080; the status line reads 3 elements.
async function renderCollageOfTwoPhotosAndAText() {
  const container = await renderAndStartFree('en');
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const files = [1, 2].map((i) => new File(['png'], `photo-${i}.png`, { type: 'image/png' }));
  fireEvent.change(input, { target: { files } });
  await screen.findByText(/^2 elements • 1080×1080px/, undefined, { timeout: 3000 });
  fireEvent.click(screen.getByRole('button', { name: /Texte/ }));
  await screen.findByText(/^3 elements • 1080×1080px/, undefined, { timeout: 3000 });
  // Adding a text opens its editor (#66): close it, the text kept.
  expect(document.querySelector('textarea')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.querySelector('textarea')).toBeNull();
}

describe('PixCollage new composition', () => {
  // Cancel keeps the collage
  // Given a collage of two photos and a text, When I tap "New" and then
  // "Cancel" in the window, Then the window closes and the status line
  // still reads "3 elements"; the mode, the canvas size and the zoom
  // are as they were.
  // Clauses: two photos and a text (two files picked, the toolbar's
  // Texte, the status line at 3 elements before); a canvas size not
  // the default (the toolbar's size menu, Facebook Post 1200×630,
  // the status line at `3 elements • 1200×630px`); a zoom not the
  // default (Zoom+ once: the indicator at `1200 × 630 px • 110%`);
  // New (the toolbar's Nouveau, the window shows); Cancel (a button
  // named Cancel, clicked); the window closes (heading New
  // Composition gone); still 3 elements, in free mode, at 1200×630
  // (the status line, its free mode form, reads
  // `3 elements • 1200×630px`); the size and zoom as they were (the
  // canvas indicator reads `1200 × 630 px • 110%`).
  // Cheapest wrong change: a Cancel that closes the window while New
  // still empties the collage, resets the size to 1080×1080 or resets
  // the zoom; each fails.
  it('keeps the collage, its mode, size and zoom when New is cancelled', async () => {
    await renderCollageOfTwoPhotosAndAText();
    fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
    fireEvent.click(screen.getByRole('button', { name: /^Facebook Post/ }));
    expect(screen.getByText(/^3 elements • 1200×630px/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom+' }));
    expect(screen.getByText('1200 × 630 px • 110%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    expect(screen.getByRole('heading', { name: 'New Composition' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('heading', { name: 'New Composition' })).toBeNull();
    expect(screen.getByText(/^3 elements • 1200×630px/)).toBeTruthy();
    expect(screen.getByText('1200 × 630 px • 110%')).toBeTruthy();
  }, 15000);

  // Free Mode starts anew
  // Given the same collage, When I tap "New" and then "Free Mode",
  // Then the canvas is empty.
  // Clauses: the same collage (3 elements before); New then Free Mode
  // (the window's free mode button); the canvas empty (the empty
  // canvas's `Start your collage!` shows, no element status line).
  // Cheapest wrong change: Free Mode that only closes the window, the
  // collage kept; this fails.
  it('empties the canvas when New then Free Mode is chosen', async () => {
    await renderCollageOfTwoPhotosAndAText();

    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));

    expect(await screen.findByText('Start your collage!')).toBeTruthy();
    expect(screen.queryByText(/elements •/)).toBeNull();
  }, 15000);

  // A layout starts anew
  // Given the same collage, When I tap "New", "Grid Mode" and the layout
  // "2 Colonnes", Then the two cells are empty and no photo, text or
  // sticker is left.
  // Clauses: the same collage (3 elements before); New, Grid Mode, the
  // layout 2 Colonnes (its button in the window); two cells (the grid
  // status line reads `2 zones`); no photo, text or sticker left and
  // no cell filled (Export, enabled only when the collage holds an
  // element, is disabled).
  // Cheapest wrong change: a layout chosen with the old elements kept;
  // Export stays enabled and this fails.
  it('leaves the two cells empty and no element when New then a layout is chosen', async () => {
    await renderCollageOfTwoPhotosAndAText();

    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
    fireEvent.click(screen.getByRole('button', { name: /^2 Colonnes/ }));

    expect(await screen.findByText(/^2 zones •/)).toBeTruthy();
    const exportButton = screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement;
    expect(exportButton.disabled).toBe(true);
  }, 15000);

  // First start
  // Given the app just opened, When the window "New Composition" shows,
  // Then it has no "Cancel": there is no collage to go back to.
  // Clauses: just opened (rendered, nothing clicked); the window shows
  // (heading New Composition); no Cancel (no button named Cancel).
  // Cheapest wrong change: Cancel always shown; this fails.
  it('shows no Cancel in the window at the first start', async () => {
    await i18n.changeLanguage('en');
    render(<PixCollage />);

    expect(screen.getByRole('heading', { name: 'New Composition' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  // In French
  // Given the app in French, When I tap "Nouveau", Then the button to go
  // back reads "Annuler".
  // Clauses: French (changeLanguage('fr')); Nouveau (the toolbar's
  // button, the window Nouvelle Composition shows); the button reads
  // Annuler (a button named Annuler, none named Cancel); it is the
  // way back (clicking it closes the window).
  // Cheapest wrong change: a Cancel label written in English; this
  // fails.
  it('names the way back Annuler in French', async () => {
    await renderAndStartFree('fr');

    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    expect(screen.getByRole('heading', { name: 'Nouvelle Composition' })).toBeTruthy();

    const back = screen.getByRole('button', { name: 'Annuler' });
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(back);
    expect(screen.queryByRole('heading', { name: 'Nouvelle Composition' })).toBeNull();
  });
});
