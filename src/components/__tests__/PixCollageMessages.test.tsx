import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom. Stand-ins:
// - the canvas: react-konva's Stage is a plain element whose handle gives
//   what the export reads (toDataURL, find, width, height); the shapes
//   draw nothing.
// - Android: Capacitor says whether the app runs native; Share and
//   Filesystem resolve or reject as each scenario's Given says.
// - images: the browser's Image loads at once, 400×300, and
//   URL.createObjectURL gives a fake address.
// Images are added the way a person picks them: files chosen in the
// app's file input (the dropzone's).
const native = vi.hoisted(() => ({
  platform: false,
  share: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.platform },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: (...args: unknown[]) => native.share(...args) },
}));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: (...args: unknown[]) => native.writeFile(...args) },
  Directory: { Documents: 'DOCUMENTS', Cache: 'CACHE' },
}));

// The nodes the stage stand-in holds, each with its Konva class and its
// box on the canvas (none unless a scenario places some), and the spy on
// its toDataURL: the rectangle it receives is what the saved image holds.
interface Box { x: number; y: number; width: number; height: number }
interface StageNode { className: 'Image' | 'Text'; box: Box }
const canvas = vi.hoisted(() => ({
  nodes: [] as StageNode[],
  toDataURL: vi.fn((_options?: unknown) => 'data:image/png;base64,QUJD'),
}));

vi.mock('react-konva', async () => {
  const React = await import('react');
  const stage = {
    toDataURL: (options?: unknown) => canvas.toDataURL(options),
    // As Konva's find: class names, comma-separated.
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
  native.platform = false;
  native.share.mockReset();
  native.writeFile.mockReset();
  canvas.nodes = [];
  canvas.toDataURL.mockClear();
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

// Renders the app in a language and adds images as a person picks them
// in the file input.
async function renderAndAddImages(lang: 'en' | 'fr', count: number) {
  await i18n.changeLanguage(lang);
  const { container } = render(<PixCollage />);
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const files = Array.from(
    { length: count },
    (_, i) => new File(['png'], `photo-${i + 1}.png`, { type: 'image/png' }),
  );
  fireEvent.change(input, { target: { files } });
}

// Adds one image in English, then presses Export once it can be pressed.
async function exportOneImage() {
  await renderAndAddImages('en', 1);
  const exportButton = screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement;
  await waitFor(() => expect(exportButton.disabled).toBe(false));
  fireEvent.click(exportButton);
}

// Classes and styles that hide an element at every width, phones
// included. A responsive variant (md:hidden) acts on wider screens only
// and is allowed. jsdom computes no Tailwind CSS, so the classes are read.
const HIDDEN_AT_PHONE_WIDTH = ['hidden', 'invisible', 'opacity-0', 'sr-only'];

function expectNotHiddenAtPhoneWidth(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node && node !== document.body; node = node.parentElement) {
    const classes = (node.getAttribute('class') ?? '').split(/\s+/);
    for (const hiding of HIDDEN_AT_PHONE_WIDTH) {
      expect(classes, `an element around the message has class "${hiding}"`).not.toContain(hiding);
    }
    expect(node.style.display).not.toBe('none');
    expect(node.style.visibility).not.toBe('hidden');
    expect(node.style.opacity).not.toBe('0');
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The message shows, not hidden at phone width; it is still there 1.8
// seconds later (after the export window closed, 500 ms after the
// export), and is gone soon after the 2.2 seconds set.
async function expectShownForAMoment(message: string) {
  const shown = await screen.findByText(message, undefined, { timeout: 3000 });
  expectNotHiddenAtPhoneWidth(shown);
  await sleep(1800);
  const stillShown = screen.getByText(message);
  expectNotHiddenAtPhoneWidth(stillShown);
  await waitFor(() => expect(screen.queryByText(message)).toBeNull(), { timeout: 1500 });
}

describe('PixCollage messages', () => {
  // Saved
  // Given the Android app and a share sheet closed without a choice,
  // When the collage is saved, Then `Saved: Documents/` and the file's
  // name show for a moment.
  // Clauses: Android (isNativePlatform true); the share sheet closed
  // without a choice (Share.share rejects); saved (writeFile resolves);
  // the message exactly `Saved: Documents/` and the very name the file
  // was written under (read from the writeFile call), not another;
  // not hidden at phone width (no hiding class around it);
  // for a moment: still there 1.8 s after it shows, past the export
  // window's close, then gone within 1.5 s more.
  // Cheapest wrong change: a fixed text, or a message cleared at once or
  // when the export window closes; each fails.
  it('shows where the collage was saved on Android when the share sheet is closed', async () => {
    native.platform = true;
    native.share.mockRejectedValue(new Error('Share canceled'));
    native.writeFile.mockResolvedValue({ uri: 'file:///cache/collage.png' });
    setWindowSize(390, 844);

    await exportOneImage();

    // The PNG is first written in the cache, for the share sheet; when the
    // sheet is closed, it is written in Documents.
    const documentWrites = () =>
      native.writeFile.mock.calls.filter((call) => call[0].directory === 'DOCUMENTS');
    await waitFor(() => expect(documentWrites()).toHaveLength(1), { timeout: 3000 });
    const name = documentWrites()[0][0].path as string;
    await expectShownForAMoment(`Saved: Documents/${name}`);
  }, 15000);

  // Not saved
  // Given the Android app with share and saving both refused,
  // When I export, Then `Export ready. Save/share unavailable` shows
  // for a moment.
  // Clauses: Android (isNativePlatform true); share refused (rejects);
  // saving refused (writeFile rejects); the message exactly
  // `Export ready. Save/share unavailable`; not hidden at phone width;
  // still there 1.8 s later, then gone.
  // Cheapest wrong change: showing only the saved message, or for a
  // flash; each fails.
  it('shows that save and share are unavailable on Android when both are refused', async () => {
    native.platform = true;
    native.share.mockRejectedValue(new Error('Share canceled'));
    native.writeFile.mockRejectedValue(new Error('Permission denied'));
    setWindowSize(390, 844);

    await exportOneImage();

    await expectShownForAMoment('Export ready. Save/share unavailable');
  }, 15000);

  // Web export
  // Given the web app at phone size, When I export,
  // Then `PNG export downloaded` shows for a moment.
  // Clauses: web (isNativePlatform false); phone size (window 390×844,
  // and no class around the message hiding it at phone width, such as
  // a bare `hidden` beside `md:block`); the message exactly
  // `PNG export downloaded`; still there 1.8 s later, then gone.
  // Cheapest wrong change: the toast rendered `hidden md:block`, or
  // cleared when the export window closes; each fails.
  it('shows PNG export downloaded after a web export at phone size', async () => {
    native.platform = false;
    setWindowSize(390, 844);

    await exportOneImage();

    await expectShownForAMoment('PNG export downloaded');
  }, 15000);

  // Text beside a photo (issue #18)
  // Given a photo in the middle and a text above it, When I export in
  // free mode, Then the saved image holds both.
  // Clauses: a photo in the middle (an Image node, 360,405 360×270); a
  // text above it (a Text node, 400,100 280×60, outside the photo's box);
  // free mode (the app's default); the rectangle toDataURL receives holds
  // the photo's four edges and the text's.
  it('holds a text placed above the photo in a free mode export', async () => {
    const photo = { x: 360, y: 405, width: 360, height: 270 };
    const title = { x: 400, y: 100, width: 280, height: 60 };
    canvas.nodes = [
      { className: 'Image', box: photo },
      { className: 'Text', box: title },
    ];
    setWindowSize(1280, 900);

    await exportOneImage();

    await waitFor(() => expect(canvas.toDataURL).toHaveBeenCalledTimes(1), { timeout: 3000 });
    const rect = canvas.toDataURL.mock.calls[0][0] as Box;
    for (const [what, box] of [['the text', title], ['the photo', photo]] as const) {
      expect(rect.x, `${what}: left edge`).toBeLessThanOrEqual(box.x);
      expect(rect.y, `${what}: top edge`).toBeLessThanOrEqual(box.y);
      expect(rect.x + rect.width, `${what}: right edge`).toBeGreaterThanOrEqual(box.x + box.width);
      expect(rect.y + rect.height, `${what}: bottom edge`).toBeGreaterThanOrEqual(box.y + box.height);
    }
    // Let the export finish before the next scenario.
    await screen.findByText('PNG export downloaded', undefined, { timeout: 3000 });
  }, 15000);

  // Images added
  // Given the app in English, When I add two images,
  // Then `2 images added` shows for a moment.
  // Clauses: English (changeLanguage('en')); two images (two files
  // picked); the message exactly `2 images added`, count and plural;
  // still there 1.8 s later, then gone.
  // Cheapest wrong change: a message shown for exports only; this fails.
  it('shows 2 images added after adding two images in English', async () => {
    await renderAndAddImages('en', 2);

    await expectShownForAMoment('2 images added');
  }, 15000);

  // French
  // Given the app in French, When I add one image,
  // Then `1 image ajoutée` shows for a moment.
  // Clauses: French (changeLanguage('fr')); one image (one file picked);
  // the message exactly `1 image ajoutée`, singular, in French; still
  // there 1.8 s later, then gone.
  // Cheapest wrong change: the message shown in English whatever the
  // language; this fails.
  it('shows 1 image ajoutée after adding one image in French', async () => {
    await renderAndAddImages('fr', 1);

    await expectShownForAMoment('1 image ajoutée');
  }, 15000);
});
