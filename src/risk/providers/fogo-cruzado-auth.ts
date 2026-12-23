/*
 * Fogo Cruzado session: a JWT from /auth/login, renewed through /auth/refresh with the current
 * token; the e-mail and password are used again only when the refresh does not work.
 */
import type { Env } from '../../env';
import { RateLimitError, timedFetch } from '../http';
import type { ProviderContext } from './provider';

export const FOGOCRUZADO_BASE_URL = 'https://api-service.fogocruzado.org.br/api/v2';
const SOURCE = 'Fogo Cruzado';
/** With the runtime's default agent the API answers 200 with an empty object. */
export const USER_AGENT = 'RotaNow/1.0 (+https://rotanow.edsondev.com.br)';
const EXPIRY_MARGIN_MS = 60_000;

export const baseUrl = (env: Env): string =>
  (env.FOGOCRUZADO_BASE_URL || FOGOCRUZADO_BASE_URL).replace(/\/+$/, '');

interface Token {
  key: string;
  value: string;
  expiresAt: number;
}
let cached: Token | null = null;

export const forgetToken = (): void => {
  cached = null;
};

/** Not worth repeating for the next state: the account itself is refused. */
export class CredentialsError extends Error {}

const keyOf = (env: Env): string => `${baseUrl(env)}|${env.FOGO_CRUZADO_EMAIL}`;

async function readToken(ctx: ProviderContext, response: Response): Promise<string> {
  const { data } = (await response.json()) as {
    data?: { accessToken?: string; expiresIn?: number };
  };
  if (!data?.accessToken) throw new Error('Fogo Cruzado answered without a token');
  cached = {
    key: keyOf(ctx.env),
    value: data.accessToken,
    expiresAt: ctx.now + (data.expiresIn ?? 3600) * 1000,
  };
  return data.accessToken;
}

async function login(ctx: ProviderContext): Promise<string> {
  const response = await timedFetch(ctx, SOURCE, `${baseUrl(ctx.env)}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT },
    body: JSON.stringify({
      email: ctx.env.FOGO_CRUZADO_EMAIL,
      password: ctx.env.FOGO_CRUZADO_PASSWORD,
    }),
  });
  if (!response.ok) throw new CredentialsError(`Fogo Cruzado login answered ${response.status}`);
  return readToken(ctx, response);
}

/** The renewed token, or null when only a new login can help. */
async function refresh(ctx: ProviderContext, current: string): Promise<string | null> {
  try {
    const response = await timedFetch(ctx, SOURCE, `${baseUrl(ctx.env)}/auth/refresh`, {
      method: 'POST',
      headers: { authorization: `Bearer ${current}`, 'user-agent': USER_AGENT },
    });
    return response.ok ? await readToken(ctx, response) : null;
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    console.warn('Fogo Cruzado refresh failed, signing in again', error);
    return null;
  }
}

/** `rejected` means the server refused the current token although it looked valid. */
async function accessToken(ctx: ProviderContext, rejected: boolean): Promise<string> {
  const mine = cached?.key === keyOf(ctx.env) ? cached : null;
  if (!mine) return login(ctx);
  if (!rejected && mine.expiresAt > ctx.now + EXPIRY_MARGIN_MS) return mine.value;
  return (await refresh(ctx, mine.value)) ?? login(ctx);
}

/** An authenticated GET: renews on 401, then signs in from scratch, then gives up. */
export async function fogoGet(ctx: ProviderContext, path: string): Promise<unknown> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt === 2) forgetToken();
    const token = await accessToken(ctx, attempt === 1);
    const response = await timedFetch(ctx, SOURCE, `${baseUrl(ctx.env)}${path}`, {
      headers: { authorization: `Bearer ${token}`, 'user-agent': USER_AGENT },
    });
    if (response.status === 401) continue;
    if (!response.ok) throw new Error(`Fogo Cruzado answered ${response.status}`);
    return response.json();
  }
  throw new CredentialsError('Fogo Cruzado rejected the credentials');
}
