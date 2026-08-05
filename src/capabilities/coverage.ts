import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Availability, EffectTag } from './types.js';

const coverageOperationSchema = z
  .object({
    operationKey: z.string().min(3).max(400),
    operationId: z.string().max(200).nullable(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
    path: z.string().startsWith('/').max(300),
    domain: z.string().min(1).max(100),
    summary: z.string().max(500),
    deprecated: z.boolean(),
    status: z.enum(['available', 'deferred', 'provider_unavailable', 'restricted']),
    capabilityIds: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)).default([]),
    reason: z.string().max(500).nullable(),
  })
  .strict();

const coverageInventorySchema = z
  .object({
    source: z
      .object({
        url: z.string().url(),
        capturedAt: z.string().datetime(),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict(),
    operations: z.array(coverageOperationSchema).min(1),
  })
  .strict();

export type CoverageOperation = z.infer<typeof coverageOperationSchema>;
export interface CoverageInventory {
  readonly source: Readonly<z.infer<typeof coverageInventorySchema>['source']>;
  readonly operations: readonly Readonly<CoverageOperation>[];
}

export interface CoverageCatalogueEntry {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly kind: 'coverage';
  readonly domain: string;
  readonly title: string;
  readonly summary: string;
  readonly availability: Availability;
  readonly effects: readonly EffectTag[];
  readonly operation: CoverageOperation;
}

export function coverageId(operationKey: string): string {
  return `coverage_${operationKey.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
}

export function parseCoverageInventory(
  value: unknown,
  availableCapabilityIds: ReadonlySet<string>,
): CoverageInventory {
  const inventory = coverageInventorySchema.parse(value);
  const keys = new Set<string>();
  for (const operation of inventory.operations) {
    if (keys.has(operation.operationKey)) {
      throw new Error(`Duplicate coverage operation '${operation.operationKey}'.`);
    }
    keys.add(operation.operationKey);
    if (operation.status === 'available') {
      if (operation.capabilityIds.length === 0) {
        throw new Error(`Available operation '${operation.operationKey}' has no capability.`);
      }
      for (const id of operation.capabilityIds) {
        if (!availableCapabilityIds.has(id)) {
          throw new Error(`Coverage operation '${operation.operationKey}' references unknown capability '${id}'.`);
        }
      }
    } else if (!operation.reason) {
      throw new Error(`Non-available operation '${operation.operationKey}' requires a reason.`);
    }
  }
  return Object.freeze({
    source: Object.freeze({ ...inventory.source }),
    operations: Object.freeze(inventory.operations.map((operation) => Object.freeze({ ...operation }))),
  });
}

export function loadCoverageInventory(
  availableCapabilityIds: ReadonlySet<string>,
  url = new URL('../../coverage/apollo-public-operations.json', import.meta.url),
): CoverageInventory {
  return parseCoverageInventory(JSON.parse(readFileSync(url, 'utf8')), availableCapabilityIds);
}

export function coverageCatalogueEntries(
  inventory: CoverageInventory,
): readonly CoverageCatalogueEntry[] {
  return Object.freeze(
    inventory.operations.map((operation) =>
      Object.freeze({
        id: coverageId(operation.operationKey),
        aliases: Object.freeze(
          [operation.operationKey, operation.operationId].filter(
            (value): value is string => typeof value === 'string' && value.length > 0,
          ),
        ),
        kind: 'coverage' as const,
        domain: operation.domain,
        title: operation.summary || operation.operationKey,
        summary:
          operation.status === 'available'
            ? `Available through ${operation.capabilityIds.join(', ')}.`
            : operation.reason ?? 'Unavailable.',
        availability: operation.status,
        effects: Object.freeze([] as EffectTag[]),
        operation,
      }),
    ),
  );
}
