import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export function toolResult(value: Record<string, unknown>, isError = false): CallToolResult {
  return {
    structuredContent: value,
    content: [{ type: 'text', text: JSON.stringify(value) }],
    ...(isError ? { isError: true } : {}),
  };
}

export function safeToolError(code: string, message: string): CallToolResult {
  return toolResult(
    {
      status: 'failure',
      error: {
        category: 'validation',
        code,
        message,
        retryable: false,
        retryAfterMs: null,
        providerStatus: null,
        providerRequestId: null,
        nextAction: 'Correct the request and try again.',
      },
    },
    true,
  );
}
