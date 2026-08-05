import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ApolloGateway } from '../client.js';
import { normalizeError } from '../capabilities/errors.js';
import { isCapabilityOperationResult } from '../capabilities/outcomes.js';
import { capabilityRegistry, type CapabilityRegistry } from '../capabilities/registry.js';

/**
 * Migration-only adapter used by offline characterization and parity tests.
 * Production cutover must not register these direct tools.
 */
export function registerLegacyCapabilityTools(
  server: McpServer,
  gateway: ApolloGateway,
  registry: CapabilityRegistry = capabilityRegistry,
): void {
  for (const definition of registry.all()) {
    server.registerTool(
      definition.id,
      {
        title: definition.title,
        description: definition.summary,
        inputSchema: definition.inputSchema,
        annotations: {
          readOnlyHint: definition.effects.includes('read_only')
            && !definition.effects.includes('state_changing'),
          destructiveHint: definition.effects.includes('destructive'),
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      async (input: Record<string, unknown>) => {
        try {
          const result = await definition.invoke(input, { gateway });
          const data = isCapabilityOperationResult(result) ? result.data : result;
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
          };
        } catch (error) {
          const safe = normalizeError(error);
          return {
            content: [{ type: 'text' as const, text: `Error: ${safe.message}` }],
            isError: true,
          };
        }
      },
    );
  }
}
