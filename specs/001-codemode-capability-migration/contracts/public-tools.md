# Public MCP Tool Contracts

After the parity cutover, `tools/list` returns exactly `search`, `get`, and `execute`. All successful results include the same object in `structuredContent` and as serialized JSON in a text content block.

## `search`

Discovers executable capabilities, composed flows, and non-executable coverage entries without returning full schemas or examples.

### Input

| Field | Type | Required | Rules |
|---|---|---:|---|
| `query` | string | yes | 1–200 characters; matches canonical ID, alias, domain, title, and summary. |
| `kind` | enum | no | `all` (default), `capability`, `flow`, or `coverage`. |
| `availability` | enum | no | Optional exact availability filter. |
| `limit` | integer | no | 1–10, default 5. |

### Output

```json
{
  "query": "find people",
  "results": [
    {
      "id": "search_people",
      "kind": "capability",
      "domain": "people",
      "title": "Search People",
      "summary": "Search Apollo's people database with bounded filters.",
      "availability": "available",
      "effects": ["read_only"]
    }
  ],
  "truncated": false
}
```

Ranking is deterministic: exact canonical ID, exact alias, canonical/alias prefix, then normalized token overlap. Equal scores sort by canonical ID. Ambiguous exact aliases return all conflicting results and never silently choose one.

MCP annotations: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.

## `get`

Returns exactly one versioned capability, flow, or coverage contract.

### Input

| Field | Type | Required | Rules |
|---|---|---:|---|
| `id` | string | yes | Exact canonical ID returned by `search`; 1–200 characters. |

### Output

```json
{
  "contract": {
    "id": "search_people",
    "contractVersion": "<64-character SHA-256>",
    "kind": "capability",
    "domain": "people",
    "title": "Search People",
    "summary": "Search Apollo's people database with bounded filters.",
    "availability": "available",
    "effects": ["read_only"],
    "permissions": ["master_api_key"],
    "inputSchema": { "type": "object", "properties": {} },
    "outputContract": { "envelope": "capability-outcome/v1" },
    "safetyNotes": [],
    "examples": [
      {
        "title": "Find finance leaders",
        "input": { "person_titles": ["CFO"], "per_page": 10 },
        "code": "return await apollo.call(\"search_people\", { person_titles: [\"CFO\"], per_page: 10 });"
      }
    ],
    "provenance": [
      {
        "method": "POST",
        "path": "/mixed_people/api_search",
        "source": "https://docs.apollo.io/reference/people-api-search"
      }
    ]
  }
}
```

The `contract` object conforms to [capability-contract.schema.json](./capability-contract.schema.json). Unavailable entries include a reason, return no executable examples, and cannot be declared to `execute`. A `flow` contract additionally returns its ordered underlying `{id, contractVersion}` references, conservative aggregate effects, bounded template, and input schema. Executing the template declares the underlying capability references rather than granting dispatch authority to the flow ID.

MCP annotations: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.

## `execute`

Evaluates bounded JavaScript with least-authority access to explicitly declared, current capability contracts.

### Input

| Field | Type | Required | Rules |
|---|---|---:|---|
| `code` | string | yes | Async-function body, 1–16,384 UTF-8 bytes; 1,000 ms cumulative guest evaluation budget excluding host-call waits. |
| `contracts` | array | yes | 1–10 unique `{id, contractVersion}` pairs returned by `get`. |
| `acknowledgedEffects` | array | no | Unique effect tags explicitly accepted for this request. Empty by default. |

Each execution has a 30-second wall deadline, each provider call has at most 15 seconds and cannot
outlive the execution, and worker cleanup has 250 ms before forced termination. Arguments are limited
to 64 KiB per call, capability outcomes and the guest result to 256 KiB each, aggregate output to
512 KiB, and diagnostics to 8 KiB, all measured as UTF-8 serialized JSON where applicable.

Example:

```json
{
  "contracts": [
    {
      "id": "search_people",
      "contractVersion": "<version returned by get>"
    }
  ],
  "acknowledgedEffects": [],
  "code": "return await apollo.call(\"search_people\", { person_titles: [\"CFO\"], per_page: 10 });"
}
```

### Output

```json
{
  "executionId": "opaque-local-id",
  "status": "success",
  "result": {
    "status": "success",
    "capabilityId": "search_people",
    "data": {}
  },
  "calls": [
    {
      "callId": "call-1",
      "capabilityId": "search_people",
      "status": "success",
      "effects": ["read_only"]
    }
  ],
  "warnings": []
}
```

Top-level execution status is one of `success`, `partial`, `failure`, `denied`, `timed_out`, or `indeterminate`. Expected failure results set MCP `isError: true`; `partial` and `no_op` business outcomes do not automatically become protocol errors.

MCP annotations are deliberately conservative because the tool can dispatch mutations: `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true`. Annotations are hints only; the host dispatcher enforces all contracts, effects, and limits.

## Common error envelope

```json
{
  "status": "failure",
  "error": {
    "category": "validation",
    "code": "INVALID_CAPABILITY_INPUT",
    "message": "The input does not satisfy the retrieved capability contract.",
    "retryable": false,
    "retryAfterMs": null,
    "providerStatus": null,
    "providerRequestId": null,
    "nextAction": "Correct the named fields and execute again."
  }
}
```

Error text never includes an API key, request headers, raw provider body, stack trace, guest source, or unrelated Apollo record data.
