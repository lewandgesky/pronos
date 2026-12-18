'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  INSTALL_DELAY_MS,
  INSTALL_KEY,
  INSTALL_MAX_DAYS,
  installMode,
  localDay,
  parseShown,
  recordShown,
  type InstallMode,
  type InstallShown,
} from './install-prompt-logic.ts';

/** Chromium's install event (not in the DOM typings). */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    /** Set by public/pwa-capture.js if the event fires before React hydrates. */
    __pwaInstallEvent?: BeforeInstallPromptEvent | undefined;
  }
}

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

function readShown(): InstallShown | null {
  try {
    return parseShown(localStorage.getItem(INSTALL_KEY));
  } catch {
    return null; // storage blocked (private mode): ask at most once per page load
  }
}

function writeShown(shown: InstallShown): void {
  try {
    localStorage.setItem(INSTALL_KEY, `${String(shown.days)}:${shown.lastDay}`);
  } catch {
    // storage blocked: the sheet simply closes for this page load
  }
}

/** Bottom sheet inviting the visitor to install the app (home screen icon, offline shell, push). */
export function InstallPrompt({ labels }: { labels: InstallLabels }) {
  const pathname = usePathname();
  const [mode, setMode] = useState<InstallMode | null>(null);
  /** On screen and not answered yet: it stays open when the visitor changes page. */
  const open = useRef(false);
  /** Answered during this page load (covers blocked storage). */
  const answered = useRef(false);

  useEffect(() => {
    let timer: number | undefined;
    const evaluate = () => {
      const next = installMode({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
        standalone: standalone(),
        pathname,
        canPrompt: window.__pwaInstallEvent !== undefined,
        shown: open.current ? null : readShown(),
        today: localDay(new Date()),
      });
      window.clearTimeout(timer);
      if (next === null || answered.current) setMode(null);
      else if (open.current) setMode(next);
      else {
        timer = window.setTimeout(() => {
          open.current = true;
          writeShown(recordShown(readShown(), localDay(new Date())));
          setMode(next);
        }, INSTALL_DELAY_MS);
      }
    };
    const installed = () => {
      window.__pwaInstallEvent = undefined;
      open.current = false;
      answered.current = true;
      writeShown({ days: INSTALL_MAX_DAYS, lastDay: localDay(new Date()) }); // never again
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

  const close = () => {
    open.current = false;
    answered.current = true;
    setMode(null);
  };

  const install = async () => {
    const event = window.__pwaInstallEvent;
    if (!event) return;
    await event.prompt();
    await event.userChoice;
    window.__pwaInstallEvent = undefined; // an install event can be used only once
    close(); // refused: the sheet comes back tomorrow; accepted: `appinstalled` ends it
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
              <button type="button" className="button button--ghost" onClick={close}>
                {labels.later}
              </button>
            </>
          ) : (
            <button type="button" className="button button--ghost" onClick={close}>
              {labels.iosDone}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
