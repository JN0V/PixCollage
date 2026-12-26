import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LATEST_APK_URL, checkForUpdateShared, onReturnToApp, snoozeUpdates } from '../utils/updateCheck';

interface UpdateBannerProps {
  /** In landscape the toolbar takes the right side: the banner stays left of it. */
  isLandscape: boolean;
}

// A small banner at the top saying a new version of the Android app is
// out, with "Update" (opens the new APK in the phone's browser) and
// "Later" (closes it; no version offered again for seven days). It checks
// at start and each time the app comes back to the screen.
export const UpdateBanner = ({ isLandscape }: UpdateBannerProps) => {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null>(null);
  // Counts the taps on "Later": a check that was running when it was
  // tapped shows nothing when its answer lands.
  const laterTaps = useRef(0);

  useEffect(() => {
    let active = true;
    const check = () => {
      const tapsAtStart = laterTaps.current;
      checkForUpdateShared().then(
        (found) => {
          // a failed or bounded check keeps what shows; Later hides it itself
          if (active && found && laterTaps.current === tapsAtStart) setVersion(found);
        },
        () => {},
      );
    };
    check();
    // Back in the app while it stayed open: ask again (issue #46).
    const stop = onReturnToApp(check);
    return () => {
      active = false;
      stop();
    };
  }, []);

  if (!version) return null;

  const later = () => {
    laterTaps.current += 1;
    snoozeUpdates({ now: () => Date.now(), storage: window.localStorage });
    setVersion(null);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-2 z-[250] flex justify-center pointer-events-none"
      style={{ top: 'max(0.5rem, env(safe-area-inset-top))', right: isLandscape ? '13rem' : '0.5rem' }}
    >
      <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs text-white shadow-lg">
        <span className="min-w-0">{t('update.available', { version })}</span>
        <a
          href={LATEST_APK_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 rounded bg-white px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
        >
          {t('update.update')}
        </a>
        <button
          type="button"
          onClick={later}
          className="shrink-0 rounded px-2 py-1 text-xs text-white/90 hover:bg-white/10"
        >
          {t('update.later')}
        </button>
      </div>
    </div>
  );
};
