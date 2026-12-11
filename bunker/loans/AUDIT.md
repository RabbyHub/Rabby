# Audit notes: LoanShift.sol and LoanToLiquity.sol

7 December 2026. AI review only, not a human audit. Eight reviewers each walked one checklist from [austintgriffith/evm-audit-skills](https://github.com/austintgriffith/evm-audit-skills): general, precision math, ERC-20, flash loans, lending, swaps and pools, assembly and CREATE2, access control. They read the code and the called contracts' source, and made read-only calls to mainnet. The step that files GitHub issues was not run. A ninth reviewer tested attacks on a local copy of mainnet.

**Result:** nothing critical or high. No reviewer found a way to take anyone's funds. Both contracts pull only from the caller, and Morpho calls back only the contract that asked for the loan, so an approval given to them cannot be used by anyone else.

## Changed

| Finding | Severity given | Change |
|---|---|---|
| A USDT loan could not move: USDT's `approve` returns nothing | Medium | Token calls accept an empty reply. A test moves a USDT loan |
| Front-running the Curve swap could take the whole BOLD margin | Medium | `minSpare`: the least USDC the swap must leave over, signed by the user. A test shows a squeezed swap reverts |
| The swap had no time limit | Low | `deadline` |
| Someone could open a Liquity loan with the expected id first and block the move | Low | The id now mixes in the caller's address. A test shows another caller gets a different id |
| The Aave pool was chosen by the caller, so a fake pool could leave an allowance behind | Info | Fixed to Aave Core |
| An owner that can never sign, such as the helper or a contract, would lock the position | Info | Refused |
| A collateral entry with nothing in it blocked the move | Info | Refused with a clear reason |
| Only the moved debt was checked afterwards | Low | The old address must owe nothing at all afterwards |
| Some tests proved less than their names: "nobody can move someone else's loan" failed only because that caller had no loan | Tests | That caller now has a loan of its own, and the old address's deposit is checked untouched. Direct calls must revert, not just fail. The helpers must hold no allowance afterwards. The Safe's guard and fallback handler are read from storage. The spare USDC must reach the new address |

The attack reviewer's front-run test took the whole margin: the new address received 0.0007 USDC instead of 50. On a $10k loan the attack lost the attacker 536 BOLD in pool fees, so it pays from about $100k of debt. `minSpare` now stops it.

## Accepted, documented in SPEC.md

- Aave checks the new borrow against the loan-to-value, not the liquidation level. Positions near liquidation, and collateral with a loan-to-value of 0, cannot move. It reverts, nothing is lost. The wallet should check first.
- GHO, and debts larger than Morpho's balance of that token, cannot move.
- The approval and the move are two transactions. Someone else holding the old key could act between them. Use a private relay. A permit inside the move would close this, and is not built.
- Someone can block a move by creating the Safe at its future address first, or by sending it 1 wei of another deposit token. It costs them money. Retry with another salt.
- After the move, changing the Liquity rate or the Safe's settings needs the new key's signature. Defending the position does not.
- Interest makes an exact aToken approval too small a block later. The wallet should approve a little more.

## Findings by reviewer

General: 2 medium, 2 low, 3 info. Precision math 1 medium, 1 low, 3 info. ERC-20 1 medium, 3 info. Flash loans 1 medium, 1 low, 3 info. Lending 2 medium, 3 low, 3 info. Swaps and pools 1 medium, 2 low, 1 info. Assembly and CREATE2 3 info. Access control 1 low, 4 info. Most are the same few issues found several times.
