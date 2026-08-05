import { createHash } from 'node:crypto';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { CapabilityDefinition, JsonValue } from '../capabilities/types.js';
import { toJsonValue } from '../capabilities/outcomes.js';

const MAX_CONTRACT_BYTES = 256 * 1024;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalize(nested)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function contractVersion(contract: Omit<CapabilityContractView, 'contractVersion'>): string {
  return createHash('sha256').update(canonicalJson(contract)).digest('hex');
}

export interface CapabilityContractView {
  id: string;
  contractVersion: string;
  kind: 'capability' | 'flow';
  domain: string;
  title: string;
  summary: string;
  availability: string;
  effects: readonly string[];
  permissions: readonly string[];
  inputSchema: JsonValue;
  outputContract: { envelope: 'capability-outcome/v1' };
  safetyNotes: readonly string[];
  examples: readonly { title: string; input: JsonValue; code: string }[];
  provenance: readonly { method: string; path: string; source: string }[];
  unavailableReason?: string | null;
}

export function projectCapabilityContract(
  definition: CapabilityDefinition,
): CapabilityContractView {
  const inputSchema = zodToJsonSchema(definition.inputSchema, {
    $refStrategy: 'none',
    target: 'jsonSchema7',
  }) as JsonValue;
  const unsigned = {
    id: definition.id,
    kind: definition.kind,
    domain: definition.domain,
    title: definition.title,
    summary: definition.summary,
    availability: definition.availability,
    effects: [...definition.effects].sort(),
    permissions: [...definition.permissions].sort(),
    inputSchema,
    outputContract: { envelope: 'capability-outcome/v1' as const },
    safetyNotes: [...definition.safetyNotes],
    examples: definition.examples.map((example) => ({
      title: example.title,
      input: toJsonValue(example.input),
      code: example.code,
    })),
    provenance: definition.provenance.map((source) => ({ ...source })),
    unavailableReason:
      definition.availability === 'available' ? null : definition.unavailableReason ?? null,
  };
  const contract = { ...unsigned, contractVersion: contractVersion(unsigned) };
  if (Buffer.byteLength(JSON.stringify(contract), 'utf8') > MAX_CONTRACT_BYTES) {
    throw new Error(`Capability contract '${definition.id}' exceeds the 256 KiB limit.`);
  }
  return contract;
}
