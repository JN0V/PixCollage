import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The rest of the fit (#73) not checked by PixCollageFit.test.tsx: the
// drop's centering scroll does not undo the fit's scroll to the top-left,
// and folding the toolbar gives the work area its old height, zoom kept.
// jsdom computes no layout: a phone held upright (412×915), the work area
// 360 px wide at y=102, the open toolbar from y=571.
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

const isArea = (el: Element) => el.classList.contains('overflow-auto') && el.classList.contains('shadow-inner');
const isToolbar = (el: Element) =>
  !isArea(el) && !el.querySelector('.overflow-auto.shadow-inner') &&
  Array.from(el.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Zoom+');
const px = (v: string) => {
  const m = /^(\d+(?:\.\d+)?)px$/.exec(v.trim());
  return m ? Number(m[1]) : Infinity;
};
const areaHeight = (el: HTMLElement) => Math.min(813, px(el.style.height));
const rect = (top: number, width: number, height: number) =>
  ({ top, left: 0, width, height, bottom: top + height, right: width, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

const proto = HTMLElement.prototype;
const keys = ['clientWidth', 'clientHeight', 'getBoundingClientRect'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const saved = { image: window.Image, url: URL.createObjectURL, revoke: URL.revokeObjectURL, w: window.innerWidth, h: window.innerHeight };
const scrollTo = vi.fn();

beforeEach(() => {
  for (const k of keys) originals.set(k, Object.getOwnPropertyDescriptor(proto, k));
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get(this: HTMLElement) { return isArea(this) ? 360 : 0; } });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return isArea(this) ? areaHeight(this) : 0; } });
  const base = Element.prototype.getBoundingClientRect;
  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: HTMLElement) {
      if (isArea(this)) return rect(102, 360, areaHeight(this));
      if (isToolbar(this)) return rect(571, 412, 344);
      return base.call(this);
    },
  });
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 412 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 915 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).Image = FakeImage;
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  scrollTo.mockReset();
  Element.prototype.scrollTo = scrollTo as unknown as Element['scrollTo'];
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

async function freeCollageWithPhoto() {
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: /Free Mode/ }));
  const area = container.querySelector('div.overflow-auto.shadow-inner') as HTMLElement;
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['png'], 'a.png', { type: 'image/png' })] } });
  await waitFor(() => expect(label()).toBe('1080 × 1080 px • 30%'), { timeout: 2000 });
  await sleep(300);
  return area;
}

describe('PixCollage fit: scroll and folded toolbar', () => {
  it('leaves the work area at its top-left after the first photo in free mode', async () => {
    await freeCollageWithPhoto();
    const offCorner = scrollTo.mock.calls.filter(([o]) => o && typeof o === 'object' && (o.top > 0 || o.left > 0));
    expect(offCorner).toEqual([]);
  }, 15000);

  it('gives the work area its old height when the toolbar is folded, the zoom kept', async () => {
    const area = await freeCollageWithPhoto();
    expect(area.style.height).toBe('469px');

    fireEvent.click(screen.getByTitle('Réduire la barre'));
    await sleep(300);
    expect(area.style.height).toBe('715px');
    expect(label()).toBe('1080 × 1080 px • 30%');

    fireEvent.click(screen.getByTitle("Afficher la barre d'outils"));
    await sleep(300);
    expect(area.style.height).toBe('469px');
    expect(label()).toBe('1080 × 1080 px • 30%');
  }, 15000);

  it('ends the work area at the toolbar once the safe area lifts it, in free mode', async () => {
    // The 3-button nav bar: screen 48 px taller than the window, so the
    // toolbar's bottom offset becomes 48 px after the first render
    const screenHeight = Object.getOwnPropertyDescriptor(window.screen, 'height');
    Object.defineProperty(window.screen, 'height', { configurable: true, value: 963 });
    const withOffset = proto.getBoundingClientRect;
    Object.defineProperty(proto, 'getBoundingClientRect', {
      configurable: true,
      writable: true,
      value(this: HTMLElement) {
        if (isToolbar(this)) {
          const panel = this.closest('.fixed') as HTMLElement | null;
          const offset = panel ? parseFloat(panel.style.bottom) || 0 : 0;
          return rect(571 - offset, 412, 344);
        }
        return withOffset.call(this);
      },
    });
    try {
      const area = await freeCollageWithPhoto();
      // 571 − 48 − 102: the canvas's bottom edge stays reachable above the toolbar
      expect(area.style.height).toBe('421px');
      for (let i = 0; i < 7; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom+' }));
      await sleep(50);
      expect(label()).toBe('1080 × 1080 px • 100%');
      expect(area.style.height).toBe('421px');
    } finally {
      if (screenHeight) Object.defineProperty(window.screen, 'height', screenHeight);
      else delete (window.screen as unknown as Record<string, unknown>).height;
    }
  }, 15000);
});
