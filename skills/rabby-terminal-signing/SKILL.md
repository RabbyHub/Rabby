---
name: rabby-terminal-signing
description: Maintain or review Rabby Terminal Signing in terminal.html. Use for changes to the signing service, Signatures page, signing types, allowlists, policy, approval handoff, signer integration, or any internal terminal.html feature that signs messages or sends transactions (e.g. Gas Account, Swap, Bridge, Send, Perps, Approvals).
metadata:
  short-description: Rabby Terminal Signing V1 maintenance and safety rules
---

# Rabby Terminal Signing

Status baseline 2026-12-28, `feat/terminal@b647f5583`. For Terminal Perps work, read the [Perps implementation and QA checklist](references/perps.md). For terminal UI changes, also load [Terminal UI](../rabby-terminal-ui/SKILL.md).

Read [Wallet Security Invariants](../../AGENTS.md#wallet-security-invariants) first. For audits, also load [rabby-security-review](../rabby-security-review/SKILL.md). Keep Terminal Signing self-contained inside `terminal.html` and `src/background/service/terminalSigning/` so disabling or removing it never breaks the legacy popup or desktop clients.

## Architecture and scope

Rabby PR #4450 provides the `terminal.html` architecture. Keep signing authority in the background.

- **Coordinator** — `src/background/service/terminalSigning/` owns the contracts in `types.ts` and the in-memory queue, session, approval ownership and execution in `service.ts`. Return detached request views to the UI.
- **Bridge** — Keep `WalletController` in `src/background/controller/wallet.ts` limited to listing, reading, deciding, claiming a handoff and cancelling terminal requests (plus `DEV`-only `dryRun` harness helpers that fail closed in `PRO` builds, even with `DEBUG` enabled). Keep policy and executor access inside the service.
- **Review** — `src/ui/terminal/pages/Security/Signatures/index.tsx` renders `/security/signatures` through `useWallet()`. A `requestId` selects a view. A successful claim replaces the single-use `handoffId` in the URL with that request ID. Neither URL parameter conveys consent.

Keep legacy `notificationService`, its queue and existing approval flows untouched outside the explicitly scoped popup handoff bridge (`popupHandoffBridge.ts`, `FooterBar.tsx`, `useApprovalUtils.tsx`, `Approval/index.tsx`) and `rpcFlow.ts` receipt short-circuit. Keep terminal state and cleanup local. Reuse only verified pure utilities after checking their transitive dependencies.

## Current V1 status & module map

Update this section whenever a batch lands so parallel agents immediately know what is live vs. adapter-ready.

- **Live (end-to-end wired)**:
  - Coordinator, 11-kind registry (including `eth_signTypedData_v1` / `v3` / `v4`), allowlist (policy v6), deterministic policy engine, 17 fixtures (`types.ts`, `registry.ts`, `typedDataV1.ts`, `allowlist.ts`, `policy.ts`, `fixtures.ts`, `service.ts`).
  - Three caller tiers (policy v2, `allowlist.ts`, `policy.ts`, `service.ts`, `websiteGuard.ts`). Internal modules keep their binary constraints. External requests from `terminal.html` embedded iframes (`isTerminalWebsiteSender` via trusted `port.sender.tab.url` + `frameId > 0`) receive `callerSurface: 'terminalWebsite'` (bound in-memory via `WeakMap` across `rpcFlow.ts` → `popupHandoffBridge.ts`), enforce pre-popup Guard Mode `deny` blocking (`enforceTerminalPrePopupGuard` records blocked history before any popup opens), and display Guard Mode status in `Signatures`. Browser DApps (including normal tabs visiting the same domain) receive `'browserDapp'` and never inherit website rules. Blocked addresses take precedence. Agent grants require high-risk review. External eligibility never grants consent, and only a current `TerminalReview` reference can confirm.
  - Persistent allowlist snapshots (`allowlistStore.ts`, `wallet.getTerminalSigningAllowlist` / `updateTerminalSigningAllowlist`). Website rules are code-defined and validated against compiled entries. The allowlist editor has no visible entry point. Synthetic router, verifier and block rules live in `TERMINAL_FIXTURE_ALLOWLIST` in `fixtures.ts` for dry runs only. Changes increment the version and invalidate pending approvals and handoffs.
  - Persistent settled signing history (`historyStore.ts`, `terminal_signing_history_v1` in `chrome.storage.local`, cap 100, hydrated before `backgroundReadyGate.open()` with `displayPayloadStore` restoration; pending/active approvals remain strictly memory-only and synthetic fixtures are never persisted; signed `personal_sign` and `eth_signTypedData_v4` also record to `signTextHistoryService.createHistory`). Read-only merge adapter (`popupHistoryAdapter.ts`) also projects popup-signed `signTextHistoryService` and `transactionHistoryService` entries (deduplicated against terminal records) into `wallet.getTerminalSigningRequests` / `getTerminalSigningRequest` / `getTerminalSigningDisplayPayload`.
  - Session boundary bridge (`sessionBridge.ts`, mounted in `src/background/index.ts`) expiring pending work and sealing in-flight executions on lock/unlock/account/chain changes.
  - DApp popup handoff (`popupHandoffBridge.ts`, `displayPayloadStore.ts`, `wallet.handoffApprovalToTerminal`, "Open in Secure Terminal" banner above `FooterBar.tsx`) for `personal_sign`, `eth_signTypedData` / `eth_signTypedData_v1` (software wallets), `eth_signTypedData_v3` (software + Trezor/OneKey/GridPlus/ImKey/Keystone), `eth_signTypedData_v4`, and `eth_sendTransaction`.
  - Unified internal terminal signing entry & binary per-module constraint registry (`moduleRegistry.ts`, `internalSigningBridge.ts`, `InternalSigningDialog.tsx` mounted in `TerminalLayout.tsx`):
    - **Internal vs. External separation**: Rabby internal closed-loop modules (`scope: 'internal'`) are strictly **binary allow / deny** (no low/medium/high risk tiers). Registered requests passing all module constraints resolve as `decision: 'eligible', riskLevel: 'none', allowlistMatch: 'matched'` and execute silently via `approvalComponent: 'Inline'` (software wallets) with full `Signature Requests` history persistence. Unregistered modules or any constraint violation are hard-denied (`deny / critical`). Risk grading (`low / medium / high / critical`) and manual confirmation prompts apply to untrusted external callers such as third-party DApps (`scope: 'external'`).
    - Every internal `terminal.html` business module MUST register in `INTERNAL_SIGNING_MODULES` (`moduleRegistry.ts`) with declarative 7-dimension `constraints` (`allowedKinds`, `allowedSignerKinds`, `allowedChainIds` / `allowedChainIdsByKind`, `personalSign`, `typedData`, `transaction` calldata/value/recipient/spender/router/selector rules, and `customVerify`). `DEFAULT_TERMINAL_ALLOWLIST.internalModules` is derived directly from this manifest.
    - **Gas Account** (`rabby://terminal/gas-account`, `src/ui/terminal/pages/More/GasAccount/`) is the reference module: `allowedKinds: ['personal_sign', 'eth_sendTransaction']`, login locked to chain `1` + `assertGasAccountSignText`, direct native & ERC-20 deposits locked to `L2_DEPOSIT_ADDRESS_MAP[chain]`, bridge approvals locked to finite amounts & `@rabby-wallet/rabby-bridge` `relay`/`across` spenders, bridge calls locked to `relay`/`across` routers. Future internal modules (`Bridge`, `Send`, `Dust`, `Wrap`, `Approvals`) MUST register their own manifest in `moduleRegistry.ts` and route through `internalSigningBridge`.
    - **Swap** (policy v6, `rabby://terminal/trade`, `src/ui/terminal/pages/Trade/Swap/`): `submitTerminalSwapTxs` accepts software-wallet transactions from the main Terminal frame only. `swap.ts` and `submitSwap.ts` validate the entire sequence, including finite approvals, SDK-verified swaps or direct wrap/unwrap, before calling the internal bridge. For multi-step swaps, re-simulate the reviewed transactions under the scheduler reservation with same-chain Swap pending history and each preceding step. Abort before signing on failure or nonce drift. Keep reviewed gas limits and fees unchanged. Native Gas only. Ethereum and BNB Chain honor the shared Swap MEV preference for the full batch via `submitTxV2` (no custom RPC, public fallback or retry); other swaps use direct RPC. No Tempo batch, hardware or Bridge. Report only the final Swap hash. Synthetic tests cover this integration; browser and live transaction QA remain outstanding.
    - **Perps** (policy v4, `rabby://terminal/perps`, `src/ui/terminal/pages/Perps/`) registers software-only EIP-712 V4 and transaction requests. The main wallet signs Exchange L1 action hashes on chain 1337. On Arbitrum the Hyperliquid domain permits the Rabby builder, withdrawals to self, transfers to self or the four HyperEVM bridges, and account-mode changes for self. Agent grants and agent-key signing remain unavailable. Only direct Arbitrum USDC transfers, HyperEVM USDC approvals and Core deposits, and finite bridge approvals and router calls for Relay, Across, LI.FI and Mayan pass the transaction rules. The deposit quote validator currently admits Relay and Across only. Use `signPerpsTypedData` and `submitPerpsDepositTxs` with `useTerminalSigning: true`. The background canonicalizes declared fields and serializes signing through the internal bridge. Keep SDK instances and UI state local to Terminal.
  - Real software-wallet and hardware-wallet execution for `personal_sign`, `eth_signTypedData_v1` (software only), `eth_signTypedData_v3` (software + Trezor/OneKey/GridPlus/ImKey/Keystone), `eth_signTypedData_v4`, and `eth_sendTransaction` (`keyringExecutor.ts`, `txExecutor.ts` with 1.5x estimated gas buffer and `transactionHistoryService.addTx`, `signedReceiptVault.ts`, `rpcFlow.ts` single-use receipt short-circuit preventing double-signing / double-broadcast). Hardware adapter (`hardwareExecutor.ts`, `hardwareKeyring.ts`) is live for DApp handoffs (`hardwareExecutionEnabled = true` in `popupHandoffBridge.ts`) with session-boundary and pre-broadcast user `cancelPending()`, backed by Terminal USB/wireless status & waiting UI (`HardwareSigningPanel.tsx`) and QR + Keystone USB signing modal (`HardwareQRSigner.tsx`). `entry.fixture` provenance keeps synthetic fixtures strictly on `dryRun`.
  - Signatures review UI (`src/ui/terminal/pages/Security/Signatures/`): `index.tsx` places `SigningPolicyNotice.tsx` under the parsed action in the left card. `RequestDisplay.tsx` shares status, address and time presentation with `WebsiteSigningPanels.tsx`. The Websites viewer (`src/ui/terminal/pages/Dapps/DappViewer.tsx`) displays the configured policy and a read-only, origin-filtered list linking to request details. Updates refresh the list only.

### Scheduling and history

- Multiple claimed `TerminalReview` requests may coexist. Users can select any valid one. Only execution holds the service-wide slot. Preserve popup ownership and handoff guards. An idle review must not block eligible internal work or lose its approval when a module binds a different target chain.
- Use `submitBoundInternal` for internal context. Keep actual wallet session boundaries separate. On cancellation or sealing, hold the execution slot until the executor drains.
- Use `decideTerminalSigningWithStatus` for busy-aware UI. Omit the third argument when options are absent. Chrome converts undefined array entries to null. Keep mock arguments intact. Busy leaves a valid approval unconsumed and requires a fresh click. Never enqueue an automatic retry.
- Reserve one batch for Swap or Perps deposit. Each step needs its own policy check and verified broadcast hash. Perps deposits enter the Perps FIFO once per batch. A hash indicates submission only. Stop on ambiguous execution and keep previous hashes.
- Record internal transaction history with `origin: INTERNAL_REQUEST_ORIGIN` and module-scoped `$ctx.ga.preExecScope` (`swap`, `perps`, `gasAccount`) so consecutive batches replay only same-scope pending transactions in pre-execution, never those of other modules or DApps. Take the expected nonce from `transactionHistoryService.getNextNonce`, the rule `getRecommendNonce` gives quotes: it follows completed and same-scope transactions, plus recent pending ones from any source up to the first gap. Never compute it separately.
- Keep Signature Requests sorted by creation time descending. Show only the selected transaction. Persist optional `batchStep` metadata (batch ID, zero-based index, total, verified hash) on individual settled records. Keep aggregate results and recovery in the business module. Do not add a parent plan UI or restore execution rights.
- See [scheduler design and rollback](../../docs/terminal-signing-scheduler-v1.md). Disabling the build-time `allowConcurrentReviews` switch restores conservative admission.

### Remaining TODOs & Manual QA

Track open V1/V2 work here and check items off as they land.

**P0 — Launch / real-device blockers**

- [x] **Hardware wallet interaction UI + enable flag** (`popupHandoffBridge.ts` `hardwareExecutionEnabled = true`, `HardwareSigningPanel.tsx`, `HardwareQRSigner.tsx`, `Signatures/index.tsx`): pre-sign device status & USB/GridPlus connect guidance (Ledger / Trezor / OneKey / GridPlus / BitBox02 / ImKey), live stage waiting modal with pre-broadcast cancel, Keystone/NGRAVE QR animated UR display & camera scanner + Keystone USB toggle, and actionable Ledger/USB error recovery notices.
- [x] **Pre-sign Gas UI for `eth_sendTransaction`** (`TerminalGasSelector.tsx`, `Signatures/index.tsx`, `txExecutor.ts`, `service.ts`, `wallet.ts`): displays estimated USD & native gas cost, Slow / Normal / Fast / Custom speed selector, EIP-1559 priority fee & Gas Limit editing, insufficient-gas alert, and fail-closed `gasOverride` forwarding on Confirm.
- [x] **DApp Gas Account and free Gas** (live TerminalReview only): bind quotes to the approval and transaction digest, recheck before signing, and submit through `submitTxV2` once. Use Rabby default RPC reads even on mainnets with no direct endpoint. Never retry a sponsored submission as native. Only an explicit native choice on a default mainnet without a direct endpoint can use `submitTxV2` with `gas_type: null`. See `gasPayment.ts` and `terminalSigningTxEndToEnd.test.ts`.
- [x] **Security Review surface** — `ReviewChat` is mounted in Signatures and displays policy results.
- [ ] **Security Review integration** — Coordinate with the review team. `reviewChecks.ts` and `reviewTransport.ts` select mocks in DEV and null otherwise. Verify redacted context, stale response discard and read-only behavior when real services are available.
- [ ] **Physical hardware QA** — DApp handoffs already have `hardwareExecutionEnabled = true`. Verify WebHID/USB permission, locked device, closed ETH app, QR round-trip, rejection and cancellation on Ledger, Trezor, OneKey and Keystone. Record model and firmware. Internal Perps remains software-only.
- [ ] **Popup parity** — Compare identical requests for simulation, risk, typed-data versions, native / Gas Account / free Gas, custom RPC and default networks without direct RPC. Check handoff, refresh, rejection and DApp result delivery.
- [x] **Manual QA — Live `eth_sendTransaction` broadcast smoke check**: verified live on-chain broadcast through Secure Terminal (gas buffer, `transactionHistoryService` + `transactionWatchService` tracking, and DApp `txHash` receipt).

**P1 — Reliability & UX polish**

- [x] **Scheduling and batch execution** — Shared executor, request-scoped internal binding, busy feedback, Swap and Perps deposit batches, single-transaction history.
- [x] **Perps main-account integration** — Trading actions use SDK external signing through V4 TypedData. Deposits use the transaction bridge. See [Perps follow-ups](references/perps.md) for the token-detail deposit flow and remaining funding QA.
- [ ] **Multi-window QA** — Keep a DApp review open during Swap, Perps and Gas Account actions. Race distinct confirmations, interrupt between approval and execution, switch accounts and restart the worker. Verify no automatic replay or restoration of pending consent.

- [x] **MV3 Service Worker persistence** (`historyStore.ts`, `service.ts`, `displayPayloadStore.ts`, `src/background/index.ts`): persist settled non-fixture request history & display payloads in `chrome.storage.local` (100-entry cap, hydrated before `backgroundReadyGate.open()`) and sync signed text/typed-data entries to `signTextHistoryService`.
- [x] **Chain confirmation watcher** (`popupHandoffBridge.ts`, `internalSigningBridge.ts`): registers broadcasted terminal transactions with `transactionWatchService.addTx` alongside `transactionHistoryService.addTx`.
- [x] **Guard Mode policy and visibility**: separate internal, Terminal Website and browser policies. Show source, status and localized reasons in the signing card and expose website rules and origin-matched requests in Websites.
- [x] **Trusted website attribution and pre-popup Guard Mode enforcement** (`websiteGuard.ts`, `src/background/index.ts`, `rpcFlow.ts`, `popupHandoffBridge.ts`): verifies `terminal.html` iframe provenance from `port.sender`, blocks `deny` requests before opening any popup (recording `blocked` history + display payload), and carries `callerSurface` into Terminal handoffs via in-memory `WeakMap`.
- [ ] **Scoped fast signing for Websites (future)**: define spend and rate limits before enabling any external zero-click execution (`allowFastSign` remains `false` by default). The real-wallet integration gate applies.

**P2 — Future scope expansion**

- [x] **Legacy typed-data versions (`eth_signTypedData` / `v1` / `v3`)**: registered `eth_signTypedData_v1` (software wallets, strict Solidity ABI validation) and `eth_signTypedData_v3` (software + V3-capable hardware wallets: Trezor/OneKey/GridPlus/ImKey/Keystone; Ledger/BitBox02 fail closed) across registry, policy v5, Guard Mode pre-popup blocking, popup handoff, `rpcFlow.ts` receipt short-circuit, history persistence/adapter, and Signatures UI.
- [ ] **Additional signing & account types** (`popupHandoffBridge.ts`): EIP-5792 `wallet_sendCalls`, EIP-7702 `authorizationList`, Gnosis Safe multisig, and Watch addresses (currently fail-closed in legacy popup).
- [ ] **Agent authorization research** — Investigate recognition of additional third-party grants separately. Keep recognized external grants under high-risk review. Internal Perps grants and Agent self-signing stay unavailable in V1. No new Rabby Agent or fallback.

## Hard system invariants (non-negotiable)

1. **Exact consent.** For confirm, reject and handoff initiation, match the rendered ApprovalRef (`TerminalApprovalRef`) on all six fields — `requestId`, `stepId`, `approvalId`, `approvalComponent`, `revision`, `ownerGeneration`. Require the active `awaitingApproval` entry in the same session. Reject stale, partial or replayed references without changing the queue. Never resolve “current pending”. Consume approval before calling the executor, even synchronously.
2. **Session boundaries.** On lock, unlock, `accountRef` change or `chainId` change, detach the queue before expiring every `queued`, `awaitingApproval` and `transferring` entry. Seal every in-flight `signing` entry as `sealed`. Ignore late results. Require fresh consent after a boundary. Broadcasts never authorize a decision.
3. **Single owner.** Revoke `DappPopup` before issuing a handoff token. During `transferring`, neither surface can decide. A valid claim issues a fresh approval ID and owner generation to `TerminalReview`. Failure or timeout may restore a fresh popup reference only while still valid. Policy, revision or session changes revoke the token and old approval.
4. **Fail closed.** Reject unregistered kinds, malformed payloads, untrusted internal modules and external callers requesting internal-only actions before execution. Verify caller identity independently of payload labels. Missing, mismatched or thrown executor results must never produce `signed`. Treat ambiguous execution as `uncertain` and never retry automatically.
5. **AI Security Review.** Supply only redacted snapshots. Discard stale advice. AI has read-only access and zero authority to approve, change risk, override policy or invoke execution.
6. **Agent boundary.** Main-account Agent authorization (`approve_agent`, including equivalent `approveAgent` actions inside generic requests) always requires `high` risk and `review` for software and hardware signers. Agent self-signing is `unavailable` in V1. Never fall back to another signer.
7. **Honest simulation.** The default `dryRun` executor settles as `unavailable` with reason `dryRun`. A successful `decideApproval` call means the service accepted the decision. Read the settled status for the outcome. Never fabricate `signed`.

## Standard workflow for adding a new signing type

Complete all five steps. Module paths below are relative to `src/background/service/terminalSigning/` unless given from the repository root.

1. **Register the kind.** In `registry.ts`, extend `TerminalSigningKind` and add a `SIGNING_REGISTRY` entry using `defineKind` with a strict Zod schema (`z.strictObject`). Set `scopeConstraint`, `defaultRiskLevel` and `fastSignCapable`. Derive `extractTarget`, the WYSIWYG `formatSummary` and execution intent from the same validated payload. Show the recipient, amount or granted authority where applicable. Extend `signingOperation` and retain its exhaustive `assertNever` check. Reject unknown kinds at runtime.
2. **Define policy.** Update declarative matches in `allowlist.ts` and deterministic rules in `policy.ts`. Bump `policyVersion` for every allowlist or policy semantics change. Follow the checklist below.
3. **Add synthetic fixtures.** Cover the happy path, an unmatched request, a high-risk request and a denied request in `fixtures.ts`. Record expected risk and decision for each.
4. **Add regressions.** In `__tests__/service/terminalSigning.test.ts`, check the rendered summary, policy outcomes, invalid payloads, stale references and zero executor calls on refusal. Run both commands from the repository root. Never run full Jest (`npx jest` / `yarn test`).

   ```sh
   yarn test:terminal
   yarn typecheck
   # Offline Chrome rendering with synthetic wallet responses, no extension profile
   npm ci --prefix scripts/terminal-qa --ignore-scripts
   yarn test:terminal:qa
   # After building a current DEV Chrome MV3 dist/: 8 checks in an isolated English profile
   yarn test:terminal:e2e
   ```

5. **Verify the UI.** In `src/ui/terminal/pages/Security/Signatures/`, compare each fixture with its summary, origin, account, chain, revision, risk and reasons. Show decision controls only for `awaitingApproval` owned by `TerminalReview`. Verify read-only history and the simulation notice. Use only `term-*` design tokens from `src/ui/terminal/style/tailwind-theme.css` and merge classes with `cn()` from `@/ui/utils/cn`.

## Registering an internal business module (mandatory for new terminal features)

Every internal `terminal.html` feature that signs messages or sends transactions (Gas Account, Swap, Bridge, Send, Perps, Approvals, etc.) MUST register a binary constraint manifest before invoking `internalSigningBridge`:

1. **Declare closed `constraints` in `moduleRegistry.ts` (`INTERNAL_SIGNING_MODULES`)**:
   - Declare `origin` (`rabby://terminal/<module>`), `label`, and `constraints` covering all applicable dimensions: `allowedKinds`, `allowedSignerKinds`, `allowedChainIds` / `allowedChainIdsByKind`, `personalSign` message+address validator, `typedData` primaryType/domain/verifyingContract allowlists, `transaction` rules (`allowContractCreation`, `allowUnlimitedApproval`, `allowedNativeRecipients`, `allowedErc20TransferRecipients`, `allowedApproveSpenders`, `allowedContractTargets`, `allowedContractSelectors`, `maxNativeValueWei`), optional `customVerify`, and **`actionLabels`** (`personalSign`, `typedData`, `nativeTransfer`, `erc20Transfer`, `erc20Approve`, `erc20Revoke`, `contractCall`, `contractCreation`).
   - `actionLabels` binds a human-readable semantic title to each verified constraint branch; `service.ts` persists it on `view.actionLabel` (keeping `view.summary` strictly WYSIWYG-locked to `SIGNING_REGISTRY[kind].formatSummary`) so `Signature Requests` displays semantic action names (e.g. `Gas Account Login`, `Deposit to Gas Account`, `Token Approval`, `Bridge to Gas Account`) immediately without network parsing.
   - `DEFAULT_TERMINAL_ALLOWLIST.internalModules` is derived directly from `INTERNAL_SIGNING_MODULES`; unregistered internal modules are hard-denied (`untrustedInternalModule`).
   - **Binary internal model**: passing all constraints -> `decision: 'eligible', riskLevel: 'none', allowlistMatch: 'matched'` (silent execution for software wallets + full audit persistence); violating any constraint -> `decision: 'deny', riskLevel: 'critical'` (hard-blocked, never downgraded). Risk tiers (`low / medium / high / critical`) belong only to untrusted external callers (e.g. DApps).
2. **PR / AI review boundary**: reviewers can inspect `git diff src/background/service/terminalSigning/moduleRegistry.ts` alone to audit every module's exact signing surface and verify unit tests in `__tests__/service/terminalSigningModuleRegistry.test.ts`.
3. **Never bypass `internalSigningBridge`**: do not call `sendPersonalMessage`, `miniSign`, or raw `wallet.sendRequest` from new `src/ui/terminal/` modules for software wallets. This is enforced automatically by the static bypass-prevention test in `__tests__/service/terminalSigningModuleRegistry.test.ts`.

## Allowlist and policy change protocol

Make allowlist edits as pure data in `DEFAULT_TERMINAL_ALLOWLIST` in `allowlist.ts`. Keep policy decisions and precedence in `policy.ts`. UI flags, caller hints and AI output cannot bypass deterministic policy. Review every change against this checklist.

- [ ] Identify the exact internal module or DApp origin. For contract rules, verify the chain, lowercase address, `allowedKinds` and `allowFastSign`. Document which requests change decisions and why.
- [ ] Bump `policyVersion`. Re-evaluate pending work and invalidate stale approvals, transfers and AI advice before accepting a decision.
- [ ] Test an exact match and a near miss for each changed condition. For `erc20_approve`, keep the token fixed and change the spender to an unknown address. Expect `review` for an otherwise valid request. A blocked spender must yield `deny`.
- [ ] Verify that a match cannot relax `deny`, `unavailable` or mandatory Agent review. For external DApps, treat `eligible` as a policy classification only (never silent consent); for registered internal modules, binary silent execution requires passing all `moduleRegistry.ts` constraints (`eligible` + `riskLevel: 'none'` + `matched`).
- [ ] Prove old references and handoff tokens fail after the change. Run the focused tests and typecheck above.

## Real-wallet integration gate (active)

> **Status (2026-12-21, re-enabled after V1 core completion)**: Pause and obtain explicit user sign-off (`@jinming0618`) before wiring any new real signing transport (such as live hardware device transports), modifying `rpcFlow.ts` / `signedReceiptVault.ts` receipt consumption, or expanding legacy approval handoff paths.

Ask before introducing a new live broadcast route, changing approval ownership or crossing the terminal isolation boundary. Reuse explicit approval already given for the same scope in the current session. Routine UI work, debugging, tests and registered module integrations within existing boundaries can proceed without another prompt. Keep wallet security invariants mandatory.

Keep synthetic fixtures and tests strictly on `dryRun` (never route synthetic fixtures to real keys or RPC broadcast). Keep key management outside the terminal. Never read raw private keys, silently route failures to legacy signing or clear another window's approvals. Every wallet security invariant remains strictly enforced.
