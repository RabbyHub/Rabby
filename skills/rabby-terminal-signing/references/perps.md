# Terminal Perps implementation and QA

Baseline 2026-12-28, `feat/terminal@b647f5583`. Checked items describe implemented paths. Record physical or live QA separately with the build, environment and outcome. Follow the [signing rules and integration gate](../SKILL.md) and [Terminal UI rules](../../rabby-terminal-ui/SKILL.md).

## Implemented

- [x] Standalone [Perps workspace](../../../src/ui/terminal/pages/Perps/index.tsx), market selection, charts, order book, account panels, split layout and icon alignment.
- [x] [Trading](../../../src/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading.ts) includes market, limit, TP/SL, scale, TWAP, modify/cancel, close/reverse, margin, leverage and stablecoin swaps.
- [x] [Funding](../../../src/ui/terminal/pages/Perps/hooks/useTerminalPerpsDepositWithdraw.ts) includes deposit preparation, finite approvals, withdrawal and transfer to Perps. Keep direct Arbitrum USDC, HyperEVM Core and bridge routes distinct. Check both quote validation and signing constraints before claiming route support.
- [x] [SDK binding](../../../src/ui/terminal/pages/Perps/sdk.ts) routes private-key and mnemonic accounts through the main wallet. Other account types are read-only in Perps. Keep SDK instances and subscriptions local. Check the current SDK before and after asynchronous work.
- [x] Use `signPerpsTypedData` and `submitPerpsDepositTxs` with `useTerminalSigning: true`. [Deposit batches](../../../src/background/service/terminalSigning/perpsDepositBatch.ts) enter the FIFO once and hold execution across steps. Do not add independent keys or fall back to Agent or legacy signing.

## P0 — Token-detail deposit

- [x] The [Perps tab](../../../src/ui/terminal/pages/Assets/components/Holdings/tokenActionTabs.tsx) lazy-loads the [token deposit panel](../../../src/ui/terminal/pages/Perps/components/TokenDepositPanel.tsx). It aligns with the [Workspace Nav Prototype](https://rabby-workspace-nav.proud-cream-7994.chatgpt.site/) (`50%` & `Max` chips, `Available balance`, `Deposit account`, cached Perps `Account balance`, explicit route path, live receive estimate, dedicated `Review perps deposit` summary card, and horizontal `Back to edit` + `Perps deposit` → `Confirm` / `×` two-step confirmation). It shares [funding preparation](../../../src/ui/terminal/pages/Perps/funding.ts) with the Perps page and needs no trading SDK session.
- [x] [Check the selected token, network, balance and wallet](../../../src/ui/terminal/pages/Perps/tokenDeposit.ts) on entry and confirmation. The funding address receives the Perps credit. Block a conflicting saved Perps account. Bind each review to a 30-second expiry, wallet revision, and reviewed total Gas budget (`maxGasWei`) through queueing, pre-execution, signing and broadcast.
- [x] Display the selected route, minimum, estimated gas reserve, bridge fees and expected USDC. Recheck finite approvals, including USDT resets. Distinguish pre-sign simulation/budget failures (zero transactions broadcast) from interrupted partial batches, preserve submitted hashes on interruption, and never automatically replay a partial batch.
- [x] [Pre-execute multi-step deposits](../../../src/background/service/terminalSigning/batchPreExec.ts) inside the scheduler reservation before the first signature. Tag internal transaction history with `$ctx.ga.preExecScope` (`perps`), compute the starting nonce from RPC pending and same-scope local pending/completed history, and replay earlier same-chain Perps pending transactions plus preceding steps in each simulation. Recheck the starting nonce, keep the network and fees fixed, and submit each step separately. Simulation cannot guarantee on-chain success. Single-step deposits retain their normal gas estimation.
- [x] Poll wallet history for the final hash on the source chain while the panel is open. Refresh Assets on settlement and link to Perps for credit verification.
- [x] Run [headless component QA](../../../scripts/terminal-qa/README.md) for the Assets detail pane. Check responsive labels, allowance branches, gas, expiry and interrupted batches with synthetic wallet responses. Report this separately from live extension QA.
- [ ] Verify a fresh session and real route behavior in the browser. Automatic Perps reconciliation still needs an exchange-side reference that reliably identifies this deposit. Never infer credit from a broadcast hash, chain receipt or aggregate balance change.

## P1 — Manual regression

- [ ] Validate opening, editing, cancellation, partial close, reverse, TP/SL, scale and TWAP against exchange results.
- [ ] Check unified and standard accounts, HIP-3, precision, isolated margin and leverage changes.
- [ ] Check direct and bridged deposits, withdrawal and internal transfer. Cover rejection, delayed credit, reconnect and account switch during execution.
- [ ] Exercise two tabs with pending DApp review and competing Swap. Verify no interleaving, duplicate submission or late updates after SDK disposal.
- [ ] Compare Desktop layout at multiple widths, including populated positions, orders and dialogs. Verify subscriptions are released after navigating away.

Use mocks for routine tests. Do not place real orders, move funds or sign live requests as part of automated QA. Keep Agent grant recognition research separate from V1 trading.
