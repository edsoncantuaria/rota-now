import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { useI18n } from './i18n';
import { useAddress } from './lib/router';
import type { AuthMode } from './pages/Auth';
import { FeedbackProvider } from './ui/overlay';
import './styles.css';

const Landing = lazy(() => import('./pages/Landing'));
const Auth = lazy(() => import('./pages/Auth'));
const Command = lazy(() => import('./pages/Command'));
const Track = lazy(() => import('./pages/Track'));
const NotFound = lazy(() => import('./pages/NotFound'));

function authMode(path: string): AuthMode | null {
  if (path === '/login')
    return new URLSearchParams(location.search).has('reset') ? 'reset' : 'login';
  if (path === '/register') return 'register';
  return path === '/forgot' ? 'forgot' : null;
}

function Screen() {
  const address = useAddress();
  const path = address.split('?')[0]!.replace(/(.)\/+$/, '$1');
  const { t } = useI18n();
  const track = /^\/track\/([^/]+)$/.exec(path);
  document.title = `RotaNow — ${path === '/app' ? t('nav.operation') : track ? t('track.title') : t('landing.eyebrow')}`;
  if (path === '/') return <Landing />;
  if (path === '/app') return <Command />;
  if (track) return <Track token={decodeURIComponent(track[1]!)} />;
  const auth = authMode(path);
  if (auth) return <Auth key={auth} mode={auth} />;
  return <NotFound />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FeedbackProvider>
      <Suspense fallback={null}>
        <Screen />
      </Suspense>
    </FeedbackProvider>
  </StrictMode>,
);
