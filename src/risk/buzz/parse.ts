/*
 * What the search answered, kept only when it can be checked: a link the search itself cited,
 * a named source and a publication date and time inside the recent window.
 */
export const RECENT_MS = 72 * 3_600_000;
const FUTURE_SLACK_MS = 3_600_000;
export const MAX_MENTIONS = 6;
export const CATEGORIES = [
  'shooting',
  'police_operation',
  'robbery',
  'flooding',
  'accident',
  'blockade',
  'traffic',
] as const;

export interface Mention {
  summary: string;
  category: (typeof CATEGORIES)[number];
  url: string;
  source: string;
  publishedAt: number;
}

export interface Completion {
  choices?: {
    finish_reason?: string | null;
    message?: {
      content?: string | null;
      annotations?: { type?: string; url_citation?: { url?: string } }[];
    };
  }[];
  usage?: { cost?: number };
}

const linkOf = (value: unknown): URL | null => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
};

const comparable = (url: URL): string =>
  `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`;

/** The first JSON object inside a text that may come fenced or with words around it. */
function itemsIn(content: string): unknown[] {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('search answer without JSON');
  const { items } = JSON.parse(content.slice(start, end + 1)) as { items?: unknown };
  if (!Array.isArray(items)) throw new Error('search answer without items');
  return items;
}

function mentionOf(raw: unknown, cited: ReadonlySet<string>, now: number): Mention | null {
  const item = (raw ?? {}) as Record<string, unknown>;
  const url = linkOf(item.url);
  const when = String(item.published_at ?? '');
  // A date without a time is not enough; without offset it is Brasília time.
  if (!url || !cited.has(comparable(url)) || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(when))
    return null;
  const iso = when.replace(' ', 'T');
  const publishedAt = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}-03:00`);
  const age = now - publishedAt;
  const summary = String(item.summary ?? '').trim();
  const source = String(item.source ?? '').trim();
  const category = CATEGORIES.find((c) => c === item.category);
  if (!(age <= RECENT_MS && age >= -FUTURE_SLACK_MS) || !summary || !source || !category)
    return null;
  return {
    summary: summary.slice(0, 240),
    category,
    url: url.href,
    source: source.slice(0, 60),
    publishedAt,
  };
}

export function parseMentions(completion: Completion, now: number): Mention[] {
  const choice = completion.choices?.[0];
  const message = choice?.message;
  // Only the answer itself counts: reasoning text is never read as one.
  if (!message?.content)
    throw new Error(
      `search answer without content (finish_reason: ${choice?.finish_reason ?? 'unknown'})`,
    );
  const cited = new Set(
    (message?.annotations ?? []).flatMap((a) => {
      const url = a.type === 'url_citation' ? linkOf(a.url_citation?.url) : null;
      return url ? [comparable(url)] : [];
    }),
  );
  return itemsIn(message.content)
    .flatMap((raw) => mentionOf(raw, cited, now) ?? [])
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, MAX_MENTIONS);
}
