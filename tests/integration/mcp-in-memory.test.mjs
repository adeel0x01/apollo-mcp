import assert from 'node:assert/strict';
import test from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { capabilityRegistry } from '../../dist/capabilities/registry.js';
import { CodeModeCatalogue } from '../../dist/codemode/catalogue.js';
import { projectCapabilityContract } from '../../dist/codemode/contract-view.js';
import { CodeModeExecutionService } from '../../dist/codemode/execution-service.js';
import { registerCodeModeTools } from '../../dist/codemode/register.js';
import { createMcpHarness, listAllTools } from '../helpers/mcp-harness.mjs';
import { RecordingApolloGateway } from '../helpers/recording-apollo-gateway.mjs';

const IDS = [
  'search_people',
  'enrich_person',
  'create_contact',
  'update_contact',
  'activate_sequence',
];

function reference(id) {
  return {
    id,
    contractVersion: projectCapabilityContract(capabilityRegistry.require(id)).contractVersion,
  };
}

test('in-memory MCP executes representative read, credit, mutation, destructive, and outbound calls', async () => {
  const gateway = new RecordingApolloGateway([
    { people: [{ id: 'person-placeholder' }] },
    { person: { id: 'person-placeholder', email: 'person@example.test' } },
    { contact: { id: 'contact-placeholder' } },
    { contact: { id: 'contact-placeholder', label_names: ['Priority'] } },
    { emailer_campaign: { id: 'sequence-placeholder', active: true } },
  ]);
  const server = new McpServer({ name: 'apollo-codemode-in-memory', version: '0.0.0' });
  const catalogue = new CodeModeCatalogue(capabilityRegistry);
  registerCodeModeTools(
    server,
    catalogue,
    new CodeModeExecutionService(capabilityRegistry, gateway),
  );

  const harness = await createMcpHarness(server);
  try {
    assert.deepEqual(
      (await listAllTools(harness.client)).map(({ name }) => name).sort(),
      ['execute', 'get', 'search'],
    );

    const result = await harness.client.callTool({
      name: 'execute',
      arguments: {
        contracts: IDS.map(reference),
        acknowledgedEffects: [
          'credit_consuming',
          'state_changing',
          'destructive',
          'outbound',
        ],
        code: `
          const searched = await apollo.call('search_people', { person_titles: ['CFO'], per_page: 1 });
          if (searched.status !== 'success') return searched;
          const enriched = await apollo.call('enrich_person', { email: 'person@example.test' });
          if (enriched.status !== 'success') return enriched;
          const created = await apollo.call('create_contact', { first_name: 'Example', last_name: 'Person' });
          if (created.status !== 'success') return created;
          const updated = await apollo.call('update_contact', { contact_id: 'contact-placeholder', label_names: ['Priority'] });
          if (updated.status !== 'success') return updated;
          return await apollo.call('activate_sequence', { emailer_campaign_id: 'sequence-placeholder' });
        `,
      },
    });

    assert.equal(result.isError, undefined);
    assert.equal(result.structuredContent.status, 'success');
    assert.equal(result.structuredContent.result.capabilityId, 'activate_sequence');
    assert.equal(result.structuredContent.calls.length, 5);
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    assert.deepEqual(
      gateway.transcript.map(({ method, path }) => ({ method, path })),
      [
        { method: 'POST', path: '/mixed_people/api_search' },
        { method: 'POST', path: '/people/match' },
        { method: 'POST', path: '/contacts' },
        { method: 'PATCH', path: '/contacts/contact-placeholder' },
        { method: 'POST', path: '/emailer_campaigns/sequence-placeholder/approve' },
      ],
    );
    gateway.assertExhausted();
  } finally {
    await harness.close();
  }
});

test('in-memory MCP denies unacknowledged state changes with zero gateway calls', async () => {
  const gateway = new RecordingApolloGateway();
  const server = new McpServer({ name: 'apollo-codemode-denial', version: '0.0.0' });
  registerCodeModeTools(
    server,
    new CodeModeCatalogue(capabilityRegistry),
    new CodeModeExecutionService(capabilityRegistry, gateway),
  );
  const harness = await createMcpHarness(server);
  try {
    const result = await harness.client.callTool({
      name: 'execute',
      arguments: {
        contracts: [reference('create_contact')],
        code: "return await apollo.call('create_contact', { first_name: 'Example', last_name: 'Person' });",
      },
    });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.status, 'denied');
    assert.equal(result.structuredContent.error.code, 'EFFECT_ACKNOWLEDGEMENT_REQUIRED');
    assert.equal(gateway.requests.length, 0);
  } finally {
    await harness.close();
  }
});
