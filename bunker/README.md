# Bunker mode

A signature reveals an address's public key. Bunker mode keeps unexposed addresses from signing, and moves funds away from exposed ones.

Each part is a separate pull request and can be reviewed alone.

| Part | Where | What it does | Changes Rabby's behaviour |
|---|---|---|---|
| Mover | `src/background/utils/mover/mover.ts`, tests and docs in [mover/](mover/) | Moves one asset at a time from an exposed address to a fresh one of the same wallet, with plain transfers. It has no recipient field | No. Nothing calls it yet |
| Seal | `src/background/service/bunker.ts`, spec in `seal/SPEC.md` | Records exposed addresses. With the mode on, refuses to sign for the others | Yes |
| Aave and Liquity checks | `src/background/utils/mover/defi.ts` | Stops the moves that would hurt a lending position. Read-only | No |
| Loan contracts | `loans/` | Two experimental contracts that move an Aave loan without a signature from the new address | No. Not audited |

Start with [mover/REVIEW.md](mover/REVIEW.md), then [mover/SPEC.md](mover/SPEC.md).

Nothing here has had a human audit. The tests in this folder run with `node --test`, outside the jest suite, because they need Foundry.
