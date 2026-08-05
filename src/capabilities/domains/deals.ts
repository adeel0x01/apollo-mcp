import { z } from 'zod';
import { defineCapability } from '../types.js';
import { MASTER_API_PERMISSION, READ_ONLY, STATE_CHANGING, example, operation } from './shared.js';

const dealUpdateShape = {
  name: z.string().optional(), amount: z.number().optional(), deal_stage_id: z.string().optional(),
  account_id: z.string().optional(), owner_id: z.string().optional(), close_date: z.string().optional(),
  description: z.string().optional(),
};

export const dealCapabilities = Object.freeze([
  defineCapability({
    id: 'list_deals', aliases: ['list opportunities', 'search deals'], kind: 'capability', domain: 'deals',
    title: 'List Deals', summary: 'List deals in the Apollo account.',
    inputSchema: z.object({
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }),
    effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('GET', '/opportunities/search')], availability: 'available', safetyNotes: [],
    examples: [example('list_deals', 'List the first deal page', { per_page: 10 })],
    async invoke(input, { gateway, signal }) { return gateway.get('/opportunities/search', input, { signal }); },
  }),
  defineCapability({
    id: 'get_deal', aliases: ['get opportunity', 'deal details'], kind: 'capability', domain: 'deals',
    title: 'Get Deal', summary: 'Retrieve one deal by Apollo opportunity ID.',
    inputSchema: z.object({ deal_id: z.string().min(1) }), effects: READ_ONLY,
    permissions: MASTER_API_PERMISSION, provenance: [operation('GET', '/opportunities/{opportunity_id}')],
    availability: 'available', safetyNotes: [],
    examples: [example('get_deal', 'Get one deal', { deal_id: 'deal_id_placeholder' })],
    async invoke({ deal_id }, { gateway, signal }) { return gateway.get(`/opportunities/${deal_id}`, undefined, { signal }); },
  }),
  defineCapability({
    id: 'create_deal', aliases: ['create opportunity', 'new deal'], kind: 'capability', domain: 'deals',
    title: 'Create Deal', summary: 'Create an Apollo deal.',
    inputSchema: z.object({
      name: z.string().min(1), amount: z.number().optional(), deal_stage_id: z.string().optional(),
      account_id: z.string().optional(), contact_ids: z.array(z.string()).optional(), owner_id: z.string().optional(),
      close_date: z.string().optional(), description: z.string().optional(),
    }),
    effects: STATE_CHANGING, permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/opportunities')], availability: 'available',
    safetyNotes: ['Creates a CRM opportunity record.'],
    examples: [example('create_deal', 'Create a deal', { name: 'Example opportunity', amount: 1000 })],
    async invoke(input, { gateway, signal }) { return gateway.post('/opportunities', input, { signal }); },
  }),
  defineCapability({
    id: 'update_deal', aliases: ['update opportunity', 'edit deal'], kind: 'capability', domain: 'deals',
    title: 'Update Deal', summary: 'Update selected fields on an Apollo deal.',
    inputSchema: z.object({ deal_id: z.string().min(1), ...dealUpdateShape }).refine(
      ({ deal_id: _dealId, ...fields }) => Object.values(fields).some((value) => value !== undefined),
      { message: 'At least one deal field must be provided.' },
    ),
    effects: STATE_CHANGING, permissions: MASTER_API_PERMISSION,
    provenance: [operation('PATCH', '/opportunities/{opportunity_id}')], availability: 'available',
    safetyNotes: ['Only supplied fields are patched.'],
    examples: [example('update_deal', 'Update a deal amount', { deal_id: 'deal_id_placeholder', amount: 1250 })],
    async invoke({ deal_id, ...fields }, { gateway, signal }) { return gateway.patch(`/opportunities/${deal_id}`, fields, { signal }); },
  }),
  defineCapability({
    id: 'list_deal_stages', aliases: ['opportunity stages', 'deal stages'], kind: 'capability', domain: 'deals',
    title: 'List Deal Stages', summary: 'List configured Apollo deal stages.',
    inputSchema: z.object({}), effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('GET', '/opportunity_stages')], availability: 'available', safetyNotes: [],
    examples: [example('list_deal_stages', 'List deal stages', {})],
    async invoke(_input, { gateway, signal }) { return gateway.get('/opportunity_stages', undefined, { signal }); },
  }),
]);
