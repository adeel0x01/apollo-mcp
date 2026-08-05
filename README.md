# apollo-mcp

A Code Mode MCP server for [Apollo.io](https://www.apollo.io). It keeps a compact, permanent three-tool surface while exposing versioned contracts for people, organizations, contacts, accounts, sequences, deals, tasks, administration, and labels/lists.

The public MCP tools are:

| Tool | Purpose |
|---|---|
| `search` | Discover available capabilities, named flows, and documented coverage entries. |
| `get` | Retrieve one current contract, including schema, effects, safety notes, provenance, and examples. |
| `execute` | Run bounded JavaScript with access only to the contracts declared in that request. |

Existing Apollo operations are capabilities behind this surface, including all 38 operations shipped before the Code Mode migration. New Apollo coverage can be added without adding more public MCP tools.

## Requirements

- Node.js 22 or newer.
- An Apollo API key. Some capabilities require a [Master API Key](https://docs.apollo.io/docs/create-api-key).
- Apollo permissions and credits appropriate for the requested operation.

Enrichment can consume credits. Sequence operations can send messages. Contact, account, deal, task, and sequence operations can change Apollo state. Retrieve and review a capability contract before execution.

## Configure an MCP client

Get a key from **Settings → Integrations → Apollo API**, then configure a stdio server.

### Claude Desktop

Add this to `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS or `%APPDATA%\Claude\claude_desktop_config.json` on Windows:

```json
{
  "mcpServers": {
    "apollo": {
      "command": "npx",
      "args": ["-y", "apollo-mcp"],
      "env": {
        "APOLLO_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

On Windows, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "apollo-mcp"]` if the client cannot launch `npx` directly.

### Claude Code

```bash
claude mcp add --transport stdio --env APOLLO_API_KEY=your-key apollo -- npx -y apollo-mcp
```

### VS Code

```json
{
  "mcp": {
    "servers": {
      "apollo": {
        "type": "stdio",
        "command": "npx",
        "args": ["-y", "apollo-mcp"],
        "env": {
          "APOLLO_API_KEY": "your-api-key-here"
        }
      }
    }
  }
}
```

## The Code Mode journey

### 1. Search

Start with intent or a legacy tool name. Search results are compact and include effect tags without returning every schema.

```json
{
  "query": "search_people",
  "kind": "capability",
  "limit": 5
}
```

The result identifies `search_people`, its availability, and effects such as `read_only`. Search can also filter `kind` to `flow` or `coverage`. Coverage entries explain documented Apollo operations that are deferred, provider-unavailable, or restricted; they are not executable contracts.

### 2. Get

Retrieve exactly one result by its canonical ID:

```json
{
  "id": "search_people"
}
```

The returned contract contains a 64-character `contractVersion`, JSON input schema, effects, required permission category, safety notes, provider provenance, output envelope, and placeholder-only examples. Contract versions are content-derived: search and get again if execution reports that a saved version is stale.

### 3. Execute

Copy the ID and current version from `get`, then declare only the capabilities the program may call:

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

Guest code receives only `apollo.call(id, arguments)`. It cannot use raw network access, filesystem APIs, environment variables, processes, credentials, or undeclared capabilities. Each request runs in a fresh bounded QuickJS/WASM context inside a worker; the Node.js host validates every call again and constructs the curated Apollo request.

## Effect acknowledgements

Read-only calls need no acknowledgement. Declare every non-read-only effect returned by the current contracts:

| Effect | Meaning |
|---|---|
| `state_changing` | Creates, updates, activates, deactivates, or otherwise changes Apollo state. |
| `credit_consuming` | May consume Apollo enrichment or similar credits. |
| `outbound` | May communicate externally, such as activating or advancing sequence delivery. |
| `destructive` | Can replace or remove existing state. |

For example, an execution using `activate_sequence` must acknowledge both `state_changing` and `outbound`:

```json
{
  "acknowledgedEffects": ["state_changing", "outbound"]
}
```

Acknowledgements grant no additional capability. The request can call only its declared current contracts, and input-dependent effects are checked again immediately before dispatch.

## Named flows

A named flow is a discoverable composition behind the same three tools. Search with `{"query":"<intent>","kind":"flow"}`, retrieve the flow with `get`, then execute its bounded template using the ordered underlying contract references it returns.

Flows do not create a fourth tool and do not gain their own provider authority. Their templates can call only the underlying capability IDs declared in the execution request, and their required acknowledgements are the conservative union of those capabilities' effects.

## Apollo labels and lists

Apollo models UI lists as labels. The current capability set can inspect labels, filter contact/account records by label, preserve contact labels with read-merge-write append behavior, and apply labels during supported create/bulk-create operations.

Apollo's public interface does not currently provide every desired existing-record list mutation—particularly clean account-label addition after account creation. Unsupported operations are reported explicitly rather than emulated through undocumented endpoints.

The next list/cohort feature will add verified list creation and membership capabilities and reusable cohort flows on top of Code Mode. It will still use `search`, `get`, and `execute`; provider-unavailable operations will remain visible as non-executable coverage entries.

## Outcomes and mutation ambiguity

Capability outcomes distinguish `success`, `no_op`, `partial`, `failure`, `denied`, `unavailable`, and `indeterminate` where applicable. Errors are normalized and never intentionally include API keys, headers, raw provider bodies, stack traces, guest source, or unrelated Apollo records.

If a state-changing request was sent but cancellation or timeout prevented a definitive response, the result is `indeterminate`. Inspect the affected Apollo record before retrying. See [SECURITY.md](SECURITY.md) for the complete threat model and execution ceilings.

## Development

```bash
npm ci
npm run build
npm test
npm run test:performance
npm run coverage:validate
npm pack --dry-run
```

Automated tests use recording gateways and placeholder credentials; they do not make live Apollo mutations. Refreshing the committed public-API coverage snapshot is a separate, explicitly networked maintainer action:

```bash
npm run coverage:refresh
git diff -- coverage tests/fixtures/apollo-openapi-operations.json
```

Run the server locally after building:

```bash
APOLLO_API_KEY=your-key node dist/index.js
```

All diagnostics must go to stderr because stdout is the MCP protocol channel.

## License

MIT
