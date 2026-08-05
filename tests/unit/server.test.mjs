import assert from 'node:assert/strict';
import test from 'node:test';
import { createMcpHarness, listAllTools } from '../helpers/mcp-harness.mjs';
import { RecordingApolloGateway } from '../helpers/recording-apollo-gateway.mjs';

test('server and executable modules import without credentials or process effects', async () => {
  const previousKey = process.env.APOLLO_API_KEY;
  const originalExit = process.exit;
  let exitCalled = false;
  delete process.env.APOLLO_API_KEY;
  process.exit = ((code) => {
    exitCalled = true;
    throw new Error(`unexpected process.exit(${code})`);
  });

  try {
    const serverModule = await import(`../../dist/server.js?test=${Date.now()}`);
    const indexModule = await import(`../../dist/index.js?test=${Date.now()}`);
    assert.equal(typeof serverModule.createApolloMcpServer, 'function');
    assert.equal(typeof indexModule.main, 'function');
    assert.equal(exitCalled, false);
  } finally {
    process.exit = originalExit;
    if (previousKey === undefined) delete process.env.APOLLO_API_KEY;
    else process.env.APOLLO_API_KEY = previousKey;
  }
});

test('factory is unconnected and exposes only the permanent Code Mode tools after cutover', async () => {
  const { createApolloMcpServer } = await import('../../dist/server.js');
  const gateway = new RecordingApolloGateway();
  const server = createApolloMcpServer(gateway);

  assert.equal(server.isConnected(), false, 'factory must not open stdio or another transport');
  assert.deepEqual(gateway.transcript, [], 'construction must make no provider calls');

  const harness = await createMcpHarness(server);
  try {
    const tools = await listAllTools(harness.client);
    const names = tools.map(({ name }) => name).sort();
    assert.equal(tools.length, 3);
    assert.deepEqual(names, ['execute', 'get', 'search']);
    assert.ok(tools.every(({ inputSchema }) => inputSchema?.type === 'object'));
    assert.deepEqual(gateway.transcript, [], 'tool discovery must make no provider calls');
  } finally {
    await harness.close();
  }
});

test('recording gateway queues deterministic results and observes cancellation', async () => {
  const gateway = new RecordingApolloGateway([
    { users: [{ id: 'user-1' }] },
    (request) =>
      new Promise((resolve) => {
        request.signal.addEventListener('abort', () => resolve({ ok: true }), { once: true });
      }),
  ]);

  assert.deepEqual(await gateway.get('/users', { page: 1 }), {
    users: [{ id: 'user-1' }],
  });

  const controller = new AbortController();
  const pending = gateway.post('/contacts', { name: 'Placeholder' }, { signal: controller.signal });
  controller.abort();
  await pending;

  assert.deepEqual(gateway.transcript, [
    {
      requestId: 1,
      method: 'GET',
      path: '/users',
      query: { page: 1 },
      abortedAtDispatch: false,
      aborted: false,
    },
    {
      requestId: 2,
      method: 'POST',
      path: '/contacts',
      body: { name: 'Placeholder' },
      abortedAtDispatch: false,
      aborted: true,
    },
  ]);
  assert.deepEqual(gateway.aborts, [
    { requestId: 2, method: 'POST', path: '/contacts' },
  ]);
  gateway.assertExhausted();
});
