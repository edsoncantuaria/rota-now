import { useI18n } from '../i18n';
import { onLink } from '../lib/router';
import { buttonClass, Logo } from '../ui/base';

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <p className="num text-6xl font-bold text-soft" aria-hidden="true">
        404
      </p>
      <h1 className="text-2xl font-bold">{t('notFound.title')}</h1>
      <a className={buttonClass('primary')} href="/" onClick={onLink}>
        {t('notFound.home')}
      </a>
    </main>
  );
}
