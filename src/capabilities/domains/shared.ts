import type { CapabilityExample, EffectTag, ProviderOperationRef } from '../types.js';

export const APOLLO_OPENAPI_SOURCE = 'https://docs.apollo.io/openapi/apollo-rest-api.json';
export const STANDARD_API_PERMISSION = Object.freeze(['apollo_api_key']);
export const MASTER_API_PERMISSION = Object.freeze(['apollo_master_api_key']);
export const READ_ONLY = Object.freeze(['read_only'] satisfies EffectTag[]);
export const STATE_CHANGING = Object.freeze(['state_changing'] satisfies EffectTag[]);

export function operation(method: ProviderOperationRef['method'], path: string): ProviderOperationRef {
  return Object.freeze({ method, path, source: APOLLO_OPENAPI_SOURCE });
}

export function example(
  capabilityId: string,
  title: string,
  input: Readonly<Record<string, unknown>>,
): CapabilityExample {
  return {
    title,
    input,
    code: `return await apollo.call(${JSON.stringify(capabilityId)}, ${JSON.stringify(input)});`,
  };
}

export function uniqueEffects(...groups: readonly (readonly EffectTag[])[]): readonly EffectTag[] {
  return Object.freeze([...new Set(groups.flat())]);
}
