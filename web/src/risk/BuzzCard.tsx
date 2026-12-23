/* Recent web mentions of the destination's area. Reading material only: it changes no route. */
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';

interface Mention {
  summary: string;
  url: string;
  source: string;
  publishedAt: number;
}

interface Answer {
  enabled: boolean;
  status?: 'ok' | 'budget_exhausted' | 'unavailable';
  place?: string;
  checkedAt?: number | null;
  items?: Mention[];
}

const UNAVAILABLE: Answer = { enabled: true, status: 'unavailable' };

export function BuzzCard({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const { t } = useI18n();
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    let current = true;
    setAnswer(null);
    const query = new URLSearchParams({ lat: String(lat), lng: String(lng), label });
    api<Answer>(`/api/risk/buzz?${query}`).then(
      (value) => current && setAnswer(value),
      () => current && setAnswer(UNAVAILABLE),
    );
    return () => {
      current = false;
    };
  }, [lat, lng, label]);

  return (
    <section className="rounded-[3px] border border-line p-2.5 text-xs" data-testid="buzz-card">
      <h3 className="text-[13px] font-semibold">
        {t('risk.buzz.title')}
        {answer?.place && <span className="font-normal text-soft"> · {answer.place}</span>}
      </h3>
      <p className="eyebrow mt-0.5">{t('risk.buzz.unverified')}</p>
      <BuzzBody answer={answer} />
    </section>
  );
}

function BuzzBody({ answer }: { answer: Answer | null }) {
  const { t, locale } = useI18n();
  const note = (text: string) => <p className="mt-1.5 text-soft">{text}</p>;
  if (!answer) return note(t('risk.buzz.loading'));
  if (!answer.enabled) return note(t('risk.buzz.noKey'));
  if (answer.status === 'budget_exhausted') return note(t('risk.buzz.budget'));
  if (answer.status !== 'ok') return note(t('risk.buzz.unavailable'));
  const items = answer.items ?? [];
  return (
    <>
      {items.length === 0 && note(t('risk.buzz.empty'))}
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {items.map((item) => (
          <li key={item.url}>
            <p>{item.summary}</p>
            <p className="text-soft">
              <a className="underline" href={item.url} target="_blank" rel="noopener noreferrer">
                {item.source}
              </a>{' '}
              · {formatDateTime(item.publishedAt, locale)}
            </p>
          </li>
        ))}
      </ul>
      {answer.checkedAt &&
        note(t('risk.buzz.checkedAt', { time: formatDateTime(answer.checkedAt, locale) }))}
    </>
  );
}
