# Terminal Perps implementation and QA

Baseline 2026-12-27, `feat/terminal@530e4503a`. Checked items describe implemented paths. Record physical or live QA separately with the build, environment and outcome. Follow the [signing rules and integration gate](../SKILL.md) and [Terminal UI rules](../../rabby-terminal-ui/SKILL.md).

## Implemented

- [x] Standalone [Perps workspace](../../../src/ui/terminal/pages/Perps/index.tsx), market selection, charts, order book, account panels, split layout and icon alignment.
- [x] [Trading](../../../src/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading.ts) includes market, limit, TP/SL, scale, TWAP, modify/cancel, close/reverse, margin, leverage and stablecoin swaps.
- [x] [Funding](../../../src/ui/terminal/pages/Perps/hooks/useTerminalPerpsDepositWithdraw.ts) includes deposit preparation, finite approvals, withdrawal and transfer to Perps. Keep direct Arbitrum USDC, HyperEVM Core and bridge routes distinct. Check both quote validation and signing constraints before claiming route support.
- [x] [SDK binding](../../../src/ui/terminal/pages/Perps/sdk.ts) routes private-key and mnemonic accounts through the main wallet. Other account types are read-only in Perps. Keep SDK instances and subscriptions local. Check the current SDK before and after asynchronous work.
- [x] Use `signPerpsTypedData` and `submitPerpsDepositTxs` with `useTerminalSigning: true`. [Deposit batches](../../../src/background/service/terminalSigning/perpsDepositBatch.ts) enter the FIFO once and hold execution across steps. Do not add independent keys or fall back to Agent or legacy signing.

## P0 — Token-detail deposit

The [Perps tab](../../../src/ui/terminal/pages/Assets/components/Holdings/tokenActionTabs.tsx) currently has no `renderPanel`. [TokenDetailPane](../../../src/ui/terminal/pages/Assets/components/Holdings/TokenDetailPane.tsx) falls back to its label. This is separate from the working deposit modal on the Perps page.

- [ ] Implement the panel with the Assets owner. Open it from a fresh terminal session without first mounting the Perps page. Reuse terminal funding logic without starting a second trading session.
- [ ] Bind token, chain, available balance, funding address and Perps destination. Make account mismatches explicit. Invalidate stale quotes and confirmation on account or chain change.
- [ ] Show supported routes, amount limits, fees and estimated credit. Verify insufficient Gas, unsupported tokens and stale quotes before signing.
- [ ] Verify sufficient allowance, finite approval and required reset cases. Preserve earlier hashes on interruption. Never automatically replay a partially submitted batch.
- [ ] Reconcile wallet debit and Perps credit separately. Refresh both balances. A broadcast hash or on-chain success alone cannot prove exchange credit.

## P1 — Manual regression

- [ ] Validate opening, editing, cancellation, partial close, reverse, TP/SL, scale and TWAP against exchange results.
- [ ] Check unified and standard accounts, HIP-3, precision, isolated margin and leverage changes.
- [ ] Check direct and bridged deposits, withdrawal and internal transfer. Cover rejection, delayed credit, reconnect and account switch during execution.
- [ ] Exercise two tabs with pending DApp review and competing Swap. Verify no interleaving, duplicate submission or late updates after SDK disposal.
- [ ] Compare Desktop layout at multiple widths, including populated positions, orders and dialogs. Verify subscriptions are released after navigating away.

Use mocks for routine tests. Do not place real orders, move funds or sign live requests as part of automated QA. Keep Agent grant recognition research separate from V1 trading.
