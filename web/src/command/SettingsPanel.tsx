import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { useConfig } from '../lib/config';
import { formatDateTime, formatMoney } from '../lib/format';
import { Button, buttonClass, Field, Input, PasswordInput } from '../ui/base';
import { Drawer, LoadFailed, Modal, Section, useFeedback } from '../ui/overlay';

export function SettingsPanel({ admin, onClose }: { admin: boolean; onClose: () => void }) {
  const { t, locale, errorText } = useI18n();
  const { toast } = useFeedback();
  const config = useConfig();
  const [name, setName] = useState('');
  const [radius, setRadius] = useState('');
  const [plan, setPlan] = useState<{ state: string; paidUntil: number | null } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api<{ settings: { name: string; geofenceRadiusM: number } }>('/api/settings').then(
      (res) => {
        setName(res.settings.name);
        setRadius(String(res.settings.geofenceRadiusM));
        setLoaded(true);
        setFailure('');
      },
      (e) => setFailure(errorText(e)),
    );
  }, [attempt]);

  useEffect(() => {
    if (config?.subscription)
      api<{ state: string; paidUntil: number | null }>('/api/payments/subscription').then(
        setPlan,
        () => undefined,
      );
  }, [config]);

  return (
    <Drawer title={t('settings.title')} onClose={onClose}>
      <Section title={t('settings.title')}>
        {failure && <LoadFailed message={failure} onRetry={() => setAttempt((v) => v + 1)} />}
        <form
          className={loaded ? 'flex flex-col gap-2' : 'hidden'}
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api('/api/settings', {
                method: 'PATCH',
                body: { name, geofenceRadiusM: Number(radius) },
              });
              toast(t('common.saved'));
            } catch (error) {
              toast(errorText(error), 'bad');
            }
          }}
        >
          <Field label={t('settings.business')}>
            {(f) => (
              <Input
                {...f}
                disabled={!admin}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label={t('settings.geofence')}>
            {(f) => (
              <Input
                {...f}
                className="num"
                inputMode="numeric"
                disabled={!admin}
                value={radius}
                onChange={(e) => setRadius(e.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          {admin && <Button type="submit">{t('common.save')}</Button>}
        </form>
      </Section>
      {config?.subscription && (
        <Section title={t('settings.plan')}>
          <p className="mb-2">
            {plan?.state === 'active' && plan.paidUntil
              ? t('settings.planActive', { date: formatDateTime(plan.paidUntil, locale) })
              : t('settings.planInactive')}
          </p>
          {admin && plan?.state !== 'active' && (
            <Button
              onClick={async () => {
                try {
                  const res = await api<{ url: string }>('/api/payments/subscription', {
                    method: 'POST',
                  });
                  location.assign(res.url);
                } catch (error) {
                  toast(errorText(error), 'bad');
                }
              }}
            >
              {t('settings.subscribe', {
                price: formatMoney(
                  config.subscription.priceCents,
                  config.subscription.currency,
                  locale,
                ),
              })}
            </Button>
          )}
        </Section>
      )}
      <Section title={t('settings.data')}>
        <div className="flex flex-wrap gap-2">
          <a className={buttonClass()} href="/api/account/export" download>
            <Download size={15} />
            {t('settings.export')}
          </a>
          {admin && (
            <Button className="!text-danger" onClick={() => setDeleting(true)}>
              {t('settings.delete')}
            </Button>
          )}
        </div>
      </Section>
      {deleting && (
        <Modal
          role="alertdialog"
          title={t('settings.deleteTitle')}
          onClose={() => setDeleting(false)}
          footer={
            <>
              <Button onClick={() => setDeleting(false)}>{t('common.cancel')}</Button>
              <Button variant="danger" type="submit" form="delete-account" disabled={!password}>
                {t('settings.delete')}
              </Button>
            </>
          }
        >
          <p className="mb-3 text-soft">{t('settings.deleteText')}</p>
          <form
            id="delete-account"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api('/api/account/delete', { body: { password } });
                location.assign('/');
              } catch (error) {
                setProblem(errorText(error));
              }
            }}
          >
            <Field label={t('common.password')} error={problem || undefined}>
              {(f) => (
                <PasswordInput
                  {...f}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
          </form>
        </Modal>
      )}
    </Drawer>
  );
}
