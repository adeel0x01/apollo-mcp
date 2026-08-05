import assert from 'node:assert/strict';
import test from 'node:test';
import { ApolloApiError, ApolloClient } from '../../dist/client.js';

function jsonResponse(value, init = {}) {
  return new Response(JSON.stringify(value), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}

async function captureApolloError(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof ApolloApiError);
    return error;
  }
  assert.fail('Expected ApolloApiError');
}

test('GET serializes arrays with bracketed keys and omits nullish values', async () => {
  let captured;
  const client = new ApolloClient('test-key', {
    baseUrl: 'https://apollo.invalid/api/v1/',
    fetch: async (url, init) => {
      captured = { url: String(url), init };
      return jsonResponse({ ok: true });
    },
  });

  const result = await client.get('/labels', {
    ids: ['one', 2],
    page: 3,
    active: false,
    omitted: undefined,
    empty: null,
  });

  assert.deepEqual(result, { ok: true });
  const url = new URL(captured.url);
  assert.equal(url.origin + url.pathname, 'https://apollo.invalid/api/v1/labels');
  assert.deepEqual(url.searchParams.getAll('ids[]'), ['one', '2']);
  assert.equal(url.searchParams.get('page'), '3');
  assert.equal(url.searchParams.get('active'), 'false');
  assert.equal(url.searchParams.has('omitted'), false);
  assert.equal(url.searchParams.has('empty'), false);
  assert.equal(captured.init.method, 'GET');
  assert.equal(captured.init.body, undefined);
  assert.equal(captured.init.headers['x-api-key'], 'test-key');
});

test('POST, PATCH, and PUT send JSON bodies without changing their inputs', async () => {
  const calls = [];
  const client = new ApolloClient('test-key', {
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse({ ok: true });
    },
  });
  const body = { name: 'Example', labels: ['one'] };

  await client.post('/contacts', body);
  await client.patch('/contacts/id', body);
  await client.put('/contacts/id', body);

  assert.deepEqual(body, { name: 'Example', labels: ['one'] });
  assert.deepEqual(
    calls.map(({ init }) => [init.method, init.body, init.headers['Content-Type']]),
    [
      ['POST', JSON.stringify(body), 'application/json'],
      ['PATCH', JSON.stringify(body), 'application/json'],
      ['PUT', JSON.stringify(body), 'application/json'],
    ],
  );
});

test('passes AbortSignal to fetch and classifies cancellation without raw causes', async () => {
  const controller = new AbortController();
  let receivedSignal;
  const client = new ApolloClient('test-key', {
    fetch: async (_url, init) => {
      receivedSignal = init.signal;
      return await new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          'abort',
          () => reject(new DOMException('contains-sensitive-cause', 'AbortError')),
          { once: true },
        );
      });
    },
  });

  const pending = client.get('/users', undefined, { signal: controller.signal });
  controller.abort();
  const error = await captureApolloError(pending);

  assert.equal(receivedSignal, controller.signal);
  assert.equal(error.category, 'timeout');
  assert.equal(error.code, 'APOLLO_REQUEST_ABORTED');
  assert.equal(error.retryable, true);
  assert.equal(error.message.includes('sensitive'), false);
  assert.equal('cause' in error, false);
});

test('classifies provider status codes into stable sanitized failures', async (t) => {
  const cases = [
    [401, 'authentication', 'APOLLO_AUTHENTICATION_FAILED', false],
    [403, 'permission', 'APOLLO_PERMISSION_DENIED', false],
    [404, 'not_found', 'APOLLO_NOT_FOUND', false],
    [409, 'conflict', 'APOLLO_CONFLICT', false],
    [422, 'validation', 'APOLLO_VALIDATION_FAILED', false],
    [429, 'rate_limit', 'APOLLO_RATE_LIMITED', true],
    [500, 'provider', 'APOLLO_PROVIDER_UNAVAILABLE', true],
    [503, 'provider', 'APOLLO_PROVIDER_UNAVAILABLE', true],
  ];

  for (const [status, category, code, retryable] of cases) {
    await t.test(String(status), async () => {
      const client = new ApolloClient('test-key', {
        fetch: async () =>
          new Response(`raw-provider-body-${status}`, {
            status,
            headers: { 'x-request-id': `request-${status}` },
          }),
      });
      const error = await captureApolloError(client.get('/resource'));
      assert.equal(error.category, category);
      assert.equal(error.code, code);
      assert.equal(error.retryable, retryable);
      assert.equal(error.providerStatus, status);
      assert.equal(error.status, status);
      assert.equal(error.providerRequestId, `request-${status}`);
      assert.equal(JSON.stringify(error).includes('raw-provider-body'), false);
    });
  }
});

test('parses bounded retry metadata and suppresses untrusted request IDs', async () => {
  const client = new ApolloClient('test-key', {
    fetch: async () =>
      new Response('do not expose', {
        status: 429,
        headers: {
          'retry-after': '2.25',
          'x-request-id': 'unsafe request id with spaces',
        },
      }),
  });

  const error = await captureApolloError(client.get('/rate-limited'));
  assert.equal(error.retryAfterMs, 2_250);
  assert.equal(error.providerRequestId, null);
});

test('classifies malformed successful responses without exposing the raw body', async () => {
  const secret = 'private-provider-record';
  const client = new ApolloClient('test-key', {
    fetch: async () =>
      new Response(`{ malformed ${secret}`, {
        status: 200,
        headers: { 'x-request-id': 'safe-id' },
      }),
  });

  const error = await captureApolloError(client.get('/malformed'));
  assert.equal(error.category, 'provider');
  assert.equal(error.code, 'APOLLO_INVALID_RESPONSE');
  assert.equal(error.providerStatus, 200);
  assert.equal(error.providerRequestId, 'safe-id');
  assert.equal(error.message.includes(secret), false);
  assert.equal(JSON.stringify(error).includes(secret), false);
});

test('classifies fetch failures as retryable network errors without retaining causes', async () => {
  const client = new ApolloClient('test-key', {
    fetch: async () => {
      throw new Error('network failure containing submitted@example.com');
    },
  });

  const error = await captureApolloError(client.post('/people/match', { email: 'submitted@example.com' }));
  assert.equal(error.category, 'network');
  assert.equal(error.code, 'APOLLO_NETWORK_ERROR');
  assert.equal(error.retryable, true);
  assert.equal(error.message.includes('submitted@example.com'), false);
  assert.equal('cause' in error, false);
});
