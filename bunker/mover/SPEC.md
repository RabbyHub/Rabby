# Moving funds: design

4 December 2026. Written for Rabby v0.94.19, commit `e1931e2c`.
Status: the core and the Aave and Liquity checks are written. They are tested on a local chain and on a local copy of Ethereum mainnet. The code is not integrated into Rabby, not audited, and has never sent anything to a public network.
Decided by the user on 4 December 2026: one asset at a time, and no payee in this code.

This replaces Parts 2 and 3 of [the bunker mode spec](../seal/SPEC.md). Part 1, the seal, stays as it is.

## The design in one sentence

**Move all of this asset, except what I keep, to my next address.**

That one operation does both jobs:

| Job | How |
|---|---|
| Empty an address whose key is exposed | Keep nothing |
| Start spending from a sealed address | Keep what you want to spend. The savings leave for a fresh address. The old address becomes your spending address, and you pay from it with Rabby's ordinary send screen |

The second row is the main idea. Other designs send the payment and then rescue the change. Here **the payment stays and the savings leave**, so this code never pays anyone. It has no recipient field, so a pasted lookalike, a poisoned history entry, an exchange address or a phishing address cannot get in. A repeated transfer cannot pay anyone twice.

The code is [mover.ts](mover.ts): 392 lines, 314 of them code, no imports, no contract, nothing stored. A second file, [defi.ts](defi.ts), holds what it must know about Aave and Liquity.

## How it works

1. **Prove the destination.** Derive it again from the backup and compare it with the account in the signer. Refuse it if the seal has any record of it, or if it has a transaction or code on any network. A network that cannot be read blocks it, until the user accepts that network by name.
2. **Plan one transfer.** Read the nonce and balances at one block. Simulate the transfer. Work out the amount and the worst fee. Nothing is signed.
3. **Sign it, and compare every field** of the signed bytes with the plan, including the recovered signer.
4. **Send it.** A broadcast error is shown but decides nothing.
5. **Ask the chain what happened.** "Arrived" needs a receipt with status 1, in a block still on the chain, in which the old address lost some of the asset and the new one gained some.
6. Choose the next asset and repeat.

**Why it needs no saved queue.** Every transfer uses the next nonce the network reports, and a chain accepts a nonce once. If the browser closes, a transaction is dropped, or two windows are open, plan again. The new transfer takes the same nonce as the old one, so at most one can land. If the old one landed first, the new reading shows it. A queue could get stuck or disagree with the chain, as one existing tool does (see "Prior art").

**Stopping is always allowed.** Each asset is at the old address or the new one, and the user owns both.

## Aave and Liquity

Many DeFi positions are ordinary tokens or NFTs, so the same transfer moves them. Some are tied to the address and cannot move. A few can move and should not yet. [defi.ts](defi.ts) handles the last two groups for **Aave v3 and Liquity V2 on Ethereum**. It never repays, withdraws or swaps anything. The user does that on the protocol's own site, from the old address.

| Position | What happens |
|---|---|
| Aave deposit, no loan in that market | Moves. The new address can withdraw it |
| Aave deposit, with a loan in that market | Refused: "Repay your Aave loan first" |
| Aave loan | Cannot move. Listed as "repay it first" |
| Liquity V2 loan | Moves whole, collateral and debt together, in one transfer |
| Liquity V2 loan with an outside manager | Refused until that manager is removed. The message names the manager and the contract |
| Liquity V2 loan whose interest rate a delegate or the old address sets | Refused until that ends. An ordinary batch manager is fine, and about half of all loans have one |
| BOLD | Moves like any token |
| Liquity Stability Pool deposit, or collateral left over from a liquidation | Cannot move. Listed as "withdraw it first" or "claim it first" |

**Why Liquity managers matter.** The permission to withdraw belongs to the loan, not to its owner, so it stays when the loan moves. In our test a manager took collateral after the move, and it landed at the old address. Liquity's website also makes its own helper contract the manager of most loans. That is fine, but each helper keeps a second manager of its own, so the code checks all of them. Our reviewer read 184 live loans: 3 would be refused, each with a real outside manager.

**Defending a Liquity loan from a sealed address.** Anyone can normally add collateral or repay, so a spending address can do it and the sealed address signs nothing. For a loan opened on Liquity's website this goes through the helper contract (`addCollWithRawETH`, `repayBold`). It does not work if the owner limited who may add. Changing the rate, borrowing or withdrawing needs the owner's signature, which exposes that address.

**Choices and limits**
- Aave would allow moving part of the deposit while a loan is open. We refuse, because less collateral brings the loan closer to liquidation. This also stops a deposit that was not set as collateral.
- Every token move on Ethereum reads four Aave markets first. If one cannot be read, the move stops and the message names that market. If Aave retires a market, the list must be updated.
- A loan you cannot repay keeps its Aave deposits behind the exposed key. The code does not change that.
- **Moving a whole Aave loan, experimental.** Aave lets another account borrow for the new address only after that address approves, which would publish its key. Two contracts in [loans/](../loans/) avoid that. Each runs in one transaction signed by the old address and borrows the debt from Morpho for that transaction, without a fee. The new address signs nothing, and if any step fails, nothing moves.

  | | [Into a new Safe](../loans/LoanShift.sol) | [Into a Liquity loan](../loans/LoanToLiquity.sol) |
  |---|---|---|
  | What you end with | The same Aave loan, held by a Safe whose only owner is the new address | A Liquity V2 loan whose NFT is at the new address. No contract holds it |
  | How | Repay, send the deposits to the Safe's future address, create the Safe. While it is created, and only then, it borrows the same debt | Repay, withdraw the WETH, open a Liquity loan for the new address, sell the BOLD for USDC on Liquity's Curve pool |
  | Lender, rate, rules | Unchanged: Aave | Liquity's. You choose the rate. Low rates are redeemed first |
  | Extra cost | None | Curve swap and Liquity's upfront fee (about a week of interest) |
  | Gas, 10,000 USDC against 10 WETH | 751,000 | 1,337,000 |
  | Covers | Any single debt asset Morpho holds enough of, including USDT. Not GHO | USDC borrowed against WETH on Aave Core only |
  | Defend it without the new key | Anyone can repay or supply for the Safe on Aave | Anyone can add collateral or repay |
  | Later | The Safe can switch to another fresh owner without moving the loan | Moves like any Liquity loan |
  | Tests on a local mainnet copy | 6, in [shift.test.ts](../loans/shift.test.ts) | 5, in [convert.test.ts](../loans/convert.test.ts) |

  **Reviews.** Eight AI checklist reviewers (the ethskills audit method) read both contracts, and one more tested attacks on a local mainnet copy. None found a way to take anyone's funds, or anything critical or high. What they found, and what changed, is in [loans/AUDIT.md](../loans/AUDIT.md). No human has audited them.

  **Not in the mover.** 90 and 72 lines of unaudited Solidity. They call audited contracts (Aave, Morpho, Safe 1.4.1, Liquity, Curve), but the way they combine them is new. In the Safe route a contract now holds the position, which is the "new trust" the plain-transfer design avoids.

  **Limits for both.** Each reverts, so nothing moves, in these cases:
  - Aave would refuse a new borrow of that size: collateral with a loan-to-value of 0 (USDC, USDT, DAI and others on Core today), a position above its loan-to-value, or a frozen debt reserve.
  - The old address owes in more than one asset.
  - Morpho holds less than the debt.
  - For the Liquity route: Liquity refuses new loans, the Curve pool is too shallow, or the swap leaves less than the minimum the user signed.

  Send through a private relay. The approval and the move are two transactions, and anyone else holding the old key could act between them.

  **We found no one doing this.** DeFi Saver and Summer.fi move positions into a smart wallet owned by the same person who signs. We found no tool that creates the wallet or opens the loan for an unused owner, so that the owner never signs. The search was short.
- If you have no money to repay with, Aave's own "repay with collateral" uses a flash loan to sell part of the deposit and close the loan. Only the old address signs. The rest of the deposit can then move. It costs a swap, may be taxed, and ends the loan instead of moving it.
- **Not covered:** Aave V4 and v2, Liquity V1, the first V2 deployment, other lending protocols, and other networks. `tiedTo` says nothing about them, so an empty list does not mean nothing is tied to the address. For Aave V4, withdraw in Aave's app first.
- Other receipt tokens, such as vault shares and pool tokens, move if they are ordinary tokens or NFTs. Nobody checked their permissions, as we did for Liquity.

## Why this one

Five AI agents worked separately, each in one expert role: EVM, cryptography, wallet engineering, user safety and prior art. No human expert has reviewed this yet. The four who judged designs all chose plain transfers for the first version.

| | **Plain transfers (chosen)** | Key-hash vault or ERC-7962 wrapper | EIP-7702 batch | Vault with hash-based signatures |
|---|---|---|---|---|
| Lines to review | 314, plus 151 for Aave and Liquity | About 25 to 250 Solidity, plus the wallet side (estimates) | About 15 to 50 Solidity, plus 150 to 250 (estimates) | 42 to 56 Solidity in prototypes, plus about 300 (estimate) |
| New trust | None | A contract holds the money | Code that runs as your address, and stays after the transaction | A contract holds the money |
| After a partial failure | The failed asset stays at the old address. The rest have moved | Nothing stranded, or everything reverts with the key now visible | Same | Nothing behind an ECDSA key |
| While a transaction waits | Key visible | Key visible | Key visible | **A thief gains nothing** |
| Gas, 1 token | 48,600 | 65,500 | About 69,300 (part estimated) | 206,000 to 257,000 |
| Gas, 5 tokens | 243,000 | 198,000 | About 199,000 (part estimated) | 351,000 |
| Assets | Native coin, ERC-20, ERC-721, ERC-1155 | What the wrapper supports | Anything the account can call | Most |
| Hardware wallet | Known tokens shown clearly | Unknown contract call, usually blind signing | Removed from Ledger's default app 1.24.0. Rabby refuses most 7702 | No device signs it, as far as we know |
| If the attack claim is wrong | Harmless | Contract risk for nothing | Lasting delegation for nothing | Contract risk for nothing |

Contract gas excludes deployment, which was 470,000 to 665,000 in our prototypes.

- **ERC-7962** is better at one thing: payment and remainder happen together. But an ordinary address is already a hash of a public key, so wrapping hides nothing more. The ERC also accepts any nonzero 32-byte recipient, so a wrong one can lose the money for good.
- **EIP-7702** saves about 18% of gas at five tokens. One paused token reverts a strict batch after the key is visible.
- **The hash-signature vault** is the only option that protects a waiting transaction. It is the one to revisit if key recovery in minutes is ever confirmed. Until then an unaudited contract is the larger risk. Signing two messages with one of its keys can lose the vault, so restoring a backup becomes dangerous.

### What changed after review

The first version signed several transfers and sent them together, as two experts advised, to shorten the time the key is visible. A separate AI reviewer who was not on the panel broke it. If one broadcast failed, an older transfer could land later and take the kept amount. If a token transfer reverted, the native coin still left, and the token had no fee money.

So the code now moves one asset at a time. **The cost:** when a sealed address starts spending, its other assets wait behind a visible key for a few more blocks. If keys fall in weeks or hours, those blocks change nothing. If they fall in minutes, neither version is enough.

## What it cannot do

**It cannot protect**
- A key that someone has already computed, or a leaked seed or infected computer.
- A transaction while it waits, if keys can be computed in minutes or less.
- The amount you keep. It sits behind a visible key until you spend it, so keep little and pay soon.
- Anything that reaches the old address later: refunds, salary, airdrops, rewards. Plan the move again for those.
- Other networks. The first signature exposes the address on all of them. Each needs its own move, and a separate sealed address per network avoids most of that work.

**It cannot move**
- Staked, locked or vesting deposits that are not ordinary tokens or NFTs, Aave loans, perps balances, unclaimed rewards.
- Safe ownership, contract admin roles, validator withdrawal addresses, some ENS rights.
- NFTs with their own transfer functions, such as CryptoPunks.
- Permissions that other accounts gave to the old address. These endanger the other account, and a balance scan cannot see them.
- Assets nobody told it about. It finds nothing by itself.

**Known limits, accepted**

| Limit | Result |
|---|---|
| An approved spender takes tokens between plan and transfer | Less than the kept amount may stay. The rest is at your new address. A test shows this |
| A network source lies about the nonce | A signed transfer can wait and land later, with the same result. A test shows this |
| A network source lies about a balance | Too little moves, or the transfer fails and costs its fee |
| A network source lies about results or history | It can say "arrived" when nothing did, or hide that the new address was used. So keep the old seed, and compare with a second source for large amounts |
| A source is up to an hour behind, or this computer's clock is slow | "Nothing to move" may be out of date. The message names the block |
| Two nodes behind one source are on different forks | Nonce and balances may not match. Less than the kept amount may stay |
| A larger deposit reaches the old address in the same block, or the node lacks the receipt | A real arrival shows as "unproven" or "nonce used". `whereIs` shows where it is |
| A token has two contract addresses | Set the same kept amount on both, or one can empty it |
| The native coin also has a token address that is not listed | The fee money and kept coin could leave as a "token" |
| A token charges a fee or rounds | What arrived is shown. One unit may stay |
| Rollup data fees | Estimated, not capped. The fee limit is firm only where there are none |
| Dust | Unused fee money stays. Native coin does not move if the fee could exceed a tenth of it |
| A very quiet network | A newest block over an hour old is refused until the user accepts its age |

## How it connects to the seal

| Seal | Mover |
|---|---|
| `reasonFor(address)` | Destination: any record refuses it. Source: must be recorded, and "attempted" is not enough |
| `markExposed(address, 'retired')` | The user retires the sealed address on its own page first. The mover cannot do it |
| `beforeSign` in the keyring | Runs again on every signature, because the mover signs through `keyringService.signTransaction` |
| Mode stays on | The new address stays sealed, so a later login cannot undo the move |

`bunker.ts` needs no change.

## What Rabby must add around it

About 250 lines in our estimate, not written yet.

**Adapters**
- `rpc`: use `RPCService.defaultRPCRequest` (`src/background/service/rpc.ts:240`). Do not use `requestETHRpc`, which reuses `eth_call` and `eth_getCode` answers for up to about 10 seconds, or `requestCustomRPC`, which returns a whole reply object when the result is empty.
- `sign`: `keyringService.signTransaction` (`src/background/service/keyring/index.ts:936`). Do not use `ethSendTransaction`, which signs and broadcasts together.
- `decode`: `TransactionFactory.fromSerializedData`. Reject access lists and authorizations. The version in [test/chain.ts](test/chain.ts) shows this.
- `refuse`: the function in `defi.ts`. Show the list from `tiedTo` before the first move and again at the end, with the networks and protocols it did not check.
- `nativeTwins`: token addresses that are the network's native coin. Polygon and Celo have one. The list must be checked against each network's documentation.
- One `Mover` in the background service. Popups send choices, never a plan.

Keyrings that only return a transaction hash (WalletConnect, Coinbase) and contract accounts (Safe, Cobo) are excluded. Each hardware device needs its own test.

**Choosing the destination address**
- Preview addresses and take the first one that passes `Destination.prove`. Do not call `addAccounts`, which can bring back a removed, exposed address as new.
- Seed phrase: the next address of the same seed, unless its extended public key (xpub) was exported or the phrase may have leaked.
- Hardware or QR wallet: treat the xpub as leaked. Use a new seed, or a hardened account (`m/44'/60'/i'/0/0`) whose xpub never left the device.
- Passphrase wallet: ask for the passphrase again and derive with it. Otherwise the code compares two answers made from the same mistake.
- New seed: ask for every word after a lock and reopen. Never ask for a hardware wallet's words.
- Never prove control with a signature, because that exposes the new address. A small test transfer proves delivery, not control.

**The screen**
- Order: one low-value asset first as a rehearsal, then the most valuable, native coin last. Nothing starts by itself.
- If most of the value is native coin, move it early but leave generous fee money in `keepNative`, then move the rest at the end. If that money runs out, use another exposed address for fees, never the new one.
- When tokens are kept to spend, keep native coin for their fees too.
- After each transfer go on to the next asset, whatever the result. Offer failures again only on request, because a broken token fails every time.
- Show the full destination address, and tell hardware users to compare it on the device. If a device cannot show an asset clearly, leave the asset where it is. Never ask for blind signing.
- Read the source's code before planning. If it has delegated code, say that this code can move anything left there. Do not rely on the seal's reason for this, because it keeps only the first reason it recorded.
- Show one total for both addresses, and three lists: at the new address, still at the old one, could not check. Never "safe", never "everything moved".
- Say that moving links the two addresses publicly, and that approvals for the old address also apply to anything that arrives there later.
- "Nothing to do" is the normal advice for an address with no signature found.
- End with a recovery card holding no secrets: path, account number, address and date. Some wallets stop restoring at the first empty account, so a correct seed can look empty. **Keep the old seed.**

## What is new, and what is not

The search covered public, English, indexed sources, so finding nothing proves little.

**Not new:** sending change to a fresh key (Bitcoin, ERC-7962), native coin last, fresh-destination checks, working from live balances (BunkerERC), a sweep that takes no destination (PwndaWallet, for other chains), one-time keys and hash-signature vaults.

**We found no one doing:**
1. One operation between ordinary EVM addresses that covers both emptying and spending, where the payment stays and the savings leave. We are moderately confident in this.
2. An EVM mover with no recipient input, tied to a record of exposed addresses. Less confident, because the rule exists elsewhere.

This is a small combination of known rules, with no new cryptography. Removing the payee and the stored queue is what makes it short enough to review.

### Prior art

Code was read, not run.

| Project | What it does | Difference |
|---|---|---|
| [bunker-mode-wallet](https://github.com/NachoLLMJS/bunker-mode-wallet) | Sweeps on mainnet to a typed address | Saves a journal without nonces. A sped-up transaction can block it for good |
| [BunkerERC](https://github.com/BunkerERC/bunker), which has a token | Sweep plus a hash-signature vault | Typed destination. If the final scan fails, its screen says "nothing" is left |
| [SilentCicero/bunker-wallet](https://github.com/SilentCicero/bunker-wallet) | Changes a Safe's owner after each action | A failed call also undoes the owner change |
| [Ephemeral-Keys-Protocol](https://github.com/RivaLabs-Core/Ephemeral-Keys-Protocol) | Specification for an account with a new hash key per action | New contracts, and one permanent backup key |
| [eip7702-one-time-signers](https://github.com/Marcolopeez/eip7702-one-time-signers) | One-time signers through EIP-7702 | The original key still controls the account |
| [qhost](https://github.com/bigrceo/qhost), which has a coin launcher | Payment plus remainder to the next vault in one action | Needs its vault contract |

Several of these have no licence, so nothing was copied.

## Changes this asks of the bunker mode spec

I edited nothing outside this folder.

1. Replace Parts 2 and 3 with this document.
2. In Part 1, "Finding exposed addresses" says to use `requestETHRpc`. Its code check can be up to about 10 seconds old. Use `defaultRPCRequest`.
3. In "What is new here", remove the claim about listing what did not move. BunkerERC already lists what is left.

## Before any real use

- Adapters, screens and destination picker, with tests for each hardware device.
- Tests on an OP-style rollup, on Arbitrum, and on networks with unusual balances, such as Monad and Tempo. Our local chain covers none of these.
- `eth_estimateGas` with a block argument on each provider Rabby uses.
- An outside audit. Until then, test seeds and small amounts only.
