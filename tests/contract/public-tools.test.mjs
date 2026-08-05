import assert from 'node:assert/strict';
import test from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { capabilityRegistry } from '../../dist/capabilities/registry.js';
import { CodeModeCatalogue } from '../../dist/codemode/catalogue.js';
import { registerCodeModeTools } from '../../dist/codemode/register.js';
import { createMcpHarness, listAllTools } from '../helpers/mcp-harness.mjs';

function createCodeModeServer() {
  const server = new McpServer({ name: 'apollo-codemode-test', version: '0.0.0' });
  registerCodeModeTools(server, new CodeModeCatalogue(capabilityRegistry), {
    async execute() {
      return {
        executionId: 'stub-execution',
        status: 'success',
        result: null,
        calls: [],
        warnings: [],
      };
    },
  });
  return server;
}

test('isolated Code Mode MCP exposes exactly search, get, and execute', async () => {
  const harness = await createMcpHarness(createCodeModeServer());
  try {
    const tools = await listAllTools(harness.client);
    assert.deepEqual(tools.map(({ name }) => name).sort(), ['execute', 'get', 'search']);
    assert.ok(tools.every(({ inputSchema, outputSchema }) => inputSchema && outputSchema));
  } finally {
    await harness.close();
  }
});

test('all 38 legacy IDs are searchable and retrievable in no more than two calls', async () => {
  const harness = await createMcpHarness(createCodeModeServer());
  try {
    for (const id of capabilityRegistry.ids) {
      const search = await harness.client.callTool({ name: 'search', arguments: { query: id } });
      assert.equal(search.isError, undefined, id);
      assert.equal(search.structuredContent.results[0].id, id);

      const get = await harness.client.callTool({ name: 'get', arguments: { id } });
      assert.equal(get.isError, undefined, id);
      assert.equal(get.structuredContent.contract.id, id);
      assert.match(get.structuredContent.contract.contractVersion, /^[a-f0-9]{64}$/);
    }
  } finally {
    await harness.close();
  }
});

test('get returns a safe actionable error for an unknown catalogue ID', async () => {
  const harness = await createMcpHarness(createCodeModeServer());
  try {
    const result = await harness.client.callTool({ name: 'get', arguments: { id: 'missing' } });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.error.code, 'CAPABILITY_NOT_FOUND');
  } finally {
    await harness.close();
  }
});
