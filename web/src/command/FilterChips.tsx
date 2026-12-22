import { useI18n } from '../i18n';
import { cx } from '../ui/base';
import { FILTERS, type Filter } from './filters';

/** Order filters of the queue, with the number of loads in each. */
export function FilterChips({
  filter,
  counts,
  onFilter,
}: {
  filter: Filter;
  counts: Record<Filter, number>;
  onFilter: (filter: Filter) => void;
}) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t('bar.filters')}
      className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-1.5"
    >
      {FILTERS.map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={filter === id}
          onClick={() => onFilter(id)}
          className={cx(
            'flex min-h-10 shrink-0 items-center gap-1.5 rounded-[6px] px-2 text-xs font-semibold whitespace-nowrap md:min-h-8',
            filter === id ? 'bg-ink text-paper' : 'text-soft hover:text-ink',
          )}
        >
          {t(`filter.${id}`)}
          <span
            className={cx(
              'num text-[11px]',
              id === 'late' && counts[id] > 0 && filter !== id && 'text-danger',
            )}
          >
            {counts[id]}
          </span>
        </button>
      ))}
    </nav>
  );
}
