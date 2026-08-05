# Tasks: Apollo Code Mode Capability Migration

**Input**: Design documents from `/specs/001-codemode-capability-migration/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Required by the feature's 38-capability parity gate, bounded-execution security contract, MCP surface contract, and constitution.

**Organization**: Tasks are grouped by user story so discovery/contracts, execution parity, and coverage expansion can be implemented and verified as separate increments. Production cutover is deliberately part of User Story 2 and cannot occur after discovery alone.

**Constitutional completion rule**: Every task that changes `src/`, `scripts/`, or package/runtime configuration MUST run `npm run build` successfully before it is checked off or committed. Relevant focused tests MUST pass with each logical change. Phase checkpoints and T068 are cumulative gates, not substitutes for this per-change rule.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel because it targets different files and has no dependency on another incomplete task in the same group.
- **[Story]**: Maps implementation work to `US1`, `US2`, or `US3` from the feature specification.
- Every task includes one or more exact repository-relative file paths.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the supported runtime, dependencies, source boundaries, and non-mutating test harness before capability refactoring.

- [X] T001 Update Node.js engines to `>=22`, pin the MCP SDK v1.28 line, add `quickjs-emscripten` and direct `zod-to-json-schema` dependencies, define `test`, `test:unit`, `test:contract`, `test:integration`, and `test:performance` scripts, and make the complete `npm test` path build first via `pretest` in `package.json` and `package-lock.json`
- [X] T002 Create source boundary barrel modules for the planned single-package structure in `src/capabilities/index.ts`, `src/codemode/index.ts`, and `src/runtime/index.ts`
- [X] T003 [P] Implement a recording `ApolloGateway` fake with queued responses, ordered request transcripts, abort observation, and zero-network guarantees in `tests/helpers/recording-apollo-gateway.mjs`
- [X] T004 [P] Implement linked MCP client/server test setup and teardown with `InMemoryTransport.createLinkedPair()` in `tests/helpers/mcp-harness.mjs`
- [X] T005 [P] Create the authoritative sorted 38-ID compatibility fixture from the specification baseline in `tests/fixtures/baseline-capabilities.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the shared type, error, client, and server seams required by every user story while preserving the current public surface.

**⚠️ CRITICAL**: No user-story implementation begins until the server can be constructed without process side effects and all Apollo calls can be recorded or cancelled through the injected gateway.

- [X] T006 [P] Write unit tests for JSON bounds, safe success/no-op/partial envelopes, error-category mapping, retry metadata, and secret/PII redaction in `tests/unit/outcomes.test.mjs`
- [X] T007 Define `JsonValue`, `CapabilityDefinition`, `CapabilityContract`, effects, availability, provenance, execution, call, outcome, and parity types from `data-model.md` in `src/capabilities/types.ts`
- [X] T008 Implement bounded JSON conversion, `CapabilityOutcome`, `SafeError`, provider-error normalization, and redaction required by T006 in `src/capabilities/outcomes.ts` and `src/capabilities/errors.ts`
- [X] T009 [P] Write `ApolloClient` tests for GET array serialization, JSON bodies, `AbortSignal`, 401/403/404/409/422/429/5xx classification, malformed responses, retry headers, and raw-body suppression in `tests/unit/client.test.mjs`
- [X] T010 Introduce the injectable `ApolloGateway` interface and refactor `ApolloClient` to support abortable requests and typed sanitized `ApolloApiError` failures in `src/client.ts`
- [X] T011 [P] Write server-construction tests proving imports never read environment variables, exit the process, or open stdio, while legacy tools remain registered before cutover in `tests/unit/server.test.mjs`
- [X] T012 Extract an importable dependency-injected server factory into `src/server.ts` and reduce `src/index.ts` to API-key validation, real-client construction, stdio connection, and stderr-only diagnostics without changing the production tool list yet

**Checkpoint**: Run `npm run build` plus the foundation unit suite. The existing MCP still runs, but tests can now exercise provider calls and MCP protocol behavior without credentials, network access, process exits, or live mutations.

---

## Phase 3: User Story 1 — Discover any existing capability through a compact surface (Priority: P1) 🎯 Development MVP

**Goal**: Represent all 38 shipped capabilities in one typed registry and expose compact, deterministic `search` and versioned `get` contracts through a testable three-tool Code Mode server without cutting production over yet.

**Independent Test**: An in-memory Code Mode server lists exactly `search`, `get`, and an injected `execute` stub; every legacy ID is found by exact search, every capability returns one current compact contract, ambiguous queries are explicit, and no test calls Apollo.

### Tests for User Story 1

- [X] T013 [P] [US1] Write registry invariant tests for exactly 38 unique canonical IDs, alias collision handling, required metadata, executable availability, effects, permissions, provenance, examples, and Zod schemas in `tests/unit/registry.test.mjs`
- [X] T014 [P] [US1] Write deterministic search tests for exact ID, exact alias, prefix, token overlap, tie ordering, ambiguity, kind/availability filters, ten-result maximum, and compact result shape in `tests/unit/search.test.mjs`; add 100-sample warm-process p95 checks for `search` and `get` under 100 ms in `tests/performance/codemode-performance.test.mjs`
- [X] T015 [P] [US1] Write contract-view tests for one-contract-only retrieval, Zod-to-JSON-Schema conversion, canonical SHA-256 versions, unavailable entries, placeholder-only examples, and size bounds in `tests/unit/contracts.test.mjs`
- [X] T016 [P] [US1] Write in-memory MCP contract tests for the exact three tool names, public input/output schemas, annotations, structured-plus-text results, all 38 exact-ID searches, and all 38 `get` calls in `tests/contract/public-tools.test.mjs`

### Implementation for User Story 1

- [X] T017 [P] [US1] Extract `search_people`, `enrich_person`, and `bulk_enrich_people` into typed definitions with curated handlers and input-dependent credit/outbound effects in `src/capabilities/domains/people.ts`
- [X] T018 [P] [US1] Extract `search_organizations`, `enrich_organization`, `get_organization`, and `get_organization_job_postings` into typed definitions with documented provenance in `src/capabilities/domains/organizations.ts`
- [X] T019 [P] [US1] Extract `search_contacts`, `get_contact`, `create_contact`, `update_contact`, `bulk_create_contacts`, `append_contact_labels`, and `list_contact_stages` into typed definitions preserving replacement warnings and read-merge-write append semantics in `src/capabilities/domains/contacts.ts`
- [X] T020 [P] [US1] Extract `search_accounts`, `get_account`, `create_account`, `update_account`, `bulk_create_accounts`, and `list_account_stages` into typed definitions preserving keyword normalization and bulk-label behavior in `src/capabilities/domains/accounts.ts`
- [X] T021 [P] [US1] Extract `search_sequences`, `add_contacts_to_sequence`, `update_contact_sequence_status`, `get_sequence_email_stats`, `activate_sequence`, and `deactivate_sequence` into typed definitions with input-dependent outbound effects and master-key requirements in `src/capabilities/domains/sequences.ts`
- [X] T022 [P] [US1] Extract `list_deals`, `get_deal`, `create_deal`, `update_deal`, and `list_deal_stages` into typed definitions with read versus state-changing effects in `src/capabilities/domains/deals.ts`
- [X] T023 [P] [US1] Extract `search_tasks` and `create_tasks` into typed definitions with accurate read and mutation effects in `src/capabilities/domains/tasks.ts`
- [X] T024 [P] [US1] Extract `get_users`, `get_email_accounts`, `get_api_usage`, and `get_custom_fields` into typed definitions with read-only effects, permission notes, and safe result policies in `src/capabilities/domains/admin.ts`
- [X] T025 [P] [US1] Extract `list_labels` into a typed definition that preserves local modality filtering and documented provider provenance in `src/capabilities/domains/labels.ts`
- [X] T026 [US1] Implement immutable registry construction, baseline completeness checks, canonical ID/alias lookup, and domain aggregation across all definitions in `src/capabilities/registry.ts` and `src/capabilities/baseline.ts`
- [X] T027 [P] [US1] Implement canonical contract projection, JSON Schema generation, SHA-256 versioning, safe example validation, and serialized-size enforcement in `src/codemode/contract-view.ts`
- [X] T028 [US1] Implement normalized deterministic catalogue ranking, ambiguity handling, filters, result limits, and compact projections required by T014 in `src/codemode/search.ts`
- [X] T029 [P] [US1] Define Zod input/output schemas and MCP result envelope helpers for all three public tools in `src/codemode/schemas.ts`
- [X] T030 [US1] Implement `search` and `get` handlers with safe error envelopes and structured-plus-text MCP content in `src/codemode/search-tool.ts` and `src/codemode/get-tool.ts`
- [X] T031 [US1] Implement `registerCodeModeTools` with exactly `search`, `get`, and an injected `ExecutionService` callback, including conservative MCP annotations, in `src/codemode/register.ts`

**Checkpoint**: Run `npm run build`, the US1 unit/contract suites, and the catalogue performance checks. User Story 1 is independently demonstrable through the in-memory Code Mode factory. Production remains on the direct-tool surface until User Story 2 proves execution parity.

---

## Phase 4: User Story 2 — Run every existing Apollo operation through Code Mode (Priority: P1) 🚢 Shippable MVP

**Goal**: Execute all 38 registry capabilities through a least-authority QuickJS worker, enforce effects and limits in the host, prove provider/effect/outcome parity offline, and atomically cut production over to exactly three tools.

**Independent Test**: The 38-row parity suite produces equivalent curated provider transcripts and supported outcomes through Code Mode; denied/stale/escape/limit cases make zero provider calls; representative read, credit, mutation, destructive, and outbound paths pass; a spawned stdio client lists exactly three tools after cutover.

### Parity fixtures for User Story 2

- [X] T032 [P] [US2] Add valid/invalid inputs, canned responses, provider transcripts, resolved effects, and expected outcomes for the three people capabilities in `tests/fixtures/parity/people.json`
- [X] T033 [P] [US2] Add parity cases for the four organization capabilities in `tests/fixtures/parity/organizations.json`
- [X] T034 [P] [US2] Add parity cases for all seven contact capabilities, including append-label no-op and preservation cases, in `tests/fixtures/parity/contacts.json`
- [X] T035 [P] [US2] Add parity cases for all six account capabilities, including keyword normalization and bulk label inputs, in `tests/fixtures/parity/accounts.json`
- [X] T036 [P] [US2] Add parity cases for all six sequence capabilities, including activate/resume outbound effect resolution, in `tests/fixtures/parity/sequences.json`
- [X] T037 [P] [US2] Add parity cases for all five deal capabilities in `tests/fixtures/parity/deals.json`
- [X] T038 [P] [US2] Add parity cases for both task capabilities in `tests/fixtures/parity/tasks.json`
- [X] T039 [P] [US2] Add parity cases for all four administration capabilities in `tests/fixtures/parity/admin.json`
- [X] T040 [P] [US2] Add parity cases for `list_labels`, including local modality filtering, in `tests/fixtures/parity/labels.json`

### Tests for User Story 2

- [X] T041 [P] [US2] Write the aggregate 38-row capability parity test plus the nine Representative Workflow Baseline fixtures and ordered composition test, covering registry completeness, schema defaults, data handoff, gateway transcripts, provider data, aggregate effects, acknowledgement, early stop, invalid-input zero calls, and legacy-adapter equivalence in `tests/contract/baseline-parity.test.mjs`, `tests/contract/workflow-parity.test.mjs`, and `tests/fixtures/workflows/baseline-workflows.json`
- [X] T042 [P] [US2] Write dispatcher tests for contract allowlists, stale versions, host-side revalidation, input-dependent effects, acknowledgements, read concurrency, serialized mutations, call quotas, unavailable entries, and safe outcomes in `tests/unit/dispatcher.test.mjs`
- [X] T043 [P] [US2] Write deterministic fake-clock boundary tests plus a real-watchdog smoke for network, filesystem, process, environment, module import, undeclared capabilities, prototype escape attempts, 1,000 ms cumulative guest evaluation excluding host-call waits, 30,000 ms wall time, 15,000 ms provider time, 250 ms cleanup, heap/stack pressure, call/concurrency quotas, 64/256/512/8 KiB message/result/diagnostic ceilings, and runtime disposal in `tests/integration/execute-sandbox.test.mjs`; add a 25-sample no-provider-call sandbox setup/teardown p95 check under 500 ms in `tests/performance/codemode-performance.test.mjs`
- [X] T044 [P] [US2] Write public `execute` contract tests for source/contract bounds, effect acknowledgements, structured-plus-text results, success/partial/failure/denied/timed_out/indeterminate states, and `isError` behavior in `tests/contract/execute-tool.test.mjs`
- [X] T045 [P] [US2] Write cancellation tests proving provider abort propagation, no new mutations after cancellation, clean read timeouts, and indeterminate classification after a mutation is sent in `tests/unit/executor-cancellation.test.mjs`
- [X] T046 [P] [US2] Write final in-memory and spawned-stdio cutover tests for representative risk classes, dummy-key startup, stderr/stdout separation, child cleanup, and exact `execute|get|search` tool listing in `tests/integration/mcp-in-memory.test.mjs` and `tests/integration/stdio-smoke.test.mjs`

### Implementation for User Story 2

- [X] T047 [P] [US2] Implement capability dispatch with Zod revalidation, contract-version checks, input-dependent effect resolution, acknowledgement gates, concurrency quotas, and normalized outcomes in `src/capabilities/dispatcher.ts`
- [X] T048 [P] [US2] Define strict host/worker message schemas, the exact limits from `contracts/execution-protocol.md`, UTF-8 canonical-JSON byte measurement, execution/call state transitions, and unknown-message rejection in `src/runtime/protocol.ts` and `src/runtime/limits.ts`
- [X] T049 [US2] Implement a fresh QuickJS runtime/context per request, frozen `apollo.call` bridge, disabled module loading, CPU/heap/stack/output limits, promise pumping, sanitized guest failures, and guaranteed disposal in `src/runtime/worker.ts`
- [X] T050 [US2] Implement parent-side worker lifecycle, wall deadlines, call brokering, read concurrency, mutation serialization, per-call `AbortController`s, cleanup, and indeterminate mutation outcomes in `src/runtime/executor.ts`
- [X] T051 [US2] Implement the public `execute` MCP handler and connect the real execution service to `registerCodeModeTools` in `src/codemode/execute-tool.ts` and `src/codemode/register.ts`
- [X] T052 [P] [US2] Implement the migration-only direct-tool adapter from shared capability definitions for characterization and parity tests in `src/tools/legacy-adapter.ts`
- [X] T053 [US2] Perform the atomic production cutover by constructing the registry/executor and registering only Code Mode tools in `src/server.ts` and `src/index.ts` after T041–T046 pass
- [X] T054 [US2] Remove redundant direct registration implementations and update imports after the cutover tests pass in `src/tools/accounts.ts`, `src/tools/admin.ts`, `src/tools/contacts.ts`, `src/tools/deals.ts`, `src/tools/labels.ts`, `src/tools/organizations.ts`, `src/tools/people.ts`, `src/tools/sequences.ts`, and `src/tools/tasks.ts`

**Checkpoint**: Run `npm run build`, all US1/US2 unit, contract, integration, and performance suites, then the spawned stdio cutover smoke. The shippable MVP is complete only when all 38 capabilities and nine representative workflows pass and production exposes only `search`, `get`, and `execute`.

---

## Phase 5: User Story 3 — Extend Apollo coverage without expanding the public surface (Priority: P2)

**Goal**: Maintain an independent, reproducible inventory of Apollo's documented operations, surface deferred/unavailable/restricted entries through discovery, and prove future capabilities fit the same three-tool model.

**Independent Test**: Every operation in the pinned Apollo OpenAPI snapshot has exactly one valid coverage status; available operations reference real registry capabilities; unavailable entries cannot execute; a synthetic future definition becomes searchable/retrievable without changing `tools/list`.

### Tests for User Story 3

- [X] T055 [P] [US3] Write coverage schema and invariant tests for source hash metadata, unique method/path keys, exact snapshot completeness, valid statuses, available capability references, and required reasons in `tests/contract/coverage-inventory.test.mjs`
- [X] T056 [P] [US3] Write discovery tests for deferred/provider-unavailable/restricted operations, a synthetic future capability, and a synthetic named flow whose retrieved bounded template executes two declared fake capabilities with aggregate effects and no extra authority, while asserting the public MCP tool list remains unchanged in `tests/integration/coverage-discovery.test.mjs` and `tests/integration/flow-composition.test.mjs`

### Implementation for User Story 3

- [X] T057 [P] [US3] Implement the explicit public-OpenAPI download and normalization command with no credential access or Apollo API calls in `scripts/generate-apollo-coverage.mjs`
- [X] T058 [US3] Generate and review the pinned source-operation fixture and one-status-per-operation coverage mapping in `tests/fixtures/apollo-openapi-operations.json` and `coverage/apollo-public-operations.json`
- [X] T059 [P] [US3] Implement immutable coverage loading, schema validation, registry cross-reference checks, and non-executable catalogue projections in `src/capabilities/coverage.ts`
- [X] T060 [US3] Implement immutable `FlowDefinition` validation, ordered underlying contract/version projection, aggregate-effect verification, bounded template validation, and catalogue registration without a new MCP tool in `src/capabilities/flows.ts`, `src/capabilities/registry.ts`, `src/codemode/search.ts`, and `src/codemode/contract-view.ts`
- [X] T061 [US3] Index coverage entries in `search` and return availability/reason contracts from `get` without exposing executable examples in `src/capabilities/registry.ts`, `src/codemode/search.ts`, and `src/codemode/contract-view.ts`
- [X] T062 [US3] Add offline `coverage:validate` and explicit networked `coverage:refresh` maintainer commands in `package.json`

**Checkpoint**: Run `npm run build`, US3 contract/integration tests, and `npm run coverage:validate`. The full-Apollo expansion backlog and named-flow model are measurable and discoverable behind the same permanent three-tool surface.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate package delivery, document the new operator/developer model, and capture final non-mutating evidence.

- [X] T063 [P] Add an installed-tarball smoke test proving the compiled worker and QuickJS dependency resolve from the published `files` set in `tests/integration/package-smoke.test.mjs`
- [X] T064 [P] Document the bounded-code threat model, trust assumptions, exact ceilings, mutation ambiguity, and vulnerability-reporting expectations in `SECURITY.md`
- [X] T065 [P] Replace direct-tool setup examples with the search→get→execute journey, effect acknowledgements, named flows, Node.js 22 requirement, and Feature 002 direction in `README.md`
- [X] T066 [P] Update architecture, commands, test layers, registry/flow rules, stdio logging, build-before-complete gate, and cutover conventions in `CLAUDE.md`
- [X] T067 Create a Node.js 22 Linux, macOS, and Windows CI matrix that runs build, complete tests including performance, coverage validation, and package smoke in `.github/workflows/ci.yml`
- [X] T068 Run `npm ci`, `npm run build`, `npm test`, `npm run test:performance`, `npm run coverage:validate`, `npm pack --dry-run`, and the placeholder-key stdio smoke from `quickstart.md`, then record command outputs, platform-matrix evidence, and zero-live-mutation evidence in `specs/001-codemode-capability-migration/validation.md`

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 — Setup**: Starts immediately.
- **Phase 2 — Foundational**: Depends on Phase 1 and blocks all user stories.
- **Phase 3 — US1 Discovery/contracts**: Depends on Phase 2.
- **Phase 4 — US2 Execution/parity/cutover**: Depends on US1 because execution consumes the registry and versioned contracts.
- **Phase 5 — US3 Coverage inventory and named flows**: Depends on US1's registry/search/get model, but can run in parallel with most US2 runtime work after US1 passes.
- **Phase 6 — Polish**: Depends on US1, US2, and US3 completion.

### User-story dependency graph

```text
Setup → Foundation → US1 Discovery/Contracts → US2 Execution/Parity/Cutover → Polish
                                  └──────────→ US3 Coverage Inventory ────────┘
```

### Within each user story

- Write the listed tests/fixtures before the corresponding implementation and confirm they fail for the expected missing behavior.
- For US1, complete the nine domain definition files before final registry aggregation.
- For US2, complete all 38 capability rows and nine workflow fixtures before evaluating the parity gate; production cutover T053 is blocked on T041–T046.
- For US3, generate and review the snapshot before integrating coverage entries; flow implementation starts only after its synthetic test exists.
- Never remove the direct production registrations before the complete US2 gate is green.
- A source-changing task is incomplete until `npm run build` passes; no later phase gate can waive that rule.

## Parallel Opportunities

### Setup and foundation

- T003, T004, and T005 can run together.
- T006, T009, and T011 can be authored in parallel after the test harness exists.

### User Story 1

```text
Parallel test batch: T013, T014, T015, T016
Parallel domain batch: T017, T018, T019, T020, T021, T022, T023, T024, T025
Parallel shared batch after foundational types: T027, T029
```

### User Story 2

```text
Parallel fixture batch: T032–T040
Parallel test batch after fixtures: T041–T046
Parallel implementation batch: T047, T048, T052
Then: T049 → T050 → T051 → T053 → T054
```

### User Story 3

```text
Parallel test batch: T055, T056
Parallel start after tests: T057 (coverage generator), T060 (flow model)
Coverage path: T057 → T058 → T059 → T061 → T062
```

### Cross-story opportunity

Once US1 passes, one workstream can implement US2's dispatcher/runtime while another implements US3's OpenAPI coverage pipeline. They converge only in final validation.

## Implementation Strategy

### Development MVP: User Story 1

1. Complete Setup and Foundation.
2. Implement all 38 registry definitions plus `search` and `get`.
3. Demonstrate the exact three-tool Code Mode surface in-memory with an injected execute stub.
4. Stop and validate US1 independently while keeping the existing production direct tools.

This is a useful development/demo milestone but is not safe to ship as the migration because execution parity has not yet passed.

### Shippable MVP: User Stories 1 and 2

1. Complete all parity fixtures and failing US2 tests.
2. Implement dispatcher, QuickJS worker, executor, and public execute handler.
3. Pass all 38 capability rows, all nine workflow rows, and sandbox/cancellation/performance tests.
4. Atomically switch production to three tools and remove redundant direct registrations.
5. Stop and validate the shippable migration before adding coverage-inventory work if release sequencing requires it.

### Complete Feature 001

1. Add US3's independently sourced Apollo coverage inventory.
2. Make deferred and unavailable operations discoverable but non-executable.
3. Prove named flows are searchable, retrievable, and executable with only declared underlying authority.
4. Complete packaging, cross-platform CI, security, operator documentation, and `quickstart.md` evidence.
5. Use the resulting inventory to scope later Apollo expansion features and Feature 002 without changing the public tool model.

## Notes

- `[P]` tasks modify different files and may be delegated in parallel once their phase dependencies are satisfied.
- Story labels provide traceability to the feature specification; setup, foundation, and polish tasks intentionally have no story label.
- Automated tests use recording fakes and placeholder credentials only; no default task performs a live Apollo mutation.
- Corrected provider paths or fields require Apollo documentation evidence and parity-fixture review rather than silent changes.
- Run `npm run build` before completing or committing every source-changing task.
- Commit after each task or tightly related logical group on the active Git branch for feature state `specs/001-codemode-capability-migration`; the feature directory does not require a matching branch name.
