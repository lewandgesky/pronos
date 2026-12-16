'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  INSTALL_DELAY_MS,
  INSTALL_DISMISS_KEY,
  installMode,
  parseDismissedAt,
  type InstallMode,
} from './install-prompt-logic.ts';

/** Chromium's install event (not in the DOM typings). */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    /** Set by INSTALL_CAPTURE_SCRIPT if the event fires before React hydrates. */
    __pwaInstallEvent?: BeforeInstallPromptEvent | undefined;
  }
}

/**
 * Inline, runs before hydration: Chrome may fire `beforeinstallprompt` very early, before any
 * React effect exists. The event is kept on window and announced with `pwa-install-available`.
 */
export const INSTALL_CAPTURE_SCRIPT = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__pwaInstallEvent=e;window.dispatchEvent(new Event('pwa-install-available'));});`;

export interface InstallLabels {
  title: string;
  body: string;
  install: string;
  later: string;
  iosStep1: string;
  iosStep2: string;
  iosStep3: string;
  iosDone: string;
}

function standalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function readDismissedAt(): number | null {
  try {
    return parseDismissedAt(localStorage.getItem(INSTALL_DISMISS_KEY));
  } catch {
    return null; // storage blocked (private mode): ask at most once per page load
  }
}

/** Bottom sheet inviting the visitor to install the app (home screen icon, offline shell, push). */
export function InstallPrompt({ labels }: { labels: InstallLabels }) {
  const pathname = usePathname();
  const [mode, setMode] = useState<InstallMode | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const evaluate = () => {
      const next = installMode({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
        standalone: standalone(),
        pathname,
        canPrompt: window.__pwaInstallEvent !== undefined,
        dismissedAt: readDismissedAt(),
        now: Date.now(),
      });
      window.clearTimeout(timer);
      if (next === null) setMode(null);
      else {
        timer = window.setTimeout(() => {
          setMode(next);
        }, INSTALL_DELAY_MS);
      }
    };
    const installed = () => {
      window.__pwaInstallEvent = undefined;
      setMode(null);
    };
    evaluate();
    window.addEventListener('pwa-install-available', evaluate);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pwa-install-available', evaluate);
      window.removeEventListener('appinstalled', installed);
    };
  }, [pathname]);

  if (mode === null) return null;

  const later = () => {
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
    } catch {
      // storage blocked: the sheet simply closes for this page load
    }
    setMode(null);
  };

  const install = async () => {
    const event = window.__pwaInstallEvent;
    if (!event) return;
    await event.prompt();
    const { outcome } = await event.userChoice;
    window.__pwaInstallEvent = undefined; // an install event can be used only once
    if (outcome === 'dismissed') later();
    else setMode(null);
  };

  return (
    <div className="install-sheet" role="dialog" aria-modal="false" aria-labelledby="install-title">
      <img
        className="install-sheet__icon"
        src="/icons/icon-192.png"
        alt=""
        width={48}
        height={48}
      />
      <div className="install-sheet__content">
        <h2 id="install-title" className="install-sheet__title">
          {labels.title}
        </h2>
        {mode === 'native' ? (
          <p className="install-sheet__body">{labels.body}</p>
        ) : (
          <ol className="install-steps">
            <li>{labels.iosStep1}</li>
            <li>{labels.iosStep2}</li>
            <li>{labels.iosStep3}</li>
          </ol>
        )}
        <div className="install-sheet__actions">
          {mode === 'native' ? (
            <>
              <button type="button" className="button" onClick={() => void install()}>
                {labels.install}
              </button>
              <button type="button" className="button button--ghost" onClick={later}>
                {labels.later}
              </button>
            </>
          ) : (
            <button type="button" className="button button--ghost" onClick={later}>
              {labels.iosDone}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
