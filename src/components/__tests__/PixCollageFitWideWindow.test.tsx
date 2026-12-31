import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The fit in a large window (#73, review of PR 116): the toolbar open at
// the side covers the page's right edge, and the page must not scroll as a
// whole. jsdom computes no layout: the sizes below are those a Chromium
// lays out at these windows (the work area 154 px down the window, 86 px of
// the page below it, a 1 px border; the toolbar 192 px wide at the right).
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: vi.fn() },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
}));
vi.mock('react-konva', async () => {
  const React = await import('react');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Stage = React.forwardRef((props: any, ref) => {
    React.useImperativeHandle(ref, () => ({ toDataURL: () => '', find: () => [] }));
    return React.createElement('div', null, props.children);
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Container = (props: any) => React.createElement(React.Fragment, null, props.children);
  const Nothing = () => null;
  return { Stage, Layer: Container, Group: Container, Image: Nothing, Transformer: Nothing, Rect: Nothing, Text: Nothing, Line: Nothing };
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

const AREA_TOP = 154;
const BELOW_AREA = 86;
const TOOLBAR_WIDTH = 192;
const BORDER = 1;

// The window, set by each test
const win = { width: 1500, height: 1400 };
// The page's content is at most 1280 px wide, centered, 50 px of padding
// and borders each side of the work area
const areaLeft = () => (win.width - Math.min(win.width, 1280)) / 2 + 50;
const areaWidth = () => Math.min(win.width, 1280) - 100;

const isArea = (el: Element) => el.classList.contains('overflow-auto') && el.classList.contains('shadow-inner');
const isPageContent = (el: Element) => el.classList.contains('container') && !!el.querySelector('.overflow-auto.shadow-inner');
const isToolbar = (el: Element) =>
  !isArea(el) && !el.querySelector('.overflow-auto.shadow-inner') &&
  Array.from(el.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Zoom+');
const px = (v: string) => {
  const m = /^(\d+(?:\.\d+)?)px$/.exec(v.trim());
  return m ? Number(m[1]) : Infinity;
};
const areaHeight = (el: HTMLElement) => Math.min(win.height - AREA_TOP, px(el.style.height));
const box = (top: number, left: number, width: number, height: number) =>
  ({ top, left, width, height, bottom: top + height, right: left + width, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

const proto = HTMLElement.prototype;
const keys = ['clientWidth', 'clientHeight', 'clientLeft', 'getBoundingClientRect'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const saved = { image: window.Image, url: URL.createObjectURL, revoke: URL.revokeObjectURL, w: window.innerWidth, h: window.innerHeight };

beforeEach(() => {
  for (const k of keys) originals.set(k, Object.getOwnPropertyDescriptor(proto, k));
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get(this: HTMLElement) { return isArea(this) ? areaWidth() - 2 * BORDER : 0; } });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return isArea(this) ? areaHeight(this) - 2 * BORDER : 0; } });
  Object.defineProperty(proto, 'clientLeft', { configurable: true, get(this: HTMLElement) { return isArea(this) ? BORDER : 0; } });
  const base = Element.prototype.getBoundingClientRect;
  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: HTMLElement) {
      if (isArea(this)) return box(AREA_TOP, areaLeft(), areaWidth(), areaHeight(this));
      if (isPageContent(this)) {
        const area = this.querySelector('.overflow-auto.shadow-inner') as HTMLElement;
        return box(0, areaLeft() - 50, areaWidth() + 100, AREA_TOP + areaHeight(area) + BELOW_AREA);
      }
      if (isToolbar(this)) return box(0, win.width - TOOLBAR_WIDTH, TOOLBAR_WIDTH, win.height);
      return base.call(this);
    },
  });
  Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => win.width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => win.height });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).Image = FakeImage;
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
});

afterEach(() => {
  const p = proto as unknown as Record<string, unknown>;
  for (const [k, d] of originals) {
    if (d) Object.defineProperty(proto, k, d);
    else delete p[k];
  }
  originals.clear();
  window.Image = saved.image;
  URL.createObjectURL = saved.url;
  URL.revokeObjectURL = saved.revoke;
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: saved.w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: saved.h });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const label = () =>
  Array.from(document.querySelectorAll('div'))
    .find((d) => d.children.length === 0 && /^\d+ × \d+ px • \d+%$/.test((d.textContent ?? '').trim()))
    ?.textContent?.trim() ?? null;
const zoomOf = (text: string | null) => Number(/(\d+)%$/.exec(text ?? '')?.[1]) / 100;

// Free Mode, one photo, then the size chosen in the size menu
async function freeCollageAtSize(width: number, height: number, sizeName: RegExp | null) {
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['png'], 'a.png', { type: 'image/png' })] } });
  await waitFor(() => expect(label()).toMatch(/^1080 × 1080 px • /), { timeout: 2000 });
  await sleep(300);
  if (sizeName) {
    fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
    fireEvent.click(screen.getByRole('button', { name: sizeName }));
    await waitFor(() => expect(label()).toMatch(new RegExp(`^${width} × ${height} px • `)), { timeout: 2000 });
  }
  await sleep(300);
  return container.querySelector('div.overflow-auto.shadow-inner') as HTMLElement;
}

describe('PixCollage fit in a large window', () => {
  // 1500×1400, Facebook Post 1200×630: the area runs under the toolbar
  // (to x 1340, the toolbar from 1308). Fitted on the area's whole width
  // the canvas reads 95% and ends at 1319, under the toolbar; fitted on the
  // width the toolbar leaves (1308 − 161 − 40) it reads 92% and ends clear.
  it('fits the canvas in the width the side toolbar leaves', async () => {
    Object.assign(win, { width: 1500, height: 1400 });
    await freeCollageAtSize(1200, 630, /^Facebook Post/);

    expect(label()).toBe('1200 × 630 px • 92%');
    const canvasRight = areaLeft() + BORDER + 20 + 1200 * zoomOf(label());
    expect(canvasRight).toBeLessThanOrEqual(win.width - TOOLBAR_WIDTH);
  }, 15000);

  // Each size of the menu opens whole, clear of the side toolbar
  it.each([
    [800, 600, /800×600/],
    [1080, 1920, /^Instagram Story/],
    [1200, 630, /^Facebook Post/],
    [800, 1200, /800×1200/],
    [1200, 800, /1200×800/],
  ])('opens %i×%i clear of the side toolbar in a 1500×1400 window', async (width, height, name) => {
    Object.assign(win, { width: 1500, height: 1400 });
    const area = await freeCollageAtSize(width, height, name);

    const zoom = zoomOf(label());
    expect(areaLeft() + BORDER + 20 + width * zoom).toBeLessThanOrEqual(win.width - TOOLBAR_WIDTH);
    expect(AREA_TOP + BORDER + 20 + height * zoom).toBeLessThanOrEqual(AREA_TOP + areaHeight(area));
  }, 15000);

  // 1440×900, 800×600: the page leaves the area 900 − 154 − 86 = 660 px.
  // An area of the canvas and 80 px (680) would scroll the page by 20 px.
  it('gives the area no more height than the page leaves, the page not scrolled', async () => {
    Object.assign(win, { width: 1440, height: 900 });
    const area = await freeCollageAtSize(800, 600, /800×600/);

    expect(area.style.height).toBe('660px');
    expect(AREA_TOP + px(area.style.height) + BELOW_AREA).toBeLessThanOrEqual(win.height);
    expect(label()).toBe('800 × 600 px • 96%');
  }, 15000);

  // 1500×1360, 1080×1080: the page leaves 1120 px, the area of before.
  it('keeps the area of the canvas and 40 px where the page leaves no more', async () => {
    Object.assign(win, { width: 1500, height: 1360 });
    const area = await freeCollageAtSize(1080, 1080, null);

    expect(area.style.height).toBe('1120px');
    expect(label()).toBe('1080 × 1080 px • 96%');
  }, 15000);

  // 1500×1400, 1080×1080: the page leaves 1160 px, the canvas and its
  // margins: the label reads 100%, the page not scrolled.
  it('opens the 1080×1080 canvas at 100% in a 1500×1400 window, the page not scrolled', async () => {
    Object.assign(win, { width: 1500, height: 1400 });
    const area = await freeCollageAtSize(1080, 1080, null);

    expect(area.style.height).toBe('1160px');
    expect(AREA_TOP + px(area.style.height) + BELOW_AREA).toBeLessThanOrEqual(win.height);
    expect(label()).toBe('1080 × 1080 px • 100%');
  }, 15000);
});
