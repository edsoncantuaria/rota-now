import { ArrowRight, Download } from 'lucide-react';
import { useEffect } from 'react';
import { useI18n, type Key } from '../i18n';
import { Demo } from '../landing/Demo';
import { useConfig } from '../lib/config';
import { formatMoney } from '../lib/format';
import { onLink } from '../lib/router';
import { Timeline } from '../planner/Timeline';
import { buttonClass, LanguagePicker, Logo, ThemeToggle } from '../ui/base';
import type { PlanStop } from '../lib/types';

const FEATURES = ['map', 'routes', 'track', 'pod', 'app', 'chat'] as const;

function sampleStops(): PlanStop[] {
  const base = new Date().setHours(9, 0, 0, 0);
  const stop = (
    order: number,
    type: PlanStop['type'],
    label: string,
    minute: number,
    extra: Partial<PlanStop> = {},
  ): PlanStop => ({
    order,
    type,
    id: `${order}`,
    label,
    lat: 0,
    lng: 0,
    serviceMinutes: 3,
    eta: base + minute * 60_000,
    serviceStart: base + minute * 60_000,
    waitMs: 0,
    marginMin: null,
    feasible: true,
    reason: '',
    legDistanceM: 0,
    legDurationS: 0,
    ...extra,
  });
  return [
    stop(1, 'start', 'R. do Lavradio, 120', 0),
    stop(2, 'pickup', 'Padaria Vila Nova', 6, {
      waitMs: 9 * 60_000,
      readyFrom: base + 15 * 60_000,
    }),
    stop(3, 'pickup', 'Farmácia Beira-Rio', 27),
    stop(4, 'dropoff', 'R. do Ouvidor, 120', 38, { dueBy: base + 50 * 60_000, marginMin: 12 }),
    stop(5, 'dropoff', 'R. do Catete, 200', 52, {
      dueBy: base + 45 * 60_000,
      marginMin: -7,
      feasible: false,
    }),
  ];
}

export default function Landing() {
  const { t, locale } = useI18n();
  const config = useConfig();

  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [config]);

  const nav: [string, Key][] = [
    ['#product', 'landing.nav.product'],
    ['#planner', 'landing.nav.planner'],
    ['#pricing', 'landing.nav.pricing'],
    ['#courier-app', 'landing.nav.app'],
  ];
  const wrap = 'mx-auto w-full max-w-[1240px] px-5 md:px-8';

  return (
    <div>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sheet focus:p-3"
      >
        {t('landing.nav.product')}
      </a>
      <header className="border-b border-line">
        <div className={`${wrap} flex flex-wrap items-center gap-x-6 gap-y-1 py-3`}>
          <Logo />
          <nav
            aria-label="RotaNow"
            className="order-last flex w-full gap-4 overflow-x-auto lg:order-none lg:w-auto"
          >
            {nav.map(([href, key]) => (
              <a
                key={href}
                href={href}
                className="inline-flex min-h-10 items-center text-[13px] font-semibold whitespace-nowrap text-soft hover:text-ink"
              >
                {t(key)}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <LanguagePicker className="hidden sm:flex" />
            <ThemeToggle />
            <a className={buttonClass('quiet')} href="/login" onClick={onLink}>
              {t('auth.signIn')}
            </a>
          </div>
          <LanguagePicker className="w-full justify-end sm:hidden" />
        </div>
      </header>

      <main id="main">
        <section className={`${wrap} grid gap-x-8 pt-12 pb-10 md:pt-20 lg:grid-cols-[180px_1fr]`}>
          <aside className="eyebrow mb-4 flex gap-4 lg:flex-col lg:gap-1 lg:border-r lg:border-line">
            <span>{t('landing.eyebrow')}</span>
            <span>22.9068° S</span>
            <span>43.1729° W</span>
          </aside>
          <div className="anim-rise">
            <h1 className="max-w-[15ch] text-[44px] leading-[0.98] font-bold tracking-[-0.035em] md:text-[76px]">
              {t('landing.title')}
            </h1>
            <div className="mt-7 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <p className="max-w-[52ch] text-base text-soft md:text-lg">{t('landing.lead')}</p>
              <div className="flex shrink-0 flex-wrap gap-2">
                <a className={buttonClass('primary', '!min-h-11')} href="/app">
                  {t('landing.open')}
                  <ArrowRight size={16} />
                </a>
                <a
                  className={buttonClass('outline', '!min-h-11')}
                  href="/register"
                  onClick={onLink}
                >
                  {t('landing.create')}
                </a>
              </div>
            </div>
          </div>
        </section>

        <div className={wrap}>
          <Demo />
        </div>

        <section id="product" className={`${wrap} pt-24`}>
          <h2 className="mb-8 text-3xl font-bold tracking-tight md:text-4xl">
            {t('landing.features')}
          </h2>
          <ol className="border-t border-ink">
            {FEATURES.map((id, index) => (
              <li
                key={id}
                className="grid gap-x-8 gap-y-2 border-b border-line py-6 md:grid-cols-[64px_minmax(0,1fr)_minmax(0,1.4fr)]"
              >
                <span className="num text-sm text-route">{String(index + 1).padStart(2, '0')}</span>
                <h3 className="text-xl font-bold">{t(`landing.f.${id}.t`)}</h3>
                <p className="max-w-[60ch] text-soft">{t(`landing.f.${id}.d`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="planner" className={`${wrap} grid gap-10 pt-24 lg:grid-cols-[1.1fr_0.9fr]`}>
          <div>
            <h2 className="max-w-[14ch] text-3xl font-bold tracking-tight md:text-5xl">
              {t('landing.planner.title')}
            </h2>
            <p className="mt-5 max-w-[52ch] text-base text-soft">{t('landing.planner.text')}</p>
          </div>
          <div className="ticks border border-line bg-sheet p-5">
            <p className="eyebrow mb-4">{t('landing.planner.sample')}</p>
            <Timeline stops={sampleStops()} />
          </div>
        </section>

        <section id="pricing" className={`${wrap} pt-24`}>
          <h2 className="mb-8 text-3xl font-bold tracking-tight md:text-4xl">
            {t('landing.pricing.title')}
          </h2>
          <div className="grid border-y border-ink md:grid-cols-2">
            <div className="py-7 md:border-r md:border-line md:pr-8">
              <h3 className="text-xl font-bold">{t('landing.pricing.self.t')}</h3>
              <p className="num mt-2 text-3xl font-bold">{t('landing.pricing.self.p')}</p>
              <p className="mt-3 max-w-[52ch] text-soft">{t('landing.pricing.self.d')}</p>
              <a className={buttonClass('outline', 'mt-5')} href="/register" onClick={onLink}>
                {t('landing.create')}
              </a>
            </div>
            <div className="border-t border-line py-7 md:border-t-0 md:pl-8">
              <h3 className="text-xl font-bold">{t('landing.pricing.hosted.t')}</h3>
              {config?.subscription ? (
                <p className="num mt-2 text-3xl font-bold">
                  {formatMoney(
                    config.subscription.priceCents,
                    config.subscription.currency,
                    locale,
                  )}{' '}
                  <span className="text-sm font-normal text-soft">
                    {t('landing.pricing.perMonth')}
                  </span>
                </p>
              ) : (
                <p className="mt-2 text-xl font-semibold text-soft">{t('landing.pricing.off')}</p>
              )}
              <p className="mt-3 max-w-[52ch] text-soft">{t('landing.pricing.hosted.d')}</p>
              {config?.subscription && (
                <a className={buttonClass('primary', 'mt-5')} href="/app">
                  {t('landing.open')}
                </a>
              )}
            </div>
          </div>
        </section>

        <section id="courier-app" className={`${wrap} py-24`}>
          <div className="ticks flex flex-col gap-5 border border-line bg-sheet p-7 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-bold">{t('landing.app.title')}</h2>
              <p className="mt-1 text-soft">{t('landing.app.text')}</p>
            </div>
            {config?.courierAppUrl ? (
              <a
                className={buttonClass('primary', '!min-h-11')}
                href={config.courierAppUrl}
                rel="noreferrer"
              >
                <Download size={16} />
                {t('landing.app.download')}
              </a>
            ) : (
              <p className="max-w-[36ch] text-sm text-soft">{t('landing.app.ask')}</p>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className={`${wrap} flex flex-wrap items-center justify-between gap-3 py-6`}>
          <Logo />
          <p className="text-xs text-soft">{t('landing.footer')}</p>
          <a
            className="inline-flex min-h-10 items-center text-[13px] font-semibold"
            href="/login"
            onClick={onLink}
          >
            {t('auth.signIn')}
          </a>
        </div>
      </footer>
    </div>
  );
}
