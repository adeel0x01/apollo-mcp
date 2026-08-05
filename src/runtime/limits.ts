/**
 * Immutable Feature 001 execution ceilings.
 *
 * Keep these values in lock-step with
 * specs/001-codemode-capability-migration/contracts/execution-protocol.md.
 * Guest input must never be able to increase them.
 */
export const EXECUTION_LIMITS = Object.freeze({
  sourceBytes: 16 * 1024,
  declaredContracts: 10,
  totalCalls: 25,
  concurrentReads: 4,
  concurrentMutations: 1,
  quickJsHeapBytes: 32 * 1024 * 1024,
  quickJsStackBytes: 1 * 1024 * 1024,
  guestEvaluationMs: 1_000,
  overallExecutionMs: 30_000,
  providerCallMs: 15_000,
  workerCleanupGraceMs: 250,
  callArgumentsBytes: 64 * 1024,
  capabilityOutcomeBytes: 256 * 1024,
  guestResultBytes: 256 * 1024,
  aggregateOutputBytes: 512 * 1024,
  diagnosticsBytes: 8 * 1024,
} as const);

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export class JsonBoundaryError extends Error {
  readonly code: 'INVALID_JSON_VALUE' | 'JSON_LIMIT_EXCEEDED';
  readonly actualBytes: number | null;
  readonly limitBytes: number | null;

  constructor(
    code: 'INVALID_JSON_VALUE' | 'JSON_LIMIT_EXCEEDED',
    message: string,
    options: { actualBytes?: number; limitBytes?: number } = {},
  ) {
    super(message);
    this.name = 'JsonBoundaryError';
    this.code = code;
    this.actualBytes = options.actualBytes ?? null;
    this.limitBytes = options.limitBytes ?? null;
  }
}

const MAX_JSON_DEPTH = 100;

function normalizeJson(
  value: unknown,
  seen: Set<object>,
  depth: number,
): JsonValue {
  if (depth > MAX_JSON_DEPTH) {
    throw new JsonBoundaryError(
      'INVALID_JSON_VALUE',
      'JSON value exceeds the maximum nesting depth.',
    );
  }

  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new JsonBoundaryError(
        'INVALID_JSON_VALUE',
        'JSON numbers must be finite.',
      );
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (typeof value !== 'object') {
    throw new JsonBoundaryError(
      'INVALID_JSON_VALUE',
      'Value is not JSON-compatible.',
    );
  }

  if (seen.has(value)) {
    throw new JsonBoundaryError(
      'INVALID_JSON_VALUE',
      'Cyclic JSON values are not supported.',
    );
  }
  seen.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((item) => normalizeJson(item, seen, depth + 1));
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new JsonBoundaryError(
        'INVALID_JSON_VALUE',
        'Only plain JSON objects are supported.',
      );
    }

    const normalized: { [key: string]: JsonValue } = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      Object.defineProperty(normalized, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: normalizeJson(
          (value as Record<string, unknown>)[key],
          seen,
          depth + 1,
        ),
      });
    }
    return normalized;
  } finally {
    seen.delete(value);
  }
}

/** Returns a prototype-free, key-sorted, strictly JSON-compatible copy. */
export function canonicalizeJson(value: unknown): JsonValue {
  return normalizeJson(value, new Set<object>(), 0);
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeJson(value));
}

export function utf8ByteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

export function canonicalJsonByteLength(value: unknown): number {
  return utf8ByteLength(canonicalJson(value));
}

export function assertJsonWithinLimit(
  value: unknown,
  limitBytes: number,
): JsonValue {
  const normalized = canonicalizeJson(value);
  const actualBytes = utf8ByteLength(JSON.stringify(normalized));
  if (actualBytes > limitBytes) {
    throw new JsonBoundaryError(
      'JSON_LIMIT_EXCEEDED',
      `JSON value exceeds its ${limitBytes}-byte boundary.`,
      { actualBytes, limitBytes },
    );
  }
  return normalized;
}

/**
 * Truncates diagnostics without splitting a UTF-8 sequence and without ever
 * exceeding the diagnostics boundary. Guest source and raw errors must be
 * mapped to a safe diagnostic before calling this helper.
 */
export function truncateDiagnostic(
  diagnostic: string,
  limitBytes = EXECUTION_LIMITS.diagnosticsBytes,
): string {
  if (utf8ByteLength(diagnostic) <= limitBytes) return diagnostic;

  const marker = '\u2026[truncated]';
  const markerBytes = utf8ByteLength(marker);
  if (markerBytes >= limitBytes) {
    return Buffer.from(marker).subarray(0, limitBytes).toString('utf8').replace(/\uFFFD$/u, '');
  }

  const bytes = Buffer.from(diagnostic, 'utf8');
  let prefix = bytes.subarray(0, limitBytes - markerBytes).toString('utf8');
  while (prefix.endsWith('\uFFFD')) {
    prefix = prefix.slice(0, -1);
  }
  return `${prefix}${marker}`;
}
