import type { Metadata } from 'next';
import { translator } from '../../i18n/messages.ts';

export const dynamic = 'force-static';

export const metadata: Metadata = { title: translator('fr')('offline.title') };

/**
 * Offline fallback, precached by the service worker (§11). Static and bilingual on purpose: it
 * must not depend on cookies or the database, and it is served when the network is down.
 */
export default function OfflinePage() {
  const fr = translator('fr');
  const en = translator('en');
  return (
    <main className="app-main">
      <div className="panel offline">
        <h1>{fr('offline.title')}</h1>
        <p>{fr('offline.body')}</p>
        <p lang="en">
          <strong>{en('offline.title')}</strong> — {en('offline.body')}
        </p>
        <a className="button" href="/">
          {fr('offline.retry')} / <span lang="en">{en('offline.retry')}</span>
        </a>
      </div>
    </main>
  );
}
