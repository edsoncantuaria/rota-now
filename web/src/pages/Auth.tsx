import { useEffect, useState, type FormEvent } from 'react';
import routes from '../demo/routes.json';
import { useI18n } from '../i18n';
import { api, ApiError } from '../lib/api';
import { useConfig } from '../lib/config';
import { navigate, onLink } from '../lib/router';
import { RouteSheet } from '../landing/RouteSheet';
import { Button, Field, Input, LanguagePicker, Logo, PasswordInput, ThemeToggle } from '../ui/base';

export type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

const nextPath = (): string => {
  const next = new URLSearchParams(location.search).get('next');
  return next && /^\/app(\?|\/|$)/.test(next) ? next : '/app';
};

export default function Auth({ mode }: { mode: AuthMode }) {
  const { t, errorText } = useI18n();
  const config = useConfig();
  const [values, setValues] = useState({ business: '', name: '', email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const token = new URLSearchParams(location.search).get('reset') ?? '';

  useEffect(() => {
    setErrors({});
    setProblem('');
    setNotice(new URLSearchParams(location.search).has('changed') ? t('auth.passwordChanged') : '');
  }, [mode]);

  useEffect(() => {
    if (mode === 'login' || mode === 'register')
      api<{ signedIn: boolean }>('/api/auth/session').then(
        (s) => s.signedIn && location.assign(nextPath()),
        () => undefined,
      );
  }, []);

  const bind = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (mode === 'register') {
      if (values.business.trim().length < 2) next.business = t('auth.field.invalid');
      if (values.name.trim().length < 2) next.name = t('auth.field.invalid');
    }
    if (mode !== 'reset' && !/^\S+@\S+\.\S+$/.test(values.email.trim()))
      next.email = t('auth.field.invalid');
    if ((mode === 'register' || mode === 'reset') && values.password.length < 8)
      next.password = t('auth.field.password_short');
    if (mode === 'login' && !values.password) next.password = t('auth.field.invalid');
    setErrors(next);
    setProblem('');
    setNotice('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      if (mode === 'login') {
        await api('/api/auth/login', { body: { email: values.email, password: values.password } });
        location.assign(nextPath());
      } else if (mode === 'register') {
        await api('/api/auth/register', { body: values });
        location.assign('/app');
      } else if (mode === 'forgot') {
        await api('/api/auth/forgot', { body: { email: values.email } });
        setNotice(t('auth.linkSent'));
      } else {
        await api('/api/auth/reset', { body: { token, password: values.password } });
        navigate('/login?changed=1', true);
      }
    } catch (error) {
      if (error instanceof ApiError && error.details.length)
        setErrors(Object.fromEntries(error.details.map((d) => [d.field, t('auth.field.invalid')])));
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const enterDemo = async () => {
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      await api('/api/auth/demo', { method: 'POST' });
      location.assign(nextPath());
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const title = t(
    mode === 'login'
      ? 'auth.signInTitle'
      : mode === 'register'
        ? 'auth.registerTitle'
        : 'auth.forgotTitle',
  );
  const lead = t(
    mode === 'login'
      ? 'auth.signInLead'
      : mode === 'register'
        ? 'auth.registerLead'
        : 'auth.forgotLead',
  );
  const action = t(
    mode === 'login'
      ? 'auth.signIn'
      : mode === 'register'
        ? 'auth.register'
        : mode === 'forgot'
          ? 'auth.sendLink'
          : 'auth.savePassword',
  );
  const link = (href: string, label: string) => (
    <a
      className="inline-flex min-h-10 items-center font-semibold underline underline-offset-4"
      href={href}
      onClick={onLink}
    >
      {label}
    </a>
  );

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.15fr)_minmax(420px,0.85fr)]">
      <aside aria-hidden="true" className="relative hidden border-r border-line lg:block">
        <RouteSheet path={routes.optimized.coordinates as [number, number][]} />
        <p className="eyebrow absolute bottom-6 left-8">
          22.9068° S · 43.1729° W — {t('auth.sheetCaption')}
        </p>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-2 px-5 py-4">
          <Logo />
          <div className="flex items-center">
            <LanguagePicker />
            <ThemeToggle />
          </div>
        </header>
        <main className="anim-rise m-auto w-full max-w-sm px-5 py-8">
          <h1 className="text-[34px] leading-[1.08] font-bold tracking-tight">{title}</h1>
          <p className="mt-2 mb-6 text-soft">{lead}</p>
          {mode === 'login' && config?.demo && (
            <div className="mb-5">
              <Button
                variant="outline"
                disabled={busy}
                onClick={enterDemo}
                className="w-full !min-h-11"
              >
                {t('auth.demo')}
              </Button>
            </div>
          )}
          {notice && (
            <p role="status" className="mb-4 rounded-[3px] border border-route p-3 text-route">
              {notice}
            </p>
          )}
          <form noValidate onSubmit={submit} className="flex flex-col gap-3.5">
            {mode === 'register' && (
              <>
                <Field label={t('auth.business')} error={errors.business}>
                  {(f) => <Input {...f} {...bind('business')} autoComplete="organization" />}
                </Field>
                <Field label={t('auth.yourName')} error={errors.name}>
                  {(f) => <Input {...f} {...bind('name')} autoComplete="name" />}
                </Field>
              </>
            )}
            {mode !== 'reset' && (
              <Field label={t('common.email')} error={errors.email}>
                {(f) => <Input {...f} {...bind('email')} type="email" autoComplete="email" />}
              </Field>
            )}
            {mode !== 'forgot' && (
              <Field
                label={t(mode === 'reset' ? 'auth.newPassword' : 'common.password')}
                error={errors.password}
                {...(mode === 'login' ? {} : { hint: t('auth.passwordHint') })}
              >
                {(f) => (
                  <PasswordInput
                    {...f}
                    {...bind('password')}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                )}
              </Field>
            )}
            {problem && (
              <p role="alert" className="text-danger">
                {problem}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={busy} className="mt-1 !min-h-11">
              {action}
            </Button>
          </form>
          <div className="mt-5 flex flex-col items-start border-t border-line pt-3">
            {mode === 'login' && (
              <>
                {link('/forgot', t('auth.forgot'))}
                <p className="flex items-center gap-2 text-soft">
                  {t('auth.noAccount')} {link('/register', t('auth.register'))}
                </p>
              </>
            )}
            {mode === 'register' && (
              <p className="flex items-center gap-2 text-soft">
                {t('auth.hasAccount')} {link('/login', t('auth.signIn'))}
              </p>
            )}
            {(mode === 'forgot' || mode === 'reset') && link('/login', t('common.back'))}
          </div>
        </main>
      </div>
    </div>
  );
}
