import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { capabilityRegistry } from '../../dist/capabilities/index.js';
import { CodeModeExecutionService } from '../../dist/codemode/execution-service.js';
import { projectCapabilityContract } from '../../dist/codemode/contract-view.js';
import { RecordingApolloGateway } from '../helpers/recording-apollo-gateway.mjs';

const workflows = JSON.parse(
  await readFile(new URL('../fixtures/workflows/baseline-workflows.json', import.meta.url), 'utf8'),
);

function contracts(ids) {
  return ids.map((id) => {
    const definition = capabilityRegistry.require(id);
    return { id, contractVersion: projectCapabilityContract(definition).contractVersion };
  });
}

function transcript(gateway) {
  return gateway.transcript.map(({ requestId: _requestId, abortedAtDispatch: _at, aborted: _aborted, ...request }) => request);
}

function staticRequiredEffects(ids) {
  return [...new Set(ids.flatMap((id) => capabilityRegistry.require(id).effects))]
    .filter((effect) => effect !== 'read_only')
    .sort();
}

test('workflow fixture defines exactly the nine representative compositions', () => {
  assert.equal(workflows.length, 9);
  assert.equal(new Set(workflows.map(({ workflowId }) => workflowId)).size, 9);
  for (const workflow of workflows) {
    assert.deepEqual(
      [...workflow.acknowledgedEffects].sort(),
      staticRequiredEffects(workflow.contracts),
      `${workflow.workflowId} conservative effect union`,
    );
    assert.deepEqual(workflow.expectedCapabilityOrder, workflow.contracts);
    assert.ok(workflow.providerResponses.length >= workflow.contracts.length);
    assert.ok(workflow.providerTranscript.length >= workflow.contracts.length);
    assert.equal(workflow.failureCase.expectedProviderCalls, 1);
  }
});

for (const workflow of workflows) {
  test(`${workflow.workflowId} preserves ordered composition, data handoff, and aggregate effects`, async () => {
    const gateway = new RecordingApolloGateway(workflow.providerResponses);
    const service = new CodeModeExecutionService(capabilityRegistry, gateway);
    const result = await service.execute({
      code: workflow.code,
      contracts: contracts(workflow.contracts),
      acknowledgedEffects: workflow.acknowledgedEffects,
    });

    assert.equal(result.status, 'success', JSON.stringify(result.error));
    assert.deepEqual(result.calls.map(({ capabilityId }) => capabilityId), workflow.expectedCapabilityOrder);
    assert.ok(result.calls.every(({ status }) => status === 'success'));
    assert.deepEqual(transcript(gateway), workflow.providerTranscript);
    gateway.assertExhausted();
  });

  test(`${workflow.workflowId} stops immediately after the first failed provider outcome`, async () => {
    const gateway = new RecordingApolloGateway();
    gateway.enqueueError(new Error('synthetic provider failure with no live request'));
    const service = new CodeModeExecutionService(capabilityRegistry, gateway);
    const result = await service.execute({
      code: workflow.code,
      contracts: contracts(workflow.contracts),
      acknowledgedEffects: workflow.acknowledgedEffects,
    });

    assert.equal(result.status, 'failure');
    assert.deepEqual(
      result.calls.map(({ capabilityId }) => capabilityId),
      workflow.failureCase.expectedCapabilityOrder,
    );
    assert.equal(gateway.requests.length, workflow.failureCase.expectedProviderCalls);
    assert.equal(gateway.pendingResponses, 0);
  });

  if (workflow.acknowledgedEffects.length > 0) {
    test(`${workflow.workflowId} missing effect acknowledgement is denied before provider dispatch`, async () => {
      const gateway = new RecordingApolloGateway();
      const service = new CodeModeExecutionService(capabilityRegistry, gateway);
      const result = await service.execute({
        code: workflow.code,
        contracts: contracts(workflow.contracts),
        acknowledgedEffects: [],
      });
      assert.equal(result.status, 'denied');
      assert.equal(result.error.code, 'EFFECT_ACKNOWLEDGEMENT_REQUIRED');
      assert.deepEqual(result.calls, []);
      assert.deepEqual(gateway.transcript, []);
    });
  }
}
