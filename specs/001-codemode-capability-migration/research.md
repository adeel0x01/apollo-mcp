# Research: Apollo Code Mode Capability Migration

## Decision 1: Split migration from list expansion

**Decision**: Feature 001 creates the permanent Code Mode surface and migrates all 38 shipped capabilities. Feature 002 adds list/cohort capabilities. Later features consume the coverage inventory in domain- or workflow-sized increments.

**Rationale**: The compatibility cutover has one crisp acceptance gate, while new list operations have separate provider contracts, idempotency, and partial/asynchronous behavior. Complete Apollo coverage currently spans 79 documented operations and is too large for one implementation feature.

**Alternatives considered**:

- One feature for migration, lists, and every Apollo operation: rejected as unbounded and difficult to verify safely.
- Lists first with the existing tools removed: rejected because it loses shipped operator outcomes.
- Maintain both public surfaces permanently: rejected because it preserves the context overhead Code Mode is intended to remove.

## Decision 2: Use one typed capability registry as the source of truth

**Decision**: Refactor each current tool into a `CapabilityDefinition` with its legacy tool name as the canonical ID. Each definition owns its Zod input schema, handler, compact metadata, examples, risk tags, availability, permissions, provider provenance, and output policy. Generate both an interim direct-tool adapter and Code Mode contracts from these definitions during migration.

**Rationale**: The current files combine MCP registration, validation, provider invocation, and response formatting. A data-first registry prevents schema/handler drift, makes the 38-row baseline mechanically countable, and allows old and new surfaces to share behavior until cutover.

**Alternatives considered**:

- Wrap the existing registered MCP tools from `execute`: rejected because the SDK registry is private and this would preserve verbose public-tool coupling.
- Duplicate schemas and handlers in a new catalogue: rejected because parity would drift immediately.
- Generate all capabilities directly from OpenAPI: rejected for Feature 001 because current tools contain curated names, safety semantics, normalizers, and business-level behavior not represented by raw endpoint schemas.

## Decision 3: Run guest JavaScript in QuickJS/WASM inside a worker

**Decision**: Add `quickjs-emscripten` and create a fresh QuickJS runtime/context for every `execute`, hosted in a fixed `worker_threads` entry module. Expose only a frozen `apollo.call(capabilityId, args)` bridge. The bridge sends structured messages to the parent, where the registry, Zod validation, risk policy, quotas, and Apollo client remain.

**Rationale**: QuickJS has no Node host authority by default and supports memory, stack, and interrupt limits. A worker prevents guest CPU work from blocking the MCP event loop and supplies a hard termination mechanism. Credentials, `process`, module loading, filesystem, raw network, and the Apollo client are never passed into the guest runtime.

**Alternatives considered**:

- `node:vm`: rejected because Node explicitly says it is not a security mechanism and should not execute untrusted code ([Node VM documentation](https://nodejs.org/api/vm.html)).
- Worker threads alone: rejected because ordinary worker code can access Node modules, environment variables, filesystem, and network ([Node worker documentation](https://nodejs.org/api/worker_threads.html)).
- `isolated-vm`: rejected because it is in maintenance mode, requires native compilation, and warns that leaked references or V8 failures can compromise the host ([isolated-vm security notes](https://github.com/laverdet/isolated-vm#security)).
- SES compartments: viable, but shares the host JavaScript engine and requires realm-wide lockdown inside the worker; QuickJS provides a smaller, separate guest engine with direct resource controls.
- Separate OS process plus QuickJS: strongest option for hostile multi-tenant code, but unnecessary IPC/packaging complexity for this local operator-controlled MCP. Revisit if the threat model expands beyond bounded agent-generated code.

`quickjs-emscripten` is pre-1.0 and notes that it has not received a formal security audit. The design therefore treats QuickJS, worker termination, input validation, parent-side authority checks, and quotas as independent defense layers rather than trusting one sandbox mechanism ([QuickJS Emscripten project](https://github.com/justjake/quickjs-emscripten)).

## Decision 4: Require versioned contracts and explicit risk acknowledgement

**Decision**: `get` returns a deterministic contract version derived from the canonical contract. `execute` accepts one to ten `{id, version}` declarations and exposes only those capabilities. It also requires acknowledgements matching every declared capability's non-read-only risk tags: `state_changing`, `credit_consuming`, `outbound`, and `destructive`.

**Rationale**: This makes the execution request self-contained, prevents execution against stale or merely guessed contracts, and ensures that dangerous effects are explicit in both the retrieved contract and execution input. The runtime revalidates risk immediately before every host call.

**Alternatives considered**:

- Expose the whole catalogue to every script: rejected because it violates least authority.
- Track prior `get` calls in server session state: rejected because stdio clients may reconnect and session state complicates deterministic execution.
- A single `allow_mutations` boolean: rejected because it conflates credits, outbound communication, destructive operations, and ordinary CRM updates.

## Decision 5: Use three static MCP tools with structured results

**Decision**: Stay on the installed production SDK line (`@modelcontextprotocol/sdk` 1.28.x) and register exactly `search`, `get`, and `execute` with `McpServer.registerTool`. Declare Zod input and output schemas. Successful handlers return both object-shaped `structuredContent` and serialized JSON `TextContent`; expected failures return a stable sanitized envelope with `isError: true`.

**Rationale**: SDK 1.28 validates successful structured output and supports real client tests through `Client.listTools()` and `Client.callTool()`. Returning text alongside structured content preserves compatibility with clients that do not consume structured content. v2 uses different packages and error semantics and is outside this migration.

**Alternatives considered**:

- Low-level MCP request handlers: rejected because they duplicate SDK validation and protocol behavior.
- Dynamic registration of the 38 legacy names: rejected because it defeats the compact public surface.
- Upgrade to the SDK v2 line during migration: rejected as unrelated risk; make that a later dependency feature.

Primary references: [MCP tools specification](https://modelcontextprotocol.io/specification/2025-06-18/server/tools), [official TypeScript SDK v1 server guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/docs/server.md), and the installed `node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.d.ts`.

## Decision 6: Normalize outcomes and treat timed-out mutations as indeterminate

**Decision**: Capability calls return a stable envelope with status, capability ID, safe data or error, and execution metadata. Error categories are `validation`, `authorization`, `permission`, `rate_limit`, `timeout`, `provider`, `denied`, `unavailable`, and `internal`. If cancellation occurs after a state-changing request is sent, report `indeterminate` unless provider evidence proves the result.

**Rationale**: Aborting `fetch` or terminating a worker does not prove Apollo rolled back a request. The parent owns an `AbortController` for each provider call, stops launching mutations after cancellation, and reports reconciliation guidance rather than claiming failure or retry safety.

**Alternatives considered**:

- Return raw provider error bodies: rejected because they are unstable and can reveal unrelated data.
- Treat every timeout as a clean failure: rejected because a provider may have committed the mutation.
- Throw on every capability failure inside guest code: rejected because flows need to inspect and branch on safe provider outcomes.

## Decision 7: Enforce independent execution limits

**Decision**: Use immutable server-owned ceilings: 16 KiB source, 10 declared contracts, 25 total calls, 4 concurrent read calls, one mutation at a time, 32 MiB QuickJS heap, 1 MiB guest stack, 1,000 ms of cumulative guest evaluation time measured around QuickJS entry and promise-pump slices while excluding waits for host capability calls, a 30,000 ms overall execution deadline, a 15,000 ms provider deadline capped by remaining execution time, 250 ms worker cleanup grace, 64 KiB call arguments, 256 KiB per capability outcome, 256 KiB guest final result, 512 KiB aggregate output, and 8 KiB diagnostics. Limits are constants covered by boundary tests and may become environment configuration only if a later requirement allows administrators to lower them.

**Rationale**: No single timeout controls source amplification, infinite loops, pending host promises, output floods, or provider concurrency. Fresh contexts and mandatory disposal prevent cross-execution state leakage.

**Alternatives considered**:

- Guest-configurable limits: rejected because untrusted input must not relax safety policy.
- A worker wall timer only: rejected because it cannot cancel parent-side provider calls and gives poor failure classification.
- Reuse one QuickJS context: rejected because it risks state leakage and makes cleanup unverifiable.

## Decision 8: Snapshot Apollo coverage from the official OpenAPI document

**Decision**: Add an explicit developer command that downloads Apollo's published OpenAPI document, records its source URL, capture time, SHA-256, paths, operations, tags, and deprecation state, then commits a normalized coverage fixture. Runtime startup never fetches documentation. Each operation maps to zero or more capability IDs and exactly one status: `available`, `deferred`, `provider_unavailable`, or `restricted`.

**Rationale**: Apollo publishes a machine-readable specification expressly covering every endpoint. The 2026-08-04 snapshot contains 73 paths and 79 operations with SHA-256 `701b51d2078419b89817027be7efee080b9c9f7faa784fc40fcc375d28aba661`. A committed snapshot makes coverage reproducible while an explicit refresh command keeps normal builds offline.

**Alternatives considered**:

- Scrape documentation pages at runtime: rejected as slow, unstable, and a hidden network dependency.
- Maintain a prose endpoint list manually: rejected because omissions cannot be detected mechanically.
- Generate executable raw API calls from every OpenAPI operation: rejected because documented existence does not supply safe business contracts or authorization policy.

Primary source: [Apollo OpenAPI specification](https://docs.apollo.io/reference/openapi-specification) and its [machine-readable document](https://docs.apollo.io/openapi/apollo-rest-api.json).

## Decision 9: Test through the production MCP and sandbox boundaries

**Decision**: Use Node's built-in test runner against compiled ESM. Fast tests connect a real SDK `Client` and `McpServer` using `InMemoryTransport.createLinkedPair()`. One stdio test spawns `dist/index.js` with the SDK transport and a dummy API key. All Apollo behavior uses a recording fake client; no automated test performs live mutations. Nine ordered workflow fixtures verify composition, deterministic performance tests enforce the catalogue and sandbox p95 targets, and CI runs the complete suite on Node 22 for Linux, macOS, and Windows.

**Rationale**: Direct handler tests miss MCP initialization, schema conversion, structured-output validation, and tool listing. In-memory transports cover those cheaply; the child-process smoke test catches CLI/env/stdio regressions. The parity test compares registry IDs, schemas, provider method/path/body mappings, risk tags, and representative normalized outcomes for all 38 entries.

**Alternatives considered**:

- Test private MCP registration state: rejected because it is not public API and skips protocol behavior.
- Only child-process tests: rejected as slow and difficult to inject deterministic fakes.
- Live Apollo parity tests: rejected for default CI because they need secrets, scopes, credits, and could mutate customer state.
- Add a large test framework: rejected initially; `node:test` is sufficient and adds no runtime dependency.

## Decision 10: Raise the production runtime floor to Node.js 22

**Decision**: Change the package engine requirement and CI expectations from Node 18+ to Node 22+.

**Rationale**: Node 18 reached end of life in March 2025. A feature whose core purpose includes safely handling executable input should run on a maintained security release. QuickJS Emscripten itself supports Node 18+, so this is a security-policy choice rather than a library limitation ([official Node release schedule](https://nodejs.org/en/about/previous-releases)).

**Alternatives considered**:

- Retain Node 18 compatibility: rejected because security fixes are no longer supplied.
- Require Node 24 only: deferred because Node 22 remains maintained and reduces unnecessary disruption.

## Decision 11: Represent named flows as least-authority templates

**Decision**: A named flow is immutable catalogue metadata containing its own ID, discovery metadata,
ordered underlying contract references, aggregate effects, bounded input schema, and a code template.
Retrieving a flow returns the template and required capability contracts; executing it still declares
and versions each underlying capability. A flow ID is never a privileged raw-provider dispatch target.

**Rationale**: This makes reusable compositions discoverable without creating a fourth MCP tool or a
second execution authority model. The parent dispatcher continues to validate every underlying call,
effect acknowledgement, quota, and provider request exactly as it does for handwritten code.

**Alternatives considered**:

- Give flows a trusted host-side handler: rejected because it creates a parallel authority path.
- Publish a separate MCP tool for each flow: rejected because it expands the permanent public surface.
- Treat examples as flows without metadata: rejected because discovery, versioning, aggregate effects,
  and availability would be unverifiable.

## Feature 002 provider note

Apollo's current documentation now explicitly defines list creation and add/remove membership for both contact and account modalities. Feature 002 was corrected to use these dedicated endpoints. The constitution's older statement that adding labels to existing accounts is undocumented is now stale and should be amended through the constitution workflow before Feature 002 planning. Primary references: [Create a List](https://docs.apollo.io/reference/create-a-list), [Add Records to a List](https://docs.apollo.io/reference/add-records-to-a-list), and [Remove Records from a List](https://docs.apollo.io/reference/remove-records-from-a-list).
