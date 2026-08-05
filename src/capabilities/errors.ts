import { ZodError } from 'zod';
import { JsonConversionError } from './outcomes.js';
import type { SafeError, SafeErrorCategory } from './types.js';

const MAX_MESSAGE_BYTES = 1_024;
const MAX_REQUEST_ID_LENGTH = 200;

export function normalizeError(error: unknown): SafeError {
  if (error instanceof ZodError) {
    const fields = [...new Set(error.issues.map((issue) => issue.path.join('.')).filter(Boolean))];
    return safeError({
      category: 'validation',
      code: 'INVALID_CAPABILITY_INPUT',
      message: fields.length
        ? `Capability input is invalid for: ${fields.join(', ')}.`
        : 'Capability input is invalid.',
      retryable: false,
      nextAction: 'Correct the input using the current capability contract.',
    });
  }

  if (error instanceof JsonConversionError) {
    return safeError({
      category: error.code === 'RESULT_LIMIT_EXCEEDED' ? 'provider' : 'internal',
      code: error.code,
      message: sanitizeDiagnostic(error.message),
      retryable: false,
      nextAction:
        error.code === 'RESULT_LIMIT_EXCEEDED'
          ? 'Narrow the request or reduce its page size.'
          : 'Report the capability and operation that produced the invalid result.',
    });
  }

  if (isRecord(error)) {
    const status = finiteInteger(error.status) ?? finiteInteger(error.providerStatus);
    const category = categoryFrom(error.category, status, error.name);
    const code = safeCode(error.code) ?? codeForCategory(category);
    return safeError({
      category,
      code,
      message: messageFor(category, error.message),
      retryable:
        typeof error.retryable === 'boolean'
          ? error.retryable
          : ['rate_limit', 'timeout', 'network', 'provider'].includes(category),
      retryAfterMs: boundedNonNegative(error.retryAfterMs),
      providerStatus: status,
      providerRequestId: boundedRequestId(error.providerRequestId ?? error.requestId),
      nextAction: safeNextAction(error.nextAction) ?? nextActionFor(category),
    });
  }

  if (error instanceof Error) {
    const category = error.name === 'AbortError' ? 'timeout' : 'internal';
    return safeError({
      category,
      code: codeForCategory(category),
      message: messageFor(category),
      retryable: category === 'timeout',
      nextAction: nextActionFor(category),
    });
  }

  return safeError({
    category: 'internal',
    code: 'INTERNAL_ERROR',
    message: 'The capability failed safely.',
    retryable: false,
    nextAction: 'Retry only after checking the capability contract and server diagnostics.',
  });
}

export function sanitizeDiagnostic(value: unknown): string {
  const original = typeof value === 'string' ? value : 'The operation failed.';
  const redacted = original
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]')
    .replace(/\b(?:bearer\s+)[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:x-api-key|api[_-]?key|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/\b(?:sk|pk|api)[_-][A-Za-z0-9_-]{16,}\b/g, '[redacted-secret]');
  return truncateUtf8(redacted, MAX_MESSAGE_BYTES);
}

export function safeError(input: {
  category: SafeErrorCategory;
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number | null;
  providerStatus?: number | null;
  providerRequestId?: string | null;
  nextAction?: string | null;
}): SafeError {
  return Object.freeze({
    category: input.category,
    code: safeCode(input.code) ?? 'INTERNAL_ERROR',
    message: sanitizeDiagnostic(input.message),
    retryable: input.retryable,
    retryAfterMs: input.retryAfterMs ?? null,
    providerStatus: input.providerStatus ?? null,
    providerRequestId: input.providerRequestId ?? null,
    nextAction: input.nextAction ? sanitizeDiagnostic(input.nextAction) : null,
  });
}

function categoryFrom(value: unknown, status?: number, name?: unknown): SafeErrorCategory {
  if (isSafeCategory(value)) return value;
  if (name === 'AbortError') return 'timeout';
  if (status === 401) return 'authentication';
  if (status === 403) return 'permission';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 400 || status === 422) return 'validation';
  if (status === 429) return 'rate_limit';
  if (status !== undefined && status >= 500) return 'provider';
  return status !== undefined ? 'provider' : 'internal';
}

function messageFor(category: SafeErrorCategory, providerMessage?: unknown): string {
  if (category === 'validation' && typeof providerMessage === 'string') {
    return sanitizeDiagnostic(providerMessage);
  }
  const messages: Record<SafeErrorCategory, string> = {
    validation: 'Apollo rejected the request as invalid.',
    authentication: 'Apollo rejected the API credentials.',
    permission: 'The Apollo API key does not permit this operation.',
    not_found: 'The requested Apollo record was not found.',
    conflict: 'Apollo reported a conflicting record state.',
    rate_limit: 'Apollo rate-limited the request.',
    timeout: 'The provider request timed out.',
    network: 'Apollo could not be reached.',
    provider: 'Apollo could not complete the request.',
    sandbox: 'The execution boundary denied the request.',
    unavailable: 'The requested capability is unavailable.',
    internal: 'The capability failed safely.',
  };
  return messages[category];
}

function codeForCategory(category: SafeErrorCategory): string {
  return `${category.toUpperCase()}_ERROR`;
}

function nextActionFor(category: SafeErrorCategory): string | null {
  const actions: Partial<Record<SafeErrorCategory, string>> = {
    validation: 'Correct the request using the current capability contract.',
    authentication: 'Configure a valid Apollo API key in the server environment.',
    permission: 'Use an Apollo key with the permission category listed by the contract.',
    not_found: 'Verify the record identifier before retrying.',
    conflict: 'Read the current record state before deciding whether to retry.',
    rate_limit: 'Wait for the retry interval before trying again.',
    timeout: 'Reconcile state before retrying any state-changing operation.',
    network: 'Check connectivity and reconcile mutations before retrying.',
    provider: 'Retry later; reconcile any state-changing operation first.',
    unavailable: 'Choose an available capability or inspect its availability reason.',
  };
  return actions[category] ?? null;
}

function isSafeCategory(value: unknown): value is SafeErrorCategory {
  return typeof value === 'string' && [
    'validation', 'authentication', 'permission', 'not_found', 'conflict', 'rate_limit',
    'timeout', 'network', 'provider', 'sandbox', 'unavailable', 'internal',
  ].includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function finiteInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

function boundedNonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(value, 86_400_000)
    : null;
}

function boundedRequestId(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]+$/.test(value)
    ? value.slice(0, MAX_REQUEST_ID_LENGTH)
    : null;
}

function safeCode(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]{1,79}$/.test(value) ? value : undefined;
}

function safeNextAction(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? sanitizeDiagnostic(value) : undefined;
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  const suffix = '…[truncated]';
  const suffixBytes = Buffer.byteLength(suffix, 'utf8');
  let output = '';
  for (const character of value) {
    if (Buffer.byteLength(output + character, 'utf8') + suffixBytes > maxBytes) break;
    output += character;
  }
  return output + suffix;
}
