import assert from 'node:assert/strict';
import test from 'node:test';

import { BoundedExecutor } from '../../dist/runtime/executor.js';

function executorWithRecordingBroker() {
  const calls = [];
  const executor = new BoundedExecutor({
    async prepare(request) {
      calls.push(request);
      return {
        kind: 'read',
        async invoke() {
          return {
            status: 'success',
            capabilityId: request.capabilityId,
            data: request.arguments,
            meta: {},
          };
        },
      };
    },
  });
  return { executor, calls };
}

test('guest has no Node, network, filesystem, timer, console, or module authority', async () => {
  const { executor, calls } = executorWithRecordingBroker();
  const result = await executor.execute({
    source: `
      return {
        process: typeof process,
        require: typeof require,
        fetch: typeof fetch,
        xhr: typeof XMLHttpRequest,
        timer: typeof setTimeout,
        console: typeof console,
        constructorEscape: globalThis.constructor.constructor('return typeof process')()
      };
    `,
    capabilityIds: ['allowed'],
  });

  assert.equal(result.status, 'success');
  assert.deepEqual(result.result, {
    console: 'undefined',
    constructorEscape: 'undefined',
    fetch: 'undefined',
    process: 'undefined',
    require: 'undefined',
    timer: 'undefined',
    xhr: 'undefined',
  });
  assert.equal(calls.length, 0);
});

test('allowlisted async capability calls cross only the curated broker', async () => {
  const { executor, calls } = executorWithRecordingBroker();
  const result = await executor.execute({
    source: 'return await apollo.call("allowed", { value: 42 });',
    capabilityIds: ['allowed'],
  });

  assert.equal(result.status, 'success');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].capabilityId, 'allowed');
  assert.deepEqual(calls[0].arguments, { value: 42 });
  assert.deepEqual(result.result, {
    capabilityId: 'allowed',
    data: { value: 42 },
    meta: {},
    status: 'success',
  });
});

test('undeclared calls are rejected inside the sandbox with zero broker calls', async () => {
  const { executor, calls } = executorWithRecordingBroker();
  const result = await executor.execute({
    source: `
      try {
        await apollo.call('not_declared', {});
        return 'unexpected';
      } catch {
        return 'denied';
      }
    `,
    capabilityIds: ['allowed'],
  });
  assert.equal(result.status, 'success');
  assert.equal(result.result, 'denied');
  assert.equal(calls.length, 0);
});

test('dynamic imports and mutation of the frozen bridge are denied', async () => {
  const { executor, calls } = executorWithRecordingBroker();
  const result = await executor.execute({
    source: `
      let importBlocked = false;
      let bridgeFrozen = Object.isFrozen(apollo) && Object.isFrozen(apollo.call);
      try { await import('node:fs'); } catch { importBlocked = true; }
      try { apollo.call = () => 'escaped'; } catch {}
      return { importBlocked, bridgeFrozen, callUnchanged: typeof apollo.call === 'function' };
    `,
    capabilityIds: ['allowed'],
  });
  assert.equal(result.status, 'success');
  assert.deepEqual(result.result, {
    bridgeFrozen: true,
    callUnchanged: true,
    importBlocked: true,
  });
  assert.equal(calls.length, 0);
});

test('each execution receives a fresh QuickJS global', async () => {
  const { executor } = executorWithRecordingBroker();
  const first = await executor.execute({
    source: 'globalThis.marker = 42; return globalThis.marker;',
    capabilityIds: ['allowed'],
  });
  const second = await executor.execute({
    source: 'return typeof globalThis.marker;',
    capabilityIds: ['allowed'],
  });
  assert.equal(first.result, 42);
  assert.equal(second.result, 'undefined');
});

test('CPU loops are interrupted at the cumulative one-second guest budget', async () => {
  const { executor, calls } = executorWithRecordingBroker();
  const started = performance.now();
  const result = await executor.execute({
    source: 'while (true) {}',
    capabilityIds: ['allowed'],
  });
  const elapsed = performance.now() - started;

  assert.equal(result.status, 'failure');
  assert.equal(result.error.code, 'GUEST_RESOURCE_LIMIT_EXCEEDED');
  assert.ok(elapsed >= 800, `watchdog fired unexpectedly early at ${elapsed} ms`);
  assert.ok(elapsed < 5_000, `watchdog failed to bound execution (${elapsed} ms)`);
  assert.equal(calls.length, 0);
});

test('time awaiting a host capability is excluded from guest CPU accounting', async () => {
  const executor = new BoundedExecutor({
    async prepare(request) {
      return {
        kind: 'read',
        async invoke() {
          await new Promise((resolve) => setTimeout(resolve, 1_100));
          return {
            status: 'success',
            capabilityId: request.capabilityId,
            data: { waited: true },
            meta: {},
          };
        },
      };
    },
  });
  const result = await executor.execute({
    source: 'return await apollo.call("allowed", {});',
    capabilityIds: ['allowed'],
  });
  assert.equal(result.status, 'success');
  assert.equal(result.result.data.waited, true);
});

test('stack and heap pressure produce sanitized resource failures', async () => {
  const { executor } = executorWithRecordingBroker();
  const stack = await executor.execute({
    source: 'function recurse() { return recurse(); } return recurse();',
    capabilityIds: ['allowed'],
  });
  assert.equal(stack.status, 'failure');
  assert.equal(stack.error.code, 'GUEST_RESOURCE_LIMIT_EXCEEDED');

  const heap = await executor.execute({
    source: `
      const retained = [];
      while (true) retained.push(new Uint8Array(1024 * 1024));
    `,
    capabilityIds: ['allowed'],
  });
  assert.equal(heap.status, 'failure');
  assert.equal(heap.error.code, 'GUEST_RESOURCE_LIMIT_EXCEEDED');
});

test('source and final-result byte ceilings fail before provider dispatch', async () => {
  const { executor, calls } = executorWithRecordingBroker();
  const sourceFailure = await executor.execute({
    source: 'x'.repeat(16 * 1024 + 1),
    capabilityIds: ['allowed'],
  });
  assert.equal(sourceFailure.status, 'failure');
  assert.equal(sourceFailure.error.code, 'SOURCE_LIMIT_EXCEEDED');

  const resultFailure = await executor.execute({
    source: "return 'x'.repeat(300000);",
    capabilityIds: ['allowed'],
  });
  assert.equal(resultFailure.status, 'failure');
  assert.equal(resultFailure.error.code, 'GUEST_RESOURCE_LIMIT_EXCEEDED');
  assert.equal(calls.length, 0);
});
