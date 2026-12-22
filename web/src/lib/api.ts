export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: { field: string; code: string }[] = [],
  ) {
    super(code);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; raw?: BodyInit } = {},
): Promise<T> {
  const init: RequestInit = {
    method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
    credentials: 'same-origin',
  };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
    init.headers = { 'content-type': 'application/json' };
  } else if (options.raw !== undefined) init.body = options.raw;
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = (await response.json().catch(() => null)) as
    (T & { error?: string; details?: { field: string; code: string }[] }) | null;
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login') {
      location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    }
    throw new ApiError(response.status, data?.error ?? 'unexpected', data?.details);
  }
  return data as T;
}
