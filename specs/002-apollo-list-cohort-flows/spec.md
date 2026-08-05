# Feature Specification: Apollo List and Cohort Flows

**Feature Branch**: `002-apollo-list-cohort-flows`
**Created**: 2026-08-04
**Status**: Draft
**Input**: Add safe account and contact list management and reusable cohort workflows on top of the Code Mode capability foundation without removing or bypassing existing Apollo capabilities.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Discover supported list operations (Priority: P1)

An operator needs to understand which list operations Apollo permits for accounts and contacts before attempting a change. They can discover list capabilities and retrieve contracts that distinguish supported actions from provider limitations.

**Why this priority**: Apollo's public list support varies by modality, so accurate discovery must precede mutation.

**Independent Test**: Through the three-tool Code Mode surface, an operator can find list inspection and cohort capabilities and see the documented or verified availability of create, add, and remove operations for each modality.

**Acceptance Scenarios**:

1. **Given** the Code Mode capability catalogue, **When** the operator searches for account or contact list management, **Then** matching capabilities and flows include their modality, side-effect classification, and availability.
2. **Given** a supported list capability, **When** its contract is retrieved, **Then** required inputs, outcomes, permissions, provider limits, and safe examples are shown compactly.
3. **Given** Apollo later removes, deprecates, or restricts a documented list operation, **When** its status is inspected, **Then** it is marked unavailable with a reason rather than presented as executable.

---

### User Story 2 - Create or reuse a cohort and add existing records (Priority: P1)

An operator needs to place known existing accounts or contacts into a named Apollo cohort without manually managing the list in Apollo. They can run one explicit flow that creates or reuses the appropriate list and adds supplied record IDs.

**Why this priority**: This is the primary new revenue-operations outcome delivered by the feature.

**Independent Test**: With a permitted Apollo test workspace and supplied existing account or contact IDs, the operator can run the cohort flow and receive a compact result showing the selected list and record outcomes.

**Acceptance Scenarios**:

1. **Given** a unique requested list name, modality, and valid existing record IDs, **When** the provider supports the required documented or verified operations and the operator executes the flow, **Then** the list is created if needed and the records are added.
2. **Given** an existing list with the same exact name and modality, **When** the flow executes, **Then** that list is reused rather than duplicated.
3. **Given** duplicate record IDs, **When** the flow executes, **Then** each record is attempted at most once and the deduplicated input count is reported.
4. **Given** no valid records remain after validation and deduplication, **When** the flow executes, **Then** no Apollo mutation occurs and a `no-op` outcome is reported.
5. **Given** Apollo rejects a documented mutation because the workspace lacks the required permission or plan access, **When** the flow runs, **Then** the unavailable operation is reported accurately and no undocumented workaround is attempted.

---

### User Story 3 - Inspect and maintain an existing cohort safely (Priority: P2)

An operator needs to inspect lists and remove existing records from a cohort without deleting or otherwise modifying the underlying Apollo accounts or contacts.

**Why this priority**: Cohorts must be reviewable and correctable before use by separately approved sales workflows.

**Independent Test**: An operator can inspect available lists, remove selected memberships where Apollo supports the operation, and verify that the underlying records still exist unchanged.

**Acceptance Scenarios**:

1. **Given** a permitted workspace, **When** the operator runs list inspection, **Then** the result returns a compact, bounded view of lists and their modalities.
2. **Given** a named list and valid existing record IDs, **When** a supported membership-removal operation executes, **Then** only membership in that list is removed.
3. **Given** Apollo accepts some records but rejects or cannot find others, **When** a list operation completes, **Then** the result reports `partial` with safe per-record summaries rather than claiming full success.

### Edge Cases

- A requested list name exists for a different modality; account and contact lists must not be treated as interchangeable.
- Two lists share similar names; reuse requires an exact normalized name and modality match.
- Apollo permissions or API-key scopes do not allow inspection, creation, addition, or removal; the result must state the required permission category without exposing credentials.
- Apollo returns authorization, validation, rate-limit, timeout, asynchronous, partial, or provider errors; the result must not invent completion.
- A record ID, list name, modality, capability, or flow input is malformed; execution must fail before mutation.
- A request contains more records than the supported bounded batch; it must be rejected or divided according to the retrieved contract without silently dropping records.
- A documented list endpoint becomes unavailable or changes shape; the operation must fail safely rather than falling back to whole-record label replacement.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: List and cohort capabilities MUST be added behind the existing `search`, `get`, and `execute` Code Mode surface without adding public MCP tool definitions.
- **FR-002**: The catalogue MUST expose compact list inspection for account and contact modalities, including stable identity, name, modality, and bounded pagination or result limits.
- **FR-003**: The catalogue MUST expose Apollo's documented list creation, addition of existing record IDs, and removal of existing record IDs for both account and contact modalities.
- **FR-004**: Unsupported or unverified list operations MUST be reported as unavailable with a reason and safe next action; undocumented mutations MUST NOT be attempted.
- **FR-005**: A named cohort flow MUST create or reuse one list by exact name and modality, deduplicate supplied existing record IDs, and add the remaining supported records.
- **FR-006**: List reuse MUST require both an exact normalized name match and the same modality; a same-name list for another modality MUST NOT be reused.
- **FR-007**: Every state-changing list action MUST be explicit in the retrieved contract and execution request.
- **FR-008**: A cohort request with no valid unique record IDs MUST make no provider mutation and return `no-op`.
- **FR-009**: Cohort and membership operations MUST return `success`, `no-op`, `partial`, or `failure`, plus the selected list, deduplicated input count, completed changes, skipped items, provider-pending state where applicable, and safe next action.
- **FR-010**: Repeating an identical supported cohort request MUST NOT create a duplicate list and MUST identify records already in the requested state where provider evidence permits.
- **FR-011**: Removing list membership MUST NOT delete an underlying account or contact or modify fields unrelated to membership.
- **FR-012**: List membership changes MUST use Apollo's dedicated add/remove list operations and MUST NOT fall back to replacing a record's complete label collection.
- **FR-013**: Authorization, permission, validation, rate-limit, timeout, provider, and partial-result failures MUST return safe, actionable outcomes without secrets or unrelated customer data.
- **FR-014**: List flows MUST accept at most 100 supplied record IDs per execution unless a retrieved provider contract states a lower limit.
- **FR-015**: This feature MUST NOT create accounts or contacts, enrich records, enroll contacts into sequences, activate sequences, send messages, or modify non-membership fields as an undisclosed list-flow side effect.

### Key Entities

- **List Capability**: A modality-specific list action with a stable identifier, availability, provenance, contract, and side-effect classification.
- **List**: Apollo's saved grouping of records, distinguished by provider identity, exact normalized name, and modality.
- **Cohort Request**: A requested list name, modality, and bounded set of existing Apollo record IDs.
- **Membership Change**: An explicit request to add or remove one existing record from one list without changing the underlying record.
- **Execution Outcome**: A compact terminal result containing status, selected list, completed and skipped counts, safe evidence, and next action.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator can discover a list capability and retrieve its modality-specific contract in no more than two tool calls.
- **SC-002**: Every reviewed combination of modality and list action has exactly one availability state backed by public documentation or verified behavior.
- **SC-003**: Given a supported modality, valid list name, and up to 100 existing record IDs, the cohort flow returns the final list identity and completed/skipped counts in one execution attempt or reports an explicit provider-pending state.
- **SC-004**: Repeating an identical supported cohort request creates no duplicate list and reports `no-op` or identifies records already in the requested state.
- **SC-005**: Membership removal changes zero underlying account/contact fields and preserves all unrelated memberships.
- **SC-006**: Expected permission, validation, rate-limit, timeout, provider, partial, and unsupported-operation cases return an explicit safe outcome without secret disclosure.
- **SC-007**: Attempts to trigger enrichment, record creation, sequence actions, sending, or unrelated mutation through a list flow are denied without causing those side effects.

## Scope Boundaries

**In scope**:

- Account and contact list inspection.
- Documented or verified list creation and membership addition/removal.
- Exact-name-plus-modality list reuse.
- Idempotent, bounded cohort composition over existing record IDs.
- Dedicated membership handling, partial results, and provider-unavailable states.
- Registration through the permanent Code Mode catalogue and execution boundary from Feature 001.

**Out of scope**:

- Rebuilding the Code Mode runtime or remigrating the 38-capability baseline.
- Creating or enriching accounts or contacts as part of cohort composition.
- Sequence enrollment, activation, campaigns, messages, or outreach automation.
- Undocumented provider workarounds or generic raw API access.
- Selecting which records belong in a commercial cohort.
- Live Apollo mutations as part of specification or planning approval.

## Dependencies

- Feature 001 must provide the capability catalogue, contract retrieval, bounded execution, normalized outcome model, and three-tool public surface.
- The documented create, add-records, and remove-records operations for both account and contact modalities must be revalidated against Apollo's published OpenAPI specification during planning and implementation.

## Assumptions

- Existing account/contact IDs come from a separately approved research or selection process.
- Apollo's public API documents list creation and add/remove membership for both account and contact modalities as of 2026-08-04; later provider regressions or access restrictions must be reported rather than bypassed.
- Dedicated list-membership operations are preferred over whole-record label replacement for both modalities.
- Provider-pending operations are reported accurately rather than simulated as complete.
