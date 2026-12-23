import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18n from '../../../i18n/config';
import { MobileFiltersPanel } from '../MobileFiltersPanel';

// The panel is rendered as PixCollage renders it once an image is selected
// and the filters are opened: show true, the image's filter values given.
// The language is set through the app's own i18next instance.
const imageFilters = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  grayscale: false,
  sepia: false,
};

async function openFilters(lang: 'en' | 'fr') {
  await i18n.changeLanguage(lang);
  render(
    <MobileFiltersPanel
      show
      isLandscape={false}
      filters={imageFilters}
      onFilterChange={vi.fn()}
      onReset={vi.fn()}
      onClose={vi.fn()}
    />,
  );
}

describe('MobileFiltersPanel texts', () => {
  // Filter labels
  // Given the app in English and an image selected, When I open the filters,
  // Then I read Brightness, Contrast, Saturation, Blur, B&W and Sepia.
  // Clauses: English (changeLanguage('en')); an image selected (show with
  // its filter values); each of the six texts exactly (getByText, getByRole
  // on the two toggle buttons); and English in place of French, so the
  // French labels are gone (queryByText null).
  // Cheapest wrong change: adding the English words beside the French ones,
  // refused by the absence checks.
  it('shows the six filter labels in English', async () => {
    await openFilters('en');
    expect(screen.getByText('Brightness')).toBeTruthy();
    expect(screen.getByText('Contrast')).toBeTruthy();
    expect(screen.getByText('Saturation')).toBeTruthy();
    expect(screen.getByText('Blur')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'B&W' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sepia' })).toBeTruthy();
    expect(screen.queryByText('Luminosité')).toBeNull();
    expect(screen.queryByText('Contraste')).toBeNull();
    expect(screen.queryByText('Flou')).toBeNull();
    expect(screen.queryByText('N&B')).toBeNull();
    expect(screen.queryByText('Sépia')).toBeNull();
  });

  // Reset button
  // Given the filter panel in English, When I read its two buttons,
  // Then they read Reset and Apply.
  // Clauses: English; the reset button reads Reset exactly (not the raw
  // key mobile.reset, not Réinitialiser); the apply button reads Apply.
  it('reads Reset and Apply on its two buttons in English', async () => {
    await openFilters('en');
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
    expect(screen.queryByText('mobile.reset')).toBeNull();
  });

  // Close button
  // Given the filter panel in English, When I hover its close button,
  // Then it says Close.
  // Clauses: English; the hover text is the title of the close button
  // (the one button with a title in the panel), exactly Close, not Fermer.
  it('says Close when hovering its close button in English', async () => {
    await openFilters('en');
    expect(screen.getByTitle('Close').tagName).toBe('BUTTON');
    expect(screen.queryByTitle('Fermer')).toBeNull();
  });

  // French unchanged
  // Given the app in French, When I open the filters,
  // Then I read Luminosité, Contraste, Saturation, Flou, N&B and Sépia.
  // Clauses: French (changeLanguage('fr')); each of the six French texts
  // exactly. Passes today and must keep passing once the labels are
  // translated (a change that shows English in French fails here).
  it('shows the six filter labels in French', async () => {
    await openFilters('fr');
    expect(screen.getByText('Luminosité')).toBeTruthy();
    expect(screen.getByText('Contraste')).toBeTruthy();
    expect(screen.getByText('Saturation')).toBeTruthy();
    expect(screen.getByText('Flou')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'N&B' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sépia' })).toBeTruthy();
  });

  // French reset
  // Given the filter panel in French, When I read its two buttons,
  // Then they read Réinitialiser and Appliquer.
  // Clauses: French; the reset button reads Réinitialiser exactly (not the
  // raw key mobile.reset); the apply button reads Appliquer.
  it('reads Réinitialiser and Appliquer on its two buttons in French', async () => {
    await openFilters('fr');
    expect(screen.getByRole('button', { name: 'Réinitialiser' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Appliquer' })).toBeTruthy();
    expect(screen.queryByText('mobile.reset')).toBeNull();
  });
});
