# Feature Specification: Apollo Code Mode List Flows

**Feature Branch**: `001-codemode-list-flows`
**Created**: 2026-08-04
**Status**: Draft
**Input**: Convert the Apollo MCP to a compact Code Mode surface and make Apollo list creation and cohort management easy for an operator.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Discover a safe Apollo capability (Priority: P1)

An operator needs to discover what the Apollo integration can do without loading dozens of tool schemas into every conversation. They can find a capability or named workflow, retrieve its compact contract and example, then decide whether to run it.

**Why this priority**: The three-tool interface is the feature's primary value. It reduces context overhead while keeping every available action discoverable and bounded.

**Independent Test**: From a fresh MCP connection, an operator can discover the list-management workflow, retrieve its contract, and confirm that the server presents exactly three public MCP tools.

**Acceptance Scenarios**:

1. **Given** a fresh MCP connection, **When** the operator inspects the available MCP tools, **Then** only `search`, `get`, and `execute` are exposed.
2. **Given** the operator searches for account-list cohort management, **When** matching capabilities exist, **Then** the result identifies the supported flow, its purpose, side-effect classification, and the identifier needed to retrieve its contract.
3. **Given** the operator has discovered a capability or flow, **When** they retrieve it, **Then** they receive a compact, formal input/output contract and safe example without secrets, unrelated account data, or the entire integration catalogue.

---

### User Story 2 - Create or reuse a cohort list and add existing records (Priority: P2)

An operator needs to place known existing accounts or contacts into a named Apollo cohort without manually making lists in the Apollo UI. They can run one explicit cohort flow that creates or reuses the appropriate list and adds the supplied record IDs.

**Why this priority**: This is the first revenue-operating loop: turning a reviewed account/contact cohort into a usable Apollo list without a manual admin task.

**Independent Test**: With a permitted Apollo test workspace and a supplied set of existing account or contact IDs, the operator can run the cohort flow once and receive a compact result showing the final list and record outcomes.

**Acceptance Scenarios**:

1. **Given** a unique requested list name, modality, and valid existing record IDs, **When** the operator explicitly executes the cohort flow, **Then** the list is created if needed and the supplied records are added to that list.
2. **Given** an existing list with the same requested name and modality, **When** the operator executes the cohort flow, **Then** that existing list is reused rather than a duplicate list being created.
3. **Given** duplicate record IDs in the request, **When** the flow executes, **Then** each supplied record is attempted at most once and the outcome reports the deduplicated input count.
4. **Given** no valid records remain after input validation and deduplication, **When** the flow executes, **Then** it makes no Apollo mutation and reports a `no-op` outcome.

---

### User Story 3 - Maintain an existing cohort safely (Priority: P3)

An operator needs to inspect lists and remove existing records from a named cohort without deleting the underlying Apollo accounts or contacts.

**Why this priority**: A cohort is only useful if it can be inspected and corrected safely before a later, separately approved contact or sequence workflow.

**Independent Test**: An operator can retrieve the available lists, remove selected record IDs from a named list, and verify that the records themselves remain available outside that list.

**Acceptance Scenarios**:

1. **Given** a permitted workspace, **When** the operator runs the documented list-inspection capability, **Then** the result returns lists and their modality in a compact, bounded form.
2. **Given** a named list and valid existing record IDs, **When** the operator explicitly executes the removal flow, **Then** only membership in that list is removed and the underlying accounts or contacts are not deleted.
3. **Given** Apollo accepts some requested records but rejects or cannot find others, **When** a list operation completes, **Then** the result reports `partial` with safe per-record summary information rather than claiming full success.

---

### Edge Cases

- The requested list name already exists for the other modality; the flow must not treat an account list and a contact list as interchangeable.
- Apollo permissions or API-key scopes do not allow list inspection, creation, addition, or removal; the result must state the required permission category without exposing credentials.
- Apollo returns an authorization, validation, rate-limit, timeout, or provider error; the result must be explicit and actionable without inventing a successful outcome.
- A capability name, flow identifier, operation, record ID, list name, modality, or execution input is malformed or unsupported; execution must fail before an unintended mutation.
- The supplied script attempts raw network access, filesystem access, process execution, credential inspection, an undocumented Apollo endpoint, or a capability outside the retrieved contract; it must be denied.
- A list API request completes asynchronously or partially; the result must identify that state and provide the safe next inspection action rather than implying completion.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The MCP MUST expose exactly three public tools named `search`, `get`, and `execute`; the prior direct Apollo tool catalogue MUST not remain exposed as public MCP tools.
- **FR-002**: `search` MUST support concise discovery of supported capabilities and named operator flows by plain-language intent or identifier, and MUST return only the minimum metadata needed to select one.
- **FR-003**: `get` MUST return a compact, formal contract for one supported capability or flow, including its identifier, intended use, required inputs, possible outcome states, side-effect classification, and a safe usage example.
- **FR-004**: `execute` MUST accept bounded JavaScript that can call only the allowlisted, typed Apollo capabilities made available by the Code Mode runtime.
- **FR-005**: The Code Mode runtime MUST deny raw HTTP access, arbitrary filesystem access, arbitrary process execution, credential inspection, and undocumented Apollo mutations.
- **FR-006**: The initial capability catalogue MUST include documented Apollo list operations for both `accounts` and `contacts`: inspect lists, create a list, add existing record IDs to named lists, and remove existing record IDs from named lists.
- **FR-007**: The catalogue MUST include a named cohort flow that creates or reuses one list by exact name and modality, deduplicates supplied existing record IDs, and adds the remaining records to the list.
- **FR-008**: The cohort flow MUST return one of `success`, `no-op`, `partial`, or `failure`, together with a compact summary of the selected list, deduplicated input count, completed changes, skipped items, and safe next action where applicable.
- **FR-009**: Every state-changing list action MUST be explicit in the retrieved contract and execution input; an operation must not create a list, add membership, or remove membership as an undisclosed side effect.
- **FR-010**: The integration MUST preserve existing Apollo records. Removing list membership MUST not delete an underlying account or contact, and the first feature MUST not modify account/contact fields beyond documented list membership operations.
- **FR-011**: Authorization, API-scope, validation, rate-limit, timeout, and provider failures MUST be returned as safe, actionable outcomes that do not reveal secrets, OAuth material, or unrelated account/contact data.
- **FR-012**: The first feature MUST exclude contact enrichment, account/contact creation, sequence enrolment, sequence activation, message sending, campaign management, credit-consuming actions, and generic raw API access.
- **FR-013**: The capability catalogue and execution boundary MUST be grounded only in documented Apollo API operations or separately verified live behaviour; unsupported operations MUST be absent or clearly marked unavailable.

### Key Entities

- **Capability**: A small, discoverable Apollo action with a stable identifier, concise purpose, input contract, outcome contract, and side-effect classification.
- **Operator Flow**: A named composition of supported capabilities that solves one bounded operational outcome, such as creating or reusing a cohort list and adding existing records.
- **List**: Apollo's saved grouping of records, identified by a unique name within one modality (`accounts` or `contacts`).
- **Cohort Request**: The operator's requested list name, modality, and supplied existing Apollo record IDs.
- **Execution Outcome**: The compact terminal state of an execution: `success`, `no-op`, `partial`, or `failure`, plus safe evidence and next action.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A fresh MCP client exposes exactly three Apollo MCP tool definitions and no legacy direct-operation definitions.
- **SC-002**: An operator can discover the named cohort flow and retrieve its contract in no more than two tool calls before execution.
- **SC-003**: Given a valid list name, modality, and up to 100 supplied existing record IDs, the cohort flow returns a terminal outcome with the final list identity and a completed/skipped count in one execution attempt or an explicit provider-pending state.
- **SC-004**: Repeating an identical cohort request produces no duplicate list and reports either `no-op` or a result that identifies which records were already in the requested state.
- **SC-005**: Attempts to invoke excluded actions or unallowlisted execution capabilities are denied without creating, enriching, enrolling, sending to, or otherwise modifying Apollo records.
- **SC-006**: All expected permission-denied, validation, and partial-result cases produce a safe outcome that names the next operator action without exposing a secret or unrelated record data.

## Scope Boundaries

**In scope**:

- Three-tool Apollo Code Mode surface: `search`, `get`, and `execute`.
- Compact discovery and contract retrieval for allowlisted capabilities and flows.
- Bounded execution over documented Apollo list operations.
- Account and contact list inspection, creation, membership addition, membership removal, and the create-or-reuse cohort flow.
- Safe, explicit terminal outcome reporting.

**Out of scope**:

- Any direct public MCP tool beyond the three Code Mode tools.
- Enrichment, contact/account creation, sequence or campaign actions, email sending, HubSpot mutation, and outreach automation.
- A generic REST client, arbitrary HTTP passthrough, or unbounded code execution.
- Migration of historic Apollo cohorts or assumptions about legacy labels, stages, or sequence data.
- Live Apollo cohort creation as part of this feature's specification or implementation approval.

## Assumptions

- The Apollo workspace has a suitable API key or equivalent authorization for the documented list operations before an operator attempts a state-changing list flow.
- Apollo's documented lists API continues to represent lists as labels and requires exact list-name-plus-modality handling.
- Existing account/contact IDs are supplied by a separately approved research or selection process; this feature does not decide who belongs in a commercial cohort.
- The Code Mode execution environment will be isolated and will expose only the allowlisted capability catalogue; its technical runtime design is a planning-stage concern.
- Large or asynchronous provider responses may require a follow-up inspection capability; the first feature must report that state accurately rather than simulate a completed result.
