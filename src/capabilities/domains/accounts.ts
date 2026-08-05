import { z } from 'zod';
import { defineCapability } from '../types.js';
import { READ_ONLY, STANDARD_API_PERMISSION, STATE_CHANGING, example, operation } from './shared.js';

const accountUpdateShape = {
  name: z.string().optional(), domain: z.string().optional(), phone_number: z.string().optional(),
  raw_address: z.string().optional(), industry: z.string().optional(), num_employees: z.number().optional(),
  account_stage_id: z.string().optional(), owner_id: z.string().optional(), annual_revenue: z.number().optional(),
  linkedin_url: z.string().optional(),
};

export const accountCapabilities = Object.freeze([
  defineCapability({
    id: 'search_accounts', aliases: ['find accounts', 'saved company search'], kind: 'capability',
    domain: 'accounts', title: 'Search Accounts', summary: 'Search company accounts saved in Apollo.',
    inputSchema: z.object({
      q_keywords: z.string().optional(), q_organization_name: z.string().optional(),
      account_stage_id: z.string().optional(), account_label_ids: z.array(z.string()).optional(),
      owner_id: z.string().optional(), sort_by_field: z.string().optional(), sort_ascending: z.boolean().optional(),
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }), effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/accounts/search')], availability: 'available',
    safetyNotes: ['q_keywords is mapped to Apollo q_organization_name when the documented field is absent.'],
    examples: [example('search_accounts', 'Search saved accounts', { q_keywords: 'Example', per_page: 10 })],
    async invoke(input, { gateway, signal }) {
      const body: Record<string, unknown> = { ...input };
      if (body.q_keywords && !body.q_organization_name) body.q_organization_name = body.q_keywords;
      delete body.q_keywords;
      return gateway.post('/accounts/search', body, { signal });
    },
  }),
  defineCapability({
    id: 'get_account', aliases: ['account details', 'saved company details'], kind: 'capability', domain: 'accounts',
    title: 'Get Account', summary: 'Retrieve one saved Apollo account by ID.',
    inputSchema: z.object({ account_id: z.string().min(1) }), effects: READ_ONLY,
    permissions: STANDARD_API_PERMISSION, provenance: [operation('GET', '/accounts/{id}')],
    availability: 'available', safetyNotes: [],
    examples: [example('get_account', 'Get one account', { account_id: 'account_id_placeholder' })],
    async invoke({ account_id }, { gateway, signal }) { return gateway.get(`/accounts/${account_id}`, undefined, { signal }); },
  }),
  defineCapability({
    id: 'create_account', aliases: ['new account', 'create company account'], kind: 'capability', domain: 'accounts',
    title: 'Create Account', summary: 'Create one company account in Apollo.',
    inputSchema: z.object({
      name: z.string().min(1), domain: z.string().optional(), phone_number: z.string().optional(),
      raw_address: z.string().optional(), industry: z.string().optional(), num_employees: z.number().optional(),
      account_stage_id: z.string().optional(), owner_id: z.string().optional(), annual_revenue: z.number().optional(),
      linkedin_url: z.string().optional(), website_url: z.string().optional(),
    }), effects: STATE_CHANGING, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/accounts')], availability: 'available',
    safetyNotes: ['Creates a saved CRM account.'],
    examples: [example('create_account', 'Create one account', { name: 'Example Company', domain: 'example.com' })],
    async invoke(input, { gateway, signal }) { return gateway.post('/accounts', input, { signal }); },
  }),
  defineCapability({
    id: 'update_account', aliases: ['edit account', 'update company account'], kind: 'capability', domain: 'accounts',
    title: 'Update Account', summary: 'Update selected fields on a saved Apollo account.',
    inputSchema: z.object({ account_id: z.string().min(1), ...accountUpdateShape }).refine(
      ({ account_id: _accountId, ...fields }) => Object.values(fields).some((value) => value !== undefined),
      { message: 'At least one account field must be provided.' },
    ), effects: STATE_CHANGING, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('PATCH', '/accounts/{account_id}')], availability: 'available',
    safetyNotes: ['Only supplied fields are patched.'],
    examples: [example('update_account', 'Update account industry', { account_id: 'account_id_placeholder', industry: 'Software' })],
    async invoke({ account_id, ...fields }, { gateway, signal }) { return gateway.patch(`/accounts/${account_id}`, fields, { signal }); },
  }),
  defineCapability({
    id: 'bulk_create_accounts', aliases: ['create accounts batch', 'bulk save accounts'], kind: 'capability', domain: 'accounts',
    title: 'Bulk Create Accounts', summary: 'Create up to 100 company accounts in one Apollo request.',
    inputSchema: z.object({
      accounts: z.array(z.object({
        name: z.string().optional(), domain: z.string().optional(), owner_id: z.string().optional(),
        phone: z.string().optional(), raw_address: z.string().optional(), linkedin_url: z.string().optional(),
        account_stage_id: z.string().optional(), typed_custom_fields: z.record(z.string()).optional(),
      }).refine((account) => Boolean(account.name || account.domain), {
        message: 'Each account needs at least a name or domain.',
      })).min(1).max(100),
      append_label_names: z.array(z.string()).optional(),
      run_dedupe: z.boolean().optional().default(false),
    }), effects: STATE_CHANGING, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/accounts/bulk_create')], availability: 'available',
    safetyNotes: ['append_label_names applies the named labels to every account created in the request.'],
    examples: [example('bulk_create_accounts', 'Create accounts with deduplication', {
      accounts: [{ name: 'Example Company', domain: 'example.com' }], run_dedupe: true,
    })],
    async invoke(input, { gateway, signal }) { return gateway.post('/accounts/bulk_create', input, { signal }); },
  }),
  defineCapability({
    id: 'list_account_stages', aliases: ['account stages'], kind: 'capability', domain: 'accounts',
    title: 'List Account Stages', summary: 'List configured Apollo account stages.',
    inputSchema: z.object({}), effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/account_stages')], availability: 'available', safetyNotes: [],
    examples: [example('list_account_stages', 'List account stages', {})],
    async invoke(_input, { gateway, signal }) { return gateway.get('/account_stages', undefined, { signal }); },
  }),
]);
