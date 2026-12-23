/* HTTP side of a central route change: applied at once, or accepted for the driver to decide. */
import type { Context } from 'hono';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import type { ChangeContext, ChangeError, ChangeOutcome } from '../services/route-changes';

const ERROR_STATUS: Record<ChangeError, 400 | 404 | 409> = {
  not_found: 404,
  invalid_state: 409,
  conflict: 409,
  courier_unavailable: 409,
  courier_busy: 409,
  invalid_order: 400,
};

export function changeContext(c: Context<AppBindings>, now = Date.now()): ChangeContext {
  const user = c.get('user');
  return {
    db: getDb(c.env),
    env: c.env,
    businessId: user.businessId,
    author: { userId: user.userId, name: user.name },
    now,
  };
}

/** 200 when it changed, 202 when it now waits for the driver. */
export function replyChange(
  c: Context<AppBindings>,
  outcome: ChangeOutcome,
  extra: Record<string, unknown> = {},
) {
  if (outcome.kind === 'error')
    return c.json({ error: outcome.error }, ERROR_STATUS[outcome.error]);
  if (outcome.kind === 'proposed')
    return c.json(
      { ok: true, pending: true, proposal: outcome.proposal, held: outcome.held, ...extra },
      202,
    );
  return c.json({ ok: true, skipped: outcome.skipped, held: outcome.held, ...extra });
}
