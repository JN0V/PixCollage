import { it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The size menu (opened by the toolbar button showing "1080×1080") holds
// the sizes, the 15 background colours and "None": taller than a small
// phone (360×568 upright, 640×360 on its side). jsdom lays nothing out, so
// the test reads what makes it fit: its card is bounded by the screen
// (the overlay is fixed over the whole screen, the card at most its full
// height), every choice and the title are in a part of it that scrolls,
// and "Close" sits below that part, never scrolled out of sight.
it('bounds the size menu to the screen and scrolls it, so every size, colour and None can be reached', async () => {
  await i18n.changeLanguage('en');
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));

  const title = screen.getByRole('heading', { level: 4 });
  const panel = title.parentElement as HTMLElement;
  const card = panel.parentElement as HTMLElement;
  const overlay = card.parentElement as HTMLElement;

  // The overlay covers the screen; the card is no taller than it, a column
  // whose choices part shrinks and scrolls.
  expect(overlay.className).toMatch(/\bfixed\b/);
  expect(overlay.className).toMatch(/\binset-0\b/);
  expect(card.className).toMatch(/\bmax-h-full\b/);
  expect(card.className).toMatch(/\bflex-col\b/);
  expect(panel.className).toMatch(/\bmin-h-0\b/);
  expect(panel.className).toMatch(/\boverflow-y-auto\b/);

  // Every size (the first two, "Défaut" and "Carré", included), every
  // colour and "None" are inside the scrolled panel.
  const inPanel = within(panel);
  expect(inPanel.getByRole('button', { name: /800×600/ })).toBeTruthy();
  expect(inPanel.getByRole('button', { name: /Carré/ })).toBeTruthy();
  expect(inPanel.getByTitle('#000000')).toBeTruthy();
  expect(inPanel.getByTitle('#FFFFFF')).toBeTruthy();
  expect(inPanel.getByRole('button', { name: 'None' })).toBeTruthy();
});

// On a small upright phone the menu covers the screen but for a thin rim,
// and a colour or "None" leaves it open: "Close" is the sure way out. It
// is in the card but outside the scrolled part, which does not shrink, so
// it is seen and tapped without scrolling.
it('has a Close button outside the scrolled part, in English and in French', async () => {
  await i18n.changeLanguage('en');
  const { unmount } = render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));

  const panel = screen.getByRole('heading', { level: 4 }).parentElement as HTMLElement;
  const card = panel.parentElement as HTMLElement;
  const close = within(card).getByRole('button', { name: 'Close' });
  expect(panel.contains(close)).toBe(false);
  expect((close.parentElement as HTMLElement).className).toMatch(/\bshrink-0\b/);
  unmount();

  await i18n.changeLanguage('fr');
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
  expect(screen.getByRole('button', { name: 'Fermer' })).toBeTruthy();
  await i18n.changeLanguage('en');
});

it('keeps the menu open on a colour and None, and Close shuts it keeping the colour', async () => {
  await i18n.changeLanguage('en');
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));

  fireEvent.click(screen.getByTitle('#000000'));
  expect(screen.getByRole('heading', { level: 4 })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'None' }));
  expect(screen.getByRole('heading', { level: 4 })).toBeTruthy();
  fireEvent.click(screen.getByTitle('#000000'));

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('heading', { level: 4 })).toBeNull();
  expect(screen.queryByTitle('#000000')).toBeNull();

  // Opened again, black is still the chosen background.
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
  expect(screen.getByTitle('#000000').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('false');
});

it('still closes the menu when a size is chosen', async () => {
  await i18n.changeLanguage('en');
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
  fireEvent.click(screen.getByRole('button', { name: /800×600/ }));
  expect(screen.queryByRole('heading', { level: 4 })).toBeNull();
});
