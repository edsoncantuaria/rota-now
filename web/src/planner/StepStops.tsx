import { ArrowDown, ArrowUp, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { Button, IconButton, Segmented } from '../ui/base';
import { Section } from '../ui/overlay';
import { emptyPlace, newId, type Draft, type Pair, type Single } from './model';
import { PlannerField, type FieldContext } from './PlannerField';
import { StepFooter } from './StepFooter';

type Edit = (change: (d: Draft) => Draft) => void;

/** True once at least one stop (or a whole pair) has a point. */
export const stopsReady = (draft: Draft): boolean =>
  draft.pairs.some((p) => p.pickup.lat !== null && p.dropoff.lat !== null) ||
  draft.singles.some((s) => s.place.lat !== null);

/** One entry of the list: a two-line summary once located, the fields while being filled. */
function Entry({
  title,
  summary,
  done,
  testId,
  onRemove,
  children,
}: {
  title: string;
  /** Each line is a stop: whether it is a pickup, and its address. */
  summary: { pickup: boolean; text: string }[];
  done: boolean;
  testId: 'pair' | 'single';
  onRemove: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  // Entries that arrive empty stay open while they are filled.
  const [open, setOpen] = useState(!done);
  return (
    <li className="anim-rise rounded-[6px] border border-line p-2" data-testid={testId}>
      <div className="flex items-center justify-between gap-1">
        <span className="eyebrow">{title}</span>
        <span className="flex">
          {done && (
            <IconButton
              label={`${t('common.edit')}: ${title}`}
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              <Pencil size={14} />
            </IconButton>
          )}
          <IconButton label={`${t('common.remove')}: ${title}`} onClick={onRemove}>
            <Trash2 size={16} />
          </IconButton>
        </span>
      </div>
      {open || !done ? (
        <div className="flex flex-col gap-2">{children}</div>
      ) : (
        <ul className="text-[13px]">
          {summary.map((line, index) => {
            const Arrow = line.pickup ? ArrowUp : ArrowDown;
            return (
              <li key={index} className="flex items-center gap-1.5">
                <Arrow
                  size={14}
                  className="text-soft"
                  aria-label={t(line.pickup ? 'order.pickup' : 'order.dropoff')}
                />
                <span className="truncate">{line.text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function PairEntry({
  pair,
  index,
  context,
  edit,
}: {
  pair: Pair;
  index: number;
  context: FieldContext;
  edit: Edit;
}) {
  const { t } = useI18n();
  return (
    <Entry
      testId="pair"
      title={t('planner.pair', { n: index + 1 })}
      done={pair.pickup.lat !== null && pair.dropoff.lat !== null && !context.windows}
      summary={[
        { pickup: true, text: pair.pickup.text },
        { pickup: false, text: pair.dropoff.text },
      ]}
      onRemove={() => edit((d) => ({ ...d, pairs: d.pairs.filter((p) => p.id !== pair.id) }))}
    >
      {(['pickup', 'dropoff'] as const).map((side) => (
        <PlannerField
          key={side}
          context={context}
          label={`${t(side === 'pickup' ? 'order.pickup' : 'order.dropoff')} ${index + 1}`}
          place={pair[side]}
          target={side}
          id={pair.id}
          onChange={(place) =>
            edit((d) => ({
              ...d,
              pairs: d.pairs.map((p) => (p.id === pair.id ? { ...p, [side]: place } : p)),
            }))
          }
        />
      ))}
    </Entry>
  );
}

function SingleEntry({
  single,
  index,
  context,
  edit,
}: {
  single: Single;
  index: number;
  context: FieldContext;
  edit: Edit;
}) {
  const { t } = useI18n();
  const change = (next: Partial<Single>) =>
    edit((d) => ({
      ...d,
      singles: d.singles.map((s) => (s.id === single.id ? { ...s, ...next } : s)),
    }));
  const title = `${t('planner.single')} ${index + 1}`;
  return (
    <Entry
      testId="single"
      title={title}
      done={single.place.lat !== null && !context.windows}
      summary={[{ pickup: single.type === 'pickup', text: single.place.text }]}
      onRemove={() => edit((d) => ({ ...d, singles: d.singles.filter((s) => s.id !== single.id) }))}
    >
      <Segmented
        label={t('planner.single')}
        value={single.type}
        onChange={(type) => change({ type })}
        options={[
          { id: 'pickup', label: t('planner.singlePickup') },
          { id: 'dropoff', label: t('planner.singleDropoff') },
        ]}
      />
      <PlannerField
        context={context}
        label={title}
        place={single.place}
        target="single"
        id={single.id}
        onChange={(place) => change({ place })}
      />
    </Entry>
  );
}

export function StepStops({
  draft,
  context,
  edit,
  busy,
  problem,
  onLoadOpen,
  onBack,
  onCalculate,
}: {
  draft: Draft;
  context: FieldContext;
  edit: Edit;
  busy: boolean;
  problem: string;
  onLoadOpen: () => void;
  onBack: () => void;
  onCalculate: () => void;
}) {
  const { t } = useI18n();
  const { picking, onPicking } = context;
  const [onMap, setOnMap] = useState(false);
  const pick = (target: 'new-pair' | 'new-single') =>
    onPicking(picking?.target === target ? null : { target });
  const empty = draft.pairs.length + draft.singles.length === 0;
  const hint = !picking
    ? null
    : picking.target === 'new-pair'
      ? t(picking.id ? 'planner.clickDropoff' : 'planner.clickPickup')
      : t('planner.clickPoint');

  return (
    <div className="anim-step">
      <p className="flex items-start gap-2 border-b border-line px-4 py-2.5 text-[13px]">
        <span className="num grid size-5 shrink-0 place-items-center rounded-[4px] bg-select text-[11px] font-bold text-white">
          A
        </span>
        <span className="min-w-0" data-testid="start-summary">
          {draft.start.text}
          {draft.start.approximate && (
            <span className="block text-xs text-warn-ink">{t('place.approximate')}</span>
          )}
        </span>
      </p>
      <Section title={t('planner.step.stops')}>
        {empty && <p className="mb-2 text-soft">{t('planner.emptyStops')}</p>}
        <ul className="flex flex-col gap-2">
          {draft.pairs.map((pair, index) => (
            <PairEntry key={pair.id} pair={pair} index={index} context={context} edit={edit} />
          ))}
          {draft.singles.map((single, index) => (
            <SingleEntry
              key={single.id}
              single={single}
              index={index}
              context={context}
              edit={edit}
            />
          ))}
        </ul>
        {hint && (
          <p role="status" className="mt-2 rounded-[6px] border border-select p-2 text-[13px]">
            {hint}
          </p>
        )}
        <p className="mt-3 mb-1 text-xs font-semibold text-soft">{t('planner.addHow')}</p>
        <Segmented
          label={t('planner.addHow')}
          value={onMap ? 'map' : 'type'}
          onChange={(mode) => {
            setOnMap(mode === 'map');
            onPicking(null);
          }}
          options={[
            { id: 'type', label: t('place.type') },
            { id: 'map', label: t('place.pickOnMap') },
          ]}
        />
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <Button
            aria-pressed={onMap ? picking?.target === 'new-pair' : undefined}
            onClick={() =>
              onMap
                ? pick('new-pair')
                : edit((d) => ({
                    ...d,
                    pairs: [
                      ...d.pairs,
                      { id: newId(), pickup: emptyPlace(), dropoff: emptyPlace() },
                    ],
                  }))
            }
          >
            <Plus size={16} />
            {t('planner.addPair')}
          </Button>
          <Button
            aria-pressed={onMap ? picking?.target === 'new-single' : undefined}
            onClick={() =>
              onMap
                ? pick('new-single')
                : edit((d) => ({
                    ...d,
                    singles: [...d.singles, { id: newId(), type: 'dropoff', place: emptyPlace() }],
                  }))
            }
          >
            <Plus size={16} />
            {t('planner.addSingle')}
          </Button>
        </div>
        <Button variant="quiet" className="mt-1.5 w-full" onClick={onLoadOpen}>
          <ListPlus size={16} />
          {t('planner.loadOpen')}
        </Button>
      </Section>
      <StepFooter problem={problem}>
        <Button onClick={onBack}>{t('common.back')}</Button>
        <Button
          variant="primary"
          className="flex-1"
          disabled={busy || !stopsReady(draft)}
          onClick={onCalculate}
        >
          {busy ? t('planner.calculating') : t('planner.calculate')}
        </Button>
      </StepFooter>
    </div>
  );
}
