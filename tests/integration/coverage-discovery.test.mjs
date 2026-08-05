import assert from 'node:assert/strict';
import test from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { parseCoverageInventory } from '../../dist/capabilities/coverage.js';
import { capabilityRegistry } from '../../dist/capabilities/registry.js';
import { CodeModeCatalogue } from '../../dist/codemode/catalogue.js';
import { CodeModeExecutionService } from '../../dist/codemode/execution-service.js';
import { registerCodeModeTools } from '../../dist/codemode/register.js';
import { createMcpHarness, listAllTools } from '../helpers/mcp-harness.mjs';

const coverage = parseCoverageInventory(
  {
    source: {
      url: 'https://docs.apollo.io/openapi/apollo-rest-api.json',
      capturedAt: '2026-08-04T00:00:00.000Z',
      sha256: 'a'.repeat(64),
    },
    operations: [
      {
        operationKey: 'GET /future_deferred',
        operationId: 'future-deferred',
        method: 'GET',
        path: '/future_deferred',
        domain: 'future',
        summary: 'Future Deferred Operation',
        deprecated: false,
        status: 'deferred',
        capabilityIds: [],
        reason: 'Scheduled for a later capability feature.',
      },
      {
        operationKey: 'GET /provider_unavailable',
        operationId: 'provider-unavailable',
        method: 'GET',
        path: '/provider_unavailable',
        domain: 'future',
        summary: 'Provider Unavailable Operation',
        deprecated: false,
        status: 'provider_unavailable',
        capabilityIds: [],
        reason: 'Apollo does not currently expose this operation.',
      },
      {
        operationKey: 'DELETE /restricted_operation',
        operationId: 'restricted-operation',
        method: 'DELETE',
        path: '/restricted_operation',
        domain: 'future',
        summary: 'Restricted Operation',
        deprecated: false,
        status: 'restricted',
        capabilityIds: [],
        reason: 'Project policy intentionally restricts this destructive operation.',
      },
    ],
  },
  new Set(capabilityRegistry.ids),
);

test('deferred, provider-unavailable, and restricted operations are discoverable but non-executable', async () => {
  let gatewayCalls = 0;
  const gateway = new Proxy(
    {},
    {
      get() {
        gatewayCalls += 1;
        throw new Error('Coverage-only entries must never reach the Apollo gateway.');
      },
    },
  );
  const server = new McpServer({ name: 'apollo-coverage-discovery', version: '0.0.0' });
  registerCodeModeTools(
    server,
    new CodeModeCatalogue(capabilityRegistry, { coverage }),
    new CodeModeExecutionService(capabilityRegistry, gateway),
  );
  const harness = await createMcpHarness(server);
  try {
    assert.deepEqual(
      (await listAllTools(harness.client)).map(({ name }) => name).sort(),
      ['execute', 'get', 'search'],
    );

    for (const [query, availability] of [
      ['future-deferred', 'deferred'],
      ['provider-unavailable', 'provider_unavailable'],
      ['restricted-operation', 'restricted'],
    ]) {
      const search = await harness.client.callTool({
        name: 'search',
        arguments: { query, kind: 'coverage', availability },
      });
      assert.equal(search.isError, undefined);
      assert.equal(search.structuredContent.results.length, 1);
      const entry = search.structuredContent.results[0];
      assert.equal(entry.availability, availability);

      const get = await harness.client.callTool({
        name: 'get',
        arguments: { id: entry.id },
      });
      assert.equal(get.isError, undefined);
      assert.equal(get.structuredContent.contract.kind, 'coverage');
      assert.equal(get.structuredContent.contract.availability, availability);
      assert.equal(get.structuredContent.contract.outputContract.executable, false);
      assert.equal(get.structuredContent.contract.examples.length, 0);
      assert.ok(get.structuredContent.contract.unavailableReason);
    }

    const denied = await harness.client.callTool({
      name: 'execute',
      arguments: {
        code: 'return null;',
        contracts: [
          {
            id: 'coverage_get_future_deferred',
            contractVersion: 'a'.repeat(64),
          },
        ],
      },
    });
    assert.equal(denied.isError, true);
    assert.equal(denied.structuredContent.status, 'denied');
    assert.equal(gatewayCalls, 0);
  } finally {
    await harness.close();
  }
});
