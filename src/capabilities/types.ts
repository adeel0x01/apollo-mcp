import { z } from 'zod';
import type { ApolloGateway } from '../client.js';

export type { ApolloGateway } from '../client.js';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const EFFECT_TAGS = [
  'read_only',
  'state_changing',
  'credit_consuming',
  'outbound',
  'destructive',
] as const;

export type EffectTag = (typeof EFFECT_TAGS)[number];
export type Availability = 'available' | 'deferred' | 'provider_unavailable' | 'restricted';
export type ProviderMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'LOCAL';
export type SafeErrorCategory =
  | 'validation'
  | 'authentication'
  | 'permission'
  | 'not_found'
  | 'conflict'
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'provider'
  | 'sandbox'
  | 'unavailable'
  | 'internal';

export interface ProviderOperationRef {
  readonly method: ProviderMethod;
  readonly path: string;
  readonly source: string;
}

export interface CapabilityExample {
  readonly title: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly code: string;
}

export interface CapabilityOutputPolicy {
  readonly maxBytes: number;
  readonly oversize: 'failure' | 'partial';
  readonly partialNextAction?: string;
}

export interface CapabilityExecutionContext {
  readonly gateway: ApolloGateway;
  readonly signal?: AbortSignal;
}

export interface OperationSuccess {
  readonly status: 'success';
  readonly data: unknown;
  readonly warnings?: readonly SafeWarning[];
  readonly evidence?: Readonly<Record<string, JsonValue>>;
}

export interface OperationNoOp {
  readonly status: 'no_op';
  readonly data: unknown;
  readonly warnings?: readonly SafeWarning[];
  readonly evidence?: Readonly<Record<string, JsonValue>>;
}

export interface OperationPartial {
  readonly status: 'partial';
  readonly data: unknown;
  readonly warnings: readonly SafeWarning[];
  readonly evidence?: Readonly<Record<string, JsonValue>>;
}

export type CapabilityOperationResult = OperationSuccess | OperationNoOp | OperationPartial;

export interface CapabilityDefinition<
  Schema extends z.ZodTypeAny = z.ZodTypeAny,
> {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly kind: 'capability';
  readonly domain: string;
  readonly title: string;
  readonly summary: string;
  readonly inputSchema: Schema;
  readonly effects: readonly EffectTag[];
  readonly effectsFor?: (input: z.output<Schema>) => readonly EffectTag[];
  readonly permissions: readonly string[];
  readonly provenance: readonly ProviderOperationRef[];
  readonly availability: Availability;
  readonly unavailableReason?: string;
  readonly safetyNotes: readonly string[];
  readonly examples: readonly CapabilityExample[];
  readonly outputPolicy?: CapabilityOutputPolicy;
  readonly invoke: (
    input: z.output<Schema>,
    context: CapabilityExecutionContext,
  ) => Promise<unknown | CapabilityOperationResult>;
}

// `any` intentionally erases heterogeneous schema inference at the immutable
// registry boundary. Individual definitions remain fully inferred.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCapabilityDefinition = CapabilityDefinition<any>;

export interface CapabilityContract {
  readonly id: string;
  readonly contractVersion: string;
  readonly kind: 'capability' | 'flow' | 'coverage';
  readonly domain: string;
  readonly title: string;
  readonly summary: string;
  readonly availability: Availability;
  readonly effects: readonly EffectTag[];
  readonly permissions: readonly string[];
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly outputContract: Readonly<Record<string, unknown>>;
  readonly safetyNotes: readonly string[];
  readonly examples: readonly CapabilityExample[];
  readonly provenance: readonly ProviderOperationRef[];
  readonly unavailableReason?: string | null;
}

export interface ContractReference {
  readonly id: string;
  readonly contractVersion: string;
}

export interface SafeWarning {
  readonly code: string;
  readonly message: string;
  readonly nextAction?: string | null;
}

export interface SafeError {
  readonly category: SafeErrorCategory;
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly providerStatus: number | null;
  readonly providerRequestId: string | null;
  readonly nextAction: string | null;
}

export interface OutcomeMeta {
  readonly resolvedEffects?: readonly EffectTag[];
  readonly providerRequestSent?: boolean;
  readonly truncated?: boolean;
  readonly originalBytes?: number;
}

export type CapabilityOutcome =
  | {
      readonly status: 'success' | 'no_op' | 'partial';
      readonly capabilityId: string;
      readonly data: JsonValue;
      readonly warnings?: readonly SafeWarning[];
      readonly evidence?: Readonly<Record<string, JsonValue>>;
      readonly meta?: OutcomeMeta;
    }
  | {
      readonly status: 'failure' | 'denied' | 'unavailable' | 'indeterminate';
      readonly capabilityId?: string;
      readonly error: SafeError;
      readonly meta?: OutcomeMeta;
    };

export interface CapabilitySearchEntry {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly kind: 'capability';
  readonly domain: string;
  readonly title: string;
  readonly summary: string;
  readonly availability: Availability;
  readonly effects: readonly EffectTag[];
}

export type RegistryLookup =
  | { readonly status: 'found'; readonly definition: AnyCapabilityDefinition }
  | { readonly status: 'ambiguous'; readonly definitions: readonly AnyCapabilityDefinition[] }
  | { readonly status: 'not_found' };

export interface DispatchQuotas {
  readonly maxCalls: number;
  readonly maxConcurrentReads: number;
  readonly maxConcurrentMutations: number;
}

export interface DispatchSessionOptions {
  readonly contracts: readonly ContractReference[];
  readonly acknowledgedEffects?: readonly EffectTag[];
  readonly signal?: AbortSignal;
  readonly quotas?: Partial<DispatchQuotas>;
}

export type ContractVersionResolver = (definition: AnyCapabilityDefinition) => string;

export function defineCapability<Schema extends z.ZodTypeAny>(
  definition: CapabilityDefinition<Schema>,
): CapabilityDefinition<Schema> {
  return Object.freeze({
    ...definition,
    aliases: Object.freeze([...definition.aliases]),
    effects: Object.freeze([...definition.effects]),
    permissions: Object.freeze([...definition.permissions]),
    provenance: Object.freeze(definition.provenance.map((item) => Object.freeze({ ...item }))),
    safetyNotes: Object.freeze([...definition.safetyNotes]),
    examples: Object.freeze(
      definition.examples.map((example) =>
        Object.freeze({ ...example, input: Object.freeze({ ...example.input }) }),
      ),
    ),
  });
}
