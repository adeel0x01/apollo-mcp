import { parentPort } from 'node:worker_threads';

import {
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSRuntime,
  getQuickJS,
} from 'quickjs-emscripten';

import {
  type CallResultMessage,
  type HostToWorkerMessage,
  type StartMessage,
  parseHostMessage,
} from './protocol.js';
import {
  JsonBoundaryError,
  type JsonValue,
  assertJsonWithinLimit,
  truncateDiagnostic,
} from './limits.js';

if (parentPort === null) {
  throw new Error('The sandbox worker must run in a worker thread.');
}

const port = parentPort;

class GuestExecutionError extends Error {
  readonly category: 'syntax' | 'runtime' | 'resource';

  constructor(category: 'syntax' | 'runtime' | 'resource') {
    super('Guest execution failed.');
    this.name = 'GuestExecutionError';
    this.category = category;
  }
}

interface ActiveRuntime {
  runtime: QuickJSRuntime;
  context: QuickJSContext;
  executionId: string;
  allowedCapabilityIds: ReadonlySet<string>;
  limits: StartMessage['limits'];
  pendingCalls: Map<string, QuickJSDeferredPromise>;
  nextCallOrdinal: number;
  consumedEvaluationMs: number;
  activeSliceStartedAt: number | null;
  cancelled: boolean;
  disposed: boolean;
}

let active: ActiveRuntime | null = null;
let startReceived = false;

function monotonicNow(): number {
  return performance.now();
}

function runGuestSlice<T>(state: ActiveRuntime, operation: () => T): T {
  if (state.cancelled) throw new GuestExecutionError('runtime');
  const startedAt = monotonicNow();
  state.activeSliceStartedAt = startedAt;
  try {
    return operation();
  } finally {
    state.consumedEvaluationMs += monotonicNow() - startedAt;
    state.activeSliceStartedAt = null;
  }
}

function shouldInterrupt(state: ActiveRuntime): boolean {
  if (state.cancelled) return true;
  const activeElapsed =
    state.activeSliceStartedAt === null
      ? 0
      : monotonicNow() - state.activeSliceStartedAt;
  return state.consumedEvaluationMs + activeElapsed >= state.limits.evaluationMs;
}

function classifyQuickJsFailure(context: QuickJSContext, error: QuickJSHandle): GuestExecutionError {
  let name = '';
  try {
    const dumped = context.dump(error) as unknown;
    if (
      typeof dumped === 'object' &&
      dumped !== null &&
      'name' in dumped &&
      typeof (dumped as { name?: unknown }).name === 'string'
    ) {
      name = (dumped as { name: string }).name;
    }
  } catch {
    // Never forward QuickJS's raw diagnostic or guest source.
  }

  if (name === 'SyntaxError') return new GuestExecutionError('syntax');
  if (name === 'InternalError' || name === 'RangeError') {
    return new GuestExecutionError('resource');
  }
  return new GuestExecutionError('runtime');
}

function safeDiagnostic(error: unknown): {
  category: 'syntax' | 'runtime' | 'resource';
  diagnostic: string;
} {
  const category =
    error instanceof GuestExecutionError
      ? error.category
      : error instanceof JsonBoundaryError
        ? 'resource'
        : 'runtime';
  const diagnostic =
    category === 'syntax'
      ? 'Guest code has invalid syntax.'
      : category === 'resource'
        ? 'Guest execution exceeded a resource limit.'
        : 'Guest code failed during execution.';
  return { category, diagnostic: truncateDiagnostic(diagnostic) };
}

function jsonHandle(state: ActiveRuntime, value: JsonValue): QuickJSHandle {
  const serialized = JSON.stringify(value);
  const expression = `JSON.parse(${JSON.stringify(serialized)})`;
  const evaluated = runGuestSlice(state, () =>
    state.context.evalCode(expression, 'host-value.js', {
      type: 'global',
      strict: true,
      backtraceBarrier: true,
    }),
  );
  if (evaluated.error) {
    const failure = classifyQuickJsFailure(state.context, evaluated.error);
    evaluated.error.dispose();
    throw failure;
  }
  return evaluated.value;
}

function pumpJobs(state: ActiveRuntime): void {
  const pumped = runGuestSlice(state, () => state.runtime.executePendingJobs());
  if (pumped.error) {
    const failure = classifyQuickJsFailure(state.context, pumped.error);
    pumped.error.dispose();
    throw failure;
  }
}

function rejectedGuestPromise(
  state: ActiveRuntime,
  message: string,
): QuickJSHandle {
  const deferred = state.context.newPromise();
  const error = state.context.newError(message);
  deferred.reject(error);
  error.dispose();
  return deferred.handle;
}

function installApolloBridge(state: ActiveRuntime): void {
  const apollo = state.context.newObject();
  const call = state.context.newFunction('call', (capabilityHandle, argumentsHandle) => {
    let capabilityId: string;
    let argumentsValue: JsonValue;
    try {
      capabilityId = state.context.getString(capabilityHandle);
      argumentsValue = assertJsonWithinLimit(
        state.context.dump(argumentsHandle),
        state.limits.argumentBytes,
      );
    } catch (error) {
      const code =
        error instanceof JsonBoundaryError && error.code === 'JSON_LIMIT_EXCEEDED'
          ? 'Call arguments exceed the sandbox boundary.'
          : 'Call arguments must be JSON-compatible.';
      return rejectedGuestPromise(state, code);
    }

    if (!state.allowedCapabilityIds.has(capabilityId)) {
      return rejectedGuestPromise(state, 'Capability was not declared for this execution.');
    }

    const callId = `call-${state.nextCallOrdinal++}`;
    const deferred = state.context.newPromise();
    state.pendingCalls.set(callId, deferred);
    port.postMessage({
      type: 'call',
      executionId: state.executionId,
      callId,
      capabilityId,
      arguments: argumentsValue,
    });
    return deferred.handle;
  });

  state.context.setProp(apollo, 'call', call);
  state.context.setProp(state.context.global, 'apollo', apollo);
  call.dispose();
  apollo.dispose();

  const frozen = runGuestSlice(state, () =>
    state.context.evalCode(
      'Object.freeze(globalThis.apollo.call); Object.freeze(globalThis.apollo);',
      'endowments.js',
      { type: 'global', strict: true, backtraceBarrier: true },
    ),
  );
  if (frozen.error) {
    const failure = classifyQuickJsFailure(state.context, frozen.error);
    frozen.error.dispose();
    throw failure;
  }
  frozen.value.dispose();
}

function disposeRuntime(state: ActiveRuntime): void {
  if (state.disposed) return;
  state.disposed = true;
  for (const deferred of state.pendingCalls.values()) {
    if (deferred.alive) deferred.dispose();
  }
  state.pendingCalls.clear();
  if (state.context.alive) state.context.dispose();
  if (state.runtime.alive) state.runtime.dispose();
}

async function executeGuest(state: ActiveRuntime, source: string): Promise<void> {
  try {
    installApolloBridge(state);
    port.postMessage({ type: 'ready' });

    const wrappedSource = `(async function () {\n\"use strict\";\n${source}\n}).call(undefined)`;
    const evaluation = runGuestSlice(state, () =>
      state.context.evalCode(wrappedSource, 'guest.js', {
        type: 'global',
        strict: true,
        backtraceBarrier: true,
      }),
    );
    if (evaluation.error) {
      const failure = classifyQuickJsFailure(state.context, evaluation.error);
      evaluation.error.dispose();
      throw failure;
    }

    const promiseHandle = evaluation.value;
    const settledPromise = runGuestSlice(state, () =>
      state.context.resolvePromise(promiseHandle),
    );
    pumpJobs(state);
    const settled = await settledPromise;
    promiseHandle.dispose();

    if (settled.error) {
      const failure = classifyQuickJsFailure(state.context, settled.error);
      settled.error.dispose();
      throw failure;
    }

    const resultHandle = settled.value;
    const result = assertJsonWithinLimit(
      state.context.dump(resultHandle),
      state.limits.resultBytes,
    );
    resultHandle.dispose();

    disposeRuntime(state);
    port.postMessage({ type: 'finish', value: result });
    port.close();
  } catch (error) {
    if (state.cancelled) {
      disposeRuntime(state);
      port.close();
      return;
    }
    const failure = safeDiagnostic(error);
    disposeRuntime(state);
    port.postMessage({ type: 'guest_error', ...failure });
    port.close();
  }
}

async function start(message: StartMessage): Promise<void> {
  const QuickJS = await getQuickJS();
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(message.limits.heapBytes);
  runtime.setMaxStackSize(message.limits.stackBytes);
  runtime.removeModuleLoader();
  const context = runtime.newContext();

  const state: ActiveRuntime = {
    runtime,
    context,
    executionId: message.executionId,
    allowedCapabilityIds: new Set(message.capabilityIds),
    limits: message.limits,
    pendingCalls: new Map(),
    nextCallOrdinal: 1,
    consumedEvaluationMs: 0,
    activeSliceStartedAt: null,
    cancelled: false,
    disposed: false,
  };
  active = state;
  runtime.setInterruptHandler(() => shouldInterrupt(state));
  await executeGuest(state, message.source);
}

function resolveCall(message: CallResultMessage): void {
  const state = active;
  if (state === null || state.cancelled || state.disposed) {
    throw new Error('Call result arrived without an active execution.');
  }
  const deferred = state.pendingCalls.get(message.callId);
  if (deferred === undefined) {
    throw new Error('Call result used an unknown call ID.');
  }
  state.pendingCalls.delete(message.callId);

  const outcome = jsonHandle(state, message.outcome);
  runGuestSlice(state, () => deferred.resolve(outcome));
  outcome.dispose();
  pumpJobs(state);
}

function cancel(): void {
  const state = active;
  if (state !== null) {
    state.cancelled = true;
    disposeRuntime(state);
  }
  port.close();
}

function handleMessage(rawMessage: unknown): void {
  let message: HostToWorkerMessage;
  try {
    message = parseHostMessage(rawMessage);
  } catch {
    cancel();
    throw new Error('Sandbox host protocol violation.');
  }

  if (message.type === 'start') {
    if (startReceived) {
      cancel();
      throw new Error('Sandbox received more than one start message.');
    }
    startReceived = true;
    void start(message).catch((error: unknown) => {
      const failure = safeDiagnostic(error);
      if (active !== null) disposeRuntime(active);
      port.postMessage({ type: 'guest_error', ...failure });
      port.close();
    });
    return;
  }

  if (!startReceived) {
    cancel();
    throw new Error('Sandbox message arrived before start.');
  }

  if (message.type === 'call_result') {
    resolveCall(message);
    return;
  }

  cancel();
}

port.on('message', handleMessage);
