import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { BoundedExecutor } from '../../dist/runtime/executor.js';

class ManualClock {
  nowMs = 0;
  nextId = 1;
  timers = new Map();

  now = () => this.nowMs;

  setTimeout = (callback, delayMs) => {
    const timer = { id: this.nextId++, due: this.nowMs + delayMs, callback };
    this.timers.set(timer.id, timer);
    return timer;
  };

  clearTimeout = (timer) => {
    this.timers.delete(timer.id);
  };

  tick(ms) {
    const target = this.nowMs + ms;
    while (true) {
      const next = [...this.timers.values()]
        .filter((timer) => timer.due <= target)
        .sort((left, right) => left.due - right.due || left.id - right.id)[0];
      if (!next) break;
      this.timers.delete(next.id);
      this.nowMs = next.due;
      next.callback();
    }
    this.nowMs = target;
  }
}

class FakeWorker extends EventEmitter {
  sent = [];
  terminateCount = 0;

  postMessage(message) {
    this.sent.push(message);
  }

  async terminate() {
    this.terminateCount += 1;
    this.emit('exit', 1);
    return 1;
  }
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function startExecution({ broker, signal } = {}) {
  const clock = new ManualClock();
  const worker = new FakeWorker();
  const executor = new BoundedExecutor(
    broker ?? {
      async prepare() {
        return {
          kind: 'read',
          async invoke() {
            return { status: 'success', data: {} };
          },
        };
      },
    },
    { clock, workerFactory: () => worker },
  );
  const result = executor.execute({
    executionId: 'execution-1',
    source: 'return null;',
    capabilityIds: ['allowed'],
    signal,
  });
  worker.emit('online');
  worker.emit('message', { type: 'ready' });
  return { clock, worker, result };
}

test('client cancellation aborts a read and gives the worker 250 ms to clean up', async () => {
  const abort = new AbortController();
  let providerSignal;
  const { clock, worker, result } = startExecution({
    signal: abort.signal,
    broker: {
      async prepare() {
        return {
          kind: 'read',
          invoke({ signal }) {
            providerSignal = signal;
            return new Promise((resolve, reject) => {
              signal.addEventListener('abort', () => reject(new Error('aborted')), {
                once: true,
              });
            });
          },
        };
      },
    },
  });

  worker.emit('message', {
    type: 'call',
    executionId: 'execution-1',
    callId: 'call-1',
    capabilityId: 'allowed',
    arguments: {},
  });
  await flush();
  assert.equal(providerSignal.aborted, false);

  abort.abort();
  await flush();
  assert.equal(providerSignal.aborted, true);
  assert.deepEqual(worker.sent.at(-1), { type: 'cancel', reason: 'client_abort' });
  assert.equal(worker.terminateCount, 0);
  clock.tick(249);
  assert.equal(worker.terminateCount, 0);
  clock.tick(1);

  const completed = await result;
  assert.equal(worker.terminateCount, 1);
  assert.equal(completed.status, 'failure');
  assert.equal(completed.calls[0].status, 'cancelled');
});

test('a sent mutation is indeterminate after cancellation and no new call dispatches', async () => {
  const abort = new AbortController();
  let prepareCount = 0;
  const { clock, worker, result } = startExecution({
    signal: abort.signal,
    broker: {
      async prepare() {
        prepareCount += 1;
        return {
          kind: 'mutation',
          invoke({ signal, markProviderRequestSent }) {
            markProviderRequestSent();
            return new Promise((resolve, reject) => {
              signal.addEventListener('abort', () => reject(new Error('aborted')), {
                once: true,
              });
            });
          },
        };
      },
    },
  });

  worker.emit('message', {
    type: 'call',
    executionId: 'execution-1',
    callId: 'call-1',
    capabilityId: 'allowed',
    arguments: {},
  });
  await flush();
  abort.abort();
  await flush();
  worker.emit('message', {
    type: 'call',
    executionId: 'execution-1',
    callId: 'call-2',
    capabilityId: 'allowed',
    arguments: {},
  });
  await flush();
  assert.equal(prepareCount, 1);
  clock.tick(250);

  const completed = await result;
  assert.equal(completed.status, 'indeterminate');
  assert.equal(completed.calls[0].status, 'indeterminate');
  assert.equal(completed.error.code, 'MUTATION_OUTCOME_INDETERMINATE');
});

test('provider calls time out at 15 seconds rather than the 30 second wall limit', async () => {
  let providerSignal;
  const { clock, worker, result } = startExecution({
    broker: {
      async prepare() {
        return {
          kind: 'read',
          invoke({ signal }) {
            providerSignal = signal;
            return new Promise(() => {});
          },
        };
      },
    },
  });
  worker.emit('message', {
    type: 'call',
    executionId: 'execution-1',
    callId: 'call-1',
    capabilityId: 'allowed',
    arguments: {},
  });
  await flush();
  clock.tick(14_999);
  assert.equal(providerSignal.aborted, false);
  clock.tick(1);
  await flush();
  assert.equal(providerSignal.aborted, true);
  clock.tick(250);
  const completed = await result;
  assert.equal(completed.status, 'timed_out');
  assert.equal(completed.error.code, 'EXECUTION_DEADLINE_EXCEEDED');
});

test('unknown worker fields cause strict protocol cancellation without broker calls', async () => {
  let prepareCount = 0;
  const { clock, worker, result } = startExecution({
    broker: {
      async prepare() {
        prepareCount += 1;
        throw new Error('must not run');
      },
    },
  });
  worker.emit('message', { type: 'finish', value: null, surprise: true });
  await flush();
  clock.tick(250);
  const completed = await result;
  assert.equal(prepareCount, 0);
  assert.equal(completed.status, 'failure');
  assert.equal(completed.error.code, 'SANDBOX_PROTOCOL_ERROR');
});

test('read concurrency never exceeds four calls', async () => {
  let active = 0;
  let maximum = 0;
  const releases = [];
  const { clock, worker, result } = startExecution({
    broker: {
      async prepare() {
        return {
          kind: 'read',
          invoke() {
            active += 1;
            maximum = Math.max(maximum, active);
            return new Promise((resolve) => {
              releases.push(() => {
                active -= 1;
                resolve({ status: 'success' });
              });
            });
          },
        };
      },
    },
  });

  for (let ordinal = 1; ordinal <= 5; ordinal += 1) {
    worker.emit('message', {
      type: 'call',
      executionId: 'execution-1',
      callId: `call-${ordinal}`,
      capabilityId: 'allowed',
      arguments: { ordinal },
    });
  }
  await flush();
  assert.equal(maximum, 4);
  assert.equal(releases.length, 4);

  releases.shift()();
  await flush();
  assert.equal(maximum, 4);
  assert.equal(releases.length, 4);
  for (const release of releases.splice(0)) release();
  await flush();
  await flush();

  worker.emit('message', { type: 'finish', value: null });
  await flush();
  clock.tick(250);
  const completed = await result;
  assert.equal(completed.status, 'success');
  assert.equal(completed.calls.length, 5);
});

test('mutations are serialized to one provider invocation', async () => {
  let active = 0;
  let maximum = 0;
  const releases = [];
  const { clock, worker, result } = startExecution({
    broker: {
      async prepare() {
        return {
          kind: 'mutation',
          invoke({ markProviderRequestSent }) {
            markProviderRequestSent();
            active += 1;
            maximum = Math.max(maximum, active);
            return new Promise((resolve) => {
              releases.push(() => {
                active -= 1;
                resolve({ status: 'success' });
              });
            });
          },
        };
      },
    },
  });

  for (let ordinal = 1; ordinal <= 2; ordinal += 1) {
    worker.emit('message', {
      type: 'call',
      executionId: 'execution-1',
      callId: `call-${ordinal}`,
      capabilityId: 'allowed',
      arguments: {},
    });
  }
  await flush();
  assert.equal(maximum, 1);
  assert.equal(releases.length, 1);
  releases.shift()();
  await flush();
  assert.equal(maximum, 1);
  assert.equal(releases.length, 1);
  releases.shift()();
  await flush();
  await flush();

  worker.emit('message', { type: 'finish', value: null });
  await flush();
  clock.tick(250);
  const completed = await result;
  assert.equal(completed.status, 'success');
  assert.equal(completed.calls.length, 2);
});

test('the twenty-sixth capability call terminates execution', async () => {
  let prepareCount = 0;
  const { clock, worker, result } = startExecution({
    broker: {
      async prepare() {
        prepareCount += 1;
        return {
          kind: 'read',
          async invoke() {
            return { status: 'success' };
          },
        };
      },
    },
  });
  for (let ordinal = 1; ordinal <= 26; ordinal += 1) {
    worker.emit('message', {
      type: 'call',
      executionId: 'execution-1',
      callId: `call-${ordinal}`,
      capabilityId: 'allowed',
      arguments: {},
    });
  }
  await flush();
  clock.tick(250);
  const completed = await result;
  assert.ok(prepareCount <= 25);
  assert.equal(completed.status, 'failure');
  assert.equal(completed.error.code, 'CALL_LIMIT_EXCEEDED');
});
