import { z } from 'zod';
import { defineCapability, type OperationSuccess } from '../types.js';
import { MASTER_API_PERMISSION, READ_ONLY, example, operation } from './shared.js';

export const labelCapabilities = Object.freeze([
  defineCapability({
    id: 'list_labels', aliases: ['list lists', 'apollo lists', 'contact labels', 'account labels'],
    kind: 'capability', domain: 'labels', title: 'List Labels / Lists',
    summary: 'List Apollo labels and optionally filter them by modality.',
    inputSchema: z.object({ modality: z.enum(['contacts', 'accounts', 'emailer_campaigns']).optional() }),
    effects: READ_ONLY, permissions: MASTER_API_PERMISSION,
    provenance: [operation('GET', '/labels'), operation('LOCAL', 'filter labels by modality')],
    availability: 'available', safetyNotes: ['Modality filtering is performed locally after retrieval.'],
    examples: [example('list_labels', 'List contact lists', { modality: 'contacts' })],
    async invoke({ modality }, { gateway, signal }): Promise<OperationSuccess> {
      const labels = await gateway.get<unknown[]>('/labels', undefined, { signal });
      return {
        status: 'success',
        data: modality
          ? labels.filter((label) => isRecord(label) && label.modality === modality)
          : labels,
      };
    },
  }),
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
