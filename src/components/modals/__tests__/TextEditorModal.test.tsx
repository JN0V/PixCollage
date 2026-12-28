import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import i18n from '../../../i18n/config';
import { TextEditorModal } from '../TextEditorModal';
import type { TextElement } from '../../../types/canvas';

// The editor is rendered as PixCollage renders it once the text button
// is tapped: show true, the text element given, in English through the
// app's own i18next instance.
// jsdom has no layout: what a phone screen shows is read from the
// structure. The part of the window that scrolls is the element with a
// class that makes it scroll (overflow-auto, overflow-y-auto,
// overflow-scroll, overflow-y-scroll). A button with no such ancestor
// stays where it is while the rest scrolls. The window that holds the
// scrolling part and the buttons must stay bounded to the screen, and
// the scrolling part must be able to shrink inside it, so that the
// scrolling part, not the window, takes what does not fit.

const SCROLL_CLASSES = ['overflow-auto', 'overflow-y-auto', 'overflow-scroll', 'overflow-y-scroll'];

function textElement(overrides: Partial<TextElement> = {}): TextElement {
  return {
    id: 'text-1',
    type: 'text',
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    zIndex: 1,
    text: 'Hello',
    fontSize: 24,
    fontFamily: 'Arial',
    fill: '#000000',
    fontStyle: 'normal',
    align: 'center',
    ...overrides,
  };
}

// The screen size of the Given. jsdom draws nothing, so it changes no
// layout; it is set so each test states the screen it is about.
function setScreen(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  window.dispatchEvent(new Event('resize'));
}

function openEditor(element: TextElement = textElement()) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(<TextEditorModal show textElement={element} onSave={onSave} onCancel={onCancel} />);
  return { onSave, onCancel };
}

function scrolls(el: Element) {
  return SCROLL_CLASSES.some((c) => el.classList.contains(c));
}

function scrollingAncestor(el: Element): Element | null {
  let node: Element | null = el;
  while (node) {
    if (scrolls(node)) return node;
    node = node.parentElement;
  }
  return null;
}

// The window is bounded to the screen: a max height (max-h-[90vh],
// max-h-screen, ...) or a fixed height tied to the screen.
function isBounded(el: Element) {
  return Array.from(el.classList).some(
    (c) => (/^max-h-/.test(c) && c !== 'max-h-none') || /^h-(\[|screen|dvh|svh|lvh|full)/.test(c),
  );
}

// The scrolling part can shrink inside the window: either a max
// height of its own, or min-h-0 as an item of a flex column.
function canShrink(scroller: Element, win: Element) {
  const ownBound = Array.from(scroller.classList).some((c) => /^max-h-/.test(c) && c !== 'max-h-none');
  const flexItem =
    scroller.classList.contains('min-h-0') &&
    win.classList.contains('flex') &&
    win.classList.contains('flex-col');
  return ownBound || flexItem;
}

// The scrolling part holds the textarea; the two buttons have no
// scrolling ancestor and come after it, in the same bounded window.
function expectButtonsFixedBelowScroller() {
  const apply = screen.getByRole('button', { name: 'Apply' });
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect(scrollingAncestor(apply)).toBeNull();
  expect(scrollingAncestor(cancel)).toBeNull();
  const scroller = scrollingAncestor(screen.getByRole('textbox'));
  expect(scroller).not.toBeNull();
  expect(scroller!.compareDocumentPosition(apply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(scroller!.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const win = scroller!.parentElement!;
  expect(win.contains(apply)).toBe(true);
  expect(win.contains(cancel)).toBe(true);
  expect(isBounded(win)).toBe(true);
  expect(canShrink(scroller!, win)).toBe(true);
  return scroller!;
}

describe('TextEditorModal buttons on screen', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  // On opening
  // Given a phone screen of 360×640, When I tap the text button,
  // Then "Apply" and "Cancel" are whole on screen without scrolling.
  // Clauses: a phone screen (setScreen 360×640); the editor opened
  // with a text (show, a text element); Apply and Cancel each with no
  // scrolling ancestor (any overflow-auto/-y-auto/-scroll/-y-scroll,
  // each checked alone); the window still scrolls its fields, the
  // textarea inside the scrolling part; "whole on screen": the window
  // holding the scrolling part and the buttons is bounded to the
  // screen, and the scrolling part can shrink inside it.
  // Cheapest wrong changes: overflow-auto on the window with an inner
  // overflow-y-auto (refused: the buttons have a scrolling ancestor);
  // dropping the window's max height (refused: the bound check).
  it('shows Apply and Cancel outside the scrolling part on opening', () => {
    setScreen(360, 640);
    openEditor();
    expectButtonsFixedBelowScroller();
  });

  // While scrolling
  // Given the editor open, When I scroll to the preview,
  // Then the two buttons have not moved, and the preview can be seen
  // whole above them.
  // Clauses: the buttons do not move with the scroll (no scrolling
  // ancestor, in a bounded window); the preview scrolls with the
  // fields (its box, holding the label Preview: and the text, inside
  // the scrolling part); above them (the preview comes before the
  // buttons in the window).
  // Cheapest wrong change: moving the preview out with the buttons,
  // refused by the preview check.
  it('keeps the buttons out of the scroll, below the scrolling preview', () => {
    setScreen(360, 640);
    openEditor();
    const scroller = expectButtonsFixedBelowScroller();
    const previewLabel = screen.getByText('Preview:');
    const preview = previewLabel.parentElement!;
    expect(preview.textContent).toBe('Preview:Hello');
    expect(scroller.contains(preview)).toBe(true);
    const apply = screen.getByRole('button', { name: 'Apply' });
    expect(preview.compareDocumentPosition(apply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Long text, large size
  // Given a text of several lines at 120 px, When I look at the editor,
  // Then the two buttons are still on screen.
  // Clauses: several lines (a text of four lines); 120 px (fontSize
  // 120, its preview drawn at 120px); both buttons with no scrolling
  // ancestor in a window bounded to the screen, the long preview
  // inside the scrolling part, which can shrink.
  it('keeps the buttons outside the scroll with a long text at 120 px', () => {
    setScreen(360, 640);
    const longText = 'First line\nSecond line\nThird line\nFourth line';
    openEditor(textElement({ text: longText, fontSize: 120 }));
    const scroller = expectButtonsFixedBelowScroller();
    const previewText = screen.getByText((_, el) => el?.tagName === 'DIV' && el.textContent === longText && el.children.length === 0);
    expect((previewText as HTMLElement).style.fontSize).toBe('120px');
    expect(scroller.contains(previewText)).toBe(true);
  });

  // On its side
  // Given a phone screen of 844×390, When the editor opens,
  // Then the two buttons are on screen and the text field can still
  // be reached.
  // Clauses: a phone on its side (setScreen 844×390); both buttons
  // with no scrolling ancestor in a window bounded to the screen; the
  // text field reachable (the textarea inside the scrolling part, so
  // a scroll brings it in).
  it('keeps the buttons outside the scroll and the text field inside it on its side', () => {
    setScreen(844, 390);
    openEditor();
    const scroller = expectButtonsFixedBelowScroller();
    expect(scroller.contains(screen.getByRole('textbox'))).toBe(true);
  });

  // Same behaviour (kept as today)
  // Given the editor open, When I empty the text, Then "Apply" is
  // greyed; When I tap "Cancel", Then the text is as before.
  // Clauses: emptying the text (change to ''); Apply greyed (disabled);
  // Cancel closes without saving (onCancel once, onSave never), so the
  // text element keeps its text Hello.
  it('greys Apply on an empty text and keeps the text on Cancel', () => {
    setScreen(360, 640);
    const element = textElement();
    const { onSave, onCancel } = openEditor(element);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(element.text).toBe('Hello');
  });
});
