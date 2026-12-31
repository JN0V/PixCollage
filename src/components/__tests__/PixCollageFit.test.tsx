import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, as in PixCollageMessages.test.tsx:
// react-konva's shapes draw nothing, Capacitor says the app is on the
// web, the browser's Image loads at once (400×300). Photos are added the
// way a person picks them: a file chosen in the app's file input.
//
// jsdom computes no layout: the sizes are given by hand.
// - The work area (the element that scrolls the collage) is 360 px wide
//   and its top is 102 px down the window. Its height is the room down to
//   the window's bottom (813 px on a 412×915 phone), unless its own style
//   sets a smaller height or max-height in px: as a browser lays it out.
// - The toolbar, held upright and open (the element holding "Zoom+"),
//   starts at 571 px (915 − 344) and runs to the window's bottom.
// So a work area that ends at the toolbar's top edge is 469 px high
// (571 − 102), as the issue's Verification states.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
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

interface Layout {
  window: { width: number; height: number };
  area: { top: number; width: number; height: number };
  // true: the work area's own style (height, max-height in px) can make
  // it smaller, as a browser lays it out; false: its size is given whole.
  followStyle: boolean;
  toolbarTop: number;
}

// A phone held upright, the toolbar open at the bottom.
const PHONE: Layout = {
  window: { width: 412, height: 915 },
  area: { top: 102, width: 360, height: 915 - 102 },
  followStyle: true,
  toolbarTop: 571,
};

// A window with room for the 1080×1080 canvas and its margins: a work
// area 1200 px wide and 1200 px high, the toolbar well below it.
const ROOMY: Layout = {
  window: { width: 1300, height: 1800 },
  area: { top: 102, width: 1200, height: 1200 },
  followStyle: false,
  toolbarTop: 1800 - 344,
};

// A large window, 1500×1400: the work area 1400 px wide, its height not
// given by hand but read from the app's own style (its `style.height`),
// as a browser lays it out; the room down to the window's bottom
// (1400 − 102) is larger than any cap the app sets.
const LARGE: Layout = {
  window: { width: 1500, height: 1400 },
  area: { top: 102, width: 1400, height: 1400 - 102 },
  followStyle: true,
  toolbarTop: 1400 - 344,
};

let layout: Layout = PHONE;

function isWorkArea(el: Element): boolean {
  return el.classList.contains('overflow-auto') && el.classList.contains('shadow-inner');
}

function isToolbar(el: Element): boolean {
  if (isWorkArea(el) || el.querySelector('.overflow-auto.shadow-inner')) return false;
  return Array.from(el.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Zoom+');
}

function px(value: string): number {
  const m = /^(\d+(?:\.\d+)?)px$/.exec(value.trim());
  return m ? Number(m[1]) : Infinity;
}

function areaHeight(el: HTMLElement): number {
  if (!layout.followStyle) return layout.area.height;
  return Math.min(layout.area.height, px(el.style.height), px(el.style.maxHeight));
}

const toolbarHeight = () => layout.window.height - layout.toolbarTop;

function box(top: number, left: number, width: number, height: number): DOMRect {
  return {
    top,
    left,
    width,
    height,
    bottom: top + height,
    right: left + width,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

const PATCHED = ['clientWidth', 'clientHeight', 'offsetWidth', 'offsetHeight', 'getBoundingClientRect'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();

function installLayout() {
  const proto = HTMLElement.prototype;
  for (const key of PATCHED) originals.set(key, Object.getOwnPropertyDescriptor(proto, key));
  const size = (el: HTMLElement, which: 'width' | 'height'): number => {
    if (isWorkArea(el)) return which === 'width' ? layout.area.width : areaHeight(el);
    if (isToolbar(el)) return which === 'width' ? layout.window.width : toolbarHeight();
    return 0;
  };
  for (const key of ['clientWidth', 'offsetWidth'] as const) {
    Object.defineProperty(proto, key, {
      configurable: true,
      get(this: HTMLElement) {
        return size(this, 'width');
      },
    });
  }
  for (const key of ['clientHeight', 'offsetHeight'] as const) {
    Object.defineProperty(proto, key, {
      configurable: true,
      get(this: HTMLElement) {
        return size(this, 'height');
      },
    });
  }
  const baseRect = Element.prototype.getBoundingClientRect;
  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: HTMLElement) {
      if (isWorkArea(this)) {
        return box(layout.area.top, (layout.window.width - layout.area.width) / 2, layout.area.width, areaHeight(this));
      }
      if (isToolbar(this)) return box(layout.toolbarTop, 0, layout.window.width, toolbarHeight());
      return baseRect.call(this);
    },
  });
}

function uninstallLayout() {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(proto, key, descriptor);
    else delete proto[key];
  }
  originals.clear();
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
  installLayout();
});

afterEach(() => {
  uninstallLayout();
  window.Image = saved.image;
  globalThis.Image = saved.globalImage;
  URL.createObjectURL = saved.createObjectURL;
  URL.revokeObjectURL = saved.revokeObjectURL;
  Element.prototype.scrollTo = saved.scrollTo;
  setWindowSize(saved.innerWidth, saved.innerHeight);
  layout = PHONE;
  vi.restoreAllMocks();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The size label drawn above the canvas: `1080 × 1080 px • 30%`.
function sizeLabel(): string | null {
  const label = Array.from(document.querySelectorAll('div')).find(
    (d) => d.children.length === 0 && /^\d+ × \d+ px • \d+%$/.test((d.textContent ?? '').trim()),
  );
  return label ? (label.textContent ?? '').trim() : null;
}

function workArea(container: HTMLElement): HTMLElement {
  const area = container.querySelector('div.overflow-auto.shadow-inner') as HTMLElement | null;
  if (!area) throw new Error('no work area');
  return area;
}

async function renderApp(l: Layout) {
  layout = l;
  setWindowSize(l.window.width, l.window.height);
  await i18n.changeLanguage('en');
  return render(<PixCollage />).container;
}

// Free Mode chosen, then the first photo added through the file input.
async function startFreeCollageWithPhoto(l: Layout) {
  const container = await renderApp(l);
  fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(['png'], 'photo-1.png', { type: 'image/png' })] },
  });
  await waitFor(() => expect(sizeLabel()).toMatch(/^1080 × 1080 px • /));
  return container;
}

describe('PixCollage fit to the work area', () => {
  // Free mode opens whole
  // Given a phone held upright (412×915) and "Free Mode", When I add the
  // first photo, Then the whole 1080×1080 canvas is on screen above the
  // toolbar and the label reads about 30%, not 100%.
  // Clauses: phone upright (window 412×915, so the toolbar is at the
  // bottom, open, its top at 571); Free Mode (its button clicked); the
  // first photo (one file in the input, on an empty canvas); the label
  // exactly `1080 × 1080 px • 30%` (fails at today's 100%), and still so
  // once the drop's own scroll and timers have run; above the toolbar:
  // the work area's bottom at or above the toolbar's top, and within 24 px
  // of it (the area ends at the toolbar's top edge, not much shorter).
  // Cheapest wrong change: fitting on the old work area height (715 px
  // tall, behind the toolbar): the label still reads 30% but the area's
  // bottom is at 817, below 571; this fails.
  it('fits the 1080×1080 canvas above the toolbar when the first photo is added in free mode', async () => {
    const container = await startFreeCollageWithPhoto(PHONE);

    await waitFor(() => expect(sizeLabel()).toBe('1080 × 1080 px • 30%'), { timeout: 2000 });
    await sleep(300);
    expect(sizeLabel()).toBe('1080 × 1080 px • 30%');
    const bottom = workArea(container).getBoundingClientRect().bottom;
    expect(bottom).toBeLessThanOrEqual(PHONE.toolbarTop);
    expect(bottom).toBeGreaterThanOrEqual(PHONE.toolbarTop - 24);
  }, 15000);

  // A layout opens whole
  // Given the same phone, When I choose "Grid Mode" and a layout on the
  // 1080×1920 canvas, Then the whole canvas is above the toolbar, the "+"
  // of the bottom cells included, at about 20%.
  // Clauses: same phone (412×915, upright: the grid takes 1080×1920);
  // Grid Mode then a layout with bottom cells ("2 Lignes"); the label
  // exactly `1080 × 1920 px • 20%` (today's fit on the area behind the
  // toolbar gives 30%); the work area ends at the toolbar's top edge
  // (bottom ≤ 571, ≥ 547), so the canvas's bottom row is above it.
  // Cheapest wrong change: keeping today's area height; 30% fails.
  it('fits the 1080×1920 layout above the toolbar when a layout is chosen', async () => {
    const container = await renderApp(PHONE);
    fireEvent.click(screen.getByRole('button', { name: /Grid Mode/ }));
    fireEvent.click(screen.getByRole('button', { name: /^2 Lignes/ }));

    await waitFor(() => expect(sizeLabel()).toBe('1080 × 1920 px • 20%'), { timeout: 2000 });
    const bottom = workArea(container).getBoundingClientRect().bottom;
    expect(bottom).toBeLessThanOrEqual(PHONE.toolbarTop);
    expect(bottom).toBeGreaterThanOrEqual(PHONE.toolbarTop - 24);
  }, 15000);

  // Another size
  // Given a collage on screen, When I choose another size in the size
  // menu, Then the canvas is fitted again and shows whole.
  // Clauses: a collage on screen (free mode, one photo, its 1080×1080
  // label shown, left to settle); another size (the toolbar's
  // `1080×1080` button, then Instagram Story 1080×1920); fitted again:
  // the label exactly `1080 × 1920 px • 20%`, not the old zoom kept (30%
  // or 100%); shows whole: the work area ends at the toolbar's top edge.
  // Cheapest wrong change: fitting only on the first photo; the label
  // keeps 30% and this fails.
  it('fits the canvas again when another size is chosen in the size menu', async () => {
    const container = await startFreeCollageWithPhoto(PHONE);
    await sleep(500);

    fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
    fireEvent.click(screen.getByRole('button', { name: /^Instagram Story/ }));

    await waitFor(() => expect(sizeLabel()).toBe('1080 × 1920 px • 20%'), { timeout: 2000 });
    const bottom = workArea(container).getBoundingClientRect().bottom;
    expect(bottom).toBeLessThanOrEqual(PHONE.toolbarTop);
    expect(bottom).toBeGreaterThanOrEqual(PHONE.toolbarTop - 24);
  }, 15000);

  // Bottom in reach
  // Given the canvas at 100% after taps on "Zoom+", When I scroll the
  // work area to its end, Then the bottom edge of the canvas shows above
  // the toolbar.
  // Clauses: at 100% (Zoom+ tapped until the label reads
  // `1080 × 1080 px • 100%`, the canvas taller than the area); scrolled
  // to its end (scrollTop set to the area's scroll height); the scroll's
  // end, where the canvas's bottom edge shows, is the work area's bottom:
  // at or above the toolbar's top (571), and within 24 px of it. Today
  // the area runs to 817, behind the toolbar.
  // Cheapest wrong change: shrinking the area only while fitted below
  // 100%; at 100% its bottom is back behind the toolbar and this fails.
  it('keeps the bottom of a 100% canvas above the toolbar when scrolled to its end', async () => {
    const container = await startFreeCollageWithPhoto(PHONE);
    await sleep(500);
    const zoomIn = screen.getByRole('button', { name: 'Zoom+' });
    for (let i = 0; i < 20 && sizeLabel() !== '1080 × 1080 px • 100%'; i++) {
      fireEvent.click(zoomIn);
    }
    expect(sizeLabel()).toBe('1080 × 1080 px • 100%');

    const area = workArea(container);
    area.scrollTop = area.scrollHeight;

    const bottom = area.getBoundingClientRect().bottom;
    expect(bottom).toBeLessThanOrEqual(PHONE.toolbarTop);
    expect(bottom).toBeGreaterThanOrEqual(PHONE.toolbarTop - 24);
  }, 15000);

  // Never enlarged
  // Given a window with room for the canvas and its margins, When the
  // collage opens, Then the label reads 100%: the fit never goes above it.
  // Clauses: room (a work area 1200×1200, the toolbar below it: the fit's
  // own ratios are about 107% and 104%); the collage opens (free mode, the
  // first photo added, timers left to run); the label exactly
  // `1080 × 1080 px • 100%`, not 104% or 107%.
  // Cheapest wrong change: dropping the cap at 1 from the fit; this fails.
  it('never fits the canvas above 100% when the window has room for it', async () => {
    await startFreeCollageWithPhoto(ROOMY);
    await sleep(500);

    expect(sizeLabel()).toBe('1080 × 1080 px • 100%');
  }, 15000);

  // Never enlarged, in a large window
  // Given a 1500×1400 window, with room for the 1080×1080 canvas and its
  // margins, and "Free Mode", When the collage opens (the first photo
  // added), Then the label reads `1080 × 1080 px • 100%`: the work area's
  // own height cap leaves the fit the room for the canvas and its
  // margins, and the fit never goes above 100%.
  // Clauses: the large window (innerWidth 1500, innerHeight 1400: no
  // toolbar room cap, the window's cap 1200); the work area's height
  // not given by hand: read from the app's `style.height` (today 1120,
  // so the fit gets 1040 px and reads 96%); the collage opens (free
  // mode, first photo through the file input, timers left to run); the
  // label exactly `1080 × 1080 px • 100%`, not 96%, nor above 100%.
  // Cheapest wrong change: removing the 100% ceiling while widening the
  // area (it would read 104% or more): fails the exact label; leaving
  // the cap at canvas height + 40: reads 96% and fails.
  it('fits the 1080×1080 canvas at 100% in a 1500×1400 window, the work area height read from the app', async () => {
    await startFreeCollageWithPhoto(LARGE);
    await sleep(500);

    expect(sizeLabel()).toBe('1080 × 1080 px • 100%');
  }, 15000);

  // Zoom buttons unchanged
  // Given a fitted canvas at 30%, When I tap "Zoom+", Then the label reads
  // 40%.
  // Clauses: fitted (phone, free mode, first photo, the fit's timers left
  // to run); one tap on Zoom+; the label exactly `1080 × 1080 px • 40%`:
  // a step of 10 points from the fit, not a refit back to 30%, not a jump
  // to 100% (today: 110%).
  // Cheapest wrong change: refitting on every render, or Zoom+ resetting
  // to 100% first; each fails.
  it('steps from a 30% fit to 40% with one tap on Zoom+', async () => {
    await startFreeCollageWithPhoto(PHONE);
    await sleep(500);

    fireEvent.click(screen.getByRole('button', { name: 'Zoom+' }));

    await sleep(300);
    expect(sizeLabel()).toBe('1080 × 1080 px • 40%');
  }, 15000);
});
