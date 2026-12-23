import { ImageUp, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { LOGO_TYPES, LogoError, convertLogo } from '../lib/zplLogo';
import { Button, Field, Input, cx } from '../ui/base';
import { useFeedback } from '../ui/overlay';

const PATH = '/api/settings/label-branding';
const NAME_MAX = 30;

interface Branding {
  companyName: string;
  includeLogo: boolean;
  logo: { dataUrl: string } | null;
}

function useBranding(onChanged: () => void) {
  const { t, errorText } = useI18n();
  const { toast } = useFeedback();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const show = (next: Branding) => {
    setBranding(next);
    setName(next.companyName);
  };
  useEffect(() => {
    api<{ branding: Branding }>(PATH).then(
      (res) => show(res.branding),
      (error) => setProblem(errorText(error)),
    );
  }, []);

  const change = async (request: () => Promise<{ branding: Branding }>) => {
    setBusy(true);
    setProblem('');
    try {
      show((await request()).branding);
      onChanged();
      toast(t('logo.saved'));
    } catch (error) {
      setProblem(error instanceof LogoError ? t(`logo.error.${error.problem}`) : errorText(error));
    } finally {
      setBusy(false);
    }
  };
  const put = (body: object) => api<{ branding: Branding }>(PATH, { method: 'PUT', body });

  return {
    branding,
    name,
    setName,
    busy,
    problem,
    upload: (file: File) => change(async () => put(await convertLogo(file))),
    include: (includeLogo: boolean) => change(() => put({ includeLogo })),
    rename: () => change(() => put({ companyName: name.trim() })),
    remove: () => change(() => api(PATH, { method: 'DELETE' })),
  };
}

function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-10 items-center justify-between gap-3 text-left text-[13px] font-semibold disabled:opacity-45"
    >
      {label}
      <span
        aria-hidden="true"
        className={cx(
          'flex h-5 w-9 shrink-0 rounded-full border p-0.5',
          checked ? 'justify-end border-route bg-route' : 'border-line bg-wash',
        )}
      >
        <span className={cx('size-3.5 rounded-full', checked ? 'bg-route-ink' : 'bg-soft')} />
      </span>
    </button>
  );
}

/** Company logo and name of the labels; everyone sees it, `canEdit` changes it. */
export function LogoSection({ canEdit, onChanged }: { canEdit: boolean; onChanged: () => void }) {
  const { t } = useI18n();
  const { confirm } = useFeedback();
  const picker = useRef<HTMLInputElement>(null);
  const state = useBranding(onChanged);
  const { branding, busy, name } = state;
  const logo = branding?.logo ?? null;

  const askRemove = async () => {
    const yes = await confirm({
      title: t('logo.removeTitle'),
      text: t('logo.removeText'),
      confirm: t('logo.remove'),
    });
    if (yes) await state.remove();
  };

  return (
    <section
      className="flex flex-col gap-2 border-t border-line pt-3"
      aria-label={t('logo.title')}
      data-testid="logo-section"
    >
      <p className="eyebrow">{t('logo.title')}</p>
      {logo ? (
        <div className="grid h-16 place-items-center rounded-[3px] border border-line bg-white p-2">
          <img
            src={logo.dataUrl}
            alt={t('logo.alt')}
            className="max-h-12 max-w-full object-contain"
          />
        </div>
      ) : (
        <p className="text-xs text-soft">{branding ? t('logo.empty') : t('common.loading')}</p>
      )}
      {canEdit && branding && (
        <>
          <input
            ref={picker}
            type="file"
            accept={LOGO_TYPES.join(',')}
            className="hidden"
            data-testid="logo-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void state.upload(file);
            }}
          />
          <div className="flex flex-wrap gap-1.5">
            <Button disabled={busy} onClick={() => picker.current?.click()}>
              <ImageUp size={16} />
              {logo ? t('logo.replace') : t('logo.upload')}
            </Button>
            {logo && (
              <Button variant="quiet" disabled={busy} onClick={() => void askRemove()}>
                <Trash2 size={16} />
                {t('logo.remove')}
              </Button>
            )}
          </div>
          <p className="text-xs text-soft">{t('logo.hint')}</p>
          {logo && (
            <Switch
              label={t('logo.include')}
              checked={branding.includeLogo}
              disabled={busy}
              onChange={(next) => void state.include(next)}
            />
          )}
          <form
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void state.rename();
            }}
          >
            <Field label={t('logo.name')}>
              {(f) => (
                <Input
                  {...f}
                  maxLength={NAME_MAX}
                  placeholder="RotaNow"
                  value={name}
                  onChange={(e) => state.setName(e.target.value)}
                />
              )}
            </Field>
            {name.trim() !== branding.companyName && (
              <Button type="submit" disabled={busy}>
                {t('logo.saveName')}
              </Button>
            )}
          </form>
        </>
      )}
      {state.problem && (
        <p role="alert" className="text-xs text-danger">
          {state.problem}
        </p>
      )}
    </section>
  );
}
