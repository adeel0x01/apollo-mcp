# Baseline Capability Parity Contract

The cutover gate covers the following 38 canonical IDs. Provider operations record the current shipped behavior; implementation must audit them against the pinned Apollo OpenAPI snapshot and document any corrective compatibility change.

| Capability ID | Provider operation(s) | Conservative effects |
|---|---|---|
| `search_people` | `POST /mixed_people/api_search` | `read_only` |
| `enrich_person` | `POST /people/match` | `read_only`, `credit_consuming`; input may add `outbound` |
| `bulk_enrich_people` | `POST /people/bulk_match` | `read_only`, `credit_consuming` |
| `search_organizations` | `POST /mixed_companies/search` | `read_only` |
| `enrich_organization` | `GET /organizations/enrich` | `read_only`, `credit_consuming` |
| `get_organization` | `GET /organizations/:id` | `read_only` |
| `get_organization_job_postings` | `GET /organizations/:id/job_postings` | `read_only` |
| `search_contacts` | `POST /contacts/search` | `read_only` |
| `get_contact` | `GET /contacts/:id` | `read_only` |
| `create_contact` | `POST /contacts` | `state_changing` |
| `update_contact` | `PATCH /contacts/:id` | `state_changing`; label replacement adds `destructive` |
| `bulk_create_contacts` | `POST /contacts/bulk_create` | `state_changing` |
| `append_contact_labels` | `GET /contacts/:id`, then `PATCH /contacts/:id` | `state_changing` |
| `list_contact_stages` | `GET /contact_stages` | `read_only` |
| `search_accounts` | `POST /accounts/search` | `read_only` |
| `get_account` | `GET /accounts/:id` | `read_only` |
| `create_account` | `POST /accounts` | `state_changing` |
| `update_account` | `PATCH /accounts/:id` | `state_changing` |
| `bulk_create_accounts` | `POST /accounts/bulk_create` | `state_changing` |
| `list_account_stages` | `GET /account_stages` | `read_only` |
| `search_sequences` | `POST /emailer_campaigns/search` | `read_only` |
| `add_contacts_to_sequence` | `POST /emailer_campaigns/:id/add_contact_ids` | `state_changing`, `outbound` |
| `update_contact_sequence_status` | `POST /emailer_campaigns/:id/update_contact_status` | `state_changing`; activating/resuming adds `outbound` |
| `get_sequence_email_stats` | `GET /emailer_campaigns/:id/email_stats` | `read_only` |
| `activate_sequence` | `POST /emailer_campaigns/:id/approve` | `state_changing`, `outbound` |
| `deactivate_sequence` | `POST /emailer_campaigns/:id/abort` | `state_changing` |
| `list_deals` | `GET /opportunities/search` | `read_only` |
| `get_deal` | `GET /opportunities/:id` | `read_only` |
| `create_deal` | `POST /opportunities` | `state_changing` |
| `update_deal` | `PATCH /opportunities/:id` | `state_changing` |
| `list_deal_stages` | `GET /opportunity_stages` | `read_only` |
| `search_tasks` | `POST /tasks/search` | `read_only` |
| `create_tasks` | `POST /tasks/bulk_create` | `state_changing` |
| `get_users` | `GET /users/search` | `read_only` |
| `get_email_accounts` | `GET /email_accounts` | `read_only` |
| `get_api_usage` | `POST /usage_stats/api_usage_stats` | `read_only` |
| `get_custom_fields` | `GET /fields` | `read_only` |
| `list_labels` | `GET /labels`, optional local modality filter | `read_only` |

## Per-row fixture requirements

Every ID has exactly one parity fixture containing:

- Representative valid input with placeholder data.
- Expected ordered gateway transcript: method, path, query, and body.
- Canned provider response(s).
- Expected resolved effects and permission category.
- Expected capability outcome status and representative data.
- Invalid inputs that must produce no gateway call.
- Default values and local transformations.

The fixture suite must specifically preserve:

- GET array query serialization as `key[]`.
- `search_accounts` mapping from `q_keywords` to Apollo's documented account-name field.
- Contact label read/merge/write behavior without losing existing labels.
- Client-side label modality filtering.
- ID placement only in curated path segments.
- Master-key and credit/outbound warnings.

## Cutover assertions

The direct public tools can be removed only when all assertions pass:

1. Registry IDs equal this 38-ID set with no missing or additional baseline entry.
2. Exact-ID `search` finds every baseline capability.
3. `get` returns a current contract with effects, permissions, provenance, and a safe example for every ID.
4. Code Mode and the characterization/legacy adapter produce equivalent gateway transcripts for every valid fixture.
5. Code Mode preserves each supported business outcome and never classifies a narrower effect than the baseline fixture.
6. Invalid input, denied effects, sandbox escape attempts, and stale contracts produce zero provider calls.
7. After the atomic production switch, MCP `tools/list` equals exactly `execute`, `get`, and `search`.

Exact MCP text formatting and raw wire-schema identity are not parity requirements. Corrected provider paths or fields are allowed when backed by Apollo documentation, recorded in the fixture review, and do not remove the operator outcome.

## Representative workflow assertions

The nine workflows listed in `spec.md` each have one offline fixture. The workflow gate verifies:

1. One bounded `execute` request declares every underlying current capability contract.
2. Calls occur in the specified order and may pass bounded data from one successful result to the next.
3. The required acknowledgements equal the conservative union of effects that the workflow can cause.
4. A denied, failed, timed-out, or cancelled step prevents all later provider calls unless the fixture
   explicitly defines a safe read-only recovery branch.
5. The ordered recording-gateway transcript and terminal outcomes match the fixture.
6. No fixture reads a real credential, calls the live provider, or weakens any per-capability parity row.
