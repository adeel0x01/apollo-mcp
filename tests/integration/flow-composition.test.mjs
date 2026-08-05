import assert from 'node:assert/strict';
import test from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { FlowRegistry } from '../../dist/capabilities/flows.js';
import { CapabilityRegistry } from '../../dist/capabilities/registry.js';
import { defineCapability } from '../../dist/capabilities/types.js';
import { CodeModeCatalogue } from '../../dist/codemode/catalogue.js';
import { projectCapabilityContract } from '../../dist/codemode/contract-view.js';
import { CodeModeExecutionService } from '../../dist/codemode/execution-service.js';
import { registerCodeModeTools } from '../../dist/codemode/register.js';
import { createMcpHarness, listAllTools } from '../helpers/mcp-harness.mjs';

const invocations = [];
const first = defineCapability({
  id: 'synthetic_lookup',
  aliases: ['synthetic lookup'],
  kind: 'capability',
  domain: 'synthetic',
  title: 'Synthetic Lookup',
  summary: 'Returns a synthetic record.',
  inputSchema: z.object({ key: z.string() }),
  effects: ['read_only'],
  permissions: ['test'],
  provenance: [{ method: 'LOCAL', path: '/synthetic/lookup', source: 'test' }],
  availability: 'available',
  safetyNotes: [],
  examples: [{
    title: 'Look up a record',
    input: { key: 'example' },
    code: "return await apollo.call('synthetic_lookup', { key: 'example' });",
  }],
  async invoke(input) {
    invocations.push({ id: 'synthetic_lookup', input });
    return { found: input.key };
  },
});
const second = defineCapability({
  id: 'synthetic_apply',
  aliases: ['synthetic apply'],
  kind: 'capability',
  domain: 'synthetic',
  title: 'Synthetic Apply',
  summary: 'Applies a synthetic change.',
  inputSchema: z.object({ value: z.string() }),
  effects: ['state_changing'],
  permissions: ['test'],
  provenance: [{ method: 'LOCAL', path: '/synthetic/apply', source: 'test' }],
  availability: 'available',
  safetyNotes: ['Changes synthetic test state.'],
  examples: [{
    title: 'Apply a value',
    input: { value: 'example' },
    code: "return await apollo.call('synthetic_apply', { value: 'example' });",
  }],
  async invoke(input) {
    invocations.push({ id: 'synthetic_apply', input });
    return { applied: input.value };
  },
});

const registry = new CapabilityRegistry([first, second]);
const references = [first, second].map((definition) => ({
  id: definition.id,
  contractVersion: projectCapabilityContract(definition).contractVersion,
}));
const template = `
  const found = await apollo.call('synthetic_lookup', { key: 'example' });
  if (found.status !== 'success') return found;
  return await apollo.call('synthetic_apply', { value: found.data.found });
`;
const flows = new FlowRegistry([
  {
    id: 'synthetic_lookup_and_apply',
    aliases: ['synthetic composition'],
    kind: 'flow',
    domain: 'synthetic',
    title: 'Synthetic Lookup and Apply',
    summary: 'Looks up then applies one synthetic value.',
    inputSchema: z.object({}),
    contracts: references,
    effects: ['read_only', 'state_changing'],
    template,
    availability: 'available',
    safetyNotes: ['Requires state-changing acknowledgement.'],
    examples: [{ title: 'Compose two calls', input: {}, code: template }],
  },
]);

const noNetworkGateway = new Proxy(
  {},
  {
    get() {
      throw new Error('Synthetic flow must not use the Apollo gateway.');
    },
  },
);

test('a named flow is discoverable and executes only its declared underlying capabilities', async () => {
  invocations.length = 0;
  const server = new McpServer({ name: 'apollo-flow-composition', version: '0.0.0' });
  const catalogue = new CodeModeCatalogue(registry, { flows });
  registerCodeModeTools(
    server,
    catalogue,
    new CodeModeExecutionService(registry, noNetworkGateway),
  );
  const harness = await createMcpHarness(server);
  try {
    assert.deepEqual(
      (await listAllTools(harness.client)).map(({ name }) => name).sort(),
      ['execute', 'get', 'search'],
    );
    const search = await harness.client.callTool({
      name: 'search',
      arguments: { query: 'synthetic composition', kind: 'flow' },
    });
    assert.equal(search.structuredContent.results[0].id, 'synthetic_lookup_and_apply');

    const get = await harness.client.callTool({
      name: 'get',
      arguments: { id: 'synthetic_lookup_and_apply' },
    });
    const contract = get.structuredContent.contract;
    assert.equal(contract.kind, 'flow');
    assert.deepEqual(contract.contracts, references);
    assert.deepEqual(contract.effects, ['read_only', 'state_changing']);
    assert.equal(contract.template, template);

    const execute = await harness.client.callTool({
      name: 'execute',
      arguments: {
        code: contract.template,
        contracts: contract.contracts,
        acknowledgedEffects: ['state_changing'],
      },
    });
    assert.equal(execute.isError, undefined);
    assert.equal(execute.structuredContent.status, 'success');
    assert.deepEqual(
      invocations.map(({ id }) => id),
      ['synthetic_lookup', 'synthetic_apply'],
    );
    assert.deepEqual(execute.structuredContent.result.data, { applied: 'example' });

    const extraAuthority = await harness.client.callTool({
      name: 'execute',
      arguments: {
        code: "return await apollo.call('synthetic_not_declared', {});",
        contracts: contract.contracts,
        acknowledgedEffects: ['state_changing'],
      },
    });
    assert.equal(extraAuthority.isError, true);
    assert.equal(invocations.length, 2);
  } finally {
    await harness.close();
  }
});
