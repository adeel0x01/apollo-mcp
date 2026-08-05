# Security policy

## Supported versions

Security fixes are applied to the latest published `apollo-mcp` release. Upgrade to the latest version before reporting a problem that may already have been corrected.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability, exposed credential, sandbox escape, or cross-record data disclosure. Use **Report a vulnerability** in the Security tab of the canonical GitHub repository so maintainers can investigate privately. If private vulnerability reporting is unavailable, contact the repository owner through a private channel before sharing reproduction details.

Include the affected version and platform, the smallest safe reproduction, expected and observed behavior, and whether an Apollo request may have been sent. Remove API keys, access tokens, customer records, email addresses, guest source containing private data, raw provider responses, and request headers. Maintainers will coordinate disclosure and remediation after reproducing and assessing the report.

If a real Apollo credential was exposed, revoke or rotate it immediately. Do not wait for package triage.

## Threat model and trust assumptions

`apollo-mcp` is a local stdio server for an operator-controlled MCP host. Code submitted to `execute` is treated as untrusted and is constrained, but the host process, installed package, Node.js runtime, operating-system account, MCP client, and npm dependency graph remain trusted. The sandbox is not presented as a hostile multi-tenant isolation boundary. Operators should run the server with the least-privileged Apollo key that supports their intended capabilities and should not share one server process between mutually untrusted users.

The API key exists only in the Node.js host. It is never placed in worker data or the QuickJS heap. Guest code receives one frozen function:

```text
apollo.call(capabilityId, arguments)
```

The guest receives no `fetch`, `XMLHttpRequest`, `process`, environment, filesystem, module loader, timer, console, Apollo client, registry, URL, method, path, header, or credential authority. Every capability call is revalidated and authorized in the parent process against the request's declared current contracts. Provider traffic can only be constructed by curated host-side capability handlers.

QuickJS/WASM runs inside a worker thread, and every execution receives a fresh runtime and context. QuickJS Emscripten is pre-1.0 and has not received a formal security audit, so it is not the only control. Contract allowlists, host-side Zod validation, explicit effect acknowledgement, JSON-only messages, quotas, QuickJS limits, parent deadlines, abort controllers, worker termination, sanitized errors, and recording-gateway denial tests are independent defenses.

## Fixed execution ceilings

Guest input cannot raise these limits:

| Boundary | Ceiling |
|---|---:|
| Guest source | 16 KiB UTF-8 |
| Declared contracts | 10 unique current contracts |
| Capability calls | 25 total |
| Concurrent reads | 4 |
| Concurrent mutations | 1 |
| QuickJS heap | 32 MiB |
| QuickJS stack | 1 MiB |
| Guest evaluation | 1,000 ms cumulative, excluding host-call waits |
| Overall execution | 30,000 ms |
| Provider call | 15,000 ms or remaining execution time, whichever is lower |
| Worker cleanup grace | 250 ms before forced termination |
| One call's arguments | 64 KiB canonical JSON |
| One capability outcome | 256 KiB canonical JSON |
| Guest final result | 256 KiB canonical JSON |
| Aggregate execution output | 512 KiB canonical JSON |
| Diagnostics | 8 KiB UTF-8 |

Unknown worker messages, undeclared capabilities, stale contract versions, missing effect acknowledgements, malformed JSON, and oversized inputs are denied before provider dispatch. Mutation calls are serialized. Provider errors and guest failures are normalized without returning raw bodies, headers, stack traces, credentials, submitted PII, or guest source.

## Cancellation and mutation ambiguity

Cancellation prevents new calls, aborts outstanding provider requests, asks the guest to stop, disposes the QuickJS runtime, and terminates an unresponsive worker after the cleanup grace period. An aborted read can be reported as failed or timed out.

Aborting a request does not prove Apollo rolled back a mutation. If a state-changing request was sent but no definitive provider response arrived, the result is `indeterminate`. Reconcile the named Apollo record or operation before retrying. Never blindly retry an indeterminate mutation unless the retrieved capability contract explicitly establishes safe idempotency.

## Operational guidance

- Grant only the Apollo scopes required for the intended workflows. Master API keys broaden impact.
- Review the effects returned by `search` and `get`; acknowledge `state_changing`, `credit_consuming`, `outbound`, and `destructive` only when intended.
- Keep Node.js and this package current, and review npm audit findings in the context of the stdio deployment.
- Treat package installation, dependency replacement, MCP-host compromise, and operating-system compromise as outside the guest sandbox boundary.
- Keep all diagnostics on stderr. Stdout is exclusively the MCP protocol channel.
