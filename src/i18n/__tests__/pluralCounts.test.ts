import { describe, it, expect, beforeAll } from 'vitest';
import i18n from '../config';

// The texts are read through the app's own i18next instance and settings
// (src/i18n/config.ts), with the same keys and count the PixCollage
// component passes: t('toast.imageAdded', { count }) after adding images,
// t('canvas.imageCount', { count }) for the line under the canvas.
describe('plural count texts', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en');
  });

  // Three images
  // Given the app in English, When I add three images,
  // Then the message reads `3 images added`.
  // Clauses: English (getFixedT('en')); count 3 (count: 3); the exact
  // plural text, number included (toBe on the whole string).
  // Cheapest wrong change: none short of choosing the plural text by count.
  it('three images added in English reads "3 images added"', () => {
    const t = i18n.getFixedT('en');
    expect(t('toast.imageAdded', { count: 3 })).toBe('3 images added');
  });

  // One image
  // Given the app in English, When I add one image,
  // Then the message reads `1 image added`.
  // Clauses: English; count 1; the singular text exactly, so a change that
  // makes every count plural fails here.
  it('one image added in English reads "1 image added"', () => {
    const t = i18n.getFixedT('en');
    expect(t('toast.imageAdded', { count: 1 })).toBe('1 image added');
  });

  // Count line
  // Given the app in English and two elements on the canvas,
  // When I read the line under the canvas, Then it reads `2 elements`.
  // Clauses: English; two elements (count: 2, as elements.length);
  // the exact plural text of the canvas line; and the text chosen by
  // the count, so one element still reads `1 element` (a singular text
  // made plural for every count fails here).
  it('two elements on the canvas read "2 elements" in English', () => {
    const t = i18n.getFixedT('en');
    expect(t('canvas.imageCount', { count: 2 })).toBe('2 elements');
    expect(t('canvas.imageCount', { count: 1 })).toBe('1 element');
  });

  // French
  // Given the app in French, When I add three images,
  // Then the message reads `3 images ajoutées`.
  // Clauses: French (getFixedT('fr'), not the English fallback); count 3;
  // the exact French plural text; and the text chosen by the count, so
  // one image still reads `1 image ajoutée` in French.
  it('three images added in French reads "3 images ajoutées"', () => {
    const t = i18n.getFixedT('fr');
    expect(t('toast.imageAdded', { count: 3 })).toBe('3 images ajoutées');
    expect(t('toast.imageAdded', { count: 1 })).toBe('1 image ajoutée');
  });
});
