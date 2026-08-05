import { randomUUID } from 'node:crypto';
import { Worker, type WorkerOptions } from 'node:worker_threads';

import {
  EXECUTION_LIMITS,
  JsonBoundaryError,
  type JsonValue,
  assertJsonWithinLimit,
  canonicalJsonByteLength,
  utf8ByteLength,
} from './limits.js';
import {
  FIXED_GUEST_LIMITS,
  type CancelMessage,
  type CallMessage,
  type HostToWorkerMessage,
  SandboxProtocolError,
  isExpectedCallId,
  parseWorkerMessage,
} from './protocol.js';

export type ExecutionStatus =
  | 'success'
  | 'failure'
  | 'timed_out'
  | 'indeterminate';

export interface BrokerCallRequest {
  executionId: string;
  callId: string;
  capabilityId: string;
  arguments: JsonValue;
}

export interface BrokerInvocationContext {
  signal: AbortSignal;
  deadlineAt: number;
  markProviderRequestSent(): void;
}

export interface PreparedBrokerCall {
  kind: 'read' | 'mutation';
  invoke(context: BrokerInvocationContext): Promise<JsonValue>;
}

/**
 * `prepare` must only authorize, validate, and classify. It must not contact a
 * provider. Provider I/O belongs exclusively in the returned `invoke` callback
 * so the executor can own concurrency, cancellation, and ambiguity tracking.
 */
export interface CapabilityCallBroker {
  prepare(request: BrokerCallRequest): Promise<PreparedBrokerCall>;
}

export interface ExecuteRuntimeRequest {
  source: string;
  capabilityIds: readonly string[];
  executionId?: string;
  signal?: AbortSignal;
}

export interface RuntimeCallSummary {
  callId: string;
  capabilityId: string;
  status: 'success' | 'failure' | 'cancelled' | 'indeterminate';
  kind: 'read' | 'mutation' | 'unknown';
  providerRequestSent: boolean;
}

export interface RuntimeExecutionResult {
  executionId: string;
  status: ExecutionStatus;
  result?: JsonValue;
  calls: RuntimeCallSummary[];
  warnings: string[];
  error?: {
    category: 'validation' | 'sandbox' | 'timeout' | 'internal';
    code: string;
    message: string;
    retryable: boolean;
    nextAction: string | null;
  };
}

export interface RuntimeClock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): ReturnType<typeof setTimeout>;
  clearTimeout(timer: ReturnType<typeof setTimeout>): void;
}

export interface RuntimeWorker {
  postMessage(message: HostToWorkerMessage): void;
  terminate(): Promise<number>;
  on(event: 'message', listener: (message: unknown) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'exit', listener: (exitCode: number) => void): this;
  once(event: 'online', listener: () => void): this;
  once(event: 'exit', listener: (exitCode: number) => void): this;
  off(event: 'exit', listener: (exitCode: number) => void): this;
}

export type RuntimeWorkerFactory = () => RuntimeWorker;

const systemClock: RuntimeClock = {
  now: () => performance.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (timer) => clearTimeout(timer),
};

function defaultWorkerFactory(): RuntimeWorker {
  const options: WorkerOptions = {
    env: {},
    execArgv: [],
    resourceLimits: {
      maxOldGenerationSizeMb: 64,
      maxYoungGenerationSizeMb: 16,
      stackSizeMb: 4,
    },
  };
  return new Worker(new URL('./worker.js', import.meta.url), options);
}

class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly capacity: number) {}

  async acquire(): Promise<() => void> {
    if (this.active >= this.capacity) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      this.waiters.shift()?.();
    };
  }
}

function safeError(
  category: RuntimeExecutionResult['error'] extends infer T
    ? T extends { category: infer C }
      ? C
      : never
    : never,
  code: string,
  message: string,
  nextAction: string | null,
): NonNullable<RuntimeExecutionResult['error']> {
  return { category, code, message, retryable: false, nextAction };
}

function failureOutcome(
  capabilityId: string,
  code: string,
  message: string,
): JsonValue {
  return {
    status: 'failure',
    capabilityId,
    error: {
      category: 'sandbox',
      code,
      message,
      retryable: false,
      retryAfterMs: null,
      providerStatus: null,
      providerRequestId: null,
      nextAction: null,
    },
    meta: {},
  };
}

interface MutableCallRecord extends RuntimeCallSummary {
  ordinal: number;
}

interface ActiveExecution {
  executionId: string;
  state: 'running' | 'cancelling' | 'completed';
  deadlineAt: number;
  worker: RuntimeWorker;
  allowedCapabilityIds: ReadonlySet<string>;
  callCount: number;
  nextCallOrdinal: number;
  ready: boolean;
  terminalMessageReceived: boolean;
  callRecords: MutableCallRecord[];
  activeControllers: Map<string, AbortController>;
  activeCalls: Set<Promise<void>>;
  sentMutation: boolean;
  deadlineTimer: ReturnType<typeof setTimeout>;
  clientSignal: AbortSignal | null;
  clientAbortListener: (() => void) | null;
  resolve: (result: RuntimeExecutionResult) => void;
  finalized: boolean;
}

export interface BoundedExecutorOptions {
  workerFactory?: RuntimeWorkerFactory;
  clock?: RuntimeClock;
}

export class BoundedExecutor {
  private readonly workerFactory: RuntimeWorkerFactory;
  private readonly clock: RuntimeClock;

  constructor(
    private readonly broker: CapabilityCallBroker,
    options: BoundedExecutorOptions = {},
  ) {
    this.workerFactory = options.workerFactory ?? defaultWorkerFactory;
    this.clock = options.clock ?? systemClock;
  }

  async execute(request: ExecuteRuntimeRequest): Promise<RuntimeExecutionResult> {
    const executionId = request.executionId ?? randomUUID();
    const preflightFailure = this.preflight(executionId, request);
    if (preflightFailure !== null) return preflightFailure;

    if (request.signal?.aborted) {
      return {
        executionId,
        status: 'failure',
        calls: [],
        warnings: [],
        error: safeError(
          'sandbox',
          'EXECUTION_CANCELLED',
          'Execution was cancelled before it started.',
          null,
        ),
      };
    }

    const worker = this.workerFactory();
    const startedAt = this.clock.now();

    return new Promise<RuntimeExecutionResult>((resolve) => {
      const execution: ActiveExecution = {
        executionId,
        state: 'running',
        deadlineAt: startedAt + EXECUTION_LIMITS.overallExecutionMs,
        worker,
        allowedCapabilityIds: new Set(request.capabilityIds),
        callCount: 0,
        nextCallOrdinal: 1,
        ready: false,
        terminalMessageReceived: false,
        callRecords: [],
        activeControllers: new Map(),
        activeCalls: new Set(),
        sentMutation: false,
        deadlineTimer: this.clock.setTimeout(() => {
          void this.cancelExecution(execution, 'deadline');
        }, EXECUTION_LIMITS.overallExecutionMs),
        clientSignal: request.signal ?? null,
        clientAbortListener: null,
        resolve,
        finalized: false,
      };

      if (request.signal !== undefined) {
        execution.clientAbortListener = () => {
          void this.cancelExecution(execution, 'client_abort');
        };
        request.signal.addEventListener('abort', execution.clientAbortListener, {
          once: true,
        });
      }

      worker.on('message', (rawMessage) => {
        void this.handleWorkerMessage(execution, rawMessage);
      });
      worker.on('error', () => {
        void this.failProtocol(execution, 'SANDBOX_WORKER_ERROR');
      });
      worker.on('exit', (exitCode) => {
        if (!execution.finalized && !execution.terminalMessageReceived) {
          void this.failProtocol(
            execution,
            exitCode === 0 ? 'SANDBOX_EARLY_EXIT' : 'SANDBOX_WORKER_ERROR',
          );
        }
      });
      worker.once('online', () => {
        if (execution.state !== 'running') return;
        worker.postMessage({
          type: 'start',
          executionId,
          source: request.source,
          capabilityIds: [...request.capabilityIds],
          limits: FIXED_GUEST_LIMITS,
        });
      });
    });
  }

  private preflight(
    executionId: string,
    request: ExecuteRuntimeRequest,
  ): RuntimeExecutionResult | null {
    const invalid = (
      code: string,
      message: string,
    ): RuntimeExecutionResult => ({
      executionId,
      status: 'failure',
      calls: [],
      warnings: [],
      error: safeError('validation', code, message, null),
    });

    if (!/^[A-Za-z0-9_-]{1,128}$/u.test(executionId)) {
      return invalid('INVALID_EXECUTION_ID', 'Execution ID is invalid.');
    }
    const sourceBytes = utf8ByteLength(request.source);
    if (sourceBytes < 1 || sourceBytes > EXECUTION_LIMITS.sourceBytes) {
      return invalid(
        'SOURCE_LIMIT_EXCEEDED',
        'Guest source must be between 1 byte and 16 KiB.',
      );
    }
    if (
      request.capabilityIds.length < 1 ||
      request.capabilityIds.length > EXECUTION_LIMITS.declaredContracts
    ) {
      return invalid(
        'CONTRACT_LIMIT_EXCEEDED',
        'Execution must declare between one and ten capabilities.',
      );
    }
    if (new Set(request.capabilityIds).size !== request.capabilityIds.length) {
      return invalid(
        'DUPLICATE_CAPABILITY',
        'Declared capability IDs must be unique.',
      );
    }
    if (
      request.capabilityIds.some(
        (id) => !/^[a-z0-9_]{1,128}$/u.test(id),
      )
    ) {
      return invalid('INVALID_CAPABILITY_ID', 'A declared capability ID is invalid.');
    }
    return null;
  }

  private async handleWorkerMessage(
    execution: ActiveExecution,
    rawMessage: unknown,
  ): Promise<void> {
    if (execution.state !== 'running' || execution.finalized) return;

    let message;
    try {
      message = parseWorkerMessage(rawMessage);
    } catch {
      await this.failProtocol(execution, 'SANDBOX_PROTOCOL_ERROR');
      return;
    }

    if (message.type === 'ready') {
      if (execution.ready) {
        await this.failProtocol(execution, 'SANDBOX_PROTOCOL_ERROR');
        return;
      }
      execution.ready = true;
      return;
    }

    if (!execution.ready) {
      await this.failProtocol(execution, 'SANDBOX_PROTOCOL_ERROR');
      return;
    }

    if (message.type === 'call') {
      const task = this.handleCall(execution, message);
      execution.activeCalls.add(task);
      void task.finally(() => execution.activeCalls.delete(task));
      return;
    }

    execution.terminalMessageReceived = true;
    if (message.type === 'guest_error') {
      await this.finalize(execution, {
        executionId: execution.executionId,
        status: 'failure',
        calls: this.callSummaries(execution),
        warnings: [],
        error: safeError(
          'sandbox',
          message.category === 'resource'
            ? 'GUEST_RESOURCE_LIMIT_EXCEEDED'
            : 'GUEST_EXECUTION_FAILED',
          message.diagnostic,
          'Correct the bounded guest program and execute again.',
        ),
      });
      return;
    }

    if (execution.activeCalls.size > 0) {
      await this.cancelExecution(execution, 'protocol_error');
      return;
    }

    const result: RuntimeExecutionResult = {
      executionId: execution.executionId,
      status: 'success',
      result: message.value,
      calls: this.callSummaries(execution),
      warnings: [],
    };
    try {
      assertJsonWithinLimit(result, EXECUTION_LIMITS.aggregateOutputBytes);
    } catch {
      result.status = 'failure';
      delete result.result;
      result.error = safeError(
        'sandbox',
        'AGGREGATE_OUTPUT_LIMIT_EXCEEDED',
        'Execution output exceeds the 512 KiB aggregate boundary.',
        'Return a smaller result.',
      );
    }
    await this.finalize(execution, result);
  }

  private async handleCall(
    execution: ActiveExecution,
    message: CallMessage,
  ): Promise<void> {
    if (
      execution.state !== 'running' ||
      message.executionId !== execution.executionId ||
      !isExpectedCallId(message.callId, execution.nextCallOrdinal)
    ) {
      await this.failProtocol(execution, 'SANDBOX_PROTOCOL_ERROR');
      return;
    }
    execution.nextCallOrdinal += 1;

    if (!execution.allowedCapabilityIds.has(message.capabilityId)) {
      await this.failProtocol(execution, 'UNDECLARED_CAPABILITY');
      return;
    }
    execution.callCount += 1;
    if (execution.callCount > EXECUTION_LIMITS.totalCalls) {
      await this.failProtocol(execution, 'CALL_LIMIT_EXCEEDED');
      return;
    }

    const record: MutableCallRecord = {
      ordinal: execution.callCount,
      callId: message.callId,
      capabilityId: message.capabilityId,
      status: 'failure',
      kind: 'unknown',
      providerRequestSent: false,
    };
    execution.callRecords.push(record);

    let prepared: PreparedBrokerCall;
    try {
      prepared = await this.broker.prepare({
        executionId: execution.executionId,
        callId: message.callId,
        capabilityId: message.capabilityId,
        arguments: message.arguments,
      });
      if (prepared.kind !== 'read' && prepared.kind !== 'mutation') {
        throw new Error('Invalid broker call kind.');
      }
      record.kind = prepared.kind;
    } catch {
      record.status = 'failure';
      this.postCallResult(
        execution,
        message.callId,
        failureOutcome(
          message.capabilityId,
          'CAPABILITY_PREPARATION_FAILED',
          'The capability call was denied before provider dispatch.',
        ),
      );
      return;
    }

    const semaphore =
      prepared.kind === 'read'
        ? this.readSemaphoreFor(execution)
        : this.mutationSemaphoreFor(execution);
    const release = await semaphore.acquire();

    try {
      if (execution.state !== 'running') {
        record.status = 'cancelled';
        return;
      }

      const remainingMs = execution.deadlineAt - this.clock.now();
      if (remainingMs <= 0) {
        record.status = 'cancelled';
        await this.cancelExecution(execution, 'deadline');
        return;
      }

      const controller = new AbortController();
      execution.activeControllers.set(message.callId, controller);
      let providerTimedOut = false;
      const providerTimer = this.clock.setTimeout(() => {
        providerTimedOut = true;
        record.status =
          prepared.kind === 'mutation' && record.providerRequestSent
            ? 'indeterminate'
            : 'cancelled';
        controller.abort();
        void this.cancelExecution(execution, 'deadline');
      }, Math.min(EXECUTION_LIMITS.providerCallMs, remainingMs));

      let outcome: JsonValue;
      try {
        outcome = await prepared.invoke({
          signal: controller.signal,
          deadlineAt:
            this.clock.now() + Math.min(EXECUTION_LIMITS.providerCallMs, remainingMs),
          markProviderRequestSent: () => {
            record.providerRequestSent = true;
            if (prepared.kind === 'mutation') execution.sentMutation = true;
          },
        });
        outcome = assertJsonWithinLimit(
          outcome,
          EXECUTION_LIMITS.capabilityOutcomeBytes,
        );
        record.status = 'success';
      } catch (error) {
        if (providerTimedOut || controller.signal.aborted) {
          record.status =
            prepared.kind === 'mutation' && record.providerRequestSent
              ? 'indeterminate'
              : 'cancelled';
          await this.cancelExecution(execution, 'deadline');
          return;
        }
        record.status = 'failure';
        outcome = failureOutcome(
          message.capabilityId,
          error instanceof JsonBoundaryError && error.code === 'JSON_LIMIT_EXCEEDED'
            ? 'RESULT_LIMIT_EXCEEDED'
            : 'CAPABILITY_EXECUTION_FAILED',
          error instanceof JsonBoundaryError
            ? 'Capability outcome exceeds the 256 KiB boundary.'
            : 'Capability execution failed safely.',
        );
      } finally {
        this.clock.clearTimeout(providerTimer);
        execution.activeControllers.delete(message.callId);
      }

      this.postCallResult(execution, message.callId, outcome);
    } finally {
      release();
    }
  }

  private readonly readSemaphores = new WeakMap<ActiveExecution, Semaphore>();
  private readonly mutationSemaphores = new WeakMap<ActiveExecution, Semaphore>();

  private readSemaphoreFor(execution: ActiveExecution): Semaphore {
    let semaphore = this.readSemaphores.get(execution);
    if (semaphore === undefined) {
      semaphore = new Semaphore(EXECUTION_LIMITS.concurrentReads);
      this.readSemaphores.set(execution, semaphore);
    }
    return semaphore;
  }

  private mutationSemaphoreFor(execution: ActiveExecution): Semaphore {
    let semaphore = this.mutationSemaphores.get(execution);
    if (semaphore === undefined) {
      semaphore = new Semaphore(EXECUTION_LIMITS.concurrentMutations);
      this.mutationSemaphores.set(execution, semaphore);
    }
    return semaphore;
  }

  private postCallResult(
    execution: ActiveExecution,
    callId: string,
    outcome: JsonValue,
  ): void {
    if (execution.state !== 'running') return;
    execution.worker.postMessage({ type: 'call_result', callId, outcome });
  }

  private async failProtocol(
    execution: ActiveExecution,
    code: string,
  ): Promise<void> {
    if (execution.finalized) return;
    await this.cancelAndFinalize(execution, 'protocol_error', {
      executionId: execution.executionId,
      status: execution.sentMutation ? 'indeterminate' : 'failure',
      calls: this.callSummaries(execution),
      warnings: execution.sentMutation
        ? ['A state-changing provider request may have completed; reconcile before retrying.']
        : [],
      error: safeError(
        'sandbox',
        code,
        'The sandbox protocol was rejected.',
        execution.sentMutation
          ? 'Inspect the affected Apollo record before attempting another mutation.'
          : null,
      ),
    });
  }

  private async cancelExecution(
    execution: ActiveExecution,
    reason: CancelMessage['reason'],
  ): Promise<void> {
    if (execution.finalized) return;
    for (const record of execution.callRecords) {
      if (!execution.activeControllers.has(record.callId)) continue;
      record.status =
        record.kind === 'mutation' && record.providerRequestSent
          ? 'indeterminate'
          : 'cancelled';
    }
    const indeterminate = execution.sentMutation;
    await this.cancelAndFinalize(execution, reason, {
      executionId: execution.executionId,
      status: indeterminate
        ? 'indeterminate'
        : reason === 'deadline'
          ? 'timed_out'
          : 'failure',
      calls: this.callSummaries(execution),
      warnings: indeterminate
        ? ['A state-changing provider request may have completed; reconcile before retrying.']
        : [],
      error: safeError(
        indeterminate ? 'timeout' : reason === 'deadline' ? 'timeout' : 'sandbox',
        indeterminate
          ? 'MUTATION_OUTCOME_INDETERMINATE'
          : reason === 'deadline'
            ? 'EXECUTION_DEADLINE_EXCEEDED'
            : 'EXECUTION_CANCELLED',
        indeterminate
          ? 'Execution stopped after a mutation may have reached Apollo.'
          : reason === 'deadline'
            ? 'Execution exceeded its deadline.'
            : 'Execution was cancelled.',
        indeterminate
          ? 'Inspect the affected Apollo record before attempting another mutation.'
          : null,
      ),
    });
  }

  private async cancelAndFinalize(
    execution: ActiveExecution,
    reason: CancelMessage['reason'],
    result: RuntimeExecutionResult,
  ): Promise<void> {
    if (execution.state === 'running') execution.state = 'cancelling';
    for (const controller of execution.activeControllers.values()) controller.abort();
    try {
      execution.worker.postMessage({ type: 'cancel', reason });
    } catch {
      // The worker may already have exited; forced cleanup below is still safe.
    }
    await this.finalize(execution, result);
  }

  private callSummaries(execution: ActiveExecution): RuntimeCallSummary[] {
    return execution.callRecords
      .slice()
      .sort((left, right) => left.ordinal - right.ordinal)
      .map(({ ordinal: _ordinal, ...record }) => ({ ...record }));
  }

  private async finalize(
    execution: ActiveExecution,
    result: RuntimeExecutionResult,
  ): Promise<void> {
    if (execution.finalized) return;
    execution.finalized = true;
    execution.state = 'completed';
    this.clock.clearTimeout(execution.deadlineTimer);
    if (execution.clientSignal !== null && execution.clientAbortListener !== null) {
      execution.clientSignal.removeEventListener(
        'abort',
        execution.clientAbortListener,
      );
    }
    for (const controller of execution.activeControllers.values()) controller.abort();
    execution.activeControllers.clear();

    // Ensure even failure envelopes remain within the aggregate boundary.
    if (canonicalJsonByteLength(result) > EXECUTION_LIMITS.aggregateOutputBytes) {
      result = {
        executionId: execution.executionId,
        status: execution.sentMutation ? 'indeterminate' : 'failure',
        calls: [],
        warnings: [],
        error: safeError(
          'sandbox',
          'AGGREGATE_OUTPUT_LIMIT_EXCEEDED',
          'Execution output exceeds the aggregate boundary.',
          null,
        ),
      };
    }

    await this.stopWorker(execution.worker);
    execution.resolve(result);
  }

  private async stopWorker(worker: RuntimeWorker): Promise<void> {
    await new Promise<void>((resolve) => {
      let settled = false;
      let cleanupTimer: ReturnType<typeof setTimeout>;
      const finish = () => {
        if (settled) return;
        settled = true;
        this.clock.clearTimeout(cleanupTimer);
        worker.off('exit', onExit);
        resolve();
      };
      const onExit = () => finish();
      worker.once('exit', onExit);
      cleanupTimer = this.clock.setTimeout(() => {
        void worker.terminate().then(finish, finish);
      }, EXECUTION_LIMITS.workerCleanupGraceMs);
    });
  }
}
