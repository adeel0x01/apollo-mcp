import { z } from 'zod';

export const availabilitySchema = z.enum([
  'available',
  'deferred',
  'provider_unavailable',
  'restricted',
]);

export const effectSchema = z.enum([
  'read_only',
  'state_changing',
  'credit_consuming',
  'outbound',
  'destructive',
]);

export const searchInputSchema = z.object({
  query: z.string().min(1).max(200),
  kind: z.enum(['all', 'capability', 'flow', 'coverage']).default('all'),
  availability: availabilitySchema.optional(),
  limit: z.number().int().min(1).max(10).default(5),
});

export const searchResultSchema = z.object({
  id: z.string(),
  kind: z.enum(['capability', 'flow', 'coverage']),
  domain: z.string(),
  title: z.string(),
  summary: z.string(),
  availability: availabilitySchema,
  effects: z.array(effectSchema),
});

export const searchOutputSchema = z.object({
  query: z.string(),
  results: z.array(searchResultSchema).max(10),
  truncated: z.boolean(),
  ambiguity: z
    .object({
      alias: z.string(),
      ids: z.array(z.string()),
    })
    .optional(),
});

export const getInputSchema = z.object({
  id: z.string().min(1).max(200),
});

export const getOutputSchema = z.object({
  contract: z.record(z.unknown()),
});

export const contractReferenceSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  contractVersion: z.string().regex(/^[a-f0-9]{64}$/),
});

export const executeInputSchema = z.object({
  code: z.string().min(1),
  contracts: z.array(contractReferenceSchema).min(1).max(10),
  acknowledgedEffects: z.array(effectSchema).default([]),
});

export const executeOutputSchema = z.object({
  executionId: z.string(),
  status: z.enum(['success', 'partial', 'failure', 'denied', 'timed_out', 'indeterminate']),
  result: z.unknown().optional(),
  calls: z.array(z.record(z.unknown())),
  warnings: z.array(z.string()),
  error: z.record(z.unknown()).optional(),
});

export type SearchInput = z.infer<typeof searchInputSchema>;
export type SearchOutput = z.infer<typeof searchOutputSchema>;
export type ExecuteInput = z.infer<typeof executeInputSchema>;
export type ExecuteOutput = z.infer<typeof executeOutputSchema>;
