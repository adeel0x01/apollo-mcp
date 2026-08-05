# Quickstart Validation: Apollo Code Mode Capability Migration

This guide validates the implemented feature without performing a live Apollo mutation.

## Prerequisites

- Node.js 22 or newer.
- npm with lockfile support.
- No real Apollo credential is required for automated tests.

## Install and build

```bash
npm ci
npm run build
```

Expected: TypeScript compiles successfully and `dist/index.js` remains executable.

## Run the complete verification suite

```bash
npm test
npm run test:performance
```

Expected coverage:

- Exactly 38 baseline capability fixtures match the runtime registry.
- Every baseline ID is searchable and retrievable.
- Provider request transcripts and effect classifications pass parity checks.
- All nine Representative Workflow Baseline fixtures preserve ordered outcomes, data handoff, aggregate effects, and early-stop behavior.
- MCP in-memory tests list exactly `search`, `get`, and `execute`.
- Read-only, credit-consuming, state-changing, and outbound representative calls pass through a recording gateway.
- Raw network, filesystem, process, environment, import, infinite-loop, excess-call, excess-output, stale-contract, and unallowlisted-capability attempts are denied.
- A spawned stdio server lists the same three tools using a dummy API key.
- Warm-process `search`/`get` p95 remains below 100 ms and no-provider-call sandbox setup/teardown p95 remains below 500 ms.

Boundary tests use the fixed policy in `contracts/execution-protocol.md`: 1,000 ms cumulative guest
evaluation excluding host-call waits,
30,000 ms overall execution, 15,000 ms provider calls capped by remaining time, 250 ms cleanup,
64 KiB arguments, 256 KiB per outcome/final result, 512 KiB aggregate output, and 8 KiB diagnostics.

## Validate the independent coverage inventory

```bash
npm run coverage:validate
```

Expected: every operation in the committed Apollo OpenAPI snapshot appears once, every `available` entry references a real capability, and every non-available entry has a reason.

Refreshing the snapshot is an explicit maintainer action and is not part of normal build or startup:

```bash
npm run coverage:refresh
git diff -- coverage tests/fixtures/apollo-openapi-operations.json
```

Review all changed operations and statuses before accepting the generated diff. The refresh command must never send an Apollo API request or use `APOLLO_API_KEY`; it downloads only Apollo's public OpenAPI document.

## Inspect the MCP surface manually

Build first, then start the official MCP Inspector with a placeholder key:

```bash
APOLLO_API_KEY=test-key npx @modelcontextprotocol/inspector node dist/index.js
```

In `tools/list`, verify the sorted names are:

```text
execute
get
search
```

Do not call a capability against Apollo with the placeholder key. Automated in-memory tests are the authoritative non-mutating validation path.

## Contract journey

Using the in-memory integration test or Inspector:

1. Call `search` with `{"query":"search_people"}`.
2. Confirm one result has ID `search_people`, availability `available`, and effect `read_only`.
3. Call `get` with `{"id":"search_people"}`.
4. Confirm the response contains one 64-character `contractVersion`, an input schema, effects, permissions, provenance, and a placeholder-only example.
5. Copy the ID/version into `execute` and run the returned example.

With a recording gateway, execution succeeds and records only the curated `POST /mixed_people/api_search` request. With the placeholder-key stdio process, stop before execution.

## Risk-gate validation

In the automated integration suite, retrieve `activate_sequence`, then attempt execution without acknowledging `state_changing` and `outbound`.

Expected: `execute` returns `denied`, `isError: true`, and the recording gateway shows zero calls. Re-run with both acknowledgements against the recording gateway; expected: exactly one curated activation request.

## Workflow and named-flow validation

Run the contract and integration suites and verify all nine workflow fixtures pass through one
bounded execution each. The synthetic named-flow test must:

1. Find the flow through `search` without changing `tools/list`.
2. Retrieve its underlying versioned capability references, aggregate effects, input schema, and code
   template through `get`.
3. Execute the template using only those underlying references.
4. Deny an undeclared third capability with zero calls to that capability.

## Cross-platform validation

The repository CI matrix runs Node.js 22 on Linux, macOS, and Windows. All three jobs must pass build,
the complete tests including performance, coverage validation, and package smoke. Record links or job
identifiers in `validation.md`; a single local-platform result does not satisfy this gate.

## Cutover readiness

The feature is ready to ship only when:

- `npm run build`, `npm test`, `npm run test:performance`, and `npm run coverage:validate` pass.
- The parity report contains 38 passing capability rows, nine passing workflow rows, and zero missing identifiers.
- `tools/list` exposes exactly three tools.
- The Node.js 22 Linux/macOS/Windows matrix is green.
- No automated test reads a real credential or performs a live Apollo request.
- Documentation describes Code Mode usage and the legacy direct tools are no longer registered in the production server factory.
