import type { Locale } from '@pronostics/shared';
import en from '../../messages/privacy.en.json' with { type: 'json' };
import fr from '../../messages/privacy.fr.json' with { type: 'json' };

interface PolicySection {
  title: string;
  body?: string[];
  list?: string[];
  after?: string[];
}

/** Privacy policy (Q-09). The publisher and contact come from LEGAL_PUBLISHER / LEGAL_CONTACT. */
export function PrivacyPolicy({
  locale,
  publisher,
  contact,
}: {
  locale: Locale;
  publisher: string | undefined;
  contact: string | undefined;
}) {
  const policy = locale === 'en' ? en : fr;
  const sections: PolicySection[] = policy.sections;
  const fill = (text: string) => {
    if (text === '{publisher}') {
      return publisher ? policy.publisher.replace('{name}', publisher) : policy.publisherMissing;
    }
    if (text === '{contact}') {
      return contact ? policy.contact.replace('{contact}', contact) : policy.contactMissing;
    }
    return text;
  };
  const paragraphs = (texts: string[] | undefined) =>
    texts?.map((text) => <p key={text}>{fill(text)}</p>);
  return (
    <article className="panel legal">
      <p className="tip__meta">{policy.updated}</p>
      {paragraphs(policy.intro)}
      {sections.map((section) => (
        <section key={section.title}>
          <h2>{section.title}</h2>
          {paragraphs(section.body)}
          {section.list ? (
            <ul>
              {section.list.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
          {paragraphs(section.after)}
        </section>
      ))}
    </article>
  );
}
