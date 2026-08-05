import assert from 'node:assert/strict';
import test from 'node:test';

import { capabilityRegistry } from '../../dist/capabilities/registry.js';
import { CodeModeCatalogue } from '../../dist/codemode/catalogue.js';
import { searchCatalogue } from '../../dist/codemode/search.js';
import { BoundedExecutor } from '../../dist/runtime/executor.js';

function percentile95(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

test('warm-process search and get p95 remain under 100 ms across 100 samples', () => {
  const catalogue = new CodeModeCatalogue(capabilityRegistry);
  searchCatalogue(catalogue, {
    query: 'search_people',
    kind: 'all',
    limit: 5,
  });
  catalogue.getContract('search_people');

  const searchSamples = [];
  const getSamples = [];
  for (let index = 0; index < 100; index += 1) {
    let started = performance.now();
    const search = searchCatalogue(catalogue, {
      query: index % 2 === 0 ? 'search_people' : 'contact',
      kind: 'all',
      limit: 5,
    });
    searchSamples.push(performance.now() - started);
    assert.ok(search.results.length > 0);

    started = performance.now();
    const contract = catalogue.getContract(
      capabilityRegistry.ids[index % capabilityRegistry.ids.length],
    );
    getSamples.push(performance.now() - started);
    assert.ok(contract);
  }

  assert.ok(percentile95(searchSamples) < 100, `search p95=${percentile95(searchSamples)}ms`);
  assert.ok(percentile95(getSamples) < 100, `get p95=${percentile95(getSamples)}ms`);
});

test('no-provider sandbox setup and teardown p95 remains under 500 ms across 25 samples', async () => {
  const broker = {
    async prepare() {
      throw new Error('No-provider benchmark must not dispatch capabilities.');
    },
  };
  const executor = new BoundedExecutor(broker);

  // Warm the QuickJS module and worker path before collecting samples.
  const warm = await executor.execute({
    source: 'return null;',
    capabilityIds: ['unused'],
  });
  assert.equal(warm.status, 'success');

  const samples = [];
  for (let index = 0; index < 25; index += 1) {
    const started = performance.now();
    const result = await executor.execute({
      source: `return ${index};`,
      capabilityIds: ['unused'],
    });
    samples.push(performance.now() - started);
    assert.equal(result.status, 'success');
    assert.equal(result.result, index);
    assert.equal(result.calls.length, 0);
  }

  const p95 = percentile95(samples);
  assert.ok(p95 < 500, `sandbox setup/teardown p95=${p95}ms`);
});
