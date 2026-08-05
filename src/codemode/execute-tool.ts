import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { executeInputSchema, type ExecuteInput, type ExecuteOutput } from './schemas.js';
import { safeToolError, toolResult } from './results.js';

export interface ExecutionService {
  execute(input: ExecuteInput, signal?: AbortSignal): Promise<ExecuteOutput>;
}

export function createExecuteHandler(executionService: ExecutionService) {
  return async (
    input: unknown,
    extra?: { signal?: AbortSignal },
  ): Promise<CallToolResult> => {
    const parsed = executeInputSchema.parse(input);
    if (Buffer.byteLength(parsed.code, 'utf8') > 16 * 1024) {
      return safeToolError('SOURCE_LIMIT_EXCEEDED', 'Code exceeds the 16 KiB UTF-8 source limit.');
    }
    if (new Set(parsed.contracts.map((contract) => contract.id)).size !== parsed.contracts.length) {
      return safeToolError('DUPLICATE_CONTRACT', 'Each declared capability contract must be unique.');
    }
    const result = await executionService.execute(parsed, extra?.signal);
    return toolResult(result, ['failure', 'denied', 'timed_out', 'indeterminate'].includes(result.status));
  };
}
