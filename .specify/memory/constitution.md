<!--
Sync Impact Report
- Version change: 1.0.0 → 1.1.0
- Modified principles:
  - V. Build-Verified TypeScript → clarified mandatory source-change and commit gates
- Modified sections:
  - Project Constraints → supports legacy direct tools, Code Mode registration, and capability modules
  - Development Workflow → uses the active Git branch and decouples it from feature-directory state
  - Governance → defines amendment review and semantic versioning
- Added sections: none
- Removed sections: none
- Templates:
  - ✅ .specify/templates/plan-template.md
  - ✅ .specify/templates/tasks-template.md
  - ✅ .specify/templates/spec-template.md (reviewed; no change required)
  - ✅ .specify/templates/constitution-template.md (reviewed; no change required)
- Runtime guidance:
  - ✅ README.md (reviewed; current-state instructions remain accurate)
  - ✅ CLAUDE.md (reviewed; implementation-phase architecture update is already tasked)
- Deferred items: none
-->
# Apollo MCP Constitution

## Core Principles

### I. Documented Apollo API Only
All new capabilities MUST be grounded in Apollo's public REST API documentation or verified live
behaviour. If an endpoint or field is undocumented, its contract MUST say so and the implementation
MUST fail safe rather than pretending support exists.

### II. Safe Revenue Operations
The MCP can read, search, enrich, and organise Apollo records, but outbound side effects are
high-risk. Sequence enrolment, sequence activation, destructive updates, and credit-consuming
enrichment MUST remain explicit, narrow, reviewable, and protected by effect-aware validation.

### III. Preserve Existing CRM State
Update helpers MUST avoid accidental overwrite semantics. Where Apollo replaces a full field set,
append-style capabilities MUST read existing state, merge deterministically, and then write.
Contracts that expose replacement directly MUST document that behavior and require explicit intent.

### IV. Secrets Never Leave the Environment
API keys, bearer tokens, cookies, and OAuth material MUST NOT be committed, logged, copied into
documentation, passed into guest execution contexts, or displayed in tool responses. Configuration
examples MUST use placeholders, and local testing MUST use environment variables or credential-free
fakes.

### V. Build-Verified TypeScript
Every source change MUST pass `npm run build` before its task is considered complete or committed.
New or changed public surfaces MUST include automated contract or smoke verification appropriate to
the boundary: compiled exports, in-memory MCP behavior, stdio startup, sandbox denial, or mocked
client behavior. A final aggregate build does not replace the per-change build gate.

## Project Constraints

- Runtime: Node.js 22+ with TypeScript ESM and the MCP SDK. A feature MAY raise this maintained
  security floor, but MUST NOT lower it without a constitutional amendment.
- Entry point: `src/index.ts`; process and environment side effects MUST remain at this executable
  boundary so server construction is importable and testable.
- Architecture: public MCP registration, reusable Apollo capabilities, and execution infrastructure
  MUST remain separated. Legacy direct registrations MAY live in `src/tools/` during migration;
  Code Mode registration MAY live in `src/codemode/`; reusable operations belong in typed domain
  modules such as `src/capabilities/`.
- Apollo base API: `https://api.apollo.io/api/v1` via the `x-api-key` header.
- Stable operator-facing identifiers MUST remain snake_case. A public-surface migration MUST retain
  prior names as compatibility aliases unless an approved specification explicitly removes them.
- Broad raw HTTP passthrough is forbidden. Provider requests MUST originate from narrow, typed,
  documented or verified capability handlers.
- Provider-specific support statements MUST be backed by current evidence in the feature's research,
  contracts, or coverage inventory rather than frozen as permanent constitutional facts.

## Development Workflow

1. Confirm Apollo API shape from documentation, a pinned OpenAPI snapshot, or safe live inspection.
2. Specify a narrow capability contract with explicit side effects, overwrite behavior, and errors.
3. Implement through the typed Apollo gateway without logging secrets or unnecessary PII.
4. Run `npm run build` after every source-changing task and before committing that change.
5. Run the relevant automated tests for each logical change; run the complete required suite at the
   feature's release gate.
6. Smoke-check new MCP surfaces through the public protocol and use placeholder credentials or fakes
   whenever a live provider call is unnecessary.
7. Commit small logical changes on the active Git branch. The feature directory recorded by
   `.specify/feature.json` and the spec/plan input paths MUST agree; Git branch naming remains an
   independent repository concern and MUST NOT be inferred from the feature directory.

## Governance

This constitution supersedes conflicting development conventions. Amendments require an explicit
rationale, a synchronization review of dependent templates and active feature artifacts, and a
semantic version change: MAJOR for incompatible principle removal or redefinition, MINOR for a new
or materially expanded rule, and PATCH for non-semantic clarification. Every plan and task list MUST
record constitution compliance before implementation, and reviewers MUST reject unresolved
violations. Security and safe-side-effect rules override convenience. When provider support is
uncertain, prefer a documented workaround or explicit unavailable status over undocumented mutation.

**Version**: 1.1.0 | **Ratified**: 2026-07-10 | **Last Amended**: 2026-08-04
