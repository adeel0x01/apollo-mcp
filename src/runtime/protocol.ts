import { z } from 'zod';

import {
  EXECUTION_LIMITS,
  JsonBoundaryError,
  type JsonValue,
  assertJsonWithinLimit,
  utf8ByteLength,
} from './limits.js';

const executionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const callIdSchema = z.string().regex(/^call-[1-9][0-9]*$/u);
const capabilityIdSchema = z.string().min(1).max(128).regex(/^[a-z0-9_]+$/u);

export const guestLimitsSchema = z
  .object({
    heapBytes: z.literal(EXECUTION_LIMITS.quickJsHeapBytes),
    stackBytes: z.literal(EXECUTION_LIMITS.quickJsStackBytes),
    evaluationMs: z.literal(EXECUTION_LIMITS.guestEvaluationMs),
    argumentBytes: z.literal(EXECUTION_LIMITS.callArgumentsBytes),
    resultBytes: z.literal(EXECUTION_LIMITS.guestResultBytes),
    diagnosticsBytes: z.literal(EXECUTION_LIMITS.diagnosticsBytes),
  })
  .strict();

export type GuestLimits = z.infer<typeof guestLimitsSchema>;

export const FIXED_GUEST_LIMITS: GuestLimits = Object.freeze({
  heapBytes: EXECUTION_LIMITS.quickJsHeapBytes,
  stackBytes: EXECUTION_LIMITS.quickJsStackBytes,
  evaluationMs: EXECUTION_LIMITS.guestEvaluationMs,
  argumentBytes: EXECUTION_LIMITS.callArgumentsBytes,
  resultBytes: EXECUTION_LIMITS.guestResultBytes,
  diagnosticsBytes: EXECUTION_LIMITS.diagnosticsBytes,
});

const startMessageSchema = z
  .object({
    type: z.literal('start'),
    executionId: executionIdSchema,
    source: z.string().min(1),
    capabilityIds: z.array(capabilityIdSchema).min(1).max(EXECUTION_LIMITS.declaredContracts),
    limits: guestLimitsSchema,
  })
  .strict();

const callResultMessageSchema = z
  .object({
    type: z.literal('call_result'),
    callId: callIdSchema,
    outcome: z.unknown(),
  })
  .strict();

export const cancelReasonSchema = z.enum([
  'deadline',
  'client_abort',
  'protocol_error',
  'host_shutdown',
]);

const cancelMessageSchema = z
  .object({
    type: z.literal('cancel'),
    reason: cancelReasonSchema,
  })
  .strict();

const readyMessageSchema = z.object({ type: z.literal('ready') }).strict();

const callMessageSchema = z
  .object({
    type: z.literal('call'),
    executionId: executionIdSchema,
    callId: callIdSchema,
    capabilityId: capabilityIdSchema,
    arguments: z.unknown(),
  })
  .strict();

const finishMessageSchema = z
  .object({
    type: z.literal('finish'),
    value: z.unknown(),
  })
  .strict();

const guestErrorMessageSchema = z
  .object({
    type: z.literal('guest_error'),
    category: z.enum(['syntax', 'runtime', 'resource']),
    diagnostic: z.string(),
  })
  .strict();

const hostMessageSchema = z.discriminatedUnion('type', [
  startMessageSchema,
  callResultMessageSchema,
  cancelMessageSchema,
]);

const workerMessageSchema = z.discriminatedUnion('type', [
  readyMessageSchema,
  callMessageSchema,
  finishMessageSchema,
  guestErrorMessageSchema,
]);

export type StartMessage = z.infer<typeof startMessageSchema>;
export type CallResultMessage = Omit<z.infer<typeof callResultMessageSchema>, 'outcome'> & {
  outcome: JsonValue;
};
export type CancelMessage = z.infer<typeof cancelMessageSchema>;
export type HostToWorkerMessage = StartMessage | CallResultMessage | CancelMessage;

export type ReadyMessage = z.infer<typeof readyMessageSchema>;
export type CallMessage = Omit<z.infer<typeof callMessageSchema>, 'arguments'> & {
  arguments: JsonValue;
};
export type FinishMessage = Omit<z.infer<typeof finishMessageSchema>, 'value'> & {
  value: JsonValue;
};
export type GuestErrorMessage = z.infer<typeof guestErrorMessageSchema>;
export type WorkerToHostMessage =
  | ReadyMessage
  | CallMessage
  | FinishMessage
  | GuestErrorMessage;

export class SandboxProtocolError extends Error {
  readonly code = 'SANDBOX_PROTOCOL_ERROR';

  constructor(message = 'The sandbox sent an invalid protocol message.') {
    super(message);
    this.name = 'SandboxProtocolError';
  }
}

function ensureUniqueCapabilityIds(ids: readonly string[]): void {
  if (new Set(ids).size !== ids.length) {
    throw new SandboxProtocolError('Declared capability IDs must be unique.');
  }
}

export function parseHostMessage(value: unknown): HostToWorkerMessage {
  const parsed = hostMessageSchema.safeParse(value);
  if (!parsed.success) throw new SandboxProtocolError();

  if (parsed.data.type === 'start') {
    if (utf8ByteLength(parsed.data.source) > EXECUTION_LIMITS.sourceBytes) {
      throw new SandboxProtocolError('Guest source exceeds the fixed source boundary.');
    }
    ensureUniqueCapabilityIds(parsed.data.capabilityIds);
    return parsed.data;
  }

  if (parsed.data.type === 'call_result') {
    try {
      return {
        ...parsed.data,
        outcome: assertJsonWithinLimit(
          parsed.data.outcome,
          EXECUTION_LIMITS.capabilityOutcomeBytes,
        ),
      };
    } catch (error) {
      if (error instanceof JsonBoundaryError) throw new SandboxProtocolError();
      throw error;
    }
  }

  return parsed.data;
}

export function parseWorkerMessage(value: unknown): WorkerToHostMessage {
  const parsed = workerMessageSchema.safeParse(value);
  if (!parsed.success) throw new SandboxProtocolError();

  try {
    if (parsed.data.type === 'call') {
      return {
        ...parsed.data,
        arguments: assertJsonWithinLimit(
          parsed.data.arguments,
          EXECUTION_LIMITS.callArgumentsBytes,
        ),
      };
    }
    if (parsed.data.type === 'finish') {
      return {
        ...parsed.data,
        value: assertJsonWithinLimit(
          parsed.data.value,
          EXECUTION_LIMITS.guestResultBytes,
        ),
      };
    }
    if (
      parsed.data.type === 'guest_error' &&
      utf8ByteLength(parsed.data.diagnostic) > EXECUTION_LIMITS.diagnosticsBytes
    ) {
      throw new SandboxProtocolError();
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof JsonBoundaryError) throw new SandboxProtocolError();
    throw error;
  }
}

export function isExpectedCallId(callId: string, ordinal: number): boolean {
  return callId === `call-${ordinal}`;
}
