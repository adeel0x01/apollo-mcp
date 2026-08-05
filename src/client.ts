const DEFAULT_BASE_URL = 'https://api.apollo.io/api/v1';
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1_000;
const MAX_PROVIDER_REQUEST_ID_LENGTH = 128;

export type ApolloErrorCategory =
  | 'authentication'
  | 'permission'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'provider';

export interface ApolloRequestOptions {
  signal?: AbortSignal;
}

export interface ApolloGateway {
  get<T>(
    path: string,
    params?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T>;
  post<T>(
    path: string,
    body?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T>;
  patch<T>(
    path: string,
    body?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T>;
  put<T>(
    path: string,
    body?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T>;
}

export interface ApolloClientOptions {
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}

export interface ApolloApiErrorOptions {
  category: ApolloErrorCategory;
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number | null;
  providerStatus?: number | null;
  providerRequestId?: string | null;
}

/**
 * Sanitized Apollo failure metadata. Raw response bodies, request headers, and
 * submitted values are deliberately never retained on this error.
 */
export class ApolloApiError extends Error {
  readonly category: ApolloErrorCategory;
  readonly code: string;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly providerStatus: number | null;
  readonly providerRequestId: string | null;

  constructor(options: ApolloApiErrorOptions) {
    super(options.message);
    this.name = 'ApolloApiError';
    this.category = options.category;
    this.code = options.code;
    this.retryable = options.retryable;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.providerStatus = options.providerStatus ?? null;
    this.providerRequestId = options.providerRequestId ?? null;
  }

  /** Backwards-friendly alias for callers that use HTTP terminology. */
  get status(): number | null {
    return this.providerStatus;
  }
}

interface ClassifiedStatus {
  category: ApolloErrorCategory;
  code: string;
  message: string;
  retryable: boolean;
}

function classifyStatus(status: number): ClassifiedStatus {
  switch (status) {
    case 401:
      return {
        category: 'authentication',
        code: 'APOLLO_AUTHENTICATION_FAILED',
        message: 'Apollo rejected the API credential.',
        retryable: false,
      };
    case 403:
      return {
        category: 'permission',
        code: 'APOLLO_PERMISSION_DENIED',
        message: 'Apollo denied permission for this operation.',
        retryable: false,
      };
    case 404:
      return {
        category: 'not_found',
        code: 'APOLLO_NOT_FOUND',
        message: 'Apollo could not find the requested resource.',
        retryable: false,
      };
    case 409:
      return {
        category: 'conflict',
        code: 'APOLLO_CONFLICT',
        message: 'Apollo rejected the operation because it conflicts with current state.',
        retryable: false,
      };
    case 400:
    case 422:
      return {
        category: 'validation',
        code: 'APOLLO_VALIDATION_FAILED',
        message: 'Apollo rejected the request as invalid.',
        retryable: false,
      };
    case 429:
      return {
        category: 'rate_limit',
        code: 'APOLLO_RATE_LIMITED',
        message: 'Apollo rate-limited the request.',
        retryable: true,
      };
    default:
      return {
        category: 'provider',
        code: status >= 500 ? 'APOLLO_PROVIDER_UNAVAILABLE' : 'APOLLO_PROVIDER_ERROR',
        message:
          status >= 500
            ? 'Apollo is temporarily unable to complete the request.'
            : 'Apollo rejected the request.',
        retryable: status >= 500,
      };
  }
}

function clampRetryAfter(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.min(Math.ceil(value), MAX_RETRY_AFTER_MS);
}

function parseRetryAfter(headers: Headers, now = Date.now()): number | null {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return clampRetryAfter(seconds * 1_000);

    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return clampRetryAfter(date - now);
  }

  const resetMs = Number(headers.get('x-ratelimit-reset-ms'));
  if (Number.isFinite(resetMs) && resetMs > 0) {
    return clampRetryAfter(resetMs - now);
  }

  const resetSeconds = Number(
    headers.get('x-ratelimit-reset') ?? headers.get('x-rate-limit-reset'),
  );
  if (Number.isFinite(resetSeconds) && resetSeconds > 0) {
    return clampRetryAfter(resetSeconds * 1_000 - now);
  }

  return null;
}

function parseProviderRequestId(headers: Headers): string | null {
  const value = headers.get('x-request-id') ?? headers.get('x-apollo-request-id');
  if (!value || value.length > MAX_PROVIDER_REQUEST_ID_LENGTH) return null;
  return /^[A-Za-z0-9._:-]+$/.test(value) ? value : null;
}

function transportError(error: unknown, signal?: AbortSignal): ApolloApiError {
  const name = error instanceof Error ? error.name : '';
  if (signal?.aborted || name === 'AbortError' || name === 'TimeoutError') {
    return new ApolloApiError({
      category: 'timeout',
      code: 'APOLLO_REQUEST_ABORTED',
      message: 'The Apollo request was cancelled before completion.',
      retryable: true,
    });
  }

  return new ApolloApiError({
    category: 'network',
    code: 'APOLLO_NETWORK_ERROR',
    message: 'Apollo could not be reached.',
    retryable: true,
  });
}

export class ApolloClient implements ApolloGateway {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof globalThis.fetch;

  constructor(apiKey: string, options: ApolloClientOptions = {}) {
    this.#apiKey = apiKey;
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: Record<string, unknown>,
    params?: Record<string, unknown>,
    options: ApolloRequestOptions = {},
  ): Promise<T> {
    let url = `${this.#baseUrl}${path}`;

    if (params && method === 'GET') {
      const searchParams = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
          value.forEach((item) => searchParams.append(`${key}[]`, String(item)));
        } else {
          searchParams.set(key, String(value));
        }
      }
      const query = searchParams.toString();
      if (query) url += `?${query}`;
    }

    let response: Response;
    try {
      response = await this.#fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.#apiKey,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: options.signal,
      });
    } catch (error) {
      throw transportError(error, options.signal);
    }

    if (!response.ok) {
      // Consume the body so the connection can be reused, but never retain or
      // expose provider-controlled payloads in the public error object.
      try {
        await response.text();
      } catch {
        // Error classification is based only on bounded trusted metadata.
      }

      const classified = classifyStatus(response.status);
      throw new ApolloApiError({
        ...classified,
        retryAfterMs: parseRetryAfter(response.headers),
        providerStatus: response.status,
        providerRequestId: parseProviderRequestId(response.headers),
      });
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new ApolloApiError({
        category: 'provider',
        code: 'APOLLO_INVALID_RESPONSE',
        message: 'Apollo returned a malformed response.',
        retryable: true,
        providerStatus: response.status,
        providerRequestId: parseProviderRequestId(response.headers),
      });
    }
  }

  get<T>(
    path: string,
    params?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T> {
    return this.request<T>('GET', path, undefined, params, options);
  }

  post<T>(
    path: string,
    body?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T> {
    return this.request<T>('POST', path, body, undefined, options);
  }

  patch<T>(
    path: string,
    body?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T> {
    return this.request<T>('PATCH', path, body, undefined, options);
  }

  put<T>(
    path: string,
    body?: Record<string, unknown>,
    options?: ApolloRequestOptions,
  ): Promise<T> {
    return this.request<T>('PUT', path, body, undefined, options);
  }
}
