import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { CodeModeCatalogue } from './catalogue.js';
import { searchInputSchema } from './schemas.js';
import { toolResult } from './results.js';
import { searchCatalogue } from './search.js';

export function createSearchHandler(registry: CodeModeCatalogue) {
  return async (input: unknown): Promise<CallToolResult> => {
    const parsed = searchInputSchema.parse(input);
    return toolResult(searchCatalogue(registry, parsed));
  };
}
