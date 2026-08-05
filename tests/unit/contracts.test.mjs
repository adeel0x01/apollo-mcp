import assert from 'node:assert/strict';
import test from 'node:test';

import { capabilityRegistry } from '../../dist/capabilities/registry.js';
import {
  canonicalJson,
  projectCapabilityContract,
} from '../../dist/codemode/contract-view.js';

test('all baseline capabilities project one deterministic compact current contract', () => {
  assert.equal(capabilityRegistry.size, 38);
  for (const definition of capabilityRegistry.all()) {
    const contract = projectCapabilityContract(definition);
    assert.equal(contract.id, definition.id);
    assert.match(contract.contractVersion, /^[a-f0-9]{64}$/);
    assert.equal(contract.availability, 'available');
    assert.equal(contract.inputSchema.type, 'object');
    assert.ok(contract.effects.length > 0);
    assert.ok(contract.permissions.length > 0);
    assert.ok(contract.provenance.length > 0);
    assert.ok(contract.examples.length > 0);
    assert.ok(Buffer.byteLength(JSON.stringify(contract), 'utf8') < 256 * 1024);
    assert.equal(
      projectCapabilityContract(definition).contractVersion,
      contract.contractVersion,
    );
    assert.equal(JSON.stringify(contract).includes('APOLLO_API_KEY'), false);
  }
});

test('canonical contract JSON is independent of object key insertion order', () => {
  assert.equal(
    canonicalJson({ z: 1, nested: { b: 2, a: 1 }, a: 0 }),
    canonicalJson({ a: 0, nested: { a: 1, b: 2 }, z: 1 }),
  );
});
