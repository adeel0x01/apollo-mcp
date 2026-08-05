import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  BASELINE_CAPABILITY_IDS,
  CapabilityRegistry,
  allCapabilityDefinitions,
  capabilityRegistry,
} from '../../dist/capabilities/index.js';

test('registry is the immutable, complete 38-capability baseline', async () => {
  const fixture = JSON.parse(
    await readFile(new URL('../fixtures/baseline-capabilities.json', import.meta.url), 'utf8'),
  );
  assert.equal(capabilityRegistry.size, 38);
  assert.deepEqual(capabilityRegistry.ids, fixture);
  assert.deepEqual([...BASELINE_CAPABILITY_IDS], fixture);
  assert.deepEqual(allCapabilityDefinitions.map(({ id }) => id).sort(), fixture);
  assert.ok(Object.isFrozen(capabilityRegistry.all()));

  for (const definition of capabilityRegistry.all()) {
    assert.equal(definition.id, definition.id.toLowerCase());
    assert.equal(definition.kind, 'capability');
    assert.equal(definition.availability, 'available');
    assert.ok(definition.inputSchema.safeParse);
    assert.ok(definition.effects.length > 0);
    assert.ok(definition.permissions.length > 0);
    assert.ok(definition.provenance.length > 0);
    assert.ok(definition.examples.length > 0);
    assert.equal(typeof definition.invoke, 'function');
  }
});

test('canonical IDs and normalized aliases resolve deterministically', () => {
  const exact = capabilityRegistry.lookup('search_people');
  assert.equal(exact.status, 'found');
  assert.equal(exact.definition.id, 'search_people');

  const alias = capabilityRegistry.lookup('People Search');
  assert.equal(alias.status, 'found');
  assert.equal(alias.definition.id, 'search_people');

  assert.deepEqual(capabilityRegistry.lookup('not a capability'), { status: 'not_found' });
  assert.equal(capabilityRegistry.catalogueEntries().length, 38);
  assert.ok(Object.isFrozen(capabilityRegistry.catalogueEntries()));
});

test('registry exposes alias ambiguity instead of choosing silently', () => {
  const [first, second] = capabilityRegistry.all().slice(0, 2).map((definition) => ({
    ...definition,
    aliases: ['shared alias'],
  }));
  const registry = new CapabilityRegistry([first, second]);
  const result = registry.lookup('shared alias');
  assert.equal(result.status, 'ambiguous');
  assert.deepEqual(result.definitions.map(({ id }) => id), [first.id, second.id].sort());
});

test('input-dependent effects conservatively add risk', () => {
  const enrich = capabilityRegistry.require('enrich_person');
  const phoneInput = enrich.inputSchema.parse({
    email: 'person@example.test',
    reveal_phone_number: true,
    webhook_url: 'https://hooks.example.test/apollo',
  });
  assert.deepEqual(enrich.effectsFor(phoneInput), ['read_only', 'credit_consuming', 'outbound']);

  const update = capabilityRegistry.require('update_contact');
  assert.deepEqual(update.effectsFor(update.inputSchema.parse({
    contact_id: 'contact_id_placeholder',
    label_names: ['Example list'],
  })), ['state_changing', 'destructive']);

  const status = capabilityRegistry.require('update_contact_sequence_status');
  assert.deepEqual(status.effectsFor(status.inputSchema.parse({
    emailer_campaign_id: 'sequence_id_placeholder',
    contact_id: 'contact_id_placeholder',
    status: 'active',
  })), ['state_changing', 'outbound']);
});

test('cross-field validation rejects unsafe empty operations', () => {
  assert.equal(capabilityRegistry.require('enrich_person').inputSchema.safeParse({}).success, false);
  assert.equal(capabilityRegistry.require('update_contact').inputSchema.safeParse({
    contact_id: 'contact_id_placeholder',
  }).success, false);
  assert.equal(capabilityRegistry.require('update_account').inputSchema.safeParse({
    account_id: 'account_id_placeholder',
  }).success, false);
  assert.equal(capabilityRegistry.require('update_deal').inputSchema.safeParse({
    deal_id: 'deal_id_placeholder',
  }).success, false);
});
