# CLAUDE.md

Guidance for agents and maintainers working in this repository.

## Required runtime and commands

Use Node.js 22 or newer and install from the lockfile.

```bash
npm ci                         # deterministic dependency install
npm run build                  # compile TypeScript and make dist/index.js executable
npm test                       # build first, then unit + contract + integration suites
npm run test:unit              # focused unit tests (build first when dist may be stale)
npm run test:contract          # public/protocol/parity contracts
npm run test:integration       # sandbox, stdio, and installed-package behavior
npm run test:performance       # deterministic catalogue and sandbox p95 gates
npm run test:package           # installed-tarball worker/QuickJS smoke
npm run coverage:validate      # offline committed OpenAPI coverage invariants
npm run coverage:refresh       # explicit networked maintainer refresh; review the diff
npm pack --dry-run             # inspect the published file set
```

Every task that changes `src/`, scripts, dependencies, or runtime/package configuration is incomplete until `npm run build` passes. Run the relevant focused tests with each logical change; later aggregate gates do not replace this requirement.

Tests import compiled ESM from `dist/`, not TypeScript source. Build before invoking a focused test directly if its production output may be stale.

## Architecture

This is a single TypeScript ESM npm CLI package. Users run `npx apollo-mcp` with `APOLLO_API_KEY` in the child environment. Production communication is MCP over stdio.

### Process boundary

- `src/index.ts` is the executable boundary only: validate `APOLLO_API_KEY`, construct the real Apollo client/server, connect `StdioServerTransport`, and report fatal diagnostics.
- `src/server.ts` constructs an unconnected, dependency-injected `McpServer`. Importing it must never read environment variables, exit the process, open stdio, or call Apollo.
- `src/client.ts` defines `ApolloGateway`, the real abortable HTTP client, GET `key[]` serialization, and sanitized typed provider failures.

Never write logs to stdout. Stdout contains only JSON-RPC protocol messages. Startup, debug, and fatal diagnostics go to stderr.

### Capability layer (`src/capabilities/`)

- `types.ts`: JSON, capability, contract, effect, availability, outcome, and gateway types.
- `domains/*.ts`: data-first definitions for the 38 compatibility-baseline capabilities. Provider methods, paths, local transforms, and input-dependent effects live here.
- `registry.ts` / `baseline.ts`: immutable identity, alias lookup, completeness, and uniqueness invariants.
- `outcomes.ts` / `errors.ts`: bounded JSON, stable outcomes, provider normalization, and redaction.
- `dispatcher.ts`: current-contract allowlists, host-side Zod revalidation, effect gates, quotas, cancellation, and call dispatch.
- `coverage.ts`: immutable reviewed Apollo public-operation inventory. Runtime startup is offline.
- `flows.ts`: named compositions that reference underlying current capability contracts.

Capability IDs are permanent snake_case identifiers. Every available capability must have:

- a unique ID and non-conflicting aliases;
- a Zod input schema with bounded fields and explicit defaults;
- at least one conservative effect;
- permission notes, safety notes, and documented/verified provenance;
- a placeholder-only valid example;
- a curated handler that receives only the injected `ApolloGateway` and optional `AbortSignal`.

`read_only` cannot coexist with `state_changing` or `destructive`; `destructive` implies `state_changing`. Credit and outbound effects may accompany either reads or mutations. Resolve input-dependent effects again for every call. Never allow guest input to select a raw URL, HTTP method, path, header, or credential.

### Code Mode layer (`src/codemode/`)

The permanent public MCP surface is exactly `search`, `get`, and `execute`:

- `catalogue.ts` combines capabilities, flows, and non-executable coverage entries.
- `search.ts` provides deterministic compact ranking and ambiguity handling.
- `contract-view.ts` projects bounded contracts and content-derived SHA-256 versions.
- `schemas.ts` owns the public Zod input/output schemas.
- `search-tool.ts`, `get-tool.ts`, and `execute-tool.ts` return the same object in `structuredContent` and serialized JSON text.
- `execution-service.ts` connects current contracts and acknowledgements to the dispatcher and bounded runtime.
- `register.ts` is the only production public-tool registration point after cutover.

`search` and `get` are read-only closed-world tools. `execute` must retain conservative MCP annotations because it may dispatch mutations. Tool annotations are hints; the host dispatcher is the enforcement boundary.

Expected tool failures return safe structured/text results with `isError: true`. `partial` and `no_op` outcomes are not automatically MCP errors. Do not echo raw provider bodies, headers, stack traces, credentials, submitted PII, or guest source.

### Runtime layer (`src/runtime/`)

- `protocol.ts`: strict discriminated host/worker JSON messages and fixed guest limits.
- `limits.ts`: canonical JSON and immutable byte/time/call ceilings.
- `executor.ts`: worker lifecycle, wall/provider timers, read concurrency, serialized mutations, cancellation, and indeterminate mutation handling.
- `worker.ts`: one fresh QuickJS runtime/context, frozen `apollo.call`, no module loader or Node authority, bounded evaluation, and guaranteed disposal.

Do not replace QuickJS with `eval`, `Function`, or `node:vm`; Node's VM APIs are not a security boundary. Do not reuse a guest runtime across executions. Credentials, the registry, and the real gateway remain in the parent. Update `SECURITY.md`, the execution protocol contract, limits tests, and package smoke whenever the worker boundary or a ceiling changes.

### Legacy tool layer (`src/tools/`)

Direct tool registration is migration-only compatibility/characterization infrastructure. `legacy-adapter.ts` exists to prove parity against shared capability definitions; direct Apollo tools must not be reintroduced to the production MCP surface after cutover. The production switch to exactly three tools is atomic and occurs only after all 38 capability rows, representative workflows, sandbox tests, and stdio listing tests pass.

## Registry, coverage, and flow rules

- Preserve every baseline ID unless a specification explicitly records a compatibility decision.
- A corrected provider path/field requires primary Apollo documentation or verified behavior plus fixture review; never silently broaden effects.
- Contract versions derive from canonical contract content. Saved versions can go stale and must fail closed.
- Coverage status is exactly one of `available`, `deferred`, `provider_unavailable`, or `restricted`. Available rows reference real registry IDs; other rows require concise reasons and cannot execute.
- `coverage:validate` is offline. `coverage:refresh` downloads only Apollo's public OpenAPI document and must never inspect `APOLLO_API_KEY` or call an authenticated Apollo endpoint.
- A flow adds no MCP tool and has no provider authority of its own. It declares 1–10 unique underlying current contracts, uses only those IDs in its bounded template, and reports the conservative union of effects/permissions.
- Adding a future Apollo operation or Feature 002 list/cohort behavior should add capabilities, coverage, and optional flows behind the same three public tools.

## Testing layers

- `tests/unit/`: schemas, registries, deterministic search/contracts, outcomes/errors, client behavior, dispatcher policy, protocol/limits, cancellation, and adapters.
- `tests/contract/`: exact public MCP schemas, the 38-row parity matrix, representative workflow behavior, and coverage invariants.
- `tests/integration/`: real in-memory MCP exchanges, QuickJS escape/limit/timeout denial, spawned stdio, named-flow composition, and installed-tarball resolution.
- `tests/performance/`: warm-process p95 gates for local catalogue operations and no-provider-call sandbox startup/cleanup.
- `tests/helpers/recording-apollo-gateway.mjs`: queued responses and ordered transcripts; default automated tests make zero live provider calls.

Use `InMemoryTransport.createLinkedPair()` for protocol tests and the official MCP `Client` for `listTools`/`callTool`. Keep one spawned-process stdio smoke for packaging/lifecycle behavior. Close clients, servers, transports, workers, and temporary directories in `finally` paths.

Security and parity tests must prove denied, invalid, stale, oversized, and sandbox-escape paths make zero provider calls. A sent mutation without definitive provider evidence is `indeterminate`, never a clean failure or an invitation to blind retry.

## Package and CI conventions

The published package must contain compiled `dist/`, including `dist/runtime/worker.js`, and the reviewed `coverage/apollo-public-operations.json`. `quickjs-emscripten` is a runtime dependency. The installed-tarball test must execute the packaged worker rather than resolving source-tree files.

CI uses Node.js 22 on Linux, macOS, and Windows. Each matrix job installs with `npm ci`, builds, runs the complete tests and performance gates, validates coverage, and inspects the npm tarball. Do not weaken a platform or security gate to make one operating system pass.

## Apollo API notes

- Base URL: `https://api.apollo.io/api/v1`
- Authentication: `x-api-key`
- Several sequence, deal, task, and usage capabilities require a Master API Key.
- Enrichment consumes credits; sequence activation/status changes can have outbound effects.
- Search commonly uses `page` / `per_page`; GET array query values serialize as `key[]`.
- Apollo UI lists are API labels. Contact label append is read-merge-write because update replaces labels. Public Apollo documentation does not currently expose every existing-account label mutation; report those as unavailable rather than inventing an endpoint.

## Git discipline

- Preserve unrelated work in a dirty worktree.
- Keep changes and commits scoped to one logical concern.
- Use concise commit messages without attribution or `Co-Authored-By` lines.
