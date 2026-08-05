import type {
  CapabilityOperationResult,
  CapabilityOutcome,
  EffectTag,
  JsonValue,
  OutcomeMeta,
  SafeError,
  SafeWarning,
} from './types.js';

export const DEFAULT_OUTCOME_MAX_BYTES = 256 * 1024;

export class JsonConversionError extends Error {
  constructor(
    readonly code: 'NON_JSON_VALUE' | 'JSON_CYCLE' | 'RESULT_LIMIT_EXCEEDED',
    message: string,
    readonly measuredBytes?: number,
  ) {
    super(message);
    this.name = 'JsonConversionError';
  }
}

export function toJsonValue(value: unknown): JsonValue {
  return convertJson(value, new Set<object>(), '$');
}

export function jsonByteLength(value: JsonValue): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

export function toBoundedJsonValue(
  value: unknown,
  maxBytes = DEFAULT_OUTCOME_MAX_BYTES,
): JsonValue {
  const json = toJsonValue(value);
  const bytes = jsonByteLength(json);
  if (bytes > maxBytes) {
    throw new JsonConversionError(
      'RESULT_LIMIT_EXCEEDED',
      `Result exceeds the ${maxBytes}-byte JSON limit.`,
      bytes,
    );
  }
  return json;
}

export function successOutcome(
  capabilityId: string,
  data: unknown,
  options: {
    status?: 'success' | 'no_op' | 'partial';
    warnings?: readonly SafeWarning[];
    evidence?: Readonly<Record<string, JsonValue>>;
    meta?: OutcomeMeta;
    maxBytes?: number;
  } = {},
): CapabilityOutcome {
  return Object.freeze({
    status: options.status ?? 'success',
    capabilityId,
    data: toBoundedJsonValue(data, options.maxBytes),
    ...(options.warnings?.length ? { warnings: Object.freeze([...options.warnings]) } : {}),
    ...(options.evidence ? { evidence: Object.freeze({ ...options.evidence }) } : {}),
    ...(options.meta ? { meta: Object.freeze({ ...options.meta }) } : {}),
  });
}

export function failureOutcome(
  status: 'failure' | 'denied' | 'unavailable' | 'indeterminate',
  error: SafeError,
  options: { capabilityId?: string; meta?: OutcomeMeta } = {},
): CapabilityOutcome {
  return Object.freeze({
    status,
    ...(options.capabilityId ? { capabilityId: options.capabilityId } : {}),
    error: Object.freeze({ ...error }),
    ...(options.meta ? { meta: Object.freeze({ ...options.meta }) } : {}),
  });
}

export function operationToOutcome(
  capabilityId: string,
  result: unknown | CapabilityOperationResult,
  effects: readonly EffectTag[],
  maxBytes = DEFAULT_OUTCOME_MAX_BYTES,
): CapabilityOutcome {
  if (isOperationResult(result)) {
    return successOutcome(capabilityId, result.data, {
      status: result.status,
      warnings: result.warnings,
      evidence: result.evidence,
      meta: { resolvedEffects: effects },
      maxBytes,
    });
  }
  return successOutcome(capabilityId, result, {
    meta: { resolvedEffects: effects },
    maxBytes,
  });
}

function convertJson(value: unknown, seen: Set<object>, path: string): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new JsonConversionError('NON_JSON_VALUE', `Non-finite number at ${path}.`);
    }
    return value;
  }
  if (typeof value !== 'object') {
    throw new JsonConversionError('NON_JSON_VALUE', `Unsupported JSON value at ${path}.`);
  }
  if (seen.has(value)) throw new JsonConversionError('JSON_CYCLE', `Circular value at ${path}.`);
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item, index) => convertJson(item, seen, `${path}[${index}]`));
    }
    const converted: Record<string, JsonValue> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      converted[key] = convertJson(item, seen, `${path}.${key}`);
    }
    return converted;
  } finally {
    seen.delete(value);
  }
}

function isOperationResult(value: unknown): value is CapabilityOperationResult {
  if (!value || typeof value !== 'object' || !('data' in value)) return false;
  return 'status' in value
    && (value.status === 'success' || value.status === 'no_op' || value.status === 'partial');
}

export function isCapabilityOperationResult(value: unknown): value is CapabilityOperationResult {
  return isOperationResult(value);
}
