import { createHash } from 'node:crypto';
import { z } from 'zod';
import type {
  Availability,
  CapabilityExample,
  ContractReference,
  EffectTag,
} from './types.js';

export interface FlowDefinition {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly kind: 'flow';
  readonly domain: string;
  readonly title: string;
  readonly summary: string;
  readonly inputSchema: z.AnyZodObject;
  readonly contracts: readonly ContractReference[];
  readonly effects: readonly EffectTag[];
  readonly template: string;
  readonly availability: Availability;
  readonly unavailableReason?: string;
  readonly safetyNotes: readonly string[];
  readonly examples: readonly CapabilityExample[];
}

export function defineFlow(definition: FlowDefinition): FlowDefinition {
  if (!/^[a-z][a-z0-9_]*$/.test(definition.id)) throw new Error(`Invalid flow ID '${definition.id}'.`);
  if (definition.contracts.length < 1 || definition.contracts.length > 10) {
    throw new Error(`Flow '${definition.id}' must declare 1-10 contracts.`);
  }
  if (new Set(definition.contracts.map(({ id }) => id)).size !== definition.contracts.length) {
    throw new Error(`Flow '${definition.id}' contains duplicate contract IDs.`);
  }
  if (Buffer.byteLength(definition.template, 'utf8') > 16 * 1024) {
    throw new Error(`Flow '${definition.id}' exceeds the source limit.`);
  }
  for (const contract of definition.contracts) {
    if (!definition.template.includes(contract.id)) {
      throw new Error(`Flow '${definition.id}' does not reference declared capability '${contract.id}'.`);
    }
  }
  return Object.freeze({
    ...definition,
    aliases: Object.freeze([...definition.aliases]),
    contracts: Object.freeze(definition.contracts.map((contract) => Object.freeze({ ...contract }))),
    effects: Object.freeze([...new Set(definition.effects)]),
    safetyNotes: Object.freeze([...definition.safetyNotes]),
    examples: Object.freeze(definition.examples.map((example) => Object.freeze({ ...example }))),
  });
}

export class FlowRegistry {
  readonly #flows = new Map<string, FlowDefinition>();

  constructor(flows: readonly FlowDefinition[] = []) {
    for (const flow of flows) {
      if (this.#flows.has(flow.id)) throw new Error(`Duplicate flow ID '${flow.id}'.`);
      this.#flows.set(flow.id, defineFlow(flow));
    }
  }

  all(): readonly FlowDefinition[] {
    return Object.freeze([...this.#flows.values()].sort((a, b) => a.id.localeCompare(b.id)));
  }

  get(id: string): FlowDefinition | undefined {
    return this.#flows.get(id);
  }
}

export function flowVersion(flow: FlowDefinition): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        id: flow.id,
        contracts: flow.contracts,
        effects: [...flow.effects].sort(),
        template: flow.template,
        availability: flow.availability,
      }),
    )
    .digest('hex');
}
