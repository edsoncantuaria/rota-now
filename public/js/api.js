/* Thin fetch wrapper: JSON in/out, typed errors, redirect to sign-in when the session is gone. */
export class ApiError extends Error {
  constructor(status, code, details = [], extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
    this.extra = extra;
  }
}

export async function api(method, path, body, { token, redirect = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && redirect && !token) {
    location.href = `/entrar.html?next=${encodeURIComponent(location.pathname + location.search)}`;
  }
  throw new ApiError(res.status, data.error ?? 'error', data.details ?? [], data);
}

export const get = (path, opts) => api('GET', path, undefined, opts);
export const post = (path, body = {}, opts) => api('POST', path, body, opts);
export const del = (path, opts) => api('DELETE', path, undefined, opts);
