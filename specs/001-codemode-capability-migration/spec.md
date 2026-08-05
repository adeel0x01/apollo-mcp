# Feature Specification: Apollo Code Mode Capability Migration

**Feature Branch**: `001-codemode-list-flows`
**Created**: 2026-08-04
**Status**: Draft
**Input**: Replace the existing Apollo MCP's broad public tool surface with a real Code Mode interface while preserving and improving every capability already shipped.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Discover any existing Apollo capability through a compact surface (Priority: P1)

An operator needs one compact Apollo integration rather than dozens of public tool definitions. They can search for any capability already provided by the Apollo MCP, retrieve its contract and examples, and understand its side effects before deciding whether to run it.

**Why this priority**: Code Mode is valuable only if it reduces context overhead without making the existing integration less capable.

**Independent Test**: From an isolated in-memory Code Mode server with a non-operational `execute` stub, an operator can inspect exactly three public tools, find every capability in the Existing Capability Baseline by its current tool name or plain-language intent, and retrieve one compact contract at a time without changing the production surface.

**Acceptance Scenarios**:

1. **Given** an isolated Code Mode server, **When** the operator inspects available MCP tools, **Then** only `search`, `get`, and `execute` are exposed by that server while the production MCP remains unchanged until User Story 2 passes.
2. **Given** any tool name in the Existing Capability Baseline, **When** the operator searches for that name or its purpose, **Then** the corresponding capability is returned with its stable identifier, purpose, side-effect classification, and availability.
3. **Given** a discovered capability, **When** the operator retrieves it, **Then** they receive a compact formal input/output contract, outcome states, safety notes, and examples without receiving secrets, unrelated customer data, or the entire catalogue.
4. **Given** an Apollo operation not yet implemented by the integration, **When** the operator inspects coverage, **Then** its status is distinguishable as deferred, unavailable through Apollo's public interface, or intentionally restricted rather than silently missing.

---

### User Story 2 - Run every existing Apollo operation through Code Mode (Priority: P1)

An operator who already relies on the Apollo MCP needs every shipped operation to remain usable after the interface changes. They can execute the same business outcome through Code Mode, while benefiting from clearer contracts, safer validation, compact results, and actionable failures where improvements are possible.

**Why this priority**: The migration is not a fresh start. Capability parity is a release gate, and reducing the public tool count must not reduce what operators can accomplish.

**Independent Test**: Each capability and each representative workflow in the compatibility baselines can be invoked through `execute` against a controlled client and demonstrates equivalent operator-visible behavior, ordered provider interactions, and side-effect boundaries to the current direct tools.

**Acceptance Scenarios**:

1. **Given** a valid request supported by an existing direct tool, **When** the equivalent Code Mode capability is executed, **Then** it reaches the same Apollo operation and preserves the supported business outcome.
2. **Given** an existing operation with validation, pagination, error-reporting, output-size, or overwrite-safety weaknesses, **When** it is migrated, **Then** its Code Mode contract may improve those behaviors without removing a supported operator use case.
3. **Given** a state-changing, credit-consuming, destructive, or outbound capability, **When** its contract is retrieved and executed, **Then** the side effect is explicit, narrowly scoped, and subject to the same or stronger safety boundary as before.
4. **Given** one or more baseline capabilities have not passed parity verification, **When** release readiness is assessed, **Then** the existing direct-tool surface remains available and the three-tool-only cutover does not occur.
5. **Given** a representative workflow containing multiple existing operations, **When** it is expressed as one bounded execution, **Then** its ordered outcomes remain achievable with the union of required effects explicitly acknowledged.

---

### User Story 3 - Extend Apollo coverage without expanding the public surface (Priority: P2)

An integration maintainer needs a measurable path from the shipped baseline toward every documented Apollo capability. They can see which operations are available, deferred, provider-unavailable, or intentionally restricted and can add later capabilities without creating more public MCP tools.

**Why this priority**: Complete Apollo coverage is a product program, not a credible single feature, and it needs a durable expansion mechanism and visible backlog.

**Independent Test**: A reviewed Apollo operation inventory assigns exactly one coverage state to each documented operation and a newly defined future capability can fit the same discovery, contract, and execution model without changing the three public tool names.

**Acceptance Scenarios**:

1. **Given** the reviewed set of Apollo public operations, **When** coverage is inspected, **Then** each operation has one status and a concise reason.
2. **Given** a later feature adds a documented Apollo operation, **When** it is registered, **Then** it becomes discoverable and executable without adding a fourth public MCP tool.
3. **Given** an operation lacks documented or verified provider support, **When** coverage is inspected or execution is attempted, **Then** the integration reports it as unavailable and does not invent support.
4. **Given** a named flow composed from available capabilities, **When** it is searched, retrieved, and executed, **Then** it uses the same three public tools and cannot gain authority beyond its declared underlying contracts.

### Edge Cases

- A current tool name is ambiguous, renamed internally, or overlaps another search term; the current name must still resolve to one stable capability or an explicit ambiguity result.
- A migrated capability needs a contract correction because the current tool is inaccurate; the correction must be documented and must not silently broaden side effects.
- Apollo permissions or API-key scopes do not allow an operation; the result must state the required permission category without exposing credentials.
- Apollo returns an authorization, validation, rate-limit, timeout, asynchronous, partial, or provider error; the result must remain explicit and must not invent completion.
- A capability identifier, operation, record ID, or execution input is malformed or unsupported; execution must fail before an unintended mutation.
- Supplied code attempts raw network access, filesystem access, process execution, credential inspection, an undocumented Apollo operation, or an unallowlisted capability; it must be denied.
- A capability consumes credits, sends messages, activates a sequence, or creates or changes CRM data; its contract and execution request must make that effect explicit.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: After the capability-parity cutover gate passes, the MCP MUST expose exactly three public tools named `search`, `get`, and `execute`; the current direct Apollo tools MUST then cease to be public MCP definitions.
- **FR-002**: `search` MUST discover supported capabilities and named operator flows by plain-language intent, stable identifier, or current direct-tool name, returning only the metadata needed to select a result.
- **FR-003**: `get` MUST return a compact formal contract for one capability or flow, including intended use, inputs, outputs, outcome states, side-effect classification, availability, safety constraints, and safe examples.
- **FR-004**: `execute` MUST accept bounded code that can call only allowlisted, typed Apollo capabilities made available by the Code Mode environment; all source, contract, call, time, memory, concurrency, message, result, and cleanup ceilings MUST be fixed, documented, and mechanically tested.
- **FR-005**: The execution boundary MUST deny raw network access, arbitrary filesystem access, process execution, credential inspection, and calls outside retrieved and allowlisted Apollo capability contracts.
- **FR-006**: Every capability in the Existing Capability Baseline MUST remain discoverable and executable through Code Mode; reducing the public surface from 38 tools to three MUST NOT reduce supported operator outcomes.
- **FR-007**: Each current direct-tool name MUST remain a searchable compatibility identifier for its migrated capability, even if its contract, implementation, examples, or displayed title are improved.
- **FR-008**: A migrated capability MAY improve validation, result compactness, pagination, error classification, overwrite protection, naming, and safety guidance, but MUST preserve its legitimate business purpose and MUST NOT silently broaden side effects.
- **FR-009**: The current direct tools MUST NOT be withdrawn until all baseline capabilities pass discovery, contract, execution, and side-effect parity verification through the three-tool surface.
- **FR-010**: Every capability MUST be classified as read-only, state-changing, credit-consuming, destructive, outbound, or a combination thereof, and contracts for non-read-only operations MUST make operator intent explicit.
- **FR-011**: Authorization, permission, validation, rate-limit, timeout, provider, and partial-result failures MUST return safe, actionable outcomes without secrets, authentication material, or unrelated account/contact data.
- **FR-012**: Existing high-risk and credit-consuming capabilities—including enrichment, record mutation, sequence enrollment or activation, and task or deal creation—MUST remain available after migration, but MUST be explicit, narrowly contracted, and protected by the Code Mode execution boundary.
- **FR-013**: The integration MUST maintain a coverage inventory for Apollo's documented public operations, classifying each as available, deferred, unavailable through the provider, or intentionally restricted.
- **FR-014**: The Code Mode catalogue and contract model MUST support later documented Apollo capabilities and named composed operator flows without adding new public MCP tool definitions; a flow MUST declare its underlying contracts, aggregate effects, bounded executable template, and availability, and MUST receive no authority beyond those contracts.
- **FR-015**: All provider capabilities MUST be grounded in Apollo's public documentation or separately verified live behavior; unsupported operations MUST not be presented as successful or available.

### Existing Capability Baseline

The following 38 currently shipped direct tools form the minimum compatibility baseline for Code Mode cutover:

| Domain | Required compatibility identifiers |
|---|---|
| People | `search_people`, `enrich_person`, `bulk_enrich_people` |
| Organizations | `search_organizations`, `enrich_organization`, `get_organization`, `get_organization_job_postings` |
| Contacts | `search_contacts`, `get_contact`, `create_contact`, `update_contact`, `bulk_create_contacts`, `append_contact_labels`, `list_contact_stages` |
| Accounts | `search_accounts`, `get_account`, `create_account`, `update_account`, `bulk_create_accounts`, `list_account_stages` |
| Sequences | `search_sequences`, `add_contacts_to_sequence`, `update_contact_sequence_status`, `get_sequence_email_stats`, `activate_sequence`, `deactivate_sequence` |
| Deals | `list_deals`, `get_deal`, `create_deal`, `update_deal`, `list_deal_stages` |
| Tasks | `search_tasks`, `create_tasks` |
| Administration | `get_users`, `get_email_accounts`, `get_api_usage`, `get_custom_fields` |
| Labels / Lists | `list_labels` |

### Representative Workflow Baseline

The following nine offline workflows form the minimum composition-level compatibility suite. They
use placeholder inputs and a recording provider gateway; no test performs a live Apollo mutation.

| Workflow | Required ordered capability outcomes |
|---|---|
| Person prospecting | `search_people` → `enrich_person` |
| Organization research | `search_organizations` → `get_organization` → `get_organization_job_postings` |
| Contact stewardship | `search_contacts` → `get_contact` → `append_contact_labels` → `update_contact` |
| Account stewardship | `search_accounts` → `get_account` → `update_account` |
| Sequence onboarding | `search_sequences` → `add_contacts_to_sequence` → `update_contact_sequence_status` |
| Sequence control | `activate_sequence` → `get_sequence_email_stats` → `deactivate_sequence` |
| Deal lifecycle | `list_deals` → `get_deal` → `update_deal` |
| Task follow-up | `search_tasks` → `create_tasks` |
| Administration discovery | `get_users` → `get_email_accounts` → `get_api_usage` → `get_custom_fields` → `list_labels` |

The fixtures MUST verify ordered provider transcripts, data handoff between steps where applicable,
effect aggregation, explicit acknowledgement, early stop after a failed step, and zero additional
provider calls after denial or cancellation. This baseline proves composition mechanics; it does not
claim that every possible ordering of the 38 capabilities is a separately supported named workflow.

### Key Entities

- **Capability**: A discoverable Apollo operation with a stable identifier, aliases, purpose, contract, availability, provenance, and side-effect classification.
- **Capability Baseline**: The fixed set of existing operator outcomes that must survive the Code Mode migration before cutover.
- **Coverage Inventory**: A map of Apollo's documented operations to available, deferred, provider-unavailable, or intentionally restricted status.
- **Operator Flow**: A named composition of supported capabilities that produces one bounded operational outcome.
- **Execution Outcome**: A compact terminal result containing status, safe evidence, and an appropriate next action.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After cutover, a fresh MCP client exposes exactly three Apollo tool definitions and no direct legacy-operation definitions.
- **SC-002**: All 38 baseline capability identifiers are discoverable, retrievable, and executable through the three-tool surface before the direct tools are withdrawn.
- **SC-003**: Parity verification demonstrates that 100% of baseline capabilities preserve their supported operator outcomes and do not broaden their side effects.
- **SC-004**: An operator can discover any baseline capability and retrieve its contract in no more than two tool calls before execution.
- **SC-005**: Expected authorization, validation, rate-limit, timeout, provider, and partial-result cases produce explicit safe outcomes without secret disclosure.
- **SC-006**: Attempts to access raw network, filesystem, process, credentials, or unallowlisted capabilities are denied without causing an Apollo mutation.
- **SC-007**: Every Apollo operation in the reviewed public documentation set has exactly one recorded coverage status.
- **SC-008**: All nine workflows in the Representative Workflow Baseline reproduce their ordered supported outcomes through one bounded Code Mode execution, with zero unacknowledged side effects and zero live provider mutations in automated verification.

## Scope Boundaries

**In scope**:

- The permanent three-tool Code Mode surface: `search`, `get`, and `execute`.
- Migration and parity verification of all 38 currently shipped capabilities.
- Contract and safety improvements that preserve existing operator outcomes.
- Compact discovery, formal contract retrieval, bounded execution, and normalized outcomes.
- A complete coverage inventory for Apollo's documented public operations.
- An atomic cutover gate that prevents withdrawal of direct tools before parity is demonstrated.

**Out of scope**:

- New list creation, membership mutation, or cohort flows; these are Feature 002.
- Implementing every documented Apollo operation that is not already in the baseline.
- Undocumented provider mutations or claims of parity with Apollo UI features that have no public or verified interface.
- Live Apollo mutations as part of specification or planning approval.
- Adding public MCP tools beyond `search`, `get`, and `execute` after cutover.

## Product Direction and Delivery Boundary

The product destination is a real Code Mode Apollo integration capable of safely performing every operation exposed by Apollo's documented public interfaces, including high-risk operations when explicitly requested and properly authorized. That destination is larger than this feature.

This feature establishes the permanent three-tool interface, preserves and improves the shipped capability baseline, and creates the coverage inventory used to plan subsequent expansion. Feature 002 adds list and cohort workflows behind the same surface. Later features add deferred Apollo domains or workflows without restarting the integration or changing its public tool model.

## Assumptions

- The current 38 direct tools are the authoritative shipped compatibility baseline at the time of specification.
- Compatibility concerns operator outcomes and side-effect boundaries; Code Mode does not need to reproduce direct-tool wire schemas or verbose provider responses exactly.
- Existing Apollo client behavior and schemas may be reused, corrected, or wrapped during migration rather than rewritten without evidence.
- The Apollo workspace has appropriate authorization before an operator attempts a protected operation.
- Existing high-risk capabilities remain part of the product, subject to explicit contracts and stronger execution safeguards rather than blanket removal.
- Complete Apollo coverage means complete coverage of documented or separately verified provider operations, not unsupported parity with every Apollo UI interaction.
