import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { CodeModeCatalogue } from './catalogue.js';
import { getInputSchema } from './schemas.js';
import { safeToolError, toolResult } from './results.js';

export function createGetHandler(registry: CodeModeCatalogue) {
  return async (input: unknown): Promise<CallToolResult> => {
    const parsed = getInputSchema.parse(input);
    const contract = registry.getContract(parsed.id);
    if (!contract) return safeToolError('CAPABILITY_NOT_FOUND', `No catalogue entry exists for '${parsed.id}'.`);
    return toolResult({ contract });
  };
}
