import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import i18n from '../../i18n/config';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';
import { KEY_SHOWN } from '../../utils/whatsNew';

// The "What's new" window (issue #94) as the app shows it, with the
// platform, the storage and the shipped changes stood in for.

const platform = vi.hoisted(() => ({ native: true }));
const shipped = vi.hoisted(() => ({ list: [] as Array<{ id: string; en: string; fr: string }> }));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => platform.native,
    getPlatform: () => (platform.native ? 'android' : 'web'),
    isPluginAvailable: () => false,
  },
}));

vi.mock('../../data/whatsNew', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    get WHATS_NEW() {
      return shipped.list;
    },
  };
});

const many = Array.from({ length: 40 }, (_, i) => ({
  id: `change-${i}`,
  en: `Change number ${i} is told in a sentence.`,
  fr: `Le changement numéro ${i} est dit en une phrase.`,
}));

beforeEach(async () => {
  localStorage.clear();
  platform.native = true;
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WhatsNewWindow', () => {
  // a small screen: more sentences than fit; only the list scrolls and the
  // close button stays outside it, at the window's foot.
  it('scrolls the list and keeps the close button out of it', async () => {
    localStorage.setItem(KEY_SHOWN, JSON.stringify([]));
    shipped.list = many;
    const { WhatsNewWindow } = await import('../WhatsNewWindow');
    render(<WhatsNewWindow />);

    const dialog = await screen.findByRole('dialog');
    const list = within(dialog).getByTestId('whats-new-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(40);
    expect(list.className).toMatch(/\boverflow-y-auto\b/);
    expect(list.className).toMatch(/\bmin-h-0\b/);
    expect(list.className).toMatch(/\bflex-1\b/);
    // the window never grows past the screen, its padding kept
    expect(dialog.className).toMatch(/\bmax-h-full\b/);
    expect(dialog.className).toMatch(/\bflex-col\b/);
    expect(dialog.className).toMatch(/\boverflow-hidden\b/);

    const button = within(dialog).getByRole('button', { name: en.whatsNew.close });
    expect(list.contains(button)).toBe(false);
    expect(button.parentElement!.className).toMatch(/\bshrink-0\b/);
    expect(dialog.lastElementChild).toBe(button.parentElement);

    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY_SHOWN)!)).toHaveLength(40);
  });

  it('starts the app whole when the storage refuses to read or write', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    shipped.list = many;
    const { default: PixCollage } = await import('../PixCollage');
    render(<PixCollage />);
    // the app's start window shows; no "What's new" window, no crash
    expect(await screen.findByText(en.composition.newTitle)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes even when the storage refuses to write', async () => {
    localStorage.setItem(KEY_SHOWN, JSON.stringify([]));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    shipped.list = many.slice(0, 2);
    const { WhatsNewWindow } = await import('../WhatsNewWindow');
    render(<WhatsNewWindow />);
    fireEvent.click(await screen.findByRole('button', { name: en.whatsNew.close }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has its title and its button in English and in French', () => {
    for (const key of ['title', 'close'] as const) {
      expect(en.whatsNew[key].trim()).not.toBe('');
      expect(fr.whatsNew[key].trim()).not.toBe('');
      expect(fr.whatsNew[key]).not.toBe(en.whatsNew[key]);
    }
  });
});
