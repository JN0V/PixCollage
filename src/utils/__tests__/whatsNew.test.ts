import { describe, it, expect } from 'vitest';
import { changesToTell, markAllTold, KEY_SHOWN, type WhatsNewDeps } from '../whatsNew';
import { WHATS_NEW } from '../../data/whatsNew';

// Which changes the "What's new" window tells (issue #94), with the
// platform and the storage stood in for.

const A = { id: 'a', en: 'A.', fr: 'A fr.' };
const B = { id: 'b', en: 'B.', fr: 'B fr.' };
const C = { id: 'c', en: 'C.', fr: 'C fr.' };

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function deps(storage: WhatsNewDeps['storage'], changes: WhatsNewDeps['changes'], android = true): WhatsNewDeps {
  return { isAndroid: () => android, storage, changes };
}

describe('changesToTell', () => {
  it('tells nothing at first install and records what came with it', () => {
    const storage = memory();
    expect(changesToTell(deps(storage, [B, A]))).toEqual([]);
    expect(JSON.parse(storage.data.get(KEY_SHOWN)!)).toEqual(['b', 'a']);
    expect(changesToTell(deps(storage, [C, B, A]))).toEqual([C]);
  });

  it('tells every change not told yet, newest first, until all are marked told', () => {
    const storage = memory({ [KEY_SHOWN]: JSON.stringify(['a']) });
    expect(changesToTell(deps(storage, [C, B, A]))).toEqual([C, B]);
    // telling does not record: only closing does
    expect(changesToTell(deps(storage, [C, B, A]))).toEqual([C, B]);
    markAllTold(deps(storage, [C, B, A]));
    expect(changesToTell(deps(storage, [C, B, A]))).toEqual([]);
  });

  it('tells nothing when the new version brings no new change', () => {
    const storage = memory({ [KEY_SHOWN]: JSON.stringify(['a']) });
    expect(changesToTell(deps(storage, [A]))).toEqual([]);
  });

  it('tells nothing on the website and records nothing there', () => {
    const storage = memory({ [KEY_SHOWN]: JSON.stringify(['a']) });
    expect(changesToTell(deps(storage, [B, A], false))).toEqual([]);
    const empty = memory();
    expect(changesToTell(deps(empty, [B, A], false))).toEqual([]);
    expect(empty.data.size).toBe(0);
  });

  it('never throws on a storage that refuses to read or write', () => {
    const refusing = {
      getItem: () => {
        throw new Error('refused');
      },
      setItem: () => {
        throw new Error('refused');
      },
    };
    expect(changesToTell(deps(refusing, [B, A]))).toEqual([]);
    expect(() => markAllTold(deps(refusing, [B, A]))).not.toThrow();

    const writeOnlyRefused = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(changesToTell(deps(writeOnlyRefused, [B, A]))).toEqual([]);
    expect(() => markAllTold(deps(writeOnlyRefused, [B, A]))).not.toThrow();
  });

  it('reads a broken record as a first start', () => {
    const storage = memory({ [KEY_SHOWN]: '{not json' });
    expect(changesToTell(deps(storage, [B, A]))).toEqual([]);
    expect(JSON.parse(storage.data.get(KEY_SHOWN)!)).toEqual(['b', 'a']);
  });
});

describe('the shipped changes', () => {
  it('hold no version number: the version is chosen when the app is published', () => {
    for (const change of WHATS_NEW) {
      expect(Object.keys(change).sort()).toEqual(['en', 'fr', 'id']);
      expect(`${change.en} ${change.fr}`).not.toMatch(/\b\d+\.\d+\.\d+\b/);
    }
  });
});
