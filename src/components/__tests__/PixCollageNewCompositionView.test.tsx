import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, as in PixCollageNewComposition.test.tsx:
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


// The canvas area: the element that scrolls the collage.
function canvasArea(container: HTMLElement): HTMLElement {
  const area = container.querySelector('div.overflow-auto.shadow-inner') as HTMLElement | null;
  if (!area) throw new Error('no canvas area');
  return area;
}

async function addTwoPhotos(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const files = [1, 2].map((i) => new File(['png'], `photo-${i}.png`, { type: 'image/png' }));
  fireEvent.change(input, { target: { files } });
  await waitFor(() =>
    expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(false),
  );
}

// A free collage of two photos, its canvas area scrolled down and right.
async function renderScrolledFreeCollage() {
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));
  await addTwoPhotos(container);
  await screen.findByText(/^2 elements • 1080×1080px/);
  const area = canvasArea(container);
  area.scrollTop = 420;
  area.scrollLeft = 130;
  return area;
}

describe('PixCollage new composition: the canvas area and Cancel', () => {
  // The new grid opens in view: the old collage's scroll is not kept.
  it('starts the new grid at the top left of the canvas area, not at the old scroll', async () => {
    const area = await renderScrolledFreeCollage();

    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
    fireEvent.click(screen.getByRole('button', { name: /^2 Colonnes/ }));

    expect(await screen.findByText(/^2 zones •/)).toBeTruthy();
    expect(area.scrollTop).toBe(0);
    expect(area.scrollLeft).toBe(0);
  }, 15000);

  it('starts a new free collage at the top left of the canvas area', async () => {
    const area = await renderScrolledFreeCollage();

    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));

    expect(await screen.findByText('Start your collage!')).toBeTruthy();
    expect(area.scrollTop).toBe(0);
    expect(area.scrollLeft).toBe(0);
  }, 15000);

  it('keeps the scroll of the collage when New is cancelled', async () => {
    const area = await renderScrolledFreeCollage();

    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('heading', { name: 'New Composition' })).toBeNull();
    expect(screen.getByText(/^2 elements • 1080×1080px/)).toBeTruthy();
    expect(area.scrollTop).toBe(420);
    expect(area.scrollLeft).toBe(130);
  }, 15000);

  // Cancel from a grid collage: its mode, its grid and its photos stay.
  it('keeps a grid collage, its layout and its photos when New is cancelled', async () => {
    await i18n.changeLanguage('en');
    const { container } = render(<PixCollage />);
    fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
    fireEvent.click(screen.getByRole('button', { name: /^2 Colonnes/ }));
    // 1280×900 is landscape: the grid takes the 1920×1080 canvas
    expect(screen.getByText(/^2 zones • 1920×1080px/)).toBeTruthy();
    await addTwoPhotos(container);

    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('heading', { name: 'New Composition' })).toBeNull();
    expect(screen.getByText(/^2 zones • 1920×1080px/)).toBeTruthy();
    expect(screen.queryByText('Start your collage!')).toBeNull();
    expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(false);
  }, 15000);

  // Cancel stays in view: it sits outside the part of the window that
  // scrolls, on both of its pages, in both languages.
  it.each([
    ['en', 'Cancel', /Grid Mode/],
    ['fr', 'Annuler', /Mode Grille/],
  ] as const)('keeps %s Cancel outside the scrolling part of the window', async (lang, cancel, gridMode) => {
    await i18n.changeLanguage(lang);
    render(<PixCollage />);
    fireEvent.click(screen.getByRole('button', { name: lang === 'en' ? /Free Mode/ : /Mode Libre/ }));
    fireEvent.click(screen.getByRole('button', { name: lang === 'en' ? 'New' : 'Nouveau' }));

    const scrolling = screen.getByTestId('new-composition-scroll');
    expect(scrolling.contains(screen.getByRole('button', { name: cancel }))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: gridMode }));
    expect(scrolling.contains(screen.getByRole('button', { name: /^2 Colonnes/ }))).toBe(true);
    expect(scrolling.contains(screen.getByRole('button', { name: cancel }))).toBe(false);
  });
});
