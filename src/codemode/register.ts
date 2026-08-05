import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CodeModeCatalogue } from './catalogue.js';
import { createExecuteHandler, type ExecutionService } from './execute-tool.js';
import { createGetHandler } from './get-tool.js';
import { createSearchHandler } from './search-tool.js';
import {
  executeInputSchema,
  executeOutputSchema,
  getInputSchema,
  getOutputSchema,
  searchInputSchema,
  searchOutputSchema,
} from './schemas.js';

export function registerCodeModeTools(
  server: McpServer,
  registry: CodeModeCatalogue,
  executionService: ExecutionService,
): void {
  server.registerTool(
    'search',
    {
      title: 'Search Apollo capabilities',
      description: 'Find an Apollo capability or named flow by intent, identifier, or legacy tool name.',
      inputSchema: searchInputSchema,
      outputSchema: searchOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    createSearchHandler(registry),
  );
  server.registerTool(
    'get',
    {
      title: 'Get Apollo capability contract',
      description: 'Retrieve one current, versioned Apollo capability or flow contract.',
      inputSchema: getInputSchema,
      outputSchema: getOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    createGetHandler(registry),
  );
  server.registerTool(
    'execute',
    {
      title: 'Execute Apollo Code Mode',
      description: 'Run bounded JavaScript with least-authority access to declared Apollo contracts.',
      inputSchema: executeInputSchema,
      outputSchema: executeOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    createExecuteHandler(executionService),
  );
}
