import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useTranslation } from 'react-i18next';
import { WHATS_NEW, type WhatsNewChange } from '../data/whatsNew';
import { changesToTell, markAllTold, type WhatsNewDeps } from '../utils/whatsNew';

function appDeps(): WhatsNewDeps {
  return {
    isAndroid: () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android',
    storage: window.localStorage,
    changes: WHATS_NEW,
  };
}

// The "What's new" window of the Android app (issue #94): at the first
// start after an update, the changes the app has not told yet, newest
// first, in the app's language. Closed, it does not come back. Only the
// list scrolls: the close button stays on the screen.
export const WhatsNewWindow = () => {
  const { t, i18n } = useTranslation();
  const [changes, setChanges] = useState<WhatsNewChange[]>([]);

  useEffect(() => {
    try {
      setChanges(changesToTell(appDeps()));
    } catch {
      // no storage at all: the app starts without the window
    }
  }, []);

  if (changes.length === 0) return null;

  const close = () => {
    try {
      markAllTold(appDeps());
    } catch {
      // no storage at all: the window closes all the same
    }
    setChanges([]);
  };

  const french = (i18n.resolvedLanguage ?? i18n.language ?? '').toLowerCase().startsWith('fr');

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center bg-black/60 p-4"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        data-testid="whats-new-window"
        className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <h2 id="whats-new-title" className="shrink-0 px-5 pt-5 pb-2 text-xl font-bold text-gray-900">
          {t('whatsNew.title')}
        </h2>
        <ul
          data-testid="whats-new-list"
          className="min-h-0 flex-1 list-disc space-y-2 overflow-y-auto px-5 pl-9 text-gray-700"
        >
          {changes.map((change) => (
            <li key={change.id}>{french ? change.fr : change.en}</li>
          ))}
        </ul>
        <div className="shrink-0 flex justify-end border-t border-gray-100 px-5 py-3 mt-3">
          <button
            type="button"
            onClick={close}
            className="rounded-lg bg-indigo-600 px-5 py-2 font-medium text-white hover:bg-indigo-700"
          >
            {t('whatsNew.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
