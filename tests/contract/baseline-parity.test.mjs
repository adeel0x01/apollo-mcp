import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CapabilityDispatcher,
  capabilityRegistry,
} from '../../dist/capabilities/index.js';
import { projectCapabilityContract } from '../../dist/codemode/contract-view.js';
import { registerLegacyCapabilityTools } from '../../dist/tools/legacy-adapter.js';
import { createMcpHarness } from '../helpers/mcp-harness.mjs';
import { RecordingApolloGateway } from '../helpers/recording-apollo-gateway.mjs';

const domains = [
  'people', 'organizations', 'contacts', 'accounts', 'sequences',
  'deals', 'tasks', 'admin', 'labels',
];

const rows = (
  await Promise.all(domains.map(async (domain) => JSON.parse(
    await readFile(new URL(`../fixtures/parity/${domain}.json`, import.meta.url), 'utf8'),
  )))
).flat();

const baseline = JSON.parse(
  await readFile(new URL('../fixtures/baseline-capabilities.json', import.meta.url), 'utf8'),
);

const versionFor = (definition) => projectCapabilityContract(definition).contractVersion;

function transcript(gateway, start = 0) {
  return gateway.transcript.slice(start).map(({ requestId: _requestId, abortedAtDispatch: _at, aborted: _aborted, ...request }) => request);
}

function acknowledgements(effects) {
  return effects.filter((effect) => effect !== 'read_only');
}

async function dispatchCase(row, caseData = row) {
  const gateway = new RecordingApolloGateway(caseData.providerResponses);
  const dispatcher = new CapabilityDispatcher(capabilityRegistry, gateway, versionFor);
  const session = dispatcher.createSession({
    contracts: [{ id: row.capabilityId, contractVersion: versionFor(capabilityRegistry.require(row.capabilityId)) }],
    acknowledgedEffects: acknowledgements(caseData.expectedEffects),
  });
  const outcome = await session.dispatch(row.capabilityId, caseData.validInput);
  return { gateway, outcome };
}

test('parity fixtures contain exactly one authoritative row for all 38 capabilities', () => {
  const ids = rows.map(({ capabilityId }) => capabilityId).sort();
  assert.equal(rows.length, 38);
  assert.equal(new Set(ids).size, 38);
  assert.deepEqual(ids, baseline);
  assert.deepEqual(ids, capabilityRegistry.ids);
  for (const row of rows) {
    assert.ok(Array.isArray(row.invalidInputs) && row.invalidInputs.length > 0, `${row.capabilityId} invalid inputs`);
    assert.ok(Array.isArray(row.providerResponses) && row.providerResponses.length > 0, `${row.capabilityId} responses`);
    assert.ok(Array.isArray(row.providerTranscript) && row.providerTranscript.length > 0, `${row.capabilityId} transcript`);
    assert.ok(Array.isArray(row.expectedEffects) && row.expectedEffects.length > 0, `${row.capabilityId} effects`);
    assert.equal(row.expectedOutcome.status === 'success' || row.expectedOutcome.status === 'no_op', true);
  }
});

for (const row of rows) {
  test(`${row.capabilityId} preserves provider transcript, effects, defaults, and outcome`, async () => {
    const { gateway, outcome } = await dispatchCase(row);
    assert.deepEqual(transcript(gateway), row.providerTranscript);
    assert.equal(outcome.status, row.expectedOutcome.status);
    assert.deepEqual(outcome.data, row.expectedOutcome.data);
    assert.deepEqual(outcome.meta.resolvedEffects, row.expectedEffects);
    gateway.assertExhausted();

    for (const additional of row.additionalCases ?? []) {
      const result = await dispatchCase(row, additional);
      assert.deepEqual(transcript(result.gateway), additional.providerTranscript, additional.name);
      assert.equal(result.outcome.status, additional.expectedOutcome.status, additional.name);
      assert.deepEqual(result.outcome.data, additional.expectedOutcome.data, additional.name);
      assert.deepEqual(result.outcome.meta.resolvedEffects, additional.expectedEffects, additional.name);
      result.gateway.assertExhausted();
    }
  });

  test(`${row.capabilityId} invalid fixture inputs make zero provider calls`, async () => {
    for (const invalidInput of row.invalidInputs) {
      const gateway = new RecordingApolloGateway();
      const dispatcher = new CapabilityDispatcher(capabilityRegistry, gateway, versionFor);
      const session = dispatcher.createSession({
        contracts: [{ id: row.capabilityId, contractVersion: versionFor(capabilityRegistry.require(row.capabilityId)) }],
        acknowledgedEffects: ['state_changing', 'credit_consuming', 'outbound', 'destructive'],
      });
      const outcome = await session.dispatch(row.capabilityId, invalidInput);
      assert.equal(outcome.status, 'failure');
      assert.equal(outcome.error.category, 'validation');
      assert.deepEqual(gateway.transcript, []);
    }
  });
}

test('migration legacy adapter and Code Mode definitions produce equivalent valid transcripts and data', async () => {
  const gateway = new RecordingApolloGateway(rows.flatMap(({ providerResponses }) => providerResponses));
  const server = new McpServer({ name: 'baseline-legacy-parity', version: '0.0.0' });
  registerLegacyCapabilityTools(server, gateway);
  const harness = await createMcpHarness(server);
  try {
    for (const row of rows) {
      const start = gateway.requests.length;
      const result = await harness.client.callTool({ name: row.capabilityId, arguments: row.validInput });
      assert.notEqual(result.isError, true, row.capabilityId);
      assert.deepEqual(transcript(gateway, start), row.providerTranscript, row.capabilityId);
      assert.deepEqual(JSON.parse(result.content[0].text), row.expectedOutcome.data, row.capabilityId);
    }
    gateway.assertExhausted();
  } finally {
    await harness.close();
  }
});
