# Rabby Agent Entry

This repository keeps shared agent skills in `skills/*/SKILL.md`.

For Codex-style agents, start with `.codex/SKILL.md`. It explains how to discover and load repo-local skills without duplicating skill bodies under `.codex/`.

If a build reports a Warden policy error, even mid-task, or before changing `SecSDK/check.json` or `SecSDK/policy-over.json`, read `skills/rabby-warden-policy/SKILL.md`.

## Build And Packaging Environment

Any environment variable that affects the extension build or packaging output must be registered in the build environment contract and checked before webpack runs. Read `skills/rabby-build-env-check/SKILL.md` before adding or changing such a variable.

## Wallet Security Invariants

These invariants hold for every change. Reviewers must check them even when a PR does not touch security code directly, and any audit task must load `skills/rabby-security-review/SKILL.md`.

- Consent does not survive re-authentication. Lock, unlock, account switch, and chain switch are session boundaries: any pending approval, signature request, or permission prompt must be rejected or re-confirmed across them. Check what happens to `notificationService.currentApproval` on `lock`.
- `resolveApproval` / `rejectApproval` must always be called with an `approvalId`, and callers must verify `approvalComponent`. A resolve without an id resolves *whatever is pending* — treat any such caller as a finding.
- Signing paths must fail closed: an undefined or mismatched `approvalRes` must reject the request, never sign. `approvalRes?.extra`-style tolerance downstream of an approval is fail-open.
- `broadcastToUI` events reach every window (popup, notification, tab). A listener must not treat a global event (e.g. `UNLOCK_WALLET`) as local user consent for a pending request in its own window.
- Membership in a relaxation whitelist (e.g. `QUEUE_APPROVAL_COMPONENTS_WHITELIST`) means the component can coexist with other queued approvals; every member must be coexistence-safe.

## Terminal Signing System

Before changing `src/background/service/terminalSigning/`, `src/ui/terminal/pages/Security/Signatures/`, signing allowlists, signing types, or adding/changing any signing or transaction flow inside `src/ui/terminal/` (e.g. Gas Account, Swap, Bridge, Send, Perps, Approvals), load [the Terminal Signing skill](skills/rabby-terminal-signing/SKILL.md).

- Bind each decision to all six fields of the rendered `TerminalApprovalRef`. Consume it once. Only one owner may decide, and neither may decide during handoff.
- Lock, unlock, account or chain changes expire pending work and seal in-flight executions. Revoke handoffs on session, revision or policy changes.
- Fail closed on invalid input, untrusted callers or ambiguous results. Version every policy change. AI may only read redacted snapshots.
- Internal `terminal.html` business modules are strictly binary allow/deny (`riskLevel: 'none'` when all constraints pass vs. `deny / critical`): every internal signing feature must register closed 7-dimension `constraints` in `src/background/service/terminalSigning/moduleRegistry.ts` and route signing through `internalSigningBridge` (never bypass via `sendPersonalMessage`, `MiniSign*`, or raw `wallet.sendRequest` — enforced by `__tests__/service/terminalSigningModuleRegistry.test.ts`). Risk grading (`low / medium / high / critical`) and manual confirmation dialogs apply to untrusted external callers (e.g. third-party DApps).
- Require high-risk review for `approve_agent`. Agent self-signing is unavailable in V1, with no fallback.
- Keep synthetic fixtures and tests on `dryRun` (never route synthetic tests to real signers). Before wiring any new real signing transport, hardware transport, or legacy approval path, pause and obtain explicit user sign-off; all security invariants above remain mandatory.

## Terminal UI Design System

Before changing or reviewing UI under `src/ui/terminal/`, load [the Terminal UI Design System skill](skills/rabby-terminal-ui/SKILL.md). Note its `Last synced` date and remind the user whether to refresh the living Figma spec (`Rabby-web2026`, `108:588`) before implementing. On `terminal.html`, use the always-dark `term-*` theme and `TerminalAntdProvider` slot guidance in place of the popup color and slot rules below.

## Styling Conventions

New UI code follows these rules.

- Style components with Tailwind. Colors come only from the theme classes (`text-r-*`, `bg-r-*`, `border-r-*`, `*-rb-*`), which switch with dark mode.
- Rabby's Tailwind scale is not the default one: `p-16` is 16px, spacing only has the keys in the `@theme` block of `src/ui/style/tailwind.css` (use `p-[22px]` otherwise), and `sm` means `max-width: 600px`. Classes copied from docs or other projects will be the wrong size.
- Do not add global `.css` files (anything that is not `.module.css`) outside `src/ui/style/`, Less or Sass files, or any CSS injected at runtime (`styled-components`, Emotion, react-use's `useCss`). The global `.css` files beside components are legacy, most of them converted from Less. The build has no Less or Sass loader. Injected styles sit outside the cascade layers described below and beat every Tailwind class. styled-components was removed; do not add it back. ESLint (`no-restricted-imports`) rejects these imports.
- Overrides of antd internals: component-scoped ones go in a co-located `.module.css` (`.root :global(.ant-select-selector) { ... }`); app-wide ones go in `src/ui/style/antd-overwrite.css`. In `.module.css`, use `var(--r-*)` and plain CSS, never `@apply`.
- To style the parts of an antd component, select the `rabby-<component>-<slot>` classes that `SLOT_CLASS_NAMES` in `src/ui/style/antdTheme.ts` puts on its slots (`.root :global(.rabby-drawer-body)`, `.root :global(.rabby-input-input)`), not antd's `.ant-*` class names, which antd can rename between versions. Only parts with no slot class keep antd's names: state classes (`.ant-btn-dangerous`, `.ant-input-status-error`), a Modal's body (confirm dialogs put the body class on another element), an Input's wrappers (`.ant-input-affix-wrapper`), and parts antd has no slot for (`.ant-form-item`, `.ant-slider-dot`). Where a state has a standard equivalent on the same element, select that instead: `[aria-checked='true']` for a checked Switch, `:disabled` for a disabled Switch or input. A primary Button also gets `rabby-button-primary` from `antdTheme.ts`; select it instead of `.ant-btn-primary`. A nested `ConfigProvider` that sets one of these components replaces the global classes, so build its `classNames` with `mergeSlotClassNames`. A component that sets its own `prefixCls` to escape antd's styles must also sit in `<ConfigProvider <component>={NO_SLOT_CLASSES}>`.
- Cascade layers decide who wins, not `!important`: antd's CSS is wrapped in `@layer antd` and all project CSS (including `.module.css`) in `@layer legacy` at build time; `antd` sits below `legacy`, which sits below Tailwind's `utilities`. A legacy rule beats any antd rule and a Tailwind class beats any legacy rule, regardless of specificity; an inline style beats a Tailwind class. Do not add `!important` to CSS: a legacy `!important` beats every Tailwind class, even `!`-prefixed ones.
- Values only known at runtime: pass a CSS variable through `style` and read it from a class (`w-(--w)`). Never set the same property both inline and with a Tailwind class.
- Merge class names with `cn()` from `@/ui/utils/cn` whenever a caller may override a component's classes; `clsx` alone does not resolve conflicts. New custom font sizes or weights in that `@theme` block must also be registered in `cn.ts`.
- Do not build Tailwind class names from strings (`` `bg-${color}` ``); the build cannot see them.
- In one `clsx()`, do not pair an always-on class with a conditional class for the same property (`'h-full', inModal && 'h-[600px]'`): Tailwind's stylesheet order, not the argument order, picks the winner, so the override may never apply. Put both values in the ternary (`inModal ? 'h-[600px]' : 'h-full'`).
