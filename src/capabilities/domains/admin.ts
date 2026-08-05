import { z } from 'zod';
import { defineCapability } from '../types.js';
import { MASTER_API_PERMISSION, READ_ONLY, STANDARD_API_PERMISSION, example, operation } from './shared.js';

export const adminCapabilities = Object.freeze([
  defineCapability({
    id: 'get_users', aliases: ['list users', 'workspace users', 'find owner ids'], kind: 'capability',
    domain: 'administration', title: 'Get Users', summary: 'List users in the Apollo organization.',
    inputSchema: z.object({}), effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('GET', '/users/search')], availability: 'available', safetyNotes: [],
    examples: [example('get_users', 'List workspace users', {})],
    async invoke(_input, { gateway, signal }) { return gateway.get('/users/search', undefined, { signal }); },
  }),
  defineCapability({
    id: 'get_email_accounts', aliases: ['list email accounts', 'sending accounts'], kind: 'capability',
    domain: 'administration', title: 'Get Email Accounts', summary: 'List connected Apollo email accounts.',
    inputSchema: z.object({}), effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('GET', '/email_accounts')], availability: 'available', safetyNotes: [],
    examples: [example('get_email_accounts', 'List connected email accounts', {})],
    async invoke(_input, { gateway, signal }) { return gateway.get('/email_accounts', undefined, { signal }); },
  }),
  defineCapability({
    id: 'get_api_usage', aliases: ['api usage', 'rate limit usage'], kind: 'capability',
    domain: 'administration', title: 'Get API Usage', summary: 'Retrieve Apollo API usage statistics for a reporting period.',
    inputSchema: z.object({ start_time: z.string().optional(), end_time: z.string().optional() }),
    effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/usage_stats/api_usage_stats')], availability: 'available',
    safetyNotes: ['The provider uses POST for this read-only reporting operation.'],
    examples: [example('get_api_usage', 'Get current API usage', {})],
    async invoke(input, { gateway, signal }) { return gateway.post('/usage_stats/api_usage_stats', input, { signal }); },
  }),
  defineCapability({
    id: 'get_custom_fields', aliases: ['list custom fields', 'field definitions'], kind: 'capability',
    domain: 'administration', title: 'Get Custom Fields', summary: 'List custom fields configured in Apollo.',
    inputSchema: z.object({ resource_type: z.enum(['contact', 'account', 'opportunity']).optional() }),
    effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/fields')], availability: 'available', safetyNotes: [],
    examples: [example('get_custom_fields', 'List contact custom fields', { resource_type: 'contact' })],
    async invoke(input, { gateway, signal }) { return gateway.get('/fields', input, { signal }); },
  }),
]);
