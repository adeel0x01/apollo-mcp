import { z } from 'zod';
import { defineCapability } from '../types.js';
import { MASTER_API_PERMISSION, READ_ONLY, STATE_CHANGING, example, operation, uniqueEffects } from './shared.js';

export const sequenceCapabilities = Object.freeze([
  defineCapability({
    id: 'search_sequences', aliases: ['find sequences', 'campaign search'], kind: 'capability', domain: 'sequences',
    title: 'Search Sequences', summary: 'Search email sequences in the Apollo account.',
    inputSchema: z.object({
      q_keywords: z.string().optional(), active: z.boolean().optional(),
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }), effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/emailer_campaigns/search')], availability: 'available', safetyNotes: [],
    examples: [example('search_sequences', 'Find active sequences', { active: true, per_page: 10 })],
    async invoke(input, { gateway, signal }) { return gateway.post('/emailer_campaigns/search', input, { signal }); },
  }),
  defineCapability({
    id: 'add_contacts_to_sequence', aliases: ['enroll contacts', 'add contacts to campaign'],
    kind: 'capability', domain: 'sequences', title: 'Add Contacts to Sequence',
    summary: 'Enroll one or more saved contacts in an Apollo sequence.',
    inputSchema: z.object({
      emailer_campaign_id: z.string().min(1), contact_ids: z.array(z.string().min(1)).min(1),
      send_email_from_email_account_id: z.string().optional(),
      sequence_active_in_other_campaigns: z.boolean().optional(),
    }), effects: ['state_changing', 'outbound'], permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/emailer_campaigns/{sequence_id}/add_contact_ids')],
    availability: 'available',
    safetyNotes: ['Enrollment may cause an active sequence to send messages.'],
    examples: [example('add_contacts_to_sequence', 'Enroll one contact', {
      emailer_campaign_id: 'sequence_id_placeholder', contact_ids: ['contact_id_placeholder'],
    })],
    async invoke({ emailer_campaign_id, ...body }, { gateway, signal }) {
      return gateway.post(`/emailer_campaigns/${emailer_campaign_id}/add_contact_ids`, body, { signal });
    },
  }),
  defineCapability({
    id: 'update_contact_sequence_status', aliases: ['pause sequence contact', 'resume sequence contact'],
    kind: 'capability', domain: 'sequences', title: 'Update Contact Sequence Status',
    summary: "Update one contact's status within an Apollo sequence.",
    inputSchema: z.object({
      emailer_campaign_id: z.string().min(1), contact_id: z.string().min(1),
      status: z.enum(['active', 'paused', 'finished', 'bounced', 'not_sent']),
    }),
    effects: STATE_CHANGING,
    effectsFor(input) {
      return input.status === 'active' ? uniqueEffects(STATE_CHANGING, ['outbound']) : STATE_CHANGING;
    },
    permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/emailer_campaigns/{emailer_campaign_id}/update_contact_status')],
    availability: 'available', safetyNotes: ['Setting status to active may resume outbound email.'],
    examples: [example('update_contact_sequence_status', 'Pause one sequence contact', {
      emailer_campaign_id: 'sequence_id_placeholder', contact_id: 'contact_id_placeholder', status: 'paused',
    })],
    async invoke({ emailer_campaign_id, ...body }, { gateway, signal }) {
      return gateway.post(`/emailer_campaigns/${emailer_campaign_id}/update_contact_status`, body, { signal });
    },
  }),
  defineCapability({
    id: 'get_sequence_email_stats', aliases: ['sequence stats', 'campaign email performance'],
    kind: 'capability', domain: 'sequences', title: 'Get Sequence Email Stats',
    summary: 'Retrieve email performance statistics for one sequence.',
    inputSchema: z.object({ emailer_campaign_id: z.string().min(1) }), effects: READ_ONLY,
    permissions: MASTER_API_PERMISSION,
    provenance: [operation('GET', '/emailer_campaigns/{emailer_campaign_id}/email_stats')],
    availability: 'available', safetyNotes: [],
    examples: [example('get_sequence_email_stats', 'Get sequence statistics', { emailer_campaign_id: 'sequence_id_placeholder' })],
    async invoke({ emailer_campaign_id }, { gateway, signal }) {
      return gateway.get(`/emailer_campaigns/${emailer_campaign_id}/email_stats`, undefined, { signal });
    },
  }),
  defineCapability({
    id: 'activate_sequence', aliases: ['activate campaign', 'start sequence'], kind: 'capability', domain: 'sequences',
    title: 'Activate Sequence', summary: 'Activate an Apollo sequence so it can send messages.',
    inputSchema: z.object({ emailer_campaign_id: z.string().min(1) }),
    effects: ['state_changing', 'outbound'], permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/emailer_campaigns/{sequence_id}/approve')], availability: 'available',
    safetyNotes: ['Activation can begin outbound email delivery.'],
    examples: [example('activate_sequence', 'Activate a sequence', { emailer_campaign_id: 'sequence_id_placeholder' })],
    async invoke({ emailer_campaign_id }, { gateway, signal }) {
      return gateway.post(`/emailer_campaigns/${emailer_campaign_id}/approve`, undefined, { signal });
    },
  }),
  defineCapability({
    id: 'deactivate_sequence', aliases: ['deactivate campaign', 'pause sequence'], kind: 'capability', domain: 'sequences',
    title: 'Deactivate Sequence', summary: 'Deactivate an Apollo sequence to stop future sends.',
    inputSchema: z.object({ emailer_campaign_id: z.string().min(1) }), effects: STATE_CHANGING,
    permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/emailer_campaigns/{sequence_id}/abort')], availability: 'available',
    safetyNotes: ['Deactivation changes campaign state but does not undo messages already sent.'],
    examples: [example('deactivate_sequence', 'Deactivate a sequence', { emailer_campaign_id: 'sequence_id_placeholder' })],
    async invoke({ emailer_campaign_id }, { gateway, signal }) {
      return gateway.post(`/emailer_campaigns/${emailer_campaign_id}/abort`, undefined, { signal });
    },
  }),
]);
