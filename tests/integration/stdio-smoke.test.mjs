import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('spawned production stdio server exposes exactly three tools and keeps stdout protocol-clean', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['dist/index.js'],
    cwd: process.cwd(),
    env: { APOLLO_API_KEY: 'placeholder-test-key' },
    stderr: 'pipe',
  });
  const stderr = [];
  const transportErrors = [];
  transport.stderr?.on('data', (chunk) => stderr.push(chunk.toString('utf8')));
  transport.onerror = (error) => transportErrors.push(error);

  const client = new Client({ name: 'apollo-stdio-smoke', version: '0.0.0' });
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map(({ name }) => name).sort(), [
      'execute',
      'get',
      'search',
    ]);
    assert.ok(transport.pid, 'stdio child process did not start');
    assert.equal(transportErrors.length, 0, transportErrors[0]?.message);
  } finally {
    await Promise.allSettled([client.close(), transport.close()]);
  }

  assert.equal(transport.pid, null, 'stdio child process was not cleaned up');
  assert.match(stderr.join(''), /running on stdio/u);
});
