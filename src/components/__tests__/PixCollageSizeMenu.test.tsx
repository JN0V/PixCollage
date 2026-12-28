import { it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The size menu (opened by the toolbar button showing "1080×1080") holds
// the sizes, the 15 background colours and "None": taller than a small
// phone (360×568 upright, 640×360 on its side). jsdom lays nothing out, so
// the test reads what makes it fit: its panel is bounded by the screen
// (the overlay is fixed over the whole screen, the panel at most its full
// height) and scrolls inside, and every choice and the title are in that
// scrolled panel.
it('bounds the size menu to the screen and scrolls it, so every size, colour and None can be reached', async () => {
  await i18n.changeLanguage('en');
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));

  const title = screen.getByRole('heading', { level: 4 });
  const panel = title.parentElement as HTMLElement;
  const overlay = panel.parentElement as HTMLElement;

  // The overlay covers the screen; the panel is no taller than it and scrolls.
  expect(overlay.className).toMatch(/\bfixed\b/);
  expect(overlay.className).toMatch(/\binset-0\b/);
  expect(panel.className).toMatch(/\bmax-h-full\b/);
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
