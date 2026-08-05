import { randomUUID } from 'node:crypto';
import {
  CapabilityDispatcher,
  DispatchPreflightError,
  resolveCapabilityEffects,
} from '../capabilities/dispatcher.js';
import { toJsonValue } from '../capabilities/outcomes.js';
import type { CapabilityRegistry } from '../capabilities/registry.js';
import type { ApolloGateway, EffectTag } from '../capabilities/types.js';
import {
  BoundedExecutor,
  type BrokerCallRequest,
  type CapabilityCallBroker,
  type PreparedBrokerCall,
} from '../runtime/executor.js';
import { projectCapabilityContract } from './contract-view.js';
import type { ExecutionService } from './execute-tool.js';
import type { ExecuteInput, ExecuteOutput } from './schemas.js';

export class CodeModeExecutionService implements ExecutionService {
  readonly #dispatcher: CapabilityDispatcher;

  constructor(
    readonly registry: CapabilityRegistry,
    gateway: ApolloGateway,
  ) {
    this.#dispatcher = new CapabilityDispatcher(
      registry,
      gateway,
      (definition) => projectCapabilityContract(definition).contractVersion,
    );
  }

  async execute(input: ExecuteInput, signal?: AbortSignal): Promise<ExecuteOutput> {
    const executionId = randomUUID();
    const acknowledged = new Set<EffectTag>(input.acknowledgedEffects);
    try {
      const missingStaticEffects = new Set<EffectTag>();
      for (const reference of input.contracts) {
        const definition = this.registry.require(reference.id);
        for (const effect of definition.effects) {
          if (effect !== 'read_only' && !acknowledged.has(effect)) missingStaticEffects.add(effect);
        }
      }
      if (missingStaticEffects.size > 0) {
        return deniedExecution(
          executionId,
          'EFFECT_ACKNOWLEDGEMENT_REQUIRED',
          `Execution requires acknowledgement of: ${[...missingStaticEffects].sort().join(', ')}.`,
        );
      }

      const session = this.#dispatcher.createSession({
        contracts: input.contracts,
        acknowledgedEffects: input.acknowledgedEffects,
      });
      const broker = new DispatchBroker(this.registry, session, acknowledged, new Set(input.contracts.map(({ id }) => id)));
      const runtimeResult = await new BoundedExecutor(broker).execute({
        executionId,
        source: input.code,
        capabilityIds: input.contracts.map(({ id }) => id),
        signal,
      });

      const nestedStatus = nestedOutcomeStatus(runtimeResult.result);
      const status =
        runtimeResult.status === 'timed_out'
          ? 'timed_out'
          : runtimeResult.status === 'indeterminate'
            ? 'indeterminate'
            : runtimeResult.status === 'failure'
              ? 'failure'
              : nestedStatus ?? 'success';
      return {
        executionId: runtimeResult.executionId,
        status,
        ...(runtimeResult.result === undefined ? {} : { result: runtimeResult.result }),
        calls: runtimeResult.calls.map((call) => ({ ...call })),
        warnings: runtimeResult.warnings,
        ...(runtimeResult.error ? { error: runtimeResult.error } : {}),
      };
    } catch (error) {
      if (error instanceof DispatchPreflightError) {
        return deniedExecution(executionId, error.safe.code, error.safe.message, { ...error.safe });
      }
      return deniedExecution(
        executionId,
        'EXECUTION_PREFLIGHT_FAILED',
        'Execution preflight failed safely.',
      );
    }
  }
}

class DispatchBroker implements CapabilityCallBroker {
  constructor(
    readonly registry: CapabilityRegistry,
    readonly session: ReturnType<CapabilityDispatcher['createSession']>,
    readonly acknowledgedEffects: ReadonlySet<EffectTag>,
    readonly allowedIds: ReadonlySet<string>,
  ) {}

  async prepare(request: BrokerCallRequest): Promise<PreparedBrokerCall> {
    if (!this.allowedIds.has(request.capabilityId)) throw new Error('Capability is not allowlisted.');
    const definition = this.registry.require(request.capabilityId);
    const parsed = definition.inputSchema.parse(request.arguments);
    const effects = resolveCapabilityEffects(definition.effects, definition.effectsFor?.(parsed));
    const missing = effects.filter(
      (effect) => effect !== 'read_only' && !this.acknowledgedEffects.has(effect),
    );
    if (missing.length > 0) throw new Error('Required effects were not acknowledged.');
    const kind =
      effects.includes('state_changing') || effects.includes('destructive')
        ? 'mutation'
        : 'read';
    return {
      kind,
      invoke: async ({ signal, markProviderRequestSent }) => {
        return toJsonValue(
          await this.session.dispatch(
            request.capabilityId,
            request.arguments,
            signal,
            markProviderRequestSent,
          ),
        );
      },
    };
  }
}

function nestedOutcomeStatus(value: unknown): ExecuteOutput['status'] | undefined {
  if (!value || typeof value !== 'object' || !('status' in value)) return undefined;
  const status = (value as { status?: unknown }).status;
  if (status === 'partial') return 'partial';
  if (status === 'denied' || status === 'unavailable') return 'denied';
  if (status === 'failure') return 'failure';
  if (status === 'indeterminate') return 'indeterminate';
  return undefined;
}

function deniedExecution(
  executionId: string,
  code: string,
  message: string,
  error?: Record<string, unknown>,
): ExecuteOutput {
  return {
    executionId,
    status: 'denied',
    calls: [],
    warnings: [],
    error:
      error ?? {
        category: 'sandbox',
        code,
        message,
        retryable: false,
        retryAfterMs: null,
        providerStatus: null,
        providerRequestId: null,
        nextAction: 'Retrieve current contracts and explicitly acknowledge required effects.',
      },
  };
}
