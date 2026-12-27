import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole, in jsdom, in English. Stand-ins:
// - the canvas: react-konva's Stage is a plain element; a Text shape
//   renders a span holding its `text` prop (what the canvas shows),
//   tapped with a click and double-tapped with a double click; a
//   Transformer (drawn by an element only while it is selected)
//   renders an empty marker right after its element's span.
// - Android: Capacitor says the app runs on the web.
// - images: the browser's Image loads at once, 400×300, and
//   URL.createObjectURL gives a fake address.
// The text editor is plain HTML: its textarea is in the document while
// it is open.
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
    Image: Nothing,
    Transformer,
    Rect: Nothing,
    Text,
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
  scrollTo: Element.prototype.scrollTo,
};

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
  vi.restoreAllMocks();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Renders the app in English with one photo, picked in the file input,
// and waits until it is on the canvas (Export can be pressed).
async function renderWithAPhoto() {
  await i18n.changeLanguage('en');
  const { container } = render(<PixCollage />);
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['png'], 'photo-1.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
  const exportButton = screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement;
  await waitFor(() => expect(exportButton.disabled).toBe(false));
}

// The toolbar's text button (labelled "Texte" today).
const tapTextButton = () =>
  fireEvent.click(screen.getByRole('button', { name: /^T\s*Texte?$/ }));

// The texts the canvas holds, in drawing order.
const canvasTexts = () => screen.queryAllByTestId('canvas-text').map((n) => n.textContent);

const editorField = () => screen.queryByRole('textbox') as HTMLTextAreaElement | null;

// Adds a text with the toolbar and writes its words through its
// editor, opened by a double tap on the new text: the same steps
// before and after the fix, the editor closed at the end.
async function addTextReading(words: string) {
  tapTextButton();
  await sleep(20);
  const fresh = screen.getAllByTestId('canvas-text').filter((n) => n.textContent === 'New Text');
  expect(fresh).toHaveLength(1);
  fireEvent.doubleClick(fresh[0]);
  await waitFor(() => expect(editorField()?.value).toBe('New Text'));
  fireEvent.change(editorField()!, { target: { value: words } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(editorField()).toBeNull());
}

// First text
// Given a collage with a photo, When I tap the text button, Then a
// text "New Text" is on the canvas and the editor opens with
// "New Text" in its field.
// Clauses: a collage with a photo (one photo picked, on the canvas);
// one tap on the text button; the editor opens (a textarea is in the
// document) with exactly "New Text" in its field; the canvas holds
// exactly one text, "New Text".
// Cheapest wrong change: opening the editor on the last text of the
// list from before the add (none here): no editor, this fails.
it('opens the editor on the new text when the first text is added', async () => {
  await renderWithAPhoto();

  tapTextButton();

  await waitFor(() => expect(editorField()?.value).toBe('New Text'));
  expect(canvasTexts()).toEqual(['New Text']);
}, 15000);

// Words go to the new text
// Given a collage with one text reading "Bonne fête Mamie", When I tap
// the text button, type "Bisous" in the editor and tap "Apply", Then
// the canvas holds two texts, "Bonne fête Mamie" and "Bisous".
// Clauses: one text already reading "Bonne fête Mamie" (added and
// written through its editor); the editor the text button opens
// (the textarea, not reopened by hand); "Bisous" typed there; Apply;
// the canvas holds exactly the two texts, the first unchanged and the
// new one reading "Bisous" (not "New Text").
// Cheapest wrong change: opening the editor of the text before: the
// first text becomes "Bisous", the new one stays "New Text"; fails.
it('writes the words typed after adding a second text into that new text', async () => {
  await renderWithAPhoto();
  await addTextReading('Bonne fête Mamie');
  expect(canvasTexts()).toEqual(['Bonne fête Mamie']);

  tapTextButton();
  await waitFor(() => expect(editorField()).not.toBeNull());
  fireEvent.change(editorField()!, { target: { value: 'Bisous' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

  await waitFor(() => expect(canvasTexts()).toEqual(['Bonne fête Mamie', 'Bisous']));
}, 15000);

// Cancel
// Given a collage, When I tap the text button and then "Cancel" in the
// editor, Then the new text stays on the canvas, reading "New Text",
// and is the selected element.
// Clauses: a collage (one photo, selected once picked); the editor the
// text button opens; Cancel there (the editor closes); the new text
// still on the canvas, exactly one text, reading "New Text" (not
// removed); selected: its selection frame follows it, and the toolbar
// offers "Edit", given for a selected text only.
// Cheapest wrong change: removing the new text on Cancel, or leaving
// the photo selected; each fails.
it('keeps the new text reading New Text and selected when its editor is cancelled', async () => {
  await renderWithAPhoto();

  tapTextButton();
  await waitFor(() => expect(editorField()?.value).toBe('New Text'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(editorField()).toBeNull());
  expect(canvasTexts()).toEqual(['New Text']);
  const text = screen.getByTestId('canvas-text');
  expect(text.nextElementSibling?.getAttribute('data-testid')).toBe('selection');
  expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
}, 15000);

// Edit unchanged (kept as today)
// Given a text on the canvas, When I double-tap it or select it and
// tap "Edit", Then the editor opens on that text.
// Clauses: two texts on the canvas, "Bonne fête Mamie" and "Bisous"
// (the last added, "Bisous", selected at the end of its add), so
// "that text" is told from the last one added; a tap on the first
// selects it: its selection frame follows it, the second's is gone;
// "Edit" then opens the editor with exactly "Bonne fête Mamie" (not
// the last text added); a double tap on the second, while the first
// is selected, opens it with exactly "Bisous" (not the selected one).
// Cheapest wrong changes: a click that no longer selects, or "Edit"
// wired to the last text added: the editor then shows "Bisous" and
// the selection frame stays on the second; both fail.
it('opens the editor on the text double-tapped, or selected then edited', async () => {
  await renderWithAPhoto();
  await addTextReading('Bonne fête Mamie');
  await addTextReading('Bisous');
  expect(canvasTexts()).toEqual(['Bonne fête Mamie', 'Bisous']);

  const first = () => screen.getAllByTestId('canvas-text')[0];
  const second = () => screen.getAllByTestId('canvas-text')[1];

  fireEvent.click(first());
  await waitFor(() =>
    expect(first().nextElementSibling?.getAttribute('data-testid')).toBe('selection'),
  );
  expect(second().nextElementSibling?.getAttribute('data-testid') ?? null).not.toBe('selection');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  await waitFor(() => expect(editorField()?.value).toBe('Bonne fête Mamie'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(editorField()).toBeNull());

  fireEvent.doubleClick(second());
  await waitFor(() => expect(editorField()?.value).toBe('Bisous'));
}, 15000);
