import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  coverageCatalogueEntries,
  loadCoverageInventory,
  parseCoverageInventory,
} from '../../dist/capabilities/coverage.js';

const baseline = JSON.parse(
  await readFile(new URL('../fixtures/baseline-capabilities.json', import.meta.url), 'utf8'),
);
const rawCoverage = JSON.parse(
  await readFile(new URL('../../coverage/apollo-public-operations.json', import.meta.url), 'utf8'),
);

test('pinned Apollo inventory covers every source operation exactly once', () => {
  const inventory = loadCoverageInventory(new Set(baseline));
  assert.equal(inventory.operations.length, 79);
  assert.equal(new Set(inventory.operations.map(({ operationKey }) => operationKey)).size, 79);
  assert.match(inventory.source.sha256, /^[a-f0-9]{64}$/);

  for (const operation of inventory.operations) {
    if (operation.status === 'available') {
      assert.ok(operation.capabilityIds.length > 0);
      assert.ok(operation.capabilityIds.every((id) => baseline.includes(id)));
      assert.equal(operation.reason, null);
    } else {
      assert.ok(operation.reason);
    }
  }

  const entries = coverageCatalogueEntries(inventory);
  assert.equal(entries.length, 79);
  assert.equal(new Set(entries.map(({ id }) => id)).size, 79);
  assert.ok(entries.every(({ kind }) => kind === 'coverage'));
});

test('coverage validation rejects missing reasons, duplicate operations, and unknown capabilities', () => {
  const capabilities = new Set(baseline);
  const withoutReason = structuredClone(rawCoverage);
  const deferred = withoutReason.operations.find(({ status }) => status !== 'available');
  deferred.reason = null;
  assert.throws(() => parseCoverageInventory(withoutReason, capabilities), /requires a reason/);

  const duplicate = structuredClone(rawCoverage);
  duplicate.operations.push(structuredClone(duplicate.operations[0]));
  assert.throws(() => parseCoverageInventory(duplicate, capabilities), /Duplicate coverage operation/);

  const unknown = structuredClone(rawCoverage);
  const available = unknown.operations.find(({ status }) => status === 'available');
  available.capabilityIds = ['not_a_real_capability'];
  assert.throws(() => parseCoverageInventory(unknown, capabilities), /unknown capability/);
});
