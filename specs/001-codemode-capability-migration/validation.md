# Feature 001 Validation Evidence

**Date**: 2026-08-04

**Environment**: Linux, Node.js 22-compatible package configuration

**Feature**: Apollo Code Mode Capability Migration

## Final command gate

| Command | Result |
|---|---|
| `npm ci` | PASS — 120 packages installed from the lockfile; lifecycle build passed |
| `npm audit` | PASS — 0 known vulnerabilities after compatible transitive dependency overrides |
| `npm run build` | PASS — clean `dist` rebuild; executable bit applied to `dist/index.js` |
| `npm test` | PASS — 190 tests, 0 failures |
| `npm run test:performance` | PASS — 100-sample warm `search`/`get` p95 below 100 ms; 25-sample fresh-sandbox p95 below 500 ms |
| `npm run coverage:validate` | PASS — all 79 pinned Apollo public operations validated with one coverage status each |
| `npm run test:package` | PASS — installed tarball resolves QuickJS, runs the worker, and includes the coverage inventory |
| `npm pack --dry-run --json` | PASS — 44 files; includes `dist/runtime/worker.js` and `coverage/apollo-public-operations.json`; contains no retired direct-tool modules |
| `node --test tests/integration/stdio-smoke.test.mjs` | PASS — placeholder-key process lists exactly `execute`, `get`, and `search`; stdout remains MCP-protocol clean; diagnostics remain on stderr |

## Compatibility and safety evidence

- The capability parity fixture contains exactly 38 unique baseline IDs across nine domains.
- All 38 valid rows preserve curated inputs, defaults, provider transcripts, resolved effects, and bounded outcomes; invalid rows make zero provider calls.
- All nine representative workflows pass through one bounded QuickJS execution with ordered calls, real fixture data handoff, conservative effect acknowledgement, early stop on failure, and zero provider calls when acknowledgement is missing.
- Evidence-backed compatibility corrections are explicit in source and fixtures: sequence activation uses `/approve`, deactivation uses `/abort`, users use `/users/search`, and deal stages use `/opportunity_stages`.
- Sandbox tests deny Node globals, raw network, filesystem, process/environment access, module loading, timers, console access, undeclared capabilities, bridge mutation, and prototype/dynamic-import escape attempts.
- Cancellation, provider deadlines, serialized mutation dispatch, four-read concurrency, call quotas, byte ceilings, heap/stack pressure, runtime freshness, cleanup, and post-dispatch mutation ambiguity are covered.
- The production server and spawned stdio process expose exactly the permanent three-tool surface. The only retained tool adapter is the non-public `src/tools/legacy-adapter.ts` used by offline parity tests.

## Zero-live-mutation evidence

The automated suites use `RecordingApolloGateway`, whose responses must be queued and which never imports or invokes `fetch`. Mutation, credit-consuming, destructive, and outbound paths therefore record intended requests without contacting Apollo. The placeholder-key stdio smoke performs only MCP initialization and tool listing. `coverage:validate` reads committed files; the explicitly networked `coverage:refresh` command was not run as part of the final gate.

## Cross-platform evidence

`.github/workflows/ci.yml` defines a fail-independent Node.js 22 matrix for `ubuntu-latest`, `macos-latest`, and `windows-latest`. Each job performs a clean install, build, complete test suite, performance checks, coverage validation, package smoke, and package dry run. This local validation ran on Linux; macOS and Windows execution evidence will be produced by the configured external CI runners after the branch is published.

## Delivery audit

- Published runtime set: compiled server, compiled QuickJS worker, committed coverage inventory, security policy, and runtime dependencies.
- Excluded from the tarball: source TypeScript, tests, feature specifications, agent configuration, and retired direct tool registrations.
- Documentation: README describes the `search` → `get` → `execute` journey and Feature 002 direction; SECURITY documents the trust boundary, exact ceilings, cancellation, and indeterminate mutation handling; CLAUDE documents architecture and contribution gates.
