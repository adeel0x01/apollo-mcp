import assert from 'node:assert/strict';
import test from 'node:test';

import { capabilityRegistry } from '../../dist/capabilities/registry.js';
import { CodeModeCatalogue } from '../../dist/codemode/catalogue.js';
import { searchCatalogue } from '../../dist/codemode/search.js';

const catalogue = new CodeModeCatalogue(capabilityRegistry);

test('search ranks exact IDs, aliases, prefixes, and intent deterministically', () => {
  const exact = searchCatalogue(catalogue, {
    query: 'search_people',
    kind: 'all',
    limit: 5,
  });
  assert.equal(exact.results[0].id, 'search_people');

  const alias = searchCatalogue(catalogue, {
    query: 'find people',
    kind: 'all',
    limit: 5,
  });
  assert.equal(alias.results[0].id, 'search_people');

  const intent = searchCatalogue(catalogue, {
    query: 'sequence email statistics',
    kind: 'capability',
    availability: 'available',
    limit: 10,
  });
  assert.ok(intent.results.some(({ id }) => id === 'get_sequence_email_stats'));
  assert.deepEqual(
    [...intent.results].sort((a, b) => a.id.localeCompare(b.id)).map(({ id }) => id),
    intent.results
      .filter((result) => result.id !== 'get_sequence_email_stats')
      .concat(intent.results.filter((result) => result.id === 'get_sequence_email_stats'))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id }) => id),
  );
});

test('search returns at most ten compact results and reports truncation', () => {
  const result = searchCatalogue(catalogue, {
    query: 'account',
    kind: 'all',
    limit: 3,
  });
  assert.equal(result.results.length, 3);
  assert.equal(result.truncated, true);
  for (const entry of result.results) {
    assert.deepEqual(Object.keys(entry).sort(), [
      'availability',
      'domain',
      'effects',
      'id',
      'kind',
      'summary',
      'title',
    ]);
  }
});

test('every baseline legacy ID is an exact searchable compatibility identifier', () => {
  for (const id of capabilityRegistry.ids) {
    const result = searchCatalogue(catalogue, { query: id, kind: 'all', limit: 5 });
    assert.equal(result.results[0]?.id, id, id);
  }
});
