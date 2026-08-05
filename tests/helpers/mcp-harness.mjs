import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

export async function createMcpHarness(server, clientInfo = {}) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({
    name: clientInfo.name ?? 'apollo-mcp-test-client',
    version: clientInfo.version ?? '0.0.0',
  });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  } catch (error) {
    await Promise.allSettled([
      client.close(),
      server.close(),
      clientTransport.close(),
      serverTransport.close(),
    ]);
    throw error;
  }

  let closed = false;
  return {
    client,
    server,
    clientTransport,
    serverTransport,
    async close() {
      if (closed) return;
      closed = true;
      await Promise.allSettled([client.close(), server.close()]);
    },
  };
}

export async function listAllTools(client) {
  const tools = [];
  let cursor;
  do {
    const page = await client.listTools(cursor === undefined ? undefined : { cursor });
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return tools;
}
