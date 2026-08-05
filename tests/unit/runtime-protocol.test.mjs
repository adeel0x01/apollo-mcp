import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FIXED_GUEST_LIMITS,
  SandboxProtocolError,
  isExpectedCallId,
  parseHostMessage,
  parseWorkerMessage,
} from '../../dist/runtime/protocol.js';

const start = {
  type: 'start',
  executionId: 'execution-1',
  source: 'return null;',
  capabilityIds: ['search_people'],
  limits: FIXED_GUEST_LIMITS,
};

test('strict protocol accepts valid fixed-limit messages', () => {
  assert.deepEqual(parseHostMessage(start), start);
  assert.deepEqual(parseWorkerMessage({ type: 'ready' }), { type: 'ready' });
  assert.equal(
    JSON.stringify(parseWorkerMessage({
      type: 'call',
      executionId: 'execution-1',
      callId: 'call-1',
      capabilityId: 'search_people',
      arguments: { page: 1 },
    })),
    JSON.stringify({
      type: 'call',
      executionId: 'execution-1',
      callId: 'call-1',
      capabilityId: 'search_people',
      arguments: { page: 1 },
    }),
  );
});

test('unknown fields, message types, duplicate IDs, and relaxed limits are rejected', () => {
  const invalidMessages = [
    { ...start, extra: true },
    { ...start, type: 'launch' },
    { ...start, capabilityIds: ['search_people', 'search_people'] },
    {
      ...start,
      limits: { ...FIXED_GUEST_LIMITS, heapBytes: FIXED_GUEST_LIMITS.heapBytes + 1 },
    },
    { type: 'ready', extra: true },
    { type: 'mystery' },
  ];
  for (const message of invalidMessages) {
    assert.throws(
      () =>
        message.type === 'ready' || message.type === 'mystery'
          ? parseWorkerMessage(message)
          : parseHostMessage(message),
      SandboxProtocolError,
    );
  }
});

test('source, argument, result, outcome, and diagnostic boundaries are enforced', () => {
  assert.throws(
    () => parseHostMessage({ ...start, source: 'x'.repeat(16 * 1024 + 1) }),
    SandboxProtocolError,
  );
  assert.throws(
    () =>
      parseWorkerMessage({
        type: 'call',
        executionId: 'execution-1',
        callId: 'call-1',
        capabilityId: 'search_people',
        arguments: 'x'.repeat(64 * 1024),
      }),
    SandboxProtocolError,
  );
  assert.throws(
    () => parseWorkerMessage({ type: 'finish', value: 'x'.repeat(256 * 1024) }),
    SandboxProtocolError,
  );
  assert.throws(
    () =>
      parseHostMessage({
        type: 'call_result',
        callId: 'call-1',
        outcome: 'x'.repeat(256 * 1024),
      }),
    SandboxProtocolError,
  );
  assert.throws(
    () =>
      parseWorkerMessage({
        type: 'guest_error',
        category: 'runtime',
        diagnostic: 'é'.repeat(4 * 1024 + 1),
      }),
    SandboxProtocolError,
  );
});

test('call ordinals are exact and monotonic', () => {
  assert.equal(isExpectedCallId('call-1', 1), true);
  assert.equal(isExpectedCallId('call-3', 2), false);
  assert.equal(isExpectedCallId('other', 1), false);
});
