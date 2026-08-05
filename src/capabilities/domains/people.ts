import { z } from 'zod';
import { defineCapability } from '../types.js';
import {
  MASTER_API_PERMISSION,
  READ_ONLY,
  STANDARD_API_PERMISSION,
  example,
  operation,
  uniqueEffects,
} from './shared.js';

const personIdentityShape = {
  first_name: z.string().optional().describe('First name'),
  last_name: z.string().optional().describe('Last name'),
  name: z.string().optional().describe('Full name'),
  email: z.string().optional().describe('Email address'),
  hashed_email: z.string().optional().describe('MD5 or SHA-256 hash of the email address'),
  linkedin_url: z.string().optional().describe('LinkedIn profile URL'),
  domain: z.string().optional().describe('Company domain'),
  organization_name: z.string().optional().describe('Company name'),
};

const personIdentityObject = z.object(personIdentityShape);
const hasPersonIdentity = (input: z.infer<typeof personIdentityObject>) =>
  Object.values(input).some((value) => typeof value === 'string' && value.length > 0);
const personIdentitySchema = personIdentityObject.refine(
  hasPersonIdentity,
  { message: 'At least one person identifier is required.' },
);

export const peopleCapabilities = Object.freeze([
  defineCapability({
    id: 'search_people',
    aliases: ['find people', 'people search', 'prospect search'],
    kind: 'capability',
    domain: 'people',
    title: 'Search People',
    summary: "Search Apollo's people database with bounded filters.",
    inputSchema: z.object({
      q_keywords: z.string().optional().describe('Keyword search across all fields'),
      name: z.string().optional().describe('Full name'),
      first_name: z.string().optional().describe('First name'),
      last_name: z.string().optional().describe('Last name'),
      email: z.string().optional().describe('Email address'),
      linkedin_url: z.string().optional().describe('LinkedIn profile URL'),
      domain: z.string().optional().describe('Company domain'),
      q_organization_name: z.string().optional().describe('Company name keyword search'),
      organization_ids: z.array(z.string()).optional().describe('Apollo organization IDs'),
      person_titles: z.array(z.string()).optional().describe('Job titles'),
      person_seniorities: z.array(z.enum([
        'owner', 'founder', 'c_suite', 'partner', 'vp', 'head', 'director', 'manager',
        'senior', 'entry', 'intern',
      ])).optional().describe('Seniority levels'),
      person_departments: z.array(z.enum([
        'engineering', 'finance', 'human_resources', 'legal', 'marketing', 'operations',
        'product_management', 'sales', 'support',
      ])).optional().describe('Departments'),
      person_locations: z.array(z.string()).optional().describe('Person locations'),
      organization_locations: z.array(z.string()).optional().describe('Company locations'),
      organization_num_employees_ranges: z.array(z.string()).optional().describe('Employee count ranges'),
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }),
    effects: READ_ONLY,
    permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/mixed_people/api_search')],
    availability: 'available',
    safetyNotes: ['Search results do not reveal contact information; use enrichment explicitly.'],
    examples: [example('search_people', 'Find sales leaders', { person_titles: ['VP of Sales'], per_page: 10 })],
    async invoke(input, { gateway, signal }) {
      return gateway.post('/mixed_people/api_search', input, { signal });
    },
  }),
  defineCapability({
    id: 'enrich_person',
    aliases: ['match person', 'reveal contact information', 'person enrichment'],
    kind: 'capability',
    domain: 'people',
    title: 'Enrich Person',
    summary: 'Match and enrich one person from explicit identifiers.',
    inputSchema: personIdentityObject.extend({
      reveal_personal_emails: z.boolean().optional(),
      reveal_phone_number: z.boolean().optional(),
      webhook_url: z.string().url().optional(),
    }).superRefine((input, context) => {
      if (!hasPersonIdentity(input)) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: 'At least one person identifier is required.' });
      }
      if (input.reveal_phone_number && !input.webhook_url) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['webhook_url'], message: 'Phone reveal requires webhook_url.' });
      }
    }),
    effects: ['read_only', 'credit_consuming'],
    effectsFor(input) {
      return input.reveal_phone_number
        ? uniqueEffects(READ_ONLY, ['credit_consuming', 'outbound'])
        : uniqueEffects(READ_ONLY, ['credit_consuming']);
    },
    permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/people/match')],
    availability: 'available',
    safetyNotes: [
      'Consumes enrichment credits.',
      'Phone reveal causes Apollo to call the supplied webhook URL.',
    ],
    examples: [example('enrich_person', 'Enrich by LinkedIn URL', { linkedin_url: 'https://www.linkedin.com/in/example-person' })],
    async invoke(input, { gateway, signal }) {
      return gateway.post('/people/match', input, { signal });
    },
  }),
  defineCapability({
    id: 'bulk_enrich_people',
    aliases: ['bulk person enrichment', 'enrich people batch'],
    kind: 'capability',
    domain: 'people',
    title: 'Bulk Enrich People',
    summary: 'Match and enrich up to ten people in one provider request.',
    inputSchema: z.object({
      details: z.array(personIdentitySchema).min(1).max(10),
      reveal_personal_emails: z.boolean().optional(),
    }),
    effects: ['read_only', 'credit_consuming'],
    permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/people/bulk_match')],
    availability: 'available',
    safetyNotes: ['Consumes enrichment credits for matched records.'],
    examples: [example('bulk_enrich_people', 'Enrich two people', {
      details: [{ email: 'person-one@example.test' }, { email: 'person-two@example.test' }],
    })],
    async invoke(input, { gateway, signal }) {
      return gateway.post('/people/bulk_match', input, { signal });
    },
  }),
]);
