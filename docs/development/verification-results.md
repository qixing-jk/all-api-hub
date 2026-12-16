# Verification result presentation

Show the result first. Keep useful output, the failure message and any available evidence above raw request details. Expanding or copying an exchange must never start another probe.

| Surface | Adapter | Data specific to the surface |
| --- | --- | --- |
| Model authenticity | `IdentityPanel` and `IdentityRequestRows` | Verdict, valid replies, engine evidence and one independently expandable row per recorded request |
| Account verification | `VerificationProbeRow` | Selected account, key and model |
| API credential verification | `VerificationProbeRow` | Selected profile and model |
| Web AI API check | `VerificationProbeRow` | Credentials detected on the page and content-script rendering |

All three hosts also render `IdentityPanel`. Each host passes the original result through these adapters. Keep the following components in `src/features/Verification/api/` as the only owners of this presentation.

1. `VerificationStatusBadge` renders the current outcome. Adapters can supply a localized label, mode and timing.
2. `VerificationResultMessage` renders the conclusion or alert. A single failed generation shows the available HTTP status and original message together. In a batch, keep the conclusion and valid reply count first. Each independent row carries its own status, message and timing. A network failure has no HTTP status.
3. `VerificationRequestDetails` owns the closed disclosure, field order, formatting and copy actions. Pass only the available input and output. Each copy action uses the displayed value. A model list can supply its bounded preview and control the same disclosure from a recovery action.

## Live model authenticity diagnostics

The request viewer shows the request URL and body after profile transforms. Each response keeps the provider’s original values, including echoed keys or custom header values. JSON is formatted for readability and retains its types. Plain text stays intact. The row summary can be shortened, and the copy action uses the full displayed field.

Treat copied diagnostics as potentially sensitive. Keep raw exchanges in the current run and out of history, logs and telemetry. Do not add request headers to the viewer. Use synthetic credentials for tests and screenshots.

See [Model authenticity research](model-authenticity-research.md) for why Dubias and ModelTrace share three requests, when the result stays unknown and how Meow and BazaarLink approach the same problem.

## Regression check

Run the Chromium matrix from the repository root.

```sh
pnpm e2e e2e/verificationTools.spec.ts e2e/contentWebAiApiCheck.spec.ts --project=chromium -g "verification result contract"
```

The shared assertions in `e2e/utils/verificationResultContract.ts` exercise text generation and model authenticity in each real host with the same synthetic HTTP 401 response. They check the shared components' DOM markers, accessible roles, order, collapsed and expanded fields, copy controls and request counts. Keep these markers in their shared owners. Component tests cover clipboard behavior and partial results.

To verify the guard, temporarily render the web probe's input and output in a local disclosure and omit them from the result passed to `VerificationProbeRow`. The web case must fail on the missing shared request section. Restore the original adapter and rerun all three hosts before committing.
