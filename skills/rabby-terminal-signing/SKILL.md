---
name: rabby-terminal-signing
description: Maintain or review Rabby Terminal Signing in terminal.html. Use for changes to the signing service, Signatures page, signing types, allowlists, policy, approval handoff or signer integration.
metadata:
  short-description: Rabby Terminal Signing V1 maintenance and safety rules
---

# Rabby Terminal Signing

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
  - Coordinator, 9-kind registry, allowlist, deterministic policy engine, 15 fixtures (`types.ts`, `registry.ts`, `allowlist.ts`, `policy.ts`, `fixtures.ts`, `service.ts`).
  - Persistent allowlist store & management UI (`allowlistStore.ts`, `AllowlistDrawer.tsx`, `wallet.getTerminalSigningAllowlist` / `updateTerminalSigningAllowlist`, loaded on background startup in `src/background/index.ts`, incrementing `policyVersion` and re-evaluating pending requests on every change).
  - Session boundary bridge (`sessionBridge.ts`, mounted in `src/background/index.ts`) expiring pending work and sealing in-flight executions on lock/unlock/account/chain changes.
  - DApp popup handoff (`popupHandoffBridge.ts`, `displayPayloadStore.ts`, `wallet.handoffApprovalToTerminal`, "Open in Secure Terminal" banner above `FooterBar.tsx`) for `personal_sign`, `eth_signTypedData_v4`, and `eth_sendTransaction`.
  - Real software-wallet & hardware-wallet execution for `personal_sign`, `eth_signTypedData_v4`, and `eth_sendTransaction` (`keyringExecutor.ts`, `txExecutor.ts`, `hardwareExecutor.ts`, `hardwareKeyring.ts`, `signedReceiptVault.ts`, `rpcFlow.ts` single-use receipt short-circuit preventing double-signing / double-broadcast, with session-boundary `cancelPending()`). `entry.fixture` provenance keeps synthetic fixtures strictly on `dryRun`.
  - Signatures review UI (`src/ui/terminal/pages/Security/Signatures/{index,AllowlistDrawer,TypedDataSummary,TxSummary}.tsx` + `actions/{ActionPrimitives,useParsedSigningAction,ParsedActionPanel,TypedDataActionCards,TxActionCards,TextActionCards}.tsx`) aligned to `Rabby-web2026` (`skills/rabby-terminal-ui/SKILL.md`) and the Signature Requests prototype (table list + `4+8` compact popup-aligned left signing card + right Security Review placeholder), backed by 61 UI regression & Router v7 E2E tests.
- **Manual QA remaining before production launch**:
  - Physical hardware device plug-in QA (Ledger / Trezor / OneKey / Keystone) and live mainnet/testnet `eth_sendTransaction` broadcast smoke check.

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
4. **Add regressions.** In `__tests__/service/terminalSigning.test.ts`, check the rendered summary, policy outcomes, invalid payloads, stale references and zero executor calls on refusal. Run both commands from the repository root. Never run full Jest or proactively run `yarn build:dev`.

   ```sh
   npx jest --runInBand __tests__/service/terminalSigning.test.ts __tests__/service/terminalSigningBridge.test.ts __tests__/service/terminalSigningHandoffBridge.test.ts __tests__/service/terminalSigningKeyringExecutor.test.ts __tests__/service/terminalSigningTxExecutor.test.ts __tests__/service/terminalSigningHardwareExecutor.test.ts __tests__/service/terminalSigningAllowlistStore.test.ts __tests__/service/terminalSigningEndToEnd.test.ts __tests__/service/terminalSigningTxEndToEnd.test.ts __tests__/service/terminalSigningHardwareEndToEnd.test.ts __tests__/service/terminalSigningTypedDataSummary.test.ts __tests__/service/terminalSigningTxSummary.test.ts __tests__/ui/terminalSignatures.test.ts
   yarn typecheck
   ```

5. **Verify the UI.** In `src/ui/terminal/pages/Security/Signatures/`, compare each fixture with its summary, origin, account, chain, revision, risk and reasons. Show decision controls only for `awaitingApproval` owned by `TerminalReview`. Verify read-only history and the simulation notice. Use only `term-*` design tokens from `src/ui/terminal/style/tailwind-theme.css` and merge classes with `cn()` from `@/ui/utils/cn`.

## Allowlist and policy change protocol

Make allowlist edits as pure data in `DEFAULT_TERMINAL_ALLOWLIST` in `allowlist.ts`. Keep policy decisions and precedence in `policy.ts`. UI flags, caller hints and AI output cannot bypass deterministic policy. Review every change against this checklist.

- [ ] Identify the exact internal module or DApp origin. For contract rules, verify the chain, lowercase address, `allowedKinds` and `allowFastSign`. Document which requests change decisions and why.
- [ ] Bump `policyVersion`. Re-evaluate pending work and invalidate stale approvals, transfers and AI advice before accepting a decision.
- [ ] Test an exact match and a near miss for each changed condition. For `erc20_approve`, keep the token fixed and change the spender to an unknown address. Expect `review` for an otherwise valid request. A blocked spender must yield `deny`.
- [ ] Verify that a match cannot relax `deny`, `unavailable` or mandatory Agent review. Treat `eligible` as a policy classification only. It grants no consent.
- [ ] Prove old references and handoff tokens fail after the change. Run the focused tests and typecheck above.

## Real-wallet integration gate (active)

> **Status (2026-12-21, re-enabled after V1 core completion)**: Pause and obtain explicit user sign-off (`@jinming0618`) before wiring any new real signing transport (such as live hardware device transports), modifying `rpcFlow.ts` / `signedReceiptVault.ts` receipt consumption, or expanding legacy approval handoff paths.

Keep synthetic fixtures and tests strictly on `dryRun` (never route synthetic fixtures to real keys or RPC broadcast). Keep key management outside the terminal. Never read raw private keys, silently route failures to legacy signing or clear another window's approvals. Every wallet security invariant remains strictly enforced.
