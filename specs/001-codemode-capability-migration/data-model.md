# Data Model: Apollo Code Mode Capability Migration

The feature stores no customer data. These models describe immutable capability metadata, bounded execution state, safe outcomes, and offline verification fixtures.

## CapabilityDefinition

The single internal source of truth for one executable Apollo operation.

| Field | Type | Rules |
|---|---|---|
| `id` | string | Canonical snake_case identifier; the 38 migrated IDs exactly match legacy tool names; globally unique. |
| `aliases` | string[] | Normalized discovery terms; no alias may collide with another canonical ID without an explicit ambiguity record. |
| `kind` | `capability` | Distinguishes host-dispatched provider capabilities from flow templates. |
| `domain` | string | Stable grouping such as `people`, `contacts`, or `sequences`. |
| `title` | string | Compact human-readable display name. |
| `summary` | string | One bounded purpose statement; excluded details live in the retrieved contract. |
| `inputSchema` | Zod object schema | Used for both host-side execution validation and JSON Schema generation. |
| `effects` | EffectTag[] | Conservative static effects visible during discovery. |
| `effectsFor(input)` | function | Optional input-dependent refinement; may add risk but cannot remove a conservative static effect without an explicit rule. |
| `permissions` | string[] | Required Apollo key/scope categories without credentials. |
| `provenance` | ProviderOperationRef[] | One or more documented or verified provider operations. |
| `availability` | Availability | `available` entries require an invocation handler. |
| `safetyNotes` | string[] | Replacement, credit, outbound, pagination, or other operator warnings. |
| `examples` | CapabilityExample[] | Authored placeholder-only examples; at least one per available capability. |
| `invoke` | async function | Accepts validated input and an injected execution context; never formats MCP content or catches generic errors. |

## FlowDefinition

Immutable catalogue metadata for one named composition. A flow is not a privileged dispatcher target.

| Field | Type | Rules |
|---|---|---|
| `id` | string | Globally unique snake_case identifier. |
| `kind` | `flow` | Distinguishes the entry from a host capability. |
| `aliases`, `domain`, `title`, `summary` | metadata | Follows the same discovery limits as a capability. |
| `inputSchema` | Zod object schema | Validates values interpolated into the bounded template. |
| `contracts` | ContractReference[] | Ordered, unique underlying capability IDs and versions; 1–10 entries. |
| `effects` | EffectTag[] | Conservative union of all possible underlying call effects. |
| `template` | string | Bounded Code Mode source template; cannot reference undeclared capability IDs. |
| `availability` | Availability | `available` only when every required capability is available. |
| `safetyNotes`, `examples` | arrays | Explain branching, partial outcomes, and effect acknowledgements. |

`get` returns the flow template and required contract references. `execute` receives those underlying
references and the same host dispatcher validates every call. Registering a flow never adds an MCP tool
and never grants authority beyond the declared capabilities.

### EffectTag

- `read_only`
- `state_changing`
- `credit_consuming`
- `outbound`
- `destructive`

Every capability has at least one effect. `read_only` cannot coexist with `state_changing` or `destructive`; credit consumption and outbound behavior may coexist with either read-only or state-changing effects. Input-dependent cases such as contact label replacement and sequence status changes are evaluated again for every call.

### Availability

| State | Executable | Required metadata |
|---|---:|---|
| `available` | yes | Handler, input schema, provenance, effects, examples |
| `deferred` | no | Reason and tracked provider operation |
| `provider_unavailable` | no | Reason and source evidence |
| `restricted` | no | Safety/policy reason |

## CapabilityContract

The compact external representation returned by `get`.

| Field | Type | Rules |
|---|---|---|
| `id` | string | Matches one catalogue entry. |
| `contractVersion` | string | SHA-256 digest of the canonical contract representation; changes when executable inputs, outputs, effects, availability, or safety semantics change. |
| `title`, `summary`, `domain`, `kind` | strings | Copied from the definition; `kind` is `capability`, `flow`, or non-executable `coverage`. |
| `availability` | Availability | Unavailable entries omit executable examples. |
| `effects` | EffectTag[] | Conservative effects used during execute preflight. |
| `permissions` | string[] | No tokens, keys, or workspace identifiers. |
| `inputSchema` | JSON Schema object | Generated from the same Zod object used at dispatch. |
| `outputContract` | object | Guarantees the stable outcome envelope; provider `data` remains JSON unless a capability defines a narrower schema. |
| `safetyNotes` | string[] | Compact operator warnings. |
| `examples` | object[] | Placeholder-only input and bounded code examples. |
| `provenance` | safe reference[] | Method/path and documentation source, never authentication material. |
| `contracts`, `template` | flow-only fields | Ordered underlying current contract references and bounded code template; required when `kind` is `flow`. |

The digest excludes presentation-only ordering but includes all security- and behavior-relevant fields. `execute` rejects a stale digest.

## CoverageEntry

An operation-level record derived independently from Apollo's published OpenAPI document.

| Field | Type | Rules |
|---|---|---|
| `operationKey` | string | Unique normalized `METHOD path` key. |
| `operationId` | string or null | Apollo's OpenAPI operation ID when present. |
| `method` | HTTP method | One of the methods present in the reviewed snapshot. |
| `path` | string | Provider path relative to the Apollo API root. |
| `domain` | string | Normalized OpenAPI tag/domain. |
| `summary` | string | Safe provider summary. |
| `deprecated` | boolean | Copied from the source document. |
| `status` | Availability | Exactly one status. |
| `capabilityIds` | string[] | Required and non-empty when status is `available`; all IDs must exist in the registry. |
| `reason` | string or null | Required for non-available states. |
| `source` | CoverageSource | URL, captured timestamp, and SHA-256 of the complete source document. |

Every operation in the pinned source snapshot appears exactly once. A capability may map to multiple operations, and an operation may support multiple curated capabilities.

## ExecuteRequest

| Field | Type | Limits |
|---|---|---|
| `code` | string | UTF-8, 1–16,384 bytes; evaluated as the body of one async function. |
| `contracts` | ContractReference[] | 1–10 unique `{id, contractVersion}` pairs. |
| `acknowledgedEffects` | EffectTag[] | Must cover every non-read-only effect resolved for each actual call. Extra acknowledgements do not grant extra capabilities. |

The guest receives only `apollo.call(id, args)`. `id` must appear in `contracts`, remain available, and still match the declared contract version.

### ResourceLimits

| Limit | Ceiling |
|---|---:|
| Source | 16 KiB UTF-8 |
| Declared contracts | 10 |
| Capability calls | 25 |
| Concurrent reads | 4 |
| Concurrent mutations | 1 |
| Guest heap | 32 MiB |
| Guest stack | 1 MiB |
| Guest evaluation | 1,000 ms cumulative QuickJS entry/pump time, excluding waits for host calls |
| Overall execution | 30,000 ms |
| Provider call | 15,000 ms or remaining execution time, whichever is lower |
| Cleanup grace | 250 ms |
| One call's arguments | 64 KiB serialized JSON |
| One capability outcome | 256 KiB serialized JSON |
| Guest final result | 256 KiB serialized JSON |
| Aggregate execution output | 512 KiB serialized JSON |
| Diagnostics | 8 KiB serialized UTF-8 |

All ceilings are immutable for Feature 001. Boundary overflow is explicit and never silently truncates
arguments. Result truncation is permitted only where the capability contract returns `partial` with a
next action.

## ExecutionRecord

Ephemeral parent-owned state for one `execute` request.

| Field | Type | Rules |
|---|---|---|
| `executionId` | opaque string | Random, process-local correlation ID; not a customer identifier. |
| `state` | ExecutionState | Follows the transition table below. |
| `startedAt`, `deadlineAt`, `finishedAt` | monotonic timestamps | Used for enforcement and duration reporting. |
| `allowedContracts` | map | Immutable ID-to-version map established during preflight. |
| `acknowledgedEffects` | set | Immutable after preflight. |
| `callCount` | integer | Never exceeds 25. |
| `activeReadCalls` | integer | Never exceeds 4. |
| `activeMutation` | boolean | At most one state-changing provider call at a time. |
| `abortControllers` | map | Parent-side controllers for outstanding provider requests. |
| `outcomes` | CapabilityOutcome[] | Bounded call summaries in invocation order. |

### ExecutionState transitions

```text
received → validating → running → completed
                   ↘ denied
                   ↘ failed
running → cancelling → timed_out
                    ↘ failed
                    ↘ indeterminate
running → failed
```

`indeterminate` is mandatory when a state-changing request may have reached Apollo but completion cannot be proven. No new mutations may begin after `cancelling` starts.

## CapabilityCall

A host-brokered request originating from guest code.

| Field | Type | Rules |
|---|---|---|
| `callId` | opaque string | Unique within an execution. |
| `capabilityId` | string | Must be declared and available. |
| `arguments` | JSON value | Must satisfy the capability's Zod schema after crossing the worker boundary. |
| `resolvedEffects` | EffectTag[] | Calculated from validated input immediately before dispatch. |
| `state` | CallState | `queued`, `running`, `completed`, `failed`, `cancelled`, or `indeterminate`. |
| `providerRequestSent` | boolean | Determines safe timeout classification for mutations. |

## CapabilityOutcome

The stable object returned to guest code and summarized by `execute`.

```text
success | no_op | partial
  → capabilityId, data, warnings?, evidence?, meta

failure | denied | unavailable | indeterminate
  → capabilityId?, error, meta
```

Provider data must be JSON-compatible and size-bounded. Truncation produces `partial` with an explicit warning and next action; it never silently drops data.

## SafeError

| Field | Type | Rules |
|---|---|---|
| `category` | enum | `validation`, `authentication`, `permission`, `not_found`, `conflict`, `rate_limit`, `timeout`, `network`, `provider`, `sandbox`, `unavailable`, or `internal`. |
| `code` | string | Stable project-owned code. |
| `message` | string | Sanitized and actionable; no stack trace, raw body, credentials, or submitted PII. |
| `retryable` | boolean | False for validation, permission, denied, and unavailable errors. |
| `retryAfterMs` | number or null | Parsed only from trusted bounded provider metadata. |
| `providerStatus` | number or null | Safe HTTP status. |
| `providerRequestId` | string or null | Included only from a known response header and length-limited. |
| `nextAction` | string or null | Reconciliation or correction guidance. |

## ParityCase

An offline test fixture for one baseline capability.

| Field | Type | Rules |
|---|---|---|
| `capabilityId` | string | Exactly one row for every baseline ID. |
| `validInput` | JSON object | Uses placeholders only. |
| `providerTranscript` | request[] | Ordered method/path/query/body operations expected by a recording gateway. |
| `providerResponses` | JSON[] | Canned safe responses, one per transcript step. |
| `expectedEffects` | EffectTag[] | Includes input-dependent effects. |
| `expectedOutcome` | object | Operator-visible status and representative data. |
| `invalidInputs` | case[] | Validation and cross-field failures that must make zero provider calls. |

The parity gate requires exactly 38 unique rows, zero missing registry IDs, zero unclassified effects, and equivalent provider transcripts between the characterization/legacy adapter and Code Mode dispatcher.

## WorkflowParityCase

An offline fixture for one of the nine Representative Workflow Baseline rows.

| Field | Type | Rules |
|---|---|---|
| `workflowId` | string | Exactly one fixture per specified workflow. |
| `contracts` | ContractReference[] | Ordered set of underlying capability contracts. |
| `input` | JSON object | Placeholder-only workflow input. |
| `code` | string | Bounded composition using only declared capability IDs. |
| `acknowledgedEffects` | EffectTag[] | Exact conservative union needed by possible calls. |
| `providerTranscript` | request[] | Ordered expected provider operations. |
| `expectedOutcomes` | object[] | Ordered supported outcomes and data handoffs. |
| `failureCase` | object | Proves early stop and zero later calls after failure, denial, or cancellation. |

The workflow gate requires exactly nine unique rows and equivalent ordered transcripts through one
`execute` request. It proves the composition mechanism and the declared compatibility baseline, not
every theoretical ordering of capabilities.
