# Implementation Plan: Apollo Code Mode Capability Migration

**Branch**: `001-codemode-list-flows` | **Date**: 2026-08-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-codemode-capability-migration/spec.md`

## Summary

Replace 38 public Apollo operation tools with three stable MCP tools—`search`, `get`, and `execute`—without losing any shipped operator outcome. Refactor the existing domain tools into one typed capability registry, expose compact discovery and versioned contracts, run bounded JavaScript in a fresh QuickJS/WASM runtime inside a worker, and broker every Apollo call through a parent-side allowlist with schema validation, risk acknowledgement, quotas, cancellation, and sanitized outcomes. Cut over only after a mechanically complete 38-row parity matrix and MCP protocol tests pass. A committed snapshot of Apollo's published OpenAPI operations supplies the expansion coverage inventory.

## Technical Context

**Language/Version**: TypeScript 5.9 targeting ES2022; production runtime Node.js 22 LTS or newer

**Primary Dependencies**: `@modelcontextprotocol/sdk` 1.28.x, Zod 3.25.x, `quickjs-emscripten` 0.32.x, and a direct `zod-to-json-schema` 3.25.x dependency

**Storage**: No database; immutable in-memory capability registry plus committed JSON coverage/parity fixtures generated from a pinned Apollo OpenAPI snapshot

**Testing**: Node's built-in `node:test` against compiled ESM; MCP `InMemoryTransport` contract/integration tests; 38 capability and nine workflow parity fixtures; deterministic performance checks; one spawned stdio smoke test; mocked Apollo client for all state-changing parity tests; Node.js 22 Linux/macOS/Windows CI matrix

**Target Platform**: Cross-platform npm CLI/MCP stdio server on Linux, macOS, and Windows with Node.js 22+

**Project Type**: Single-package TypeScript CLI/MCP server

**Performance Goals**: Across 100 deterministic warm-process samples, local `search` and `get` catalogue operations each complete within 100 ms at p95; across 25 no-provider-call executions, sandbox setup plus teardown completes within 500 ms at p95; all MCP response classes obey the byte ceilings below

**Constraints**: Exactly three public tools after cutover; 100% migration of 38 baseline capabilities and nine representative workflows; no guest access to Node globals, credentials, raw network, filesystem, or process APIs; 16 KiB source; 10 declared contracts; 25 calls; four concurrent reads; one concurrent mutation; 32 MiB guest heap; 1 MiB guest stack; 1,000 ms cumulative guest evaluation excluding host-call waits; 30,000 ms overall execution deadline; 15,000 ms provider-call deadline capped by remaining execution time; 250 ms cleanup grace; 64 KiB call arguments; 256 KiB per capability outcome; 256 KiB guest final result; 512 KiB aggregate execution output; 8 KiB diagnostics

**Scale/Scope**: 38 available baseline capabilities across nine domains; 79 documented Apollo operations across 73 paths in the 2026-08-04 OpenAPI snapshot; one MCP process with isolated per-request guest runtimes

## Constitution Check

*GATE: Passed before research and passed again after design.*

| Principle | Pre-research gate | Post-design evidence |
|---|---|---|
| Documented Apollo API Only | PASS — migration starts from shipped operations and requires provenance review. | Every registry entry carries provider provenance; the coverage inventory is generated from Apollo's published OpenAPI snapshot; unsupported entries have no executable handler. |
| Safe Revenue Operations | PASS — parity includes risky capabilities but requires explicit classification. | Contracts carry risk tags and `execute` requires matching acknowledgements before credit-consuming, state-changing, destructive, or outbound calls are exposed to guest code. |
| Preserve Existing CRM State | PASS — operator outcomes and overwrite safeguards are parity gates. | Capability-specific handlers retain safe merge behavior; parity fixtures record mutation semantics; generic execution cannot construct raw Apollo requests. |
| Secrets Never Leave the Environment | PASS — the API key remains owned by the host client. | The worker and QuickJS context never receive credentials or the Apollo client; errors and results pass through bounded sanitizers; stdio tests use a dummy key and a safe child environment. |
| Build-Verified TypeScript | PASS — every source-changing task has a mandatory build-before-complete gate. | `npm test` builds first, phase checkpoints run relevant suites, and final validation runs build, unit, contract, integration, performance, sandbox-denial, cross-platform CI, and stdio smoke checks. |

Architecture and workflow constraints also pass: public Code Mode registration lives in `src/codemode/`, reusable operations live in `src/capabilities/`, process effects remain in `src/index.ts`, and `src/tools/legacy-adapter.ts` remains non-public and test-only after cutover so parity stays reproducible. The active feature directory is `specs/001-codemode-capability-migration` in the spec/plan inputs and `.specify/feature.json`; Git branch naming is independent.

No constitutional exception is required. Node.js 22 matches the constitution's maintained runtime floor.

## Project Structure

### Documentation (this feature)

```text
specs/001-codemode-capability-migration/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── public-tools.md
│   ├── capability-contract.schema.json
│   ├── execution-protocol.md
│   ├── coverage-inventory.schema.json
│   └── baseline-parity.md
└── tasks.md                         # created by /speckit-tasks, not this plan
```

### Source Code (repository root)

```text
src/
├── index.ts                         # env validation, stdio transport, fatal diagnostics only
├── server.ts                        # importable createApolloMcpServer factory
├── client.ts                        # Apollo HTTP, AbortSignal, typed/sanitized provider errors
├── capabilities/
│   ├── types.ts                     # CapabilityDefinition and execution context
│   ├── registry.ts                  # uniqueness, lookup, search index, contract digests
│   ├── outcomes.ts                  # stable success/error envelopes and redaction
│   ├── coverage.ts                  # committed OpenAPI coverage snapshot adapter
│   ├── flows.ts                     # named compositions, aggregate effects, bounded templates
│   └── domains/
│       ├── accounts.ts
│       ├── admin.ts
│       ├── contacts.ts
│       ├── deals.ts
│       ├── labels.ts
│       ├── organizations.ts
│       ├── people.ts
│       ├── sequences.ts
│       └── tasks.ts
├── codemode/
│   ├── register.ts                  # registers only search/get/execute
│   ├── search.ts                    # deterministic compact catalogue search
│   ├── contract-view.ts             # one versioned contract at a time
│   ├── search-tool.ts               # MCP search handler
│   ├── get-tool.ts                  # MCP get handler
│   ├── execute-tool.ts              # preflight and MCP execute handler
│   └── schemas.ts                   # public tool Zod input/output schemas
├── runtime/
│   ├── protocol.ts                  # host/worker discriminated message protocol
│   ├── limits.ts                    # fixed numeric security and output ceilings
│   ├── executor.ts                  # lifecycle, quotas, timers, AbortControllers
│   └── worker.ts                    # fresh QuickJS runtime/context per execution
└── tools/
    └── legacy-adapter.ts            # non-public parity/characterization adapter

coverage/
└── apollo-public-operations.json    # reviewed operation-to-capability coverage map

scripts/
└── generate-apollo-coverage.mjs     # explicit offline snapshot refresh command

tests/
├── fixtures/
│   ├── baseline-capabilities.json
│   ├── apollo-openapi-operations.json
│   ├── parity/                       # one provider-parity fixture per domain
│   ├── workflows/                    # nine ordered compatibility workflows
│   └── provider-responses/
├── unit/
│   ├── registry.test.mjs
│   ├── search.test.mjs
│   ├── contracts.test.mjs
│   ├── outcomes.test.mjs
│   └── runtime-limits.test.mjs
├── contract/
│   ├── baseline-parity.test.mjs
│   ├── workflow-parity.test.mjs
│   └── public-tools.test.mjs
├── integration/
│   ├── mcp-in-memory.test.mjs
│   ├── execute-sandbox.test.mjs
│   └── stdio-smoke.test.mjs
└── performance/
    └── codemode-performance.test.mjs

.github/workflows/
└── ci.yml                           # Node 22 Linux/macOS/Windows matrix
```

**Structure Decision**: Keep one npm package and split the current registration-oriented tool modules into data-first capability definitions. `src/server.ts` makes the MCP server testable without environment or process side effects; `src/index.ts` remains the executable boundary. Tests import compiled output so the production ESM build is always the code under test.

## Design Sequence

1. Introduce stable outcome, risk, availability, provenance, and capability-definition types.
2. Convert each current tool into a `CapabilityDefinition` without changing its Apollo request semantics; validate exactly 38 unique legacy IDs.
3. Add the interim legacy registration adapter so refactoring can be verified before public cutover.
4. Build deterministic catalogue search, versioned `get` contracts, OpenAPI coverage entries, and the three public MCP schemas.
5. Add the QuickJS worker runtime and parent-side capability broker with limits, acknowledgement gates, cancellation, and indeterminate mutation handling.
6. Add in-memory MCP, capability/workflow parity, sandbox escape/denial, outcome, performance, cross-platform, and stdio tests.
7. Switch the production server factory atomically from the interim direct adapter to only `search`, `get`, and `execute` after the parity matrix is green.
8. Prove one named composed-flow fixture can be searched, retrieved, and executed with only its declared underlying authority.
9. Refresh README/CLAUDE usage documentation and confirm the Feature 002 list plan can register new capabilities without public-tool changes.

## Complexity Tracking

No constitution violations require justification. The added QuickJS runtime and worker boundary are necessary because Node explicitly states that `node:vm` is not a security mechanism; they replace, rather than supplement, any unsafe direct evaluation design.
