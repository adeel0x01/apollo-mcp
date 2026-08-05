import assert from 'node:assert/strict';
import test from 'node:test';

import { createExecuteHandler } from '../../dist/codemode/execute-tool.js';

const VERSION = 'a'.repeat(64);
const baseInput = {
  code: 'return null;',
  contracts: [{ id: 'search_people', contractVersion: VERSION }],
};

function successOutput(overrides = {}) {
  return {
    executionId: 'execution-test',
    status: 'success',
    result: null,
    calls: [],
    warnings: [],
    ...overrides,
  };
}

test('execute forwards normalized input and returns identical structured and text output', async () => {
  const received = [];
  const expected = successOutput({
    result: { status: 'no_op', capabilityId: 'search_people', data: {} },
  });
  const handler = createExecuteHandler({
    async execute(input) {
      received.push(input);
      return expected;
    },
  });

  const result = await handler(baseInput);
  assert.deepEqual(received, [{ ...baseInput, acknowledgedEffects: [] }]);
  assert.deepEqual(result.structuredContent, expected);
  assert.deepEqual(JSON.parse(result.content[0].text), expected);
  assert.equal(result.isError, undefined);
});

test('execute enforces UTF-8 source and unique contract bounds before execution', async () => {
  let calls = 0;
  const handler = createExecuteHandler({
    async execute() {
      calls += 1;
      return successOutput();
    },
  });

  const oversized = await handler({
    ...baseInput,
    code: 'é'.repeat(8 * 1024 + 1),
  });
  assert.equal(oversized.isError, true);
  assert.equal(oversized.structuredContent.error.code, 'SOURCE_LIMIT_EXCEEDED');

  const exactBoundary = await handler({
    ...baseInput,
    code: ' '.repeat(16 * 1024),
  });
  assert.equal(exactBoundary.isError, undefined);

  const duplicate = await handler({
    ...baseInput,
    contracts: [baseInput.contracts[0], baseInput.contracts[0]],
  });
  assert.equal(duplicate.isError, true);
  assert.equal(duplicate.structuredContent.error.code, 'DUPLICATE_CONTRACT');
  assert.equal(calls, 1);

  await assert.rejects(
    () =>
      handler({
        ...baseInput,
        contracts: Array.from({ length: 11 }, (_, index) => ({
          id: `capability_${index}`,
          contractVersion: VERSION,
        })),
      }),
    /Too big|at most 10|Array must contain/u,
  );
  assert.equal(calls, 1);
});

test('acknowledged effects and current contract versions reach execution unchanged', async () => {
  let received;
  const handler = createExecuteHandler({
    async execute(input) {
      received = input;
      return successOutput();
    },
  });
  await handler({
    ...baseInput,
    acknowledgedEffects: [
      'state_changing',
      'credit_consuming',
      'outbound',
      'destructive',
    ],
  });
  assert.deepEqual(received.contracts, baseInput.contracts);
  assert.deepEqual(received.acknowledgedEffects, [
    'state_changing',
    'credit_consuming',
    'outbound',
    'destructive',
  ]);
});

test('success and partial results are non-errors; expected terminal failures set isError', async (t) => {
  for (const [status, expectedError] of [
    ['success', false],
    ['partial', false],
    ['failure', true],
    ['denied', true],
    ['timed_out', true],
    ['indeterminate', true],
  ]) {
    await t.test(status, async () => {
      const output = successOutput({
        status,
        ...(expectedError
          ? {
              error: {
                category: 'sandbox',
                code: `TEST_${status.toUpperCase()}`,
                message: 'Safe test failure.',
              },
            }
          : {}),
      });
      const result = await createExecuteHandler({
        async execute() {
          return output;
        },
      })(baseInput);
      assert.equal(result.isError === true, expectedError);
      assert.deepEqual(result.structuredContent, output);
      assert.deepEqual(JSON.parse(result.content[0].text), output);
    });
  }
});

test('stale-contract and missing-acknowledgement denials remain safe tool errors', async () => {
  for (const code of ['STALE_CONTRACT_VERSION', 'EFFECT_ACKNOWLEDGEMENT_REQUIRED']) {
    const result = await createExecuteHandler({
      async execute() {
        return successOutput({
          status: 'denied',
          error: {
            category: 'sandbox',
            code,
            message: 'Execution preflight denied the request.',
            retryable: false,
            nextAction: 'Retrieve the current contract and review effects.',
          },
        });
      },
    })(baseInput);
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.error.code, code);
    assert.equal(JSON.stringify(result).includes(VERSION), false);
  }
});
