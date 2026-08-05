import { createHash } from 'node:crypto';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { CapabilityRegistry } from '../capabilities/registry.js';
import type { Availability, EffectTag } from '../capabilities/types.js';
import {
  coverageCatalogueEntries,
  type CoverageCatalogueEntry,
  type CoverageInventory,
} from '../capabilities/coverage.js';
import { FlowRegistry, flowVersion, type FlowDefinition } from '../capabilities/flows.js';
import { toJsonValue } from '../capabilities/outcomes.js';
import { projectCapabilityContract } from './contract-view.js';

export interface CatalogueEntry {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly kind: 'capability' | 'flow' | 'coverage';
  readonly domain: string;
  readonly title: string;
  readonly summary: string;
  readonly availability: Availability;
  readonly effects: readonly EffectTag[];
}

export type CatalogueContract = Record<string, unknown>;

export class CodeModeCatalogue {
  readonly #entries: readonly CatalogueEntry[];
  readonly #flows: FlowRegistry;
  readonly #coverage = new Map<string, CoverageCatalogueEntry>();

  constructor(
    readonly capabilities: CapabilityRegistry,
    options: { flows?: FlowRegistry; coverage?: CoverageInventory } = {},
  ) {
    this.#flows = options.flows ?? new FlowRegistry();
    for (const flow of this.#flows.all()) validateFlowProjection(flow, capabilities);
    const coverageEntries = options.coverage ? coverageCatalogueEntries(options.coverage) : [];
    for (const entry of coverageEntries) this.#coverage.set(entry.id, entry);
    this.#entries = Object.freeze(
      [
        ...capabilities.catalogueEntries(),
        ...this.#flows.all().map(flowSearchEntry),
        ...coverageEntries,
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    const ids = new Set<string>();
    for (const entry of this.#entries) {
      if (ids.has(entry.id)) throw new Error(`Duplicate catalogue ID '${entry.id}'.`);
      ids.add(entry.id);
    }
  }

  catalogueEntries(): readonly CatalogueEntry[] {
    return this.#entries;
  }

  getContract(id: string): CatalogueContract | undefined {
    const capability = this.capabilities.get(id);
    if (capability) return projectCapabilityContract(capability) as unknown as CatalogueContract;
    const flow = this.#flows.get(id);
    if (flow) return projectFlowContract(flow, this.capabilities);
    const coverage = this.#coverage.get(id);
    if (coverage) return projectCoverageContract(coverage);
    return undefined;
  }
}

function validateFlowProjection(
  flow: FlowDefinition,
  capabilities: CapabilityRegistry,
): void {
  const underlyingEffects = new Set<EffectTag>();
  for (const reference of flow.contracts) {
    const definition = capabilities.get(reference.id);
    if (!definition) {
      throw new Error(`Flow '${flow.id}' references unknown capability '${reference.id}'.`);
    }
    const currentVersion = projectCapabilityContract(definition).contractVersion;
    if (reference.contractVersion !== currentVersion) {
      throw new Error(`Flow '${flow.id}' contains a stale contract for '${reference.id}'.`);
    }
    for (const effect of definition.effects) underlyingEffects.add(effect);
  }
  const declared = [...new Set(flow.effects)].sort();
  const required = [...underlyingEffects].sort();
  if (JSON.stringify(declared) !== JSON.stringify(required)) {
    throw new Error(
      `Flow '${flow.id}' effects must exactly aggregate its underlying contracts.`,
    );
  }
}

function flowSearchEntry(flow: FlowDefinition): CatalogueEntry {
  return Object.freeze({
    id: flow.id,
    aliases: flow.aliases,
    kind: flow.kind,
    domain: flow.domain,
    title: flow.title,
    summary: flow.summary,
    availability: flow.availability,
    effects: flow.effects,
  });
}

function projectFlowContract(
  flow: FlowDefinition,
  capabilities: CapabilityRegistry,
): CatalogueContract {
  for (const reference of flow.contracts) {
    if (!capabilities.get(reference.id)) {
      throw new Error(`Flow '${flow.id}' references unknown capability '${reference.id}'.`);
    }
  }
  return {
    id: flow.id,
    contractVersion: flowVersion(flow),
    kind: 'flow',
    domain: flow.domain,
    title: flow.title,
    summary: flow.summary,
    availability: flow.availability,
    effects: flow.effects,
    permissions: [...new Set(flow.contracts.flatMap(({ id }) => capabilities.require(id).permissions))],
    inputSchema: zodToJsonSchema(flow.inputSchema, { $refStrategy: 'none', target: 'jsonSchema7' }),
    outputContract: { envelope: 'capability-outcome/v1' },
    safetyNotes: flow.safetyNotes,
    examples: flow.examples.map((example) => ({ ...example, input: toJsonValue(example.input) })),
    provenance: flow.contracts.flatMap(({ id }) => capabilities.require(id).provenance),
    contracts: flow.contracts,
    template: flow.template,
    unavailableReason: flow.availability === 'available' ? null : flow.unavailableReason ?? null,
  };
}

function projectCoverageContract(entry: CoverageCatalogueEntry): CatalogueContract {
  return {
    id: entry.id,
    contractVersion: createHash('sha256')
      .update(JSON.stringify(entry.operation))
      .digest('hex'),
    kind: 'coverage',
    domain: entry.domain,
    title: entry.title,
    summary: entry.summary,
    availability: entry.availability,
    effects: [],
    permissions: [],
    inputSchema: { type: 'object', additionalProperties: false },
    outputContract: { executable: false },
    safetyNotes: [],
    examples: [],
    provenance: [
      {
        method: entry.operation.method,
        path: entry.operation.path,
        source: entry.operation.operationKey,
      },
    ],
    capabilityIds: entry.operation.capabilityIds,
    unavailableReason: entry.operation.reason,
  };
}
