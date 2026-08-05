import { z } from 'zod';
import { defineCapability, type OperationNoOp, type OperationSuccess } from '../types.js';
import { READ_ONLY, STANDARD_API_PERMISSION, STATE_CHANGING, example, operation, uniqueEffects } from './shared.js';

const contactCreateShape = {
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  email: z.string().optional(),
  title: z.string().optional(),
  organization_name: z.string().optional(),
  account_id: z.string().optional(),
  contact_stage_id: z.string().optional(),
  owner_id: z.string().optional(),
  phone: z.string().optional(),
  website_url: z.string().optional(),
  linkedin_url: z.string().optional(),
  present_raw_address: z.string().optional(),
  label_names: z.array(z.string()).optional(),
};

const contactUpdateShape = {
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  email: z.string().optional(),
  title: z.string().optional(),
  account_id: z.string().optional(),
  contact_stage_id: z.string().optional(),
  owner_id: z.string().optional(),
  phone: z.string().optional(),
  linkedin_url: z.string().optional(),
  present_raw_address: z.string().optional(),
  label_names: z.array(z.string()).optional(),
};

export const contactCapabilities = Object.freeze([
  defineCapability({
    id: 'search_contacts', aliases: ['find contacts', 'saved contact search'], kind: 'capability',
    domain: 'contacts', title: 'Search Contacts', summary: 'Search contacts saved in the Apollo account.',
    inputSchema: z.object({
      q_keywords: z.string().optional(), contact_emails: z.array(z.string()).optional(),
      account_id: z.string().optional(), contact_stage_id: z.string().optional(),
      contact_label_ids: z.array(z.string()).optional(), owner_id: z.string().optional(),
      sort_by_field: z.string().optional(), sort_ascending: z.boolean().optional(),
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }), effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/contacts/search')], availability: 'available', safetyNotes: [],
    examples: [example('search_contacts', 'Search saved contacts', { q_keywords: 'finance', per_page: 10 })],
    async invoke(input, { gateway, signal }) { return gateway.post('/contacts/search', input, { signal }); },
  }),
  defineCapability({
    id: 'get_contact', aliases: ['contact details', 'retrieve contact'], kind: 'capability',
    domain: 'contacts', title: 'Get Contact', summary: 'Retrieve one saved Apollo contact by ID.',
    inputSchema: z.object({ contact_id: z.string().min(1) }), effects: READ_ONLY,
    permissions: STANDARD_API_PERMISSION, provenance: [operation('GET', '/contacts/{contact_id}')],
    availability: 'available', safetyNotes: [],
    examples: [example('get_contact', 'Get one contact', { contact_id: 'contact_id_placeholder' })],
    async invoke({ contact_id }, { gateway, signal }) { return gateway.get(`/contacts/${contact_id}`, undefined, { signal }); },
  }),
  defineCapability({
    id: 'create_contact', aliases: ['new contact', 'save contact'], kind: 'capability', domain: 'contacts',
    title: 'Create Contact', summary: 'Create one contact in the Apollo account.',
    inputSchema: z.object({ ...contactCreateShape, run_dedupe: z.boolean().optional().default(true) }),
    effects: STATE_CHANGING, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/contacts')], availability: 'available',
    safetyNotes: ['Creates a saved CRM contact; label_names applies initial list membership.'],
    examples: [example('create_contact', 'Create one contact', {
      first_name: 'Example', last_name: 'Person', email: 'person@example.test', run_dedupe: true,
    })],
    async invoke(input, { gateway, signal }) { return gateway.post('/contacts', input, { signal }); },
  }),
  defineCapability({
    id: 'update_contact', aliases: ['edit contact', 'replace contact labels'], kind: 'capability', domain: 'contacts',
    title: 'Update Contact', summary: 'Update selected fields on a saved Apollo contact.',
    inputSchema: z.object({ contact_id: z.string().min(1), ...contactUpdateShape }).refine(
      ({ contact_id: _contactId, ...fields }) => Object.values(fields).some((value) => value !== undefined),
      { message: 'At least one contact field must be provided.' },
    ),
    effects: STATE_CHANGING,
    effectsFor(input) {
      return input.label_names === undefined
        ? STATE_CHANGING
        : uniqueEffects(STATE_CHANGING, ['destructive']);
    },
    permissions: STANDARD_API_PERMISSION, provenance: [operation('PATCH', '/contacts/{contact_id}')],
    availability: 'available',
    safetyNotes: ['Supplying label_names replaces all existing contact label memberships. Use append_contact_labels to preserve them.'],
    examples: [example('update_contact', 'Update a contact title', { contact_id: 'contact_id_placeholder', title: 'VP Sales' })],
    async invoke({ contact_id, ...fields }, { gateway, signal }) {
      return gateway.patch(`/contacts/${contact_id}`, fields, { signal });
    },
  }),
  defineCapability({
    id: 'bulk_create_contacts', aliases: ['create contacts batch', 'bulk save contacts'], kind: 'capability',
    domain: 'contacts', title: 'Bulk Create Contacts', summary: 'Create multiple contacts in one Apollo request.',
    inputSchema: z.object({
      contacts: z.array(z.object({
        first_name: z.string().min(1), last_name: z.string().min(1), email: z.string().optional(),
        title: z.string().optional(), organization_name: z.string().optional(), account_id: z.string().optional(),
        contact_stage_id: z.string().optional(), owner_id: z.string().optional(), phone: z.string().optional(),
        linkedin_url: z.string().optional(), label_names: z.array(z.string()).optional(),
      })).min(1).max(100),
    }), effects: STATE_CHANGING, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/contacts/bulk_create')], availability: 'available',
    safetyNotes: ['Creates multiple saved CRM contacts.'],
    examples: [example('bulk_create_contacts', 'Create two contacts', { contacts: [
      { first_name: 'Example', last_name: 'One', email: 'one@example.test' },
      { first_name: 'Example', last_name: 'Two', email: 'two@example.test' },
    ] })],
    async invoke({ contacts }, { gateway, signal }) { return gateway.post('/contacts/bulk_create', { contacts }, { signal }); },
  }),
  defineCapability({
    id: 'append_contact_labels', aliases: ['add contact to lists', 'append contact labels'], kind: 'capability',
    domain: 'contacts', title: 'Append Contact Labels',
    summary: 'Add label memberships to a contact while preserving existing labels.',
    inputSchema: z.object({
      contact_id: z.string().min(1),
      label_names: z.array(z.string().min(1)).min(1),
    }), effects: STATE_CHANGING, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/contacts/{contact_id}'), operation('PATCH', '/contacts/{contact_id}')],
    availability: 'available',
    safetyNotes: ['Reads existing label names, merges case-insensitively, and writes the complete preserved set.'],
    examples: [example('append_contact_labels', 'Add a contact to a list', {
      contact_id: 'contact_id_placeholder', label_names: ['Example cohort'],
    })],
    async invoke({ contact_id, label_names }, { gateway, signal }): Promise<OperationSuccess | OperationNoOp> {
      const existing = await gateway.get<unknown>(`/contacts/${contact_id}`, undefined, { signal });
      const current = extractContactLabelNames(existing);
      const merged = mergeLabelNames(current, label_names);
      if (sameLabelSet(current, merged)) {
        return { status: 'no_op', data: existing, warnings: [{ code: 'LABELS_ALREADY_PRESENT', message: 'All requested labels are already present.' }] };
      }
      return { status: 'success', data: await gateway.patch(`/contacts/${contact_id}`, { label_names: merged }, { signal }) };
    },
  }),
  defineCapability({
    id: 'list_contact_stages', aliases: ['contact stages'], kind: 'capability', domain: 'contacts',
    title: 'List Contact Stages', summary: 'List configured Apollo contact stages.',
    inputSchema: z.object({}), effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/contact_stages')], availability: 'available', safetyNotes: [],
    examples: [example('list_contact_stages', 'List contact stages', {})],
    async invoke(_input, { gateway, signal }) { return gateway.get('/contact_stages', undefined, { signal }); },
  }),
]);

function extractContactLabelNames(response: unknown): string[] {
  const root = isRecord(response) && isRecord(response.contact) ? response.contact : response;
  if (!isRecord(root) || !Array.isArray(root.labels)) return [];
  return root.labels
    .map((label) => isRecord(label) && typeof label.name === 'string' ? label.name : undefined)
    .filter((name): name is string => Boolean(name));
}

function mergeLabelNames(existing: readonly string[], additions: readonly string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const name of [...existing, ...additions]) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    merged.push(trimmed);
  }
  return merged;
}

function sameLabelSet(left: readonly string[], right: readonly string[]): boolean {
  const normalize = (values: readonly string[]) => [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))].sort();
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return normalizedLeft.length === normalizedRight.length
    && normalizedLeft.every((value, index) => value === normalizedRight[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
