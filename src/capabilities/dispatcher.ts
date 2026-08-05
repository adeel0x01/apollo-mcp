import { normalizeError, safeError } from './errors.js';
import { failureOutcome, operationToOutcome } from './outcomes.js';
import { capabilityRegistry, type CapabilityRegistry } from './registry.js';
import type {
  ApolloGateway,
  CapabilityOutcome,
  ContractReference,
  ContractVersionResolver,
  DispatchQuotas,
  DispatchSessionOptions,
  EffectTag,
  SafeError,
} from './types.js';

const DEFAULT_QUOTAS: DispatchQuotas = Object.freeze({
  maxCalls: 25,
  maxConcurrentReads: 4,
  maxConcurrentMutations: 1,
});

export class DispatchPreflightError extends Error {
  constructor(readonly safe: SafeError) {
    super(safe.message);
    this.name = 'DispatchPreflightError';
  }
}

export class CapabilityDispatcher {
  constructor(
    readonly registry: CapabilityRegistry,
    readonly gateway: ApolloGateway,
    readonly contractVersionFor: ContractVersionResolver,
  ) {}

  createSession(options: DispatchSessionOptions): CapabilityDispatchSession {
    return new CapabilityDispatchSession(this, options);
  }
}

export class CapabilityDispatchSession {
  readonly #dispatcher: CapabilityDispatcher;
  readonly #contracts: ReadonlyMap<string, string>;
  readonly #acknowledgedEffects: ReadonlySet<EffectTag>;
  readonly #signal?: AbortSignal;
  readonly #quotas: DispatchQuotas;
  readonly #readSlots: AsyncSemaphore;
  readonly #mutationSlots: AsyncSemaphore;
  #callCount = 0;

  constructor(dispatcher: CapabilityDispatcher, options: DispatchSessionOptions) {
    this.#dispatcher = dispatcher;
    this.#signal = options.signal;
    this.#quotas = validateQuotas(options.quotas);
    this.#readSlots = new AsyncSemaphore(this.#quotas.maxConcurrentReads);
    this.#mutationSlots = new AsyncSemaphore(this.#quotas.maxConcurrentMutations);
    this.#acknowledgedEffects = new Set(options.acknowledgedEffects ?? []);
    this.#contracts = validateContracts(dispatcher, options.contracts);
  }

  get callCount(): number {
    return this.#callCount;
  }

  async dispatch(
    capabilityId: string,
    argumentsValue: unknown,
    signalOverride?: AbortSignal,
    onProviderRequest?: () => void,
  ): Promise<CapabilityOutcome> {
    const signal = signalOverride ?? this.#signal;
    if (signal?.aborted) return timeoutBeforeDispatch(capabilityId);
    if (++this.#callCount > this.#quotas.maxCalls) {
      return failureOutcome('denied', safeError({
        category: 'sandbox', code: 'CALL_QUOTA_EXCEEDED',
        message: `Execution exceeds the ${this.#quotas.maxCalls}-call capability quota.`,
        retryable: false, nextAction: 'Reduce the number of capability calls in this execution.',
      }), { capabilityId });
    }

    const declaredVersion = this.#contracts.get(capabilityId);
    if (!declaredVersion) {
      return failureOutcome('denied', safeError({
        category: 'sandbox', code: 'CAPABILITY_NOT_ALLOWLISTED',
        message: `Capability '${capabilityId}' was not declared for this execution.`,
        retryable: false, nextAction: 'Retrieve and declare the required capability contract.',
      }), { capabilityId });
    }

    const definition = this.#dispatcher.registry.get(capabilityId);
    if (!definition) {
      return failureOutcome('unavailable', safeError({
        category: 'unavailable', code: 'CAPABILITY_NOT_FOUND',
        message: `Capability '${capabilityId}' is not registered.`, retryable: false,
        nextAction: 'Search the current capability catalogue.',
      }), { capabilityId });
    }
    if (definition.availability !== 'available') {
      return failureOutcome('unavailable', safeError({
        category: 'unavailable', code: 'CAPABILITY_UNAVAILABLE',
        message: definition.unavailableReason ?? `Capability '${capabilityId}' is unavailable.`,
        retryable: false, nextAction: 'Inspect the current contract for its availability reason.',
      }), { capabilityId });
    }
    if (this.#dispatcher.contractVersionFor(definition) !== declaredVersion) {
      return failureOutcome('denied', safeError({
        category: 'sandbox', code: 'STALE_CONTRACT',
        message: `The declared contract for '${capabilityId}' is stale.`, retryable: false,
        nextAction: 'Retrieve the current contract and review its effects before retrying.',
      }), { capabilityId });
    }

    const parsed = definition.inputSchema.safeParse(argumentsValue);
    if (!parsed.success) {
      return failureOutcome('failure', normalizeError(parsed.error), { capabilityId });
    }
    const effects = resolveCapabilityEffects(definition.effects, definition.effectsFor?.(parsed.data));
    const missing = effects.filter((effect) => effect !== 'read_only' && !this.#acknowledgedEffects.has(effect));
    if (missing.length) {
      return failureOutcome('denied', safeError({
        category: 'sandbox', code: 'EFFECT_ACKNOWLEDGEMENT_REQUIRED',
        message: `Capability '${capabilityId}' requires acknowledgement of: ${missing.join(', ')}.`,
        retryable: false, nextAction: 'Review the contract and explicitly acknowledge the required effects.',
      }), { capabilityId, meta: { resolvedEffects: effects } });
    }

    const mutating = effects.includes('state_changing') || effects.includes('destructive');
    const semaphore = mutating ? this.#mutationSlots : this.#readSlots;
    let release: (() => void) | undefined;
    let providerRequestSent = false;
    try {
      release = await semaphore.acquire(signal);
      if (signal?.aborted) return timeoutBeforeDispatch(capabilityId, effects);
      const gateway = observeProviderRequests(this.#dispatcher.gateway, (method) => {
        if (mutating && method !== 'GET') {
          providerRequestSent = true;
          onProviderRequest?.();
        }
      });
      const result = await definition.invoke(parsed.data, {
        gateway,
        signal,
      });
      return operationToOutcome(
        capabilityId,
        result,
        effects,
        definition.outputPolicy?.maxBytes,
      );
    } catch (error) {
      const normalized = normalizeError(error);
      const indeterminate = mutating && providerRequestSent
        && (normalized.category === 'timeout' || normalized.category === 'network');
      return failureOutcome(indeterminate ? 'indeterminate' : 'failure', normalized, {
        capabilityId,
        meta: { resolvedEffects: effects, providerRequestSent },
      });
    } finally {
      release?.();
    }
  }
}

function observeProviderRequests(
  gateway: ApolloGateway,
  onRequest: (method: 'GET' | 'POST' | 'PATCH' | 'PUT') => void,
): ApolloGateway {
  return {
    get(path, params, options) {
      onRequest('GET');
      return gateway.get(path, params, options);
    },
    post(path, body, options) {
      onRequest('POST');
      return gateway.post(path, body, options);
    },
    patch(path, body, options) {
      onRequest('PATCH');
      return gateway.patch(path, body, options);
    },
    put(path, body, options) {
      onRequest('PUT');
      return gateway.put(path, body, options);
    },
  };
}

export function createCapabilityDispatcher(
  gateway: ApolloGateway,
  contractVersionFor: ContractVersionResolver,
  registry: CapabilityRegistry = capabilityRegistry,
): CapabilityDispatcher {
  return new CapabilityDispatcher(registry, gateway, contractVersionFor);
}

export function resolveCapabilityEffects(
  staticEffects: readonly EffectTag[],
  dynamicEffects: readonly EffectTag[] = [],
): readonly EffectTag[] {
  return Object.freeze([...new Set([...staticEffects, ...dynamicEffects])]);
}

function validateContracts(
  dispatcher: CapabilityDispatcher,
  contracts: readonly ContractReference[],
): ReadonlyMap<string, string> {
  if (contracts.length < 1 || contracts.length > 10) {
    throw preflight('INVALID_CONTRACT_COUNT', 'An execution must declare between one and ten contracts.');
  }
  const result = new Map<string, string>();
  for (const contract of contracts) {
    if (result.has(contract.id)) throw preflight('DUPLICATE_CONTRACT', `Contract '${contract.id}' is declared more than once.`);
    const definition = dispatcher.registry.get(contract.id);
    if (!definition || definition.availability !== 'available') {
      throw preflight('CAPABILITY_UNAVAILABLE', `Capability '${contract.id}' is unavailable.`);
    }
    if (dispatcher.contractVersionFor(definition) !== contract.contractVersion) {
      throw preflight('STALE_CONTRACT', `The declared contract for '${contract.id}' is stale.`);
    }
    result.set(contract.id, contract.contractVersion);
  }
  return result;
}

function validateQuotas(overrides: Partial<DispatchQuotas> = {}): DispatchQuotas {
  const quotas = { ...DEFAULT_QUOTAS, ...overrides };
  if (!Number.isInteger(quotas.maxCalls) || quotas.maxCalls < 1 || quotas.maxCalls > DEFAULT_QUOTAS.maxCalls) {
    throw preflight('INVALID_CALL_QUOTA', 'Call quota must be between 1 and 25.');
  }
  if (!Number.isInteger(quotas.maxConcurrentReads) || quotas.maxConcurrentReads < 1 || quotas.maxConcurrentReads > 4) {
    throw preflight('INVALID_READ_CONCURRENCY', 'Read concurrency must be between 1 and 4.');
  }
  if (quotas.maxConcurrentMutations !== 1) {
    throw preflight('INVALID_MUTATION_CONCURRENCY', 'Mutation concurrency is fixed at one.');
  }
  return Object.freeze(quotas);
}

function preflight(code: string, message: string): DispatchPreflightError {
  return new DispatchPreflightError(safeError({
    category: 'sandbox', code, message, retryable: false,
    nextAction: 'Retrieve current contracts and correct the execution request.',
  }));
}

function timeoutBeforeDispatch(capabilityId: string, effects?: readonly EffectTag[]): CapabilityOutcome {
  return failureOutcome('failure', safeError({
    category: 'timeout', code: 'EXECUTION_CANCELLED', message: 'Execution was cancelled before provider dispatch.',
    retryable: false, nextAction: 'Start a new execution only if the operation is still required.',
  }), { capabilityId, meta: { resolvedEffects: effects, providerRequestSent: false } });
}

class AsyncSemaphore {
  #available: number;
  readonly #waiters: Array<{ resolve: (release: () => void) => void; reject: (error: Error) => void; signal?: AbortSignal }> = [];

  constructor(available: number) {
    this.#available = available;
  }

  acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (this.#available > 0) {
      this.#available -= 1;
      return Promise.resolve(() => this.release());
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, signal };
      this.#waiters.push(waiter);
      signal?.addEventListener('abort', () => {
        const index = this.#waiters.indexOf(waiter);
        if (index >= 0) this.#waiters.splice(index, 1);
        reject(abortError());
      }, { once: true });
    });
  }

  private release(): void {
    const waiter = this.#waiters.shift();
    if (waiter) waiter.resolve(() => this.release());
    else this.#available += 1;
  }
}

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}
