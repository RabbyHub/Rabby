---
name: rabby-warden-policy
description: Diagnose Rabby WardenPlugin global access check failures, SecSDK/check.json mismatches and Warden runtime denials. Use when a build reports these errors or when reviewing a proposed global permission change.
---

# Rabby Warden policy

Start with the first Warden diagnostic and the failing build command. For a diagnosis request, report the cause and the smallest justified change. Edit policy only when the task includes fixing it.

## Classify the failure

These rules describe `@rabby-wallet/warden-for-js` 4.x. Confirm the installed version and webpack config. The legacy 3.x file-path policy needs a different analysis.

| Diagnostic | First check |
| --- | --- |
| `Global access check failed` | Collect each distinct package and global. `not listed` means the global has no entry. `not allowed to use` means no pattern for that global matches the package. |
| JSON parse, invalid regex or invalid override | Correct the syntax, package identity or schema. Preserve the approved scope. |
| Static access conflicts with `global.disallow` | Check what changed in the dependency. A static use cannot be suppressed with that deny rule. |
| Package boundary or webpack runtime isolation failure | Investigate the import edge or bundling change. Global permissions cannot fix it. |
| Browser console `denied by policy` | Trace the affected call. A denied ordinary read returns `undefined`. Check for a fallback and exercise the feature before proposing access. |

The plugin checks globals before writing `SecSDK/policy.json`. A failed build can leave an older file. Use the error log and the installed code as evidence. Verify the order in `node_modules/@rabby-wallet/warden-for-js/src/plugin/warden-plugin.ts` if the version changes.

## Establish why each access exists

- Compare the dependency, lockfile, patches, imports and webpack settings with the working baseline. Check `yarn why <package>` and the resolved browser entry. A large cluster of unrelated errors warrants checking the install first. Rabby runs `patch-package` in postinstall. An install using `--mode=skip-build` can leave patches unapplied. Reproduce with the normal `yarn install --immutable` when needed.
- Locate the exact read or write in the installed package and trace it to a Rabby feature and execution context. State why the feature needs that API and what happens without it. Check for optional probes, unused imports and unnecessary entry points. Give network, storage, extension APIs and writes particular scrutiny.
- Approval covers the bundled package instance. An import chain from `yarn why` can differ from the Warden name. Use the exact label from the diagnostic, including nested names such as `gridplus-sdk > ethers`. If the need is unclear, leave that pair unapproved and report the missing evidence.

## Choose the smallest fix

- `SecSDK/check.json` validates effective package/global pairs at build time. For a justified statically detected use, add only the reviewed pair. Use a sorted list of anchored, escaped package regexes. For example, the JSON string for `@coinbase/wallet-sdk > bn.js` is `"^@coinbase/wallet-sdk > bn\\.js$"`. Remove stale entries only after verifying the production output.
- `SecSDK/policy-over.json` controls explicit overrides. For a required dynamic read missed by detection, review the package's `global.allow` and corresponding check entry together. A manual mode replaces the detected one. Use `r` for reads. Document the exact assignment and why it is necessary before considering `rw`. Resolve any existing explicit denial deliberately.
- `SecSDK/policy.json` is generated. Never hand-edit it, bulk-copy detected access into the allowlist, introduce wildcard grants, disable the sandbox or relax enforcement to make a build pass.
- A warning alone does not justify a grant. For example, `util-deprecate` handles absent storage, while Hyperliquid's live client requires its own WebSocket. Evaluate each package independently.

## Verify a fix

Re-run the failing command and finish with `yarn build:pro` if it was not already the last build. Inspect the diff of all three files against the pre-task state, including removals, new writes and sandbox exceptions. Run `yarn test --runInBand --runTestsByPath __tests__/build/wardenPolicy.test.ts` on branches containing the policy test. It checks exact pairs and separately checks writes because `check.json` does not distinguish `r` from `rw`. Investigate failed expectations before changing any test.

For a runtime issue, reproduce the affected feature in the rebuilt extension using an isolated test profile. Report each changed package, global, access mode, source location, reason and verification result. Record any untested path or unresolved denial.
