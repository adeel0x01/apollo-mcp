import { BASELINE_CAPABILITY_IDS } from './baseline.js';
import { allCapabilityDefinitions } from './domains/index.js';
import type {
  AnyCapabilityDefinition,
  CapabilitySearchEntry,
  EffectTag,
  RegistryLookup,
} from './types.js';

const ID_PATTERN = /^[a-z][a-z0-9_]*$/;

export class CapabilityRegistry {
  readonly #byId: ReadonlyMap<string, AnyCapabilityDefinition>;
  readonly #byLookupTerm: ReadonlyMap<string, readonly AnyCapabilityDefinition[]>;
  readonly #definitions: readonly AnyCapabilityDefinition[];
  readonly #entries: readonly CapabilitySearchEntry[];

  constructor(
    definitions: readonly AnyCapabilityDefinition[],
    options: { requireBaseline?: boolean } = {},
  ) {
    const byId = new Map<string, AnyCapabilityDefinition>();
    const lookup = new Map<string, AnyCapabilityDefinition[]>();
    for (const definition of definitions) {
      validateDefinition(definition);
      if (byId.has(definition.id)) throw new Error(`Duplicate capability ID '${definition.id}'.`);
      byId.set(definition.id, definition);
      for (const term of [definition.id, ...definition.aliases]) {
        const normalized = normalizeLookupTerm(term);
        const matches = lookup.get(normalized) ?? [];
        if (!matches.includes(definition)) matches.push(definition);
        lookup.set(normalized, matches);
      }
    }

    const sorted = [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
    if (options.requireBaseline ?? false) assertBaselineCompleteness(sorted);

    this.#definitions = Object.freeze(sorted);
    this.#byId = byId;
    this.#byLookupTerm = new Map(
      [...lookup].map(([term, matches]) => [
        term,
        Object.freeze([...matches].sort((left, right) => left.id.localeCompare(right.id))),
      ]),
    );
    this.#entries = Object.freeze(sorted.map(toSearchEntry));
    Object.freeze(this);
  }

  get size(): number {
    return this.#definitions.length;
  }

  get ids(): readonly string[] {
    return Object.freeze(this.#definitions.map(({ id }) => id));
  }

  all(): readonly AnyCapabilityDefinition[] {
    return this.#definitions;
  }

  get(id: string): AnyCapabilityDefinition | undefined {
    return this.#byId.get(id);
  }

  require(id: string): AnyCapabilityDefinition {
    const definition = this.get(id);
    if (!definition) throw new Error(`Unknown capability '${id}'.`);
    return definition;
  }

  lookup(idOrAlias: string): RegistryLookup {
    const exactId = this.#byId.get(idOrAlias);
    if (exactId) return { status: 'found', definition: exactId };
    const matches = this.#byLookupTerm.get(normalizeLookupTerm(idOrAlias)) ?? [];
    if (matches.length === 0) return { status: 'not_found' };
    if (matches.length === 1) return { status: 'found', definition: matches[0] };
    return { status: 'ambiguous', definitions: matches };
  }

  catalogueEntries(): readonly CapabilitySearchEntry[] {
    return this.#entries;
  }
}

export function createCapabilityRegistry(
  definitions: readonly AnyCapabilityDefinition[] = allCapabilityDefinitions,
  options: { requireBaseline?: boolean } = { requireBaseline: true },
): CapabilityRegistry {
  return new CapabilityRegistry(definitions, options);
}

export const capabilityRegistry = createCapabilityRegistry();

export function normalizeLookupTerm(value: string): string {
  return value.trim().toLowerCase().replace(/[\s.-]+/g, '_').replace(/_+/g, '_');
}

function assertBaselineCompleteness(definitions: readonly AnyCapabilityDefinition[]): void {
  const actual = definitions.map(({ id }) => id);
  const expected = [...BASELINE_CAPABILITY_IDS];
  const missing = expected.filter((id) => !actual.includes(id));
  const unexpected = actual.filter((id) => !expected.includes(id as (typeof BASELINE_CAPABILITY_IDS)[number]));
  if (missing.length || unexpected.length || actual.length !== expected.length) {
    throw new Error(
      `Capability baseline mismatch. Missing: ${missing.join(', ') || 'none'}; unexpected: ${unexpected.join(', ') || 'none'}.`,
    );
  }
}

function validateDefinition(definition: AnyCapabilityDefinition): void {
  if (!ID_PATTERN.test(definition.id)) throw new Error(`Invalid capability ID '${definition.id}'.`);
  if (definition.kind !== 'capability') throw new Error(`Invalid kind for '${definition.id}'.`);
  if (!definition.domain || !definition.title || !definition.summary) {
    throw new Error(`Capability '${definition.id}' has incomplete discovery metadata.`);
  }
  if (!definition.inputSchema || typeof definition.inputSchema.safeParse !== 'function') {
    throw new Error(`Capability '${definition.id}' has no executable Zod schema.`);
  }
  if (definition.effects.length === 0) throw new Error(`Capability '${definition.id}' has no effects.`);
  validateEffects(definition.id, definition.effects);
  if (definition.availability === 'available' && typeof definition.invoke !== 'function') {
    throw new Error(`Available capability '${definition.id}' has no handler.`);
  }
  if (definition.provenance.length === 0) throw new Error(`Capability '${definition.id}' has no provenance.`);
  if (definition.examples.length === 0) throw new Error(`Capability '${definition.id}' has no safe example.`);
}

function validateEffects(id: string, effects: readonly EffectTag[]): void {
  if (new Set(effects).size !== effects.length) throw new Error(`Capability '${id}' has duplicate effects.`);
  if (effects.includes('read_only') && (effects.includes('state_changing') || effects.includes('destructive'))) {
    throw new Error(`Capability '${id}' combines read_only with mutating effects.`);
  }
  if (effects.includes('destructive') && !effects.includes('state_changing')) {
    throw new Error(`Capability '${id}' is destructive without state_changing.`);
  }
}

function toSearchEntry(definition: AnyCapabilityDefinition): CapabilitySearchEntry {
  return Object.freeze({
    id: definition.id,
    aliases: Object.freeze([...definition.aliases]),
    kind: definition.kind,
    domain: definition.domain,
    title: definition.title,
    summary: definition.summary,
    availability: definition.availability,
    effects: Object.freeze([...definition.effects]),
  });
}
