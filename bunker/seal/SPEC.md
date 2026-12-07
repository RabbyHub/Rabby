# Bunker mode for Rabby: design spec

Draft 3, 4 December 2026, after a red-team review and a review of the built code. Updated 7 December 2026 after a review of the screens: completed signatures are recorded, the refusal shows before the Sign button, and a damaged record can be replaced. A second pass the same day made the words shorter, renamed "retire" to "unseal" on screen, and kept the result of the network check. Written against Rabby v0.94.19, commit `e1931e2c`.
Status: Part 1 is built and tested, not audited. Parts 2 and 3 below are the first design. They were replaced by the mover, in [../mover/SPEC.md](../mover/SPEC.md), which is a separate pull request.

## The idea

A signature is what reveals an address's public key. So the wallet should treat signing as something an address can be protected from.

**In bunker mode, an address that has never signed cannot sign.** Rabby refuses, in one place, before the key is touched. To use the address you unseal it (the code and the stored record call this "retire"): a deliberate, permanent step, after which the address counts as exposed forever and its remaining funds should move to the next sealed address.

Three parts, shipped separately:

1. **Seal.** A permanent record of exposed addresses and one check before every signature. Moves no money.
2. **Evacuate.** A reviewed, step by step move from exposed addresses to a sealed one.
3. **Spend and rotate.** When a sealed address must spend, the remainder leaves first and the payment goes last.

## What it protects against, and what it cannot

The threat is someone computing a private key from a public key, slowly and at high cost. Justin Drake [said on 3 December 2026](https://x.com/drakefjustin/status/2128545577956782355) that a better classical attack exists. No runtime is public, he calls his own numbers speculative, and we found [no AI lab or agency confirming it](https://unchainedcrypto.com/justin-drake-says-ai-found-an-attack-on-bitcoins-curve-tells-binance-to-migrate-asap/). He says holders under $10M need to take no action now. The feature must be worth having if he is wrong, and must never hurry anyone.

| Attack takes | Does this design help? |
|---|---|
| Weeks or days per key | Yes |
| Hours | Only if the old address is emptied promptly |
| Minutes | Barely. The key is visible while the transaction waits |
| Seconds | No |

It cannot make every exposed wallet safe:

- A seed synced to a phone or imported into another wallet can sign there. The seal only covers this copy of Rabby.
- An exposed address stays exposed. Only its assets can move.
- Some things do not move by transfer: staked or vesting tokens, loans, Safe ownership, contract admin roles, perps balances, future airdrops, some ENS rights.
- A fresh address holding a token still depends on that token's own admin keys, bridge and chain.
- Rabby cannot see signatures made in other wallets, or most past website logins. Zero transactions is not proof that an address never signed.

So the interface never says "safe". It says "exposed", "no signature found" or "could not check".

## Part 1: Seal

### The record

[`bunker.ts`](../../src/background/service/bunker.ts): 192 lines, 24 passing tests of its own. It stores `enabled`, a reason for each recorded address, and the last network check that found nothing for an address (when, how many networks answered, how many did not). That last part is a note for the screens and never unseals anything. Entries are never removed, including when an account is deleted.

| What is recorded for the address | Mode off | Mode on |
|---|---|---|
| Nothing | Recorded as "attempted" before the key is used, then signs | **Refused** |
| Attempted (may have been cancelled) | Signs | **Refused** until retired or found exposed |
| Signed: a keyring returned a signature | Signs | Signs |
| Exposed: used on chain, or retired | Signs | Signs |

Messages signed for websites also reveal the key, to that site. Rabby keeps a short history of them (the last 100, in this copy of Rabby only). The status reports how many it holds for the address, and whether the history is at its limit (older messages were then dropped), so the screen can say so. It does not unseal: a window can write that history without the password, so the owner retires the address instead. Messages signed in another wallet cannot be seen at all.

- The storage write completes before the key is used. Rabby's usual store does not wait for its write (`src/background/utils/persistStore.ts`, `persistStorage`), so this module awaits `storage.set` itself.
- A cancelled signature never unseals an address. It only stops the address being offered as a fresh destination.
- A completed one does. After the keyring returns a signature, `afterSign` records the address as "signed", and it keeps signing when the mode is switched on. Its public key is already out, so sealing it would protect nothing and would lock the owner out of an address in daily use. If that write fails, the entry stays in memory until the wallet restarts.
- "Signed" is only known from the moment this code runs. An address that signed before that, or in another wallet, has no entry until the scan finds it or its owner retires it.
- With the mode off, a failed write does not stop ordinary users from signing. The entry stays in memory, and switching the mode on fails until it is saved. A browser restart before that loses it.
- Each check and its write run as one step, so a mode switch cannot slip between them.
- `init()` runs in `restoreAppState` before `tryUnlock()`. If it has not completed, nothing signs.
- A record that fails validation loads nothing, so nothing signs. The status then reports `damaged` and every address as sealed. The address page offers "Replace record" behind the password (`resetBunkerRecord`). It works only while the record cannot be loaded, and it writes an empty record with the mode on: every address is sealed until it is checked or retired, and addresses retired before must be retired again.
- If storage was wiped, the record starts empty with the mode off. Not built: when a vault exists without a record, Rabby should say so and offer a new scan.
- With the mode on and storage full, retiring and switching off both fail. Not built: the message should say to free space, because the funds are not lost.

### The guard

Every signing method in `keyringService` already goes through `signWithPairingCredsPersistence` (`src/background/service/keyring/index.ts:885`): transactions, messages, personal messages, typed data and EIP-7702 authorizations. The guard goes at its top, and `afterSign` is called once the keyring has answered:

```ts
if (!KEYRINGS_WITHOUT_OWN_KEY.includes(keyring?.type)) {
  if (!signingAddress) throw new Error('No signing address');
  const wasUnlocked = this.isUnlocked();
  await bunkerService.beforeSign(signingAddress);
  if (wasUnlocked && !this.isUnlocked()) throw new Error('Wallet locked');
}
```

Safe and Cobo accounts are skipped because the address there is a contract. Their owners sign through the same method under their own address, so owners are covered. The lock check is there because the guard waits for storage, and the wallet can be locked during that wait.

Changes outside the guard:

| Gap | Change made |
|---|---|
| Keystone over USB can sign through `requestKeyring('signTransactionUrViaUSB')`, which skips the guard | It accepts only the request that a guarded signing call already put in Keystone's store |
| A Keystone request made before the mode was switched on could still reach the device | Switching the mode on cancels any waiting Keystone request |
| `requestHDKeyringByMnemonics` calls any method by name on the live seed keyring. A Rabby page that holds the seed phrase could sign through it; websites cannot reach it | It uses the same allowlist as `requestKeyring` |
| `eth_getEncryptionPublicKey` publishes another elliptic curve key made from the same secret | Treated like a signature: refused when sealed, recorded as attempted before and as signed after |

**Cut for size:** an earlier build recorded a Safe owner as exposed when its signature, made in another wallet, was imported. It was about 50 lines for a rare case. Without it such an owner stays sealed until retired, which is the cautious outcome.

`signPersonalMessageWithUI` drops its inner promise, but nothing calls it, so it was left alone.

**Limit:** a request already showing on a hardware device, or a QR code already on screen, when the mode is switched on can still be approved there. Rabby cannot take it back.

### Gas Account

While testing, Rabby signed a Gas Account login by itself, with no prompt, after an address with a gas balance was imported. That login reveals the public key. It goes through the guard, so with the mode on a sealed address is refused. With the mode off it is recorded as attempted, then as signed once the login is made. So an address that Rabby logged in to Gas Account is not sealed when the mode is switched on later, and its page says it has signed.

### Finding exposed addresses

Runs for every covered address, hidden ones included, before the mode is switched on, and again on request. It reads the transaction count on each of Rabby's built-in networks (66 at the time of testing):

- Count above zero: exposed. Save it. An applied EIP-7702 authorization also raises the count, so account code needs no separate check.
- Error, timeout or malformed reply: **unknown**, never zero. The switch-on dialog shows how many addresses were not fully checked. They are sealed.
- Zero everywhere: "no transactions found". It never means the address has not signed.
- **Networks and RPC URLs the user added are never asked.** A website can propose them, and one false answer would unseal an address for good.
- Tempo keeps separate transaction counters, so a normal count may miss activity there. An address used only on Tempo would be sealed by mistake, and can be retired. Not checked yet.

By default these lookups go through Rabby's servers or its default RPC providers, which then see the addresses together. The address page says "Asks Rabby's servers." beside the check link. Switching the mode on first shows how many addresses will be checked and what is asked, and starts only after "Check and continue".

**Check before refusing.** An address added after the mode went on, or one whose check could not finish, may already be in use. When a signing screen opens for a sealed address with no complete check on record, the screen runs the check once and says "Checking networks before refusing...". A hit unseals the address as any other check does. Nothing found leaves it sealed, and the result is kept so the next screen does not ask again. A website can cause this check by asking for a signature. It learns nothing from it, and the answer comes from the built-in networks only.

### Unseal

On screen the action is "Unseal". "Retire" read as "stop using", and the action does the opposite. The controller method and the stored reason keep the old name (`retireBunkerAddress`, `retired`), so no saved record needs changing.

Reached only from the address page, never from a website request. It is a row of its own, apart from the harmless check link. It asks for the password and one ticked warning, with the last four characters of the address in the title, then records the address as exposed. Every bunker dialog now has one tick, for the one consequence that hurts, and the password. There is no "sign once" option: one signature is full exposure, and a per-signature exception would need its own approval logic to review.

Switching the mode off also lets any sealed address sign, so it needs the password and a plain warning.

### Copy

All text is in `page.bunker` in `_raw/locales/en/messages.json`. It is English only for now, and other languages fall back to it. No line is longer than two short sentences, and none says "safe". While the mode is off the address page shows the switch and nothing else. With it on, an address is "Sealed" or "Not sealed", with one sentence saying why. A signing request for a sealed address opens with the Sign button off and one line under it:

> Sealed by bunker mode. This address can't sign.

Cancel is the only action, and the website gets the usual user rejection. The screen reads `sealed` from `getBunkerStatus` and checks it before every other reason the button may be off, so gasless and Gas Account cannot switch it back on. The signing screen does not offer to retire the address: a website opens that screen, so the way out stays on the address page.

The guard still refuses in the background whatever the screen shows. Its error is `transactionRejected` with `data: { bunker: 'sealed' }` and the same one-line message.

If that reaches a waiting screen (private key, Ledger, imKey, the common hardware one), the title is "Not signed" with one button and no Retry. An earlier build showed it in Rabby's standard failure window, titled "Fail to create: Please Retry", where Retry could never work.

**Flows without the approval screen.** The Gas Account login dropped every error, so a refused login showed nothing. It now shows the one-line message. Perps shows the message through its own error handling on the main path. Some of its background steps log errors to the console only, for the refusal as for any other error, and were left as they are. Neither was run in a browser.

## Part 2: Evacuate

*First design, kept for the record. Replaced by the mover.*

Plain transfers between ordinary addresses. No new contract, no EIP-7702 delegation, no bundler. Each confirmed transfer is final, so stopping halfway is always a valid state.

**Choosing the destination**

1. It must be controlled by this wallet, not exposed, and have no signature found on any chain. An unknown chain blocks it until the user names that chain and accepts the gap.
2. Do not call "derive next address" as it stands. `addAccounts` in the HD keyring starts at index 0 and takes the first address not currently loaded, so **an exposed address the user once removed can come back as new**. Preview addresses, skip any that are recorded or used, and add the chosen index explicitly.
3. **Seed phrase wallets:** a new address from the same seed is acceptable, unless the extended public key (xpub) was ever exported.
4. **Hardware and QR wallets:** treat the xpub as leaked. Whoever has it can attack the parent key and reach every ordinary child address, used or not. Rabby itself stores Keystone's xpub unencrypted on disk. Use a new seed, or an account branch that was never exported.
5. Check the backup by asking for three random words and deriving the destination again. The existing check returns "backed up" when nothing was recorded (`wallet.ts:4238`). Never prove control with a signature, since that would expose the new address.
6. **Passphrase wallets:** Rabby does not save the passphrase. After a restart the keyring can derive from the empty one, so a picker that skips the prompt could send funds to an address the wallet then cannot sign for. Ask for the passphrase, verify it with `checkPassphrase`, derive again and compare.

**Order on each chain**

1. Send a small test. Wait for a confirmed receipt and check the balance arrived.
2. Tokens and NFTs, most valuable first.
3. Native coin last, with the amount recomputed after everything else confirms.

**Rules**

- The user reviews the plan and starts it. Nothing is chosen, swapped, bridged or sent automatically.
- Stop at the first failure and offer to retry or skip.
- Success means a receipt with status 1 and a new balance reading. Rabby's `sendTransaction` currently resolves for a reverted transaction too (`src/ui/utils/sendTransaction.ts:621`), so the plan must check for itself.
- Pass the source account explicitly. The default is whichever account is selected at that moment.
- The destination never logs in to Gas Account. An exposed source may, when it has tokens but no native coin.
- Rebuild the plan from live balances each time it opens. There is no saved queue to corrupt.
- Finish with a list headed "Not moved: still controlled by the exposed key", plus "we may not see everything".
- Suggest leaving an asset where it is when the fee is above 2% of its value. That threshold is a judgment call.

## Part 3: Spend and rotate

*First design, kept for the record. Replaced by the mover.*

Normal wallets pay first and leave the rest behind a key that is now visible. Bunker mode reverses that:

1. Prepare the next sealed address and review the whole plan before the first signature.
2. Retire the current address.
3. Send the valuable remainder to the next sealed address.
4. Make the payment.
5. Send the last of the native coin.

Before step 3, simulate the payment and hold back the payment, its gas and a margin. If that runs out, topping up from the new address would expose it. After step 5, scan again, because swaps and refunds return assets to the old address.

If the process stalls, what is left behind is the payment, not the savings. Other chains need the same treatment, because one signature exposes the address everywhere. Offering a separate sealed address per chain avoids most of that work.

Rabby's "MEV" push option must not be described as private. With some chain settings the raw transaction goes to a normal RPC first (`provider/controller.ts:1256`).

## What is new here

Searches were limited, so this is our reading, not a guarantee.

- **Already done by others:** scanning and sweeping to a fresh address with the native coin last ([bunker-mode-wallet](https://github.com/NachoLLMJS/bunker-mode-wallet)), and changing a Safe's owner after each action ([SilentCicero/bunker-wallet](https://github.com/SilentCicero/bunker-wallet)). Rotating after each spend is Drake's own advice.
- **We found no one doing:** a wallet that refuses, at the key itself, to let an unexposed address sign, with a permanent record written first. Also remainder first spending with ordinary addresses, and an explicit list of what did not move. Sending the remainder to a fresh hidden key is not new: ERC-7962 does it inside the token.

The new part is where the rule sits, not new cryptography. That is also why it is small enough to review.

## Comparison with ERC-7962

No ERC or EIP text uses the name "bunker mode". The closest match is [ERC-7962, Key Hash Based Tokens](https://eips.ethereum.org/EIPS/eip-7962), created in May 2025 and now in Review. It was written for privacy, but it applies the same rule inside the token contract: balances belong to the hash of a public key, the key appears only when spending, and each fungible transfer empties the old key hash, with the payment going to one hash and the remainder to a different one.

| | This design | ERC-7962 |
|---|---|---|
| Where the rule lives | The wallet | The token contract |
| Works with today's ETH, USDC and NFTs | Yes | No. Only tokens issued this way, or wrapped |
| Payment and remainder | Separate transactions, remainder first | **One atomic transfer** |
| Remainder left behind an exposed key | Possible if a step fails | Not for that token |
| Who pays gas | The address itself, or Gas Account | Any address, so the holder needs no ETH |
| New contracts to trust | None | The token contract, plus a wrapper for existing assets |
| Stops accidental signatures such as logins | **Yes** | No. The same key can still sign elsewhere |
| Protects the signature while it waits for inclusion | No | No. It is still ECDSA |

**What this means:** the two fit together. ERC-7962 is better at the spending step, because nothing can be stranded between payment and remainder. It cannot help assets that exist today without a wrapper, and it does not stop a key being exposed by a website login. The seal does. Part 3 should be judged against ERC-7962's atomic remainder rule.

Related drafts that are not the same thing:

- [ERC-8403](https://eips.ethereum.org/EIPS/eip-8403): how an account adds, rotates and revokes keys. It does not hide keys or rotate on each transaction, and it needs EIP-8141.
- [EIP-8141](https://eips.ethereum.org/EIPS/eip-8141): a new transaction type that lets accounts leave ECDSA. This is the long-term exit. Draft.
- [ERC-8499](https://eips.ethereum.org/EIPS/eip-8499): hash-based keys from an existing seed phrase. Draft.
- [EIP-8425](https://eips.ethereum.org/EIPS/eip-8425): an emergency freeze of ECDSA, with recovery by proving knowledge of the seed. Draft. It is a reason to **keep the seed of every old address**.

## Where the panel disagreed

| Question | Views | Decision |
|---|---|---|
| Bulk move in v1? | EVM seat: a queue. User safety seat: one asset at a time, no batch | A reviewed queue, shipped after the seal, with a test transfer first |
| On failure? | Skip and continue, or stop | Stop and ask |
| New address from the same seed? | User safety: yes, a second backup is the likelier loss. Cryptography: only if the xpub never leaked | Same seed for seed phrase wallets, new seed or branch for hardware |

## Size and order of work

Part 1 is measured. Parts 2 and 3 are estimates.

| Change | Contents | Lines |
|---|---|---|
| 1. Seal (built) | `bunker.ts` 192, `exposure.ts` 60, `BunkerBar.tsx` 307, `useBunkerSealed.tsx` 91, and the rest added to existing files: the guard, the controller methods, the signing screens and the text | 901 added in 22 files, plus tests |
| 2. Evacuate | destination picker, backup check, plan screen, queue | about 400, plus tests |
| 3. Spend and rotate | reuses the queue from 2 | about 150, plus tests |

Change 1 is useful alone and cannot lose funds by moving them. A reviewer reads `bunker.ts`, the guard and the gap fixes, then confirms that nothing else reaches a keyring's sign methods, including calls by method name.

## Tests that must pass before release

Passing now, for Part 1:

- All five signing methods refuse a sealed address, and the keyring is never called.
- The storage write finishes before the keyring is called.
- Keystone USB cannot sign without a guarded request, and switching the mode on cancels a waiting one.
- An added network cannot unseal an address.
- A wrong password cannot switch the mode, retire an address or replace the record.
- A completed signature is recorded as signed and that address signs with the mode on. A cancelled one stays attempted and sealed.
- A damaged record reports every address as sealed, and the reset never replaces a record that loaded.
- A sealed address keeps the Sign button off for every way of paying gas.
- A check that found nothing is kept, survives a failed write, and never unseals.
- A static test fails if any background code outside the keyring folder calls a signing method on anything except `keyringService` or the wallet controller itself.
- In a browser with a throwaway seed: switching on asks first and names the address to be sealed, the check result is still shown after a reload, a sealed address with no check on record is checked before it is refused, website signature request opens with Sign off, unsealed, website signature accepted. An address that signed with the mode off signs after switching on. A record damaged by hand is replaced and comes back sealed.

Not tested: any real hardware wallet. The "Not signed" title on the waiting screens has no test of its own and was not seen on a device. Only the tag on the refusal, which those screens read, is tested.

Still to write, for Parts 2 and 3:

- An RPC error gives "unknown", and an unknown address cannot be a destination.
- A removed, exposed address is never offered as new.
- A reverted, dropped or replaced transaction is never counted as moved.
- Closing the browser mid-plan and reopening gives a correct plan.

## Release rules

- Offer this to Rabby as a pull request. The code is MIT, but the licence reserves Rabby's name and logo, and an unofficial wallet asking for seed phrases during a security scare looks exactly like the scams this warning will attract.
- Until an outside audit, use test seeds and small amounts only.
- No website, link or notification can open the flow or fill in an address.
- No urgency wording, countdown or "dollars at risk" total.
