import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import i18n from '../../i18n/config';
import PixCollage from '../PixCollage';

// The app is rendered whole; the canvas size dialog opens with the toolbar
// button that shows the current size, 1080×1080 at startup. Its title is
// the dialog's only level-4 heading (the grid line settings, the other one,
// shows in grid mode only).
async function openCanvasSizeDialog(lang: 'en' | 'fr') {
  await i18n.changeLanguage(lang);
  render(<PixCollage />);
  fireEvent.click(screen.getByRole('button', { name: '1080×1080' }));
  return screen.getByRole('heading', { level: 4 });
}

describe('PixCollage canvas size dialog', () => {
  // Canvas size
  // Given the app in English, When I open the canvas size dialog,
  // Then its title is in English and is not canvas.size.
  // Clauses: English (changeLanguage('en')); the dialog opened by its
  // toolbar button; its title not the raw key canvas.size, nor any raw
  // key (a dotted lowercase name), nor the French title, and not empty.
  // The exact English words are the developer's to choose, so no one
  // wording is required.
  it('shows an English title, not canvas.size, in English', async () => {
    const title = (await openCanvasSizeDialog('en')).textContent?.trim() ?? '';
    expect(title).not.toBe('canvas.size');
    expect(title).not.toMatch(/^[a-z]+\.[A-Za-z]+$/);
    expect(title).not.toBe('Taille du canvas');
    expect(title).not.toBe('');
  });

  // French canvas size
  // Given the app in French, When I open the canvas size dialog,
  // Then its title is Taille du canvas.
  // Clauses: French; the dialog opened by its toolbar button; the title
  // exactly Taille du canvas (today the raw key canvas.size shows).
  it('shows the title Taille du canvas in French', async () => {
    const title = await openCanvasSizeDialog('fr');
    expect(title.textContent?.trim()).toBe('Taille du canvas');
  });
});
