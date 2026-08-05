import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Implementation } from '@modelcontextprotocol/sdk/types.js';
import type { ApolloGateway } from './client.js';
import { loadCoverageInventory } from './capabilities/coverage.js';
import { capabilityRegistry } from './capabilities/registry.js';
import { CodeModeCatalogue } from './codemode/catalogue.js';
import { CodeModeExecutionService } from './codemode/execution-service.js';
import { registerCodeModeTools } from './codemode/register.js';

const DEFAULT_SERVER_INFO: Implementation = {
  name: 'apollo-mcp',
  version: '0.1.0',
};

/**
 * Construct an unconnected MCP server without reading environment variables,
 * opening a transport, or changing process state.
 *
 * Construction validates only committed local metadata. It does not contact
 * Apollo, read credentials, connect a transport, or change process state.
 */
export function createApolloMcpServer(
  gateway: ApolloGateway,
  serverInfo: Implementation = DEFAULT_SERVER_INFO,
): McpServer {
  const server = new McpServer(serverInfo);
  const coverage = loadCoverageInventory(new Set(capabilityRegistry.ids));
  const catalogue = new CodeModeCatalogue(capabilityRegistry, { coverage });
  const executionService = new CodeModeExecutionService(capabilityRegistry, gateway);
  registerCodeModeTools(server, catalogue, executionService);

  return server;
}
