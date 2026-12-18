'use client';

import { useEffect, useState } from 'react';
import {
  BACKGROUND_INTERVAL_MS,
  BACKGROUND_KEY,
  nextBackground,
  parseBackground,
  type BackgroundState,
} from './background-logic.ts';

function read(): BackgroundState | null {
  try {
    return parseBackground(sessionStorage.getItem(BACKGROUND_KEY));
  } catch {
    return null;
  }
}

/**
 * Full-screen picture behind the pages (Q-54). Loaded after the page itself, one picture at a time
 * (limited data plans); the previous one stays until the next is ready.
 */
export function BackgroundRotator() {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let cancelled = false;
    let current = read();
    const show = () => {
      current = nextBackground(current, Date.now());
      try {
        sessionStorage.setItem(
          BACKGROUND_KEY,
          `${String(current.picture)}:${String(current.since)}`,
        );
      } catch {
        // storage blocked: the picture is simply drawn again at the next page load
      }
      const url = `/backgrounds/bg-${String(current.picture)}.webp`;
      const image = new Image();
      image.onload = () => {
        if (!cancelled) setSrc(url);
      };
      image.src = url;
      timer = window.setTimeout(show, current.since + BACKGROUND_INTERVAL_MS - Date.now());
    };
    if (document.readyState === 'complete') show();
    else window.addEventListener('load', show, { once: true });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('load', show);
    };
  }, []);

  return src ? <img key={src} className="app-background" src={src} alt="" /> : null;
}
