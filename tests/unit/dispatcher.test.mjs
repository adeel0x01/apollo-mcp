import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CapabilityDispatcher,
  DispatchPreflightError,
  capabilityRegistry,
} from '../../dist/capabilities/index.js';
import { RecordingApolloGateway } from '../helpers/recording-apollo-gateway.mjs';

const VERSION = 'a'.repeat(64);
const versionFor = () => VERSION;

function session(gateway, contracts, acknowledgedEffects = []) {
  return new CapabilityDispatcher(capabilityRegistry, gateway, versionFor).createSession({
    contracts: contracts.map((id) => ({ id, contractVersion: VERSION })),
    acknowledgedEffects,
  });
}

test('dispatcher revalidates inputs before making a provider call', async () => {
  const gateway = new RecordingApolloGateway();
  const dispatch = session(gateway, ['get_contact']);
  const outcome = await dispatch.dispatch('get_contact', {});
  assert.equal(outcome.status, 'failure');
  assert.equal(outcome.error.category, 'validation');
  assert.equal(gateway.requests.length, 0);
});

test('dispatcher rejects undeclared capabilities and unacknowledged effects with zero calls', async () => {
  const gateway = new RecordingApolloGateway();
  const dispatch = session(gateway, ['search_people']);
  const undeclared = await dispatch.dispatch('create_contact', {
    first_name: 'Example', last_name: 'Person',
  });
  assert.equal(undeclared.status, 'denied');
  assert.equal(undeclared.error.code, 'CAPABILITY_NOT_ALLOWLISTED');

  const mutationGateway = new RecordingApolloGateway();
  const mutation = session(mutationGateway, ['create_contact']);
  const unacknowledged = await mutation.dispatch('create_contact', {
    first_name: 'Example', last_name: 'Person',
  });
  assert.equal(unacknowledged.status, 'denied');
  assert.equal(unacknowledged.error.code, 'EFFECT_ACKNOWLEDGEMENT_REQUIRED');
  assert.equal(gateway.requests.length + mutationGateway.requests.length, 0);
});

test('dispatcher executes declared reads and preserves provider data', async () => {
  const gateway = new RecordingApolloGateway([{ contact: { id: 'contact_id_placeholder' } }]);
  const dispatch = session(gateway, ['get_contact']);
  const outcome = await dispatch.dispatch('get_contact', { contact_id: 'contact_id_placeholder' });
  assert.equal(outcome.status, 'success');
  assert.deepEqual(outcome.data, { contact: { id: 'contact_id_placeholder' } });
  assert.deepEqual(gateway.transcript, [{
    requestId: 1,
    method: 'GET',
    path: '/contacts/contact_id_placeholder',
    abortedAtDispatch: false,
    aborted: false,
  }]);
});

test('dispatcher resolves destructive contact-label replacement per input', async () => {
  const gateway = new RecordingApolloGateway([{ contact: { id: 'contact_id_placeholder' } }]);
  const withoutDestructive = session(gateway, ['update_contact'], ['state_changing']);
  const denied = await withoutDestructive.dispatch('update_contact', {
    contact_id: 'contact_id_placeholder', label_names: ['Replacement list'],
  });
  assert.equal(denied.status, 'denied');
  assert.match(denied.error.message, /destructive/);
  assert.equal(gateway.requests.length, 0);

  const allowed = session(gateway, ['update_contact'], ['state_changing', 'destructive']);
  const result = await allowed.dispatch('update_contact', {
    contact_id: 'contact_id_placeholder', label_names: ['Replacement list'],
  });
  assert.equal(result.status, 'success');
  assert.deepEqual(result.meta.resolvedEffects, ['state_changing', 'destructive']);
});

test('session preflight rejects stale and duplicate contracts', () => {
  const gateway = new RecordingApolloGateway();
  const dispatcher = new CapabilityDispatcher(capabilityRegistry, gateway, versionFor);
  assert.throws(() => dispatcher.createSession({
    contracts: [{ id: 'search_people', contractVersion: 'stale' }],
  }), DispatchPreflightError);
  assert.throws(() => dispatcher.createSession({
    contracts: [
      { id: 'search_people', contractVersion: VERSION },
      { id: 'search_people', contractVersion: VERSION },
    ],
  }), DispatchPreflightError);
});

test('per-call signal override cancels before provider dispatch', async () => {
  const gateway = new RecordingApolloGateway();
  const dispatch = session(gateway, ['get_contact']);
  const controller = new AbortController();
  controller.abort();
  const outcome = await dispatch.dispatch(
    'get_contact',
    { contact_id: 'contact_id_placeholder' },
    controller.signal,
  );
  assert.equal(outcome.status, 'failure');
  assert.equal(outcome.error.category, 'timeout');
  assert.equal(gateway.requests.length, 0);
});
