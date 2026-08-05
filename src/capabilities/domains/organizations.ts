import { z } from 'zod';
import { defineCapability } from '../types.js';
import { READ_ONLY, STANDARD_API_PERMISSION, example, operation } from './shared.js';

export const organizationCapabilities = Object.freeze([
  defineCapability({
    id: 'search_organizations',
    aliases: ['find companies', 'company search', 'organization search'],
    kind: 'capability', domain: 'organizations', title: 'Search Organizations',
    summary: "Search Apollo's global organization database.",
    inputSchema: z.object({
      q_organization_name: z.string().optional(),
      organization_locations: z.array(z.string()).optional(),
      organization_num_employees_ranges: z.array(z.string()).optional(),
      organization_industry_tag_ids: z.array(z.string()).optional(),
      q_keywords: z.string().optional(),
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }),
    effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('POST', '/mixed_companies/search')], availability: 'available',
    safetyNotes: [],
    examples: [example('search_organizations', 'Find organizations by name', { q_organization_name: 'Example', per_page: 10 })],
    async invoke(input, { gateway, signal }) { return gateway.post('/mixed_companies/search', input, { signal }); },
  }),
  defineCapability({
    id: 'enrich_organization', aliases: ['company enrichment', 'enrich company'],
    kind: 'capability', domain: 'organizations', title: 'Enrich Organization',
    summary: 'Enrich one organization with firmographic data.',
    inputSchema: z.object({
      domain: z.string().optional(), name: z.string().optional(), organization_id: z.string().optional(),
    }).refine((input) => Boolean(input.domain || input.name || input.organization_id), {
      message: 'At least one organization identifier is required.',
    }),
    effects: ['read_only', 'credit_consuming'], permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/organizations/enrich')], availability: 'available',
    safetyNotes: ['Consumes enrichment credits.'],
    examples: [example('enrich_organization', 'Enrich by domain', { domain: 'example.com' })],
    async invoke(input, { gateway, signal }) { return gateway.get('/organizations/enrich', input, { signal }); },
  }),
  defineCapability({
    id: 'get_organization', aliases: ['organization details', 'company details'],
    kind: 'capability', domain: 'organizations', title: 'Get Organization',
    summary: 'Retrieve an organization by Apollo ID.',
    inputSchema: z.object({ organization_id: z.string().min(1) }),
    effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/organizations/{id}')], availability: 'available',
    safetyNotes: [], examples: [example('get_organization', 'Get one organization', { organization_id: 'organization_id_placeholder' })],
    async invoke({ organization_id }, { gateway, signal }) { return gateway.get(`/organizations/${organization_id}`, undefined, { signal }); },
  }),
  defineCapability({
    id: 'get_organization_job_postings', aliases: ['company jobs', 'organization hiring signals'],
    kind: 'capability', domain: 'organizations', title: 'Get Organization Job Postings',
    summary: 'Retrieve active job postings for one organization.',
    inputSchema: z.object({ organization_id: z.string().min(1) }),
    effects: READ_ONLY, permissions: STANDARD_API_PERMISSION,
    provenance: [operation('GET', '/organizations/{organization_id}/job_postings')], availability: 'available',
    safetyNotes: [], examples: [example('get_organization_job_postings', 'Inspect hiring signals', { organization_id: 'organization_id_placeholder' })],
    async invoke({ organization_id }, { gateway, signal }) { return gateway.get(`/organizations/${organization_id}/job_postings`, undefined, { signal }); },
  }),
]);
