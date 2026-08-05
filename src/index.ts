#!/usr/bin/env node

import { pathToFileURL } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ApolloClient } from './client.js';
import { createApolloMcpServer } from './server.js';

export function requireApolloApiKey(env: NodeJS.ProcessEnv = process.env): string {
  const apiKey = env.APOLLO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'APOLLO_API_KEY environment variable is required. Get a key at https://app.apollo.io/#/settings/integrations/api',
    );
  }
  return apiKey;
}

export async function main(): Promise<void> {
  const client = new ApolloClient(requireApolloApiKey());
  const server = createApolloMcpServer(client);
  await server.connect(new StdioServerTransport());
  console.error('Apollo MCP server running on stdio');
}

const entryPath = process.argv[1];
const isMain = entryPath !== undefined && import.meta.url === pathToFileURL(entryPath).href;

if (isMain) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Fatal error: ${message}`);
    process.exitCode = 1;
  });
}
