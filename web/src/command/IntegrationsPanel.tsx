import { Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { WEBHOOK_EVENTS } from '../../../src/domain/webhook-events';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Button, CopyButton, Field, IconButton, Input } from '../ui/base';
import { Drawer, Section, useFeedback, LoadFailed } from '../ui/overlay';

interface Delivery {
  id: string;
  event: string;
  status: 'pending' | 'ok' | 'failed';
  attempts: number;
  responseStatus: number | null;
  createdAt: number;
}
interface Endpoint {
  id: string;
  url: string;
  events: string[];
  deliveries: Delivery[];
}
type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** Signed webhooks: the company's own system is told about every order change. */
export function IntegrationsPanel({ admin, onClose }: { admin: boolean; onClose: () => void }) {
  const { t, locale, errorText } = useI18n();
  const { toast, confirm } = useFeedback();
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>([...WEBHOOK_EVENTS]);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  const load = useCallback(async () => {
    const res = await api<{ endpoints: Endpoint[] }>('/api/integrations/webhooks');
    setEndpoints(res.endpoints);
    setFailure('');
  }, []);
  const reload = () => void load().catch((error) => setFailure(errorText(error)));

  useEffect(() => {
    if (admin) reload();
  }, [admin]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (!admin)
    return (
      <Drawer title={t('webhook.title')} onClose={onClose}>
        <p className="p-4 text-soft">{t('webhook.adminOnly')}</p>
      </Drawer>
    );

  return (
    <Drawer title={t('webhook.title')} onClose={onClose}>
      <Section title={t('webhook.add')}>
        <p className="mb-2 text-soft">{t('webhook.intro')}</p>
        <form
          className="flex flex-col gap-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const created = await api<{ secret: string }>('/api/integrations/webhooks', {
                body: { url: url.trim(), events },
              });
              setSecret(created.secret);
              setUrl('');
            });
          }}
        >
          <Field label={t('webhook.url')}>
            {(f) => (
              <Input
                {...f}
                type="url"
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            )}
          </Field>
          <fieldset>
            <legend className="text-xs font-semibold text-soft">{t('webhook.events')}</legend>
            <div className="mt-1 flex flex-wrap gap-1">
              {WEBHOOK_EVENTS.map((event) => (
                <Button
                  key={event}
                  aria-pressed={events.includes(event)}
                  className="!min-h-8 !px-2 !text-xs aria-pressed:!border-ink aria-pressed:!bg-wash"
                  onClick={() =>
                    setEvents((current) =>
                      current.includes(event)
                        ? current.filter((other) => other !== event)
                        : [...current, event],
                    )
                  }
                >
                  {t(`webhook.event.${event}`)}
                </Button>
              ))}
            </div>
          </fieldset>
          <Button variant="primary" type="submit" disabled={busy || !url.trim() || !events.length}>
            {t('webhook.save')}
          </Button>
        </form>
        {secret && (
          <div className="mt-3 rounded-[3px] border border-route p-2" data-testid="webhook-secret">
            <p className="text-xs font-semibold">{t('webhook.secretOnce')}</p>
            <p className="num my-1 text-xs break-all">{secret}</p>
            <CopyButton value={secret} label={t('common.copy')} />
          </div>
        )}
      </Section>
      {failure && <LoadFailed message={failure} onRetry={reload} />}
      <ul className="stagger divide-y divide-line">
        {endpoints?.length === 0 && <li className="p-4 text-soft">{t('webhook.empty')}</li>}
        {endpoints?.map((endpoint) => (
          <li key={endpoint.id} className="px-4 py-3" data-testid="webhook-endpoint">
            <div className="flex items-start gap-1">
              <p className="num min-w-0 flex-1 text-xs break-all">{endpoint.url}</p>
              <IconButton
                label={t('webhook.test')}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const res = await api<{ delivered: boolean }>(
                      `/api/integrations/webhooks/${endpoint.id}/test`,
                      { method: 'POST' },
                    );
                    toast(
                      t(res.delivered ? 'webhook.testOk' : 'webhook.testFailed'),
                      res.delivered ? undefined : 'bad',
                    );
                  })
                }
              >
                <Send size={16} />
              </IconButton>
              <IconButton
                label={t('common.remove')}
                disabled={busy}
                onClick={async () => {
                  const yes = await confirm({
                    title: t('webhook.removeTitle'),
                    text: t('webhook.removeText'),
                    confirm: t('common.remove'),
                    cancel: t('common.cancel'),
                  });
                  if (yes)
                    await run(() =>
                      api(`/api/integrations/webhooks/${endpoint.id}`, { method: 'DELETE' }),
                    );
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </div>
            <p className="text-xs text-soft">
              {endpoint.events.map((id) => t(`webhook.event.${id as WebhookEvent}`)).join(' · ')}
            </p>
            {endpoint.deliveries.length > 0 && (
              <ul className="mt-2 flex flex-col gap-0.5 text-xs">
                {endpoint.deliveries.map((delivery) => (
                  <li key={delivery.id} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {delivery.event === 'ping'
                        ? t('webhook.ping')
                        : t(`webhook.event.${delivery.event as WebhookEvent}`)}
                    </span>
                    <span className={delivery.status === 'failed' ? 'text-danger' : 'text-soft'}>
                      {t(`webhook.status.${delivery.status}`)}
                      {delivery.responseStatus ? ` (${delivery.responseStatus})` : ''} ·{' '}
                      {formatDateTime(delivery.createdAt, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Drawer>
  );
}
