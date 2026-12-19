export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export type QueryValue = string | number | boolean | undefined | null;

export interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  query?: Record<string, QueryValue>;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
}

/** Core fetch wrapper: credentials, CSRF header, JSON handling and structured errors. */
export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = (opts.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = readCookie('bb_csrf');
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  let body: BodyInit | undefined;
  if (opts.formData) {
    body = opts.formData;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body,
      credentials: 'include',
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the BackerBridge server. Check your connection and try again.');
  }

  let payload: unknown = null;
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const errObj = (payload as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)?.error;
    const apiErr = new ApiError(
      res.status,
      errObj?.code ?? `HTTP_${res.status}`,
      errObj?.message ?? `Request failed (${res.status}). Please try again.`,
      errObj?.fields,
    );
    if (res.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/mfa/verify')) {
      window.dispatchEvent(new CustomEvent('bb:unauthorized'));
    }
    throw apiErr;
  }

  return payload as T;
}

export const http = {
  get: <T = unknown>(path: string, query?: Record<string, QueryValue>, signal?: AbortSignal) => api<T>(path, { method: 'GET', query, signal }),
  post: <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body }),
  put: <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: 'PUT', body }),
  patch: <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body }),
  delete: <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: 'DELETE', body }),
};

/** Multipart upload. Adds the file plus any extra string fields. */
export function uploadFile<T = unknown>(path: string, file: File, fields: Record<string, string> = {}): Promise<T> {
  const fd = new FormData();
  fd.append('file', file);
  for (const [key, value] of Object.entries(fields)) fd.append(key, value);
  return api<T>(path, { method: 'POST', formData: fd });
}

export interface FetchedFile {
  blob: Blob;
  filename: string;
  contentType: string;
}

/** Fetch a private document through the authenticated download endpoint. */
export async function fetchDocument(docId: string): Promise<FetchedFile> {
  let res: Response;
  try {
    res = await fetch(`/api/files/${encodeURIComponent(docId)}/download`, { credentials: 'include' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the BackerBridge server.');
  }
  if (!res.ok) {
    let message = 'Unable to download this document.';
    let code = `HTTP_${res.status}`;
    try {
      const data = await res.json();
      message = data?.error?.message ?? message;
      code = data?.error?.code ?? code;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, code, message);
  }
  const blob = await res.blob();
  const contentType = res.headers.get('content-type') ?? blob.type ?? 'application/octet-stream';
  let filename = 'document';
  const cd = res.headers.get('content-disposition') ?? '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (m) {
    try {
      filename = decodeURIComponent(m[1]);
    } catch {
      /* keep default */
    }
  }
  return { blob, filename, contentType };
}

/** Download a private document (triggers the browser save dialog). */
export async function downloadDocument(docId: string, fallbackName?: string): Promise<void> {
  const { blob, filename } = await fetchDocument(docId);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || fallbackName || 'document';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
