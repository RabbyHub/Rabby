# Review guide: mover.ts and defi.ts

Read [mover.ts](../../src/background/utils/mover/mover.ts) first: 392 lines, 314 of them code, no imports. Allow about an hour. Then [defi.ts](../../src/background/utils/mover/defi.ts): 180 lines, 151 of them code. It only reads, and can only stop a move.

Run the tests from `bunker/mover` with `node --test mover.test.ts` (41 tests, about 3 seconds) and `node --test defi.test.ts` (10 tests, about 10 minutes). They need Node 22.18 or newer, Foundry and this repository's `node_modules`, and use published test keys. The second one works on a local copy of Ethereum mainnet. It reads from a public provider, or `FORK_RPC`, and every transaction stays on this computer.

## Invariants

| # | Must always hold | Enforced at | Test |
|---|---|---|---|
| 1 | Only a proven destination can receive | [class with private constructor](../../src/background/utils/mover/mover.ts:125), [check before planning and signing](../../src/background/utils/mover/mover.ts:384), [the only place a recipient is written](../../src/background/utils/mover/mover.ts:166) | "not proven", "four kinds of transaction" |
| 2 | The destination can be derived from the backup | [prove](../../src/background/utils/mover/mover.ts:144) | "backup does not give" |
| 3 | The destination is not recorded as exposed, also just before signing | [prove](../../src/background/utils/mover/mover.ts:146), [again](../../src/background/utils/mover/mover.ts:386) | "in the seal record", "used or exposed after" |
| 4 | It has no transaction or code on any network, and "could not check" is not "unused" | [prove](../../src/background/utils/mover/mover.ts:149), [again on this network](../../src/background/utils/mover/mover.ts:240) | "on any chain", "cannot be checked" |
| 5 | A sealed source is refused until retired | [checkEnds](../../src/background/utils/mover/mover.ts:388) | "a sealed source" |
| 6 | Only a native send, `transfer` or `safeTransferFrom` can be made | [encode](../../src/background/utils/mover/mover.ts:166) | "four kinds of transaction" |
| 7 | A transfer uses the nonce at the block where its balances were read | [nonce](../../src/background/utils/mover/mover.ts:226), [balances](../../src/background/utils/mover/mover.ts:243), [same block at the end](../../src/background/utils/mover/mover.ts:290) | "the chain moves while", "the block is replaced" |
| 8 | Never a second transfer on top of one that is waiting | [waiting checks](../../src/background/utils/mover/mover.ts:229) | "stuck", "exactly one lands", "several waiting" |
| 9 | The fee stays within the limit and never uses the kept native coin | [limit](../../src/background/utils/mover/mover.ts:279), [kept coin](../../src/background/utils/mover/mover.ts:280) | "fee limit", "not touched by token fees" |
| 10 | The signed bytes equal the plan in every field, signer included | [comparison](../../src/background/utils/mover/mover.ts:301), [only compared bytes can be sent](../../src/background/utils/mover/mover.ts:311) | "changes any field", "only bytes that" |
| 11 | "Arrived" needs status 1, a block still on the chain, and both balances changed | [outcome](../../src/background/utils/mover/mover.ts:350) | "half a move", "status 1 without" |
| 12 | A failed reading is never zero | [num](../../src/background/utils/mover/mover.ts:95), [whereIs](../../src/background/utils/mover/mover.ts:372) | "never zero", "empty replies" |
| 13 | Stopping at any point and starting again gives the right result | [Mover](../../src/background/utils/mover/mover.ts:184) writes nothing to storage | "closed at any point" |
| 14 | A position `refuse` objects to, or cannot check, does not move | [in plan](../../src/background/utils/mover/mover.ts:261) | "needs care" |
| 15 | An Aave deposit stays while its market has a loan | [refuse](../../src/background/utils/mover/defi.ts:106) | "with a loan" |
| 16 | A Liquity loan stays while an outside manager or delegate, or the old address as batch manager, has power over it | [managers](../../src/background/utils/mover/defi.ts:127), [delegate](../../src/background/utils/mover/defi.ts:132), [batch](../../src/background/utils/mover/defi.ts:135) | "a manager set", "hidden inside", "interest rate" |

Number 9 is exact where the gas fields cover the whole fee. On rollups `l1` is an estimate. Numbers 4, 7, 8 and 11 rely on the network source telling the truth.

## Questions to ask while reading

- Can anything reach `eth_sendRawTransaction` without the comparison in `sign`? `send` is the only caller, and it refuses anything `sign` did not return.
- Can text become a recipient? Only `to.address` in `encode`, and only `prove` makes one.
- What does each error leave behind? Before `send`, nothing. After it, only the chain knows, so plan again.

## What this file trusts

- `sign` must not broadcast. `decode` must recover the real signer and reject access lists and authorizations.
- `derive` must really start from the backup, with the passphrase typed again.
- `reasonFor` must be the seal's record, loaded.
- A lying network source can cause wrong amounts, failed transfers and fees up to the limit. It can also claim "arrived" falsely, or hide that the destination was used elsewhere. It cannot choose who receives.
- The contract addresses in `defi.ts`. A test asks the contracts themselves whether they belong together. Compare them with Liquity's and Aave's published lists too.
- The caller chooses the order, the kept amounts and the list of native coin addresses. Native coin goes last, or early with generous fee money held back.

## Were the tests tested?

In `mover.ts` I disabled or changed each check, one at a time: 44 edits, and 40 broke a test. Of the other four, two changed nothing because my script missed its target, and the test "half a move" covers those lines. One removed a type check that the next condition repeats. One read native coin at "latest" instead of the chosen block.

The reviewer found more edits that no test catches, so check these by eye:
- The simulation, gas estimate, destination check and native balance all use `block` (lines 240 to 278).
- `outcome` reads the count before the receipt.
- `maxAge` is 3600 by default.
