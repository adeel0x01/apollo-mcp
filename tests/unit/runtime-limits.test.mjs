import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EXECUTION_LIMITS,
  JsonBoundaryError,
  assertJsonWithinLimit,
  canonicalJson,
  canonicalJsonByteLength,
  truncateDiagnostic,
  utf8ByteLength,
} from '../../dist/runtime/limits.js';

test('execution limits exactly match the Feature 001 contract', () => {
  assert.deepEqual(EXECUTION_LIMITS, {
    sourceBytes: 16 * 1024,
    declaredContracts: 10,
    totalCalls: 25,
    concurrentReads: 4,
    concurrentMutations: 1,
    quickJsHeapBytes: 32 * 1024 * 1024,
    quickJsStackBytes: 1 * 1024 * 1024,
    guestEvaluationMs: 1_000,
    overallExecutionMs: 30_000,
    providerCallMs: 15_000,
    workerCleanupGraceMs: 250,
    callArgumentsBytes: 64 * 1024,
    capabilityOutcomeBytes: 256 * 1024,
    guestResultBytes: 256 * 1024,
    aggregateOutputBytes: 512 * 1024,
    diagnosticsBytes: 8 * 1024,
  });
  assert.equal(Object.isFrozen(EXECUTION_LIMITS), true);
});

test('canonical JSON sorts keys and measures UTF-8 bytes', () => {
  assert.equal(canonicalJson({ z: 1, a: ['é', -0] }), '{"a":["é",0],"z":1}');
  assert.equal(
    canonicalJsonByteLength({ value: 'é' }),
    Buffer.byteLength('{"value":"é"}', 'utf8'),
  );
  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  const normalized = assertJsonWithinLimit(polluted, 1_024);
  assert.equal(Object.getPrototypeOf(normalized), Object.prototype);
  assert.equal(Object.hasOwn(normalized, '__proto__'), true);
  assert.equal({}.polluted, undefined);
});

test('JSON boundaries accept the exact ceiling and reject one byte over', () => {
  const exact = 'é'.repeat(16);
  const exactBytes = canonicalJsonByteLength(exact);
  assert.equal(assertJsonWithinLimit(exact, exactBytes), exact);
  assert.throws(
    () => assertJsonWithinLimit(exact, exactBytes - 1),
    (error) =>
      error instanceof JsonBoundaryError &&
      error.code === 'JSON_LIMIT_EXCEEDED' &&
      error.actualBytes === exactBytes,
  );
});

test('JSON conversion rejects forbidden, exotic, cyclic, and non-finite values', () => {
  const cyclic = {};
  cyclic.self = cyclic;
  for (const value of [
    undefined,
    1n,
    () => {},
    Symbol('x'),
    Number.NaN,
    Number.POSITIVE_INFINITY,
    new Date(),
    new Map(),
    cyclic,
  ]) {
    assert.throws(
      () => canonicalJson(value),
      (error) =>
        error instanceof JsonBoundaryError && error.code === 'INVALID_JSON_VALUE',
    );
  }
});

test('diagnostics truncate at a UTF-8 boundary with a marker', () => {
  const truncated = truncateDiagnostic('🙂'.repeat(20), 31);
  assert.ok(utf8ByteLength(truncated) <= 31);
  assert.match(truncated, /\[truncated\]$/u);
  assert.equal(truncated.includes('\uFFFD'), false);
});
