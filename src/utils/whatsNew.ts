import type { WhatsNewChange } from '../data/whatsNew';

// Which changes the "What's new" window tells (issue #94). The app keeps
// the ids of the changes it has told (or that came with its install);
// it tells the ones it ships and has not told yet, newest first, only on
// the Android app. It depends on no network and on no version number.
// A storage that refuses to read or write never throws.

export const KEY_SHOWN = 'pixcollage.whatsNew.shown';

export interface WhatsNewDeps {
  /** True on the Android app, false on the website. */
  isAndroid: () => boolean;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  /** The changes this app ships, newest first. */
  changes: WhatsNewChange[];
}

/** The ids recorded as told; null when there is no record (first install) or it cannot be read. */
function readShown(storage: WhatsNewDeps['storage']): { ids: string[] | null; readable: boolean } {
  let text: string | null;
  try {
    text = storage.getItem(KEY_SHOWN);
  } catch {
    return { ids: null, readable: false };
  }
  if (text === null) return { ids: null, readable: true };
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value)) return { ids: value.filter((id): id is string => typeof id === 'string'), readable: true };
  } catch {
    // a broken record: read as none, the shipped changes are recorded again
  }
  return { ids: null, readable: true };
}

function writeShown(storage: WhatsNewDeps['storage'], ids: string[]) {
  try {
    storage.setItem(KEY_SHOWN, JSON.stringify(ids));
  } catch {
    // storage full or refused: the window may come back at the next start
  }
}

/**
 * The changes to tell at this start, newest first. On a first start
 * (no record) it records every shipped change as told and tells none.
 */
export function changesToTell(deps: WhatsNewDeps): WhatsNewChange[] {
  if (!deps.isAndroid()) return [];
  const { ids, readable } = readShown(deps.storage);
  if (!readable) return [];
  if (ids === null) {
    writeShown(deps.storage, deps.changes.map((change) => change.id));
    return [];
  }
  const shown = new Set(ids);
  return deps.changes.filter((change) => !shown.has(change.id));
}

/** Records every shipped change as told: the window does not come back. */
export function markAllTold(deps: WhatsNewDeps) {
  const { ids } = readShown(deps.storage);
  const all = new Set([...(ids ?? []), ...deps.changes.map((change) => change.id)]);
  writeShown(deps.storage, [...all]);
}
