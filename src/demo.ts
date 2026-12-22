/** Public, single-tenant demo deployment: Durable Object SQLite, automatic seed and reset. */
export const DEMO_EMAIL = 'demo@rotanow.test';
export const DEMO_DB_NAME = 'main';

export const isDemo = (env: { SEED_DEMO?: string }): boolean => env.SEED_DEMO === '1';

export const isDemoAccount = (
  env: { SEED_DEMO?: string },
  email: string | null | undefined,
): boolean => isDemo(env) && email === DEMO_EMAIL;
