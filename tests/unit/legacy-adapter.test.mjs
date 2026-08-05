import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerLegacyCapabilityTools } from '../../dist/tools/legacy-adapter.js';
import { createMcpHarness, listAllTools } from '../helpers/mcp-harness.mjs';
import { RecordingApolloGateway } from '../helpers/recording-apollo-gateway.mjs';

const baseline = JSON.parse(
  await readFile(new URL('../fixtures/baseline-capabilities.json', import.meta.url), 'utf8'),
);

test('migration-only legacy adapter exposes the shared 38-definition baseline', async () => {
  const gateway = new RecordingApolloGateway([{ accounts: [] }]);
  const server = new McpServer({ name: 'legacy-adapter-test', version: '0.0.0' });
  registerLegacyCapabilityTools(server, gateway);
  const harness = await createMcpHarness(server);
  try {
    const tools = await listAllTools(harness.client);
    assert.deepEqual(tools.map(({ name }) => name).sort(), baseline);

    const response = await harness.client.callTool({
      name: 'search_accounts',
      arguments: { q_keywords: 'Example' },
    });
    assert.equal(response.isError, undefined);
    assert.deepEqual(JSON.parse(response.content[0].text), { accounts: [] });
    assert.deepEqual(gateway.transcript, [{
      requestId: 1,
      method: 'POST',
      path: '/accounts/search',
      body: { q_organization_name: 'Example', page: 1, per_page: 25 },
      abortedAtDispatch: false,
      aborted: false,
    }]);
  } finally {
    await harness.close();
  }
});
