import { z } from 'zod';
import { defineCapability } from '../types.js';
import { MASTER_API_PERMISSION, READ_ONLY, STATE_CHANGING, example, operation } from './shared.js';

export const taskCapabilities = Object.freeze([
  defineCapability({
    id: 'search_tasks', aliases: ['find tasks', 'task search'], kind: 'capability', domain: 'tasks',
    title: 'Search Tasks', summary: 'Search tasks saved in the Apollo account.',
    inputSchema: z.object({
      open_factor_names: z.array(z.enum(['call', 'email', 'action_item', 'linkedin'])).optional(),
      contact_id: z.string().optional(), account_id: z.string().optional(), owner_id: z.string().optional(),
      due_today: z.boolean().optional(), overdue: z.boolean().optional(),
      page: z.number().int().positive().optional().default(1),
      per_page: z.number().int().min(1).max(100).optional().default(25),
    }),
    effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/tasks/search')], availability: 'available', safetyNotes: [],
    examples: [example('search_tasks', 'Find overdue tasks', { overdue: true, per_page: 10 })],
    async invoke(input, { gateway, signal }) { return gateway.post('/tasks/search', input, { signal }); },
  }),
  defineCapability({
    id: 'create_tasks', aliases: ['create task', 'bulk create tasks'], kind: 'capability', domain: 'tasks',
    title: 'Create Tasks', summary: 'Create one or more Apollo tasks.',
    inputSchema: z.object({
      tasks: z.array(z.object({
        user_id: z.string().min(1),
        status: z.enum(['scheduled', 'completed']).optional().default('scheduled'),
        type: z.enum(['call', 'email', 'action_item', 'linkedin']),
        priority: z.enum(['high', 'medium', 'low']).optional(),
        due_at: z.string().optional(), note: z.string().optional(),
        contact_ids: z.array(z.string()).optional(), account_id: z.string().optional(),
      })).min(1),
    }),
    effects: STATE_CHANGING, permissions: MASTER_API_PERMISSION,
    provenance: [operation('POST', '/tasks/bulk_create')], availability: 'available',
    safetyNotes: ['Creates CRM task records assigned to the specified Apollo user.'],
    examples: [example('create_tasks', 'Create one follow-up task', {
      tasks: [{ user_id: 'user_id_placeholder', type: 'action_item', note: 'Follow up with the prospect' }],
    })],
    async invoke({ tasks }, { gateway, signal }) { return gateway.post('/tasks/bulk_create', { tasks }, { signal }); },
  }),
]);
