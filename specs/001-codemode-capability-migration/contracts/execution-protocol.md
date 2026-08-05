# Bounded Execution Protocol

## Guest API

Guest source is evaluated as the body of one async function and receives one frozen endowment:

```text
apollo.call(capabilityId, arguments) → Promise<CapabilityOutcome>
```

There is no `fetch`, `XMLHttpRequest`, `process`, `require`, dynamic import loader, filesystem, environment, timer, console, Apollo client, registry, or credential endowment. The guest may use powerless JavaScript values and return a JSON-compatible result.

## Preflight

Before a worker starts, the host:

1. Validates source bytes, contract count, uniqueness, and acknowledgement values.
2. Resolves every contract ID against the immutable catalogue.
3. Rejects unavailable entries and stale contract versions.
4. Builds an immutable execution allowlist containing only the declared IDs.
5. Allocates execution quotas and a parent-owned wall deadline.
6. Starts a fixed worker module with no credential or Apollo client in worker data.

Preflight rejection makes zero provider calls.

## Host/worker messages

All messages are discriminated JSON-compatible records. Unknown fields or message types terminate the execution as a sandbox protocol error.

### Host → worker

- `start`: execution ID, source, declared capability IDs, guest memory/stack/CPU limits.
- `call_result`: call ID and safe `CapabilityOutcome`.
- `cancel`: reason (`deadline`, `client_abort`, `protocol_error`, or `host_shutdown`).

### Worker → host

- `ready`: QuickJS runtime and context initialized.
- `call`: execution ID, monotonically assigned call ID, capability ID, arguments.
- `finish`: JSON-compatible guest return value.
- `guest_error`: sanitized syntax/runtime category without stack or source echo.

## Capability call dispatch

For each `call`, the parent repeats—not trusts—the security checks:

1. Execution is still `running` and within quotas.
2. Capability ID is in the declared contract allowlist.
3. Contract version is still current.
4. Arguments cross the structured-clone boundary and satisfy the capability's Zod schema.
5. Input-dependent effects are resolved.
6. Every non-read-only effect is acknowledged.
7. Concurrency and mutation-serialization limits permit dispatch.
8. The injected `ApolloGateway` receives only the capability handler's curated request.

The worker cannot provide a method, path, URL, headers, or API key to the gateway.

## Limits

| Limit | Initial ceiling | Enforcement layer |
|---|---:|---|
| Guest source | 16 KiB | preflight |
| Declared contracts | 10 | preflight |
| Total capability calls | 25 | parent broker |
| Concurrent read calls | 4 | parent broker |
| Concurrent mutations | 1 | parent broker |
| QuickJS heap | 32 MiB | QuickJS runtime |
| QuickJS stack | 1 MiB | QuickJS runtime |
| Guest evaluation | 1,000 ms cumulative, excluding waits for host capability calls | QuickJS interrupt handler and monotonic timing around entry/pump slices |
| Overall execution | 30,000 ms | parent timer + worker termination |
| Provider call | 15,000 ms or remaining execution time, whichever is lower | parent `AbortController` |
| Worker cleanup grace | 250 ms | parent timer + forced worker termination |
| One call's arguments | 64 KiB serialized JSON | worker and parent message validation |
| One capability outcome | 256 KiB serialized JSON | parent outcome sanitizer |
| Guest final result | 256 KiB serialized JSON | worker boundary |
| Aggregate execution output | 512 KiB serialized JSON | parent result builder |
| Diagnostics | 8 KiB UTF-8 | worker and parent sanitizers |

Guest input can never raise a limit. A later feature may add administrator configuration that only lowers or explicitly configures server policy.

Byte ceilings are measured using UTF-8 encoded canonical JSON after removal of forbidden values and
before a value crosses its enforcement boundary. Oversized arguments are denied before provider
dispatch. Oversized provider data becomes `partial` only when the capability's output policy defines a
safe bounded projection and next action; otherwise it fails with `RESULT_LIMIT_EXCEEDED`. Diagnostic
overflow is truncated at a UTF-8 boundary and includes a truncation marker without echoing guest source.

## Cancellation and mutation ambiguity

Cancellation follows this order:

1. Change execution state to `cancelling`; refuse all new calls and mutations.
2. Abort every outstanding parent-side provider request.
3. Send `cancel` to the worker and dispose the QuickJS runtime.
4. Terminate the worker if it does not exit within the 250 ms cleanup grace period.
5. Classify each call from provider evidence.

A read-only aborted request becomes `timed_out` or `failure`. A state-changing request that was sent but lacks a definitive provider response becomes `indeterminate`, not a clean failure. The result includes the capability ID, safe call ID, and a reconciliation action; it never recommends blind retry unless the capability contract establishes idempotency.

## Security invariants

- No API key, bearer token, cookie, environment value, or Apollo client crosses into the worker or QuickJS heap.
- No guest-provided string is used as a provider URL, method, path, header name, or module specifier.
- Every invocation is host validated even if the same input was validated in the guest.
- Every runtime/context is fresh and disposed in `finally` paths.
- Worker termination supplements QuickJS resource limits; it is not treated as the sandbox by itself.
- Provider errors are normalized before crossing back to the guest.
- A denied or malformed execution makes zero state changes in recording-gateway security tests.
