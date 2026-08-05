import assert from 'node:assert/strict';
import test from 'node:test';
import {
  JsonConversionError,
  normalizeError,
  sanitizeDiagnostic,
  successOutcome,
  toBoundedJsonValue,
  toJsonValue,
} from '../../dist/capabilities/index.js';

test('JSON conversion rejects cycles, non-JSON values, and byte overflow', () => {
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => toJsonValue(cyclic), (error) => error instanceof JsonConversionError && error.code === 'JSON_CYCLE');
  assert.throws(() => toJsonValue({ value: Number.NaN }), (error) => error.code === 'NON_JSON_VALUE');
  assert.throws(() => toBoundedJsonValue({ value: 'x'.repeat(100) }, 20), (error) => error.code === 'RESULT_LIMIT_EXCEEDED');
});

test('safe success/no-op/partial outcomes remain bounded JSON', () => {
  const success = successOutcome('search_people', { people: [{ id: 'person_id_placeholder' }] });
  assert.equal(success.status, 'success');
  assert.deepEqual(success.data, { people: [{ id: 'person_id_placeholder' }] });

  const noOp = successOutcome('append_contact_labels', { contact: { id: 'contact_id_placeholder' } }, {
    status: 'no_op', warnings: [{ code: 'ALREADY_PRESENT', message: 'No change was required.' }],
  });
  assert.equal(noOp.status, 'no_op');
  assert.equal(noOp.warnings.length, 1);

  const partial = successOutcome('search_contacts', { contacts: [] }, {
    status: 'partial', warnings: [{ code: 'PAGE_LIMIT', message: 'More rows are available.' }],
  });
  assert.equal(partial.status, 'partial');
});

test('error normalization classifies provider metadata without retaining raw payloads', () => {
  const error = normalizeError({
    category: 'rate_limit',
    code: 'APOLLO_RATE_LIMITED',
    message: 'raw provider body contains person@example.com and api_key=super-secret-value',
    retryable: true,
    retryAfterMs: 5000,
    providerStatus: 429,
    providerRequestId: 'request-123',
  });
  assert.equal(error.category, 'rate_limit');
  assert.equal(error.retryAfterMs, 5000);
  assert.equal(error.providerStatus, 429);
  assert.equal(error.providerRequestId, 'request-123');
  assert.doesNotMatch(JSON.stringify(error), /person@example\.com|super-secret-value/);
});

test('diagnostic sanitizer redacts emails, bearer tokens, and credential assignments', () => {
  const result = sanitizeDiagnostic(
    'email=user@example.com Authorization: Bearer abcdefghijklmnop x-api-key=secret-value',
  );
  assert.doesNotMatch(result, /user@example\.com|abcdefghijklmnop|secret-value/);
});
