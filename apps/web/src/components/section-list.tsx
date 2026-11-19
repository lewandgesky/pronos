import type { SectionDto } from '@pronostics/shared';
import { Icon } from '@pronostics/ui';
import Link from 'next/link';
import type { Translate } from '../i18n/messages.ts';

/** Hub cards (§2): white rounded card, same icon on both sides, centered label. */
export function SectionList({ sections, t }: { sections: SectionDto[]; t: Translate }) {
  return (
    <ul className="card-list">
      {sections.map((section) => {
        const variant = section.kind === 'page' ? 'page' : section.tier;
        return (
          <li key={section.slug}>
            <Link
              href={`/s/${section.slug}`}
              className={`section-card section-card--${variant}`}
              prefetch={false}
            >
              <span className="section-card__icon">
                <Icon name={section.icon} />
              </span>
              <span>
                {section.title}
                {section.locked ? <span className="sr-only"> ({t('hub.locked')})</span> : null}
              </span>
              <span className="section-card__icon">
                <Icon name={section.icon} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
