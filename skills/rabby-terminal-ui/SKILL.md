---
name: rabby-terminal-ui
description: Implement or review Rabby Terminal pages, components, layouts and theme tokens under src/ui/terminal/ following product prototype intent and confirmed Terminal engineering baselines.
---

# Rabby Terminal UI Guidelines

- **Last synced**: `2026-12-31`
- **Primary reference (Product Prototype)**: [Rabby Workspace Nav Prototype](https://rabby-workspace-nav.proud-cream-7994.chatgpt.site/) — **prioritize product prototype intent and interaction flows first** (e.g. Assets token/protocol detail, linked action tabs, in-place popovers, review flows).
- **Visual baseline (Figma)**: [Rabby-web2026 · 108:588](https://www.figma.com/design/ofXmnCk1BKbZYzlZ27GvEJ/Rabby-web2026?node-id=108-588) (`fileKey: ofXmnCk1BKbZYzlZ27GvEJ`, `nodeId: 108:588`) — rolled back to a **recommended visual baseline** rather than a rigid specification.
- **Status**: Iterative baseline — design specs are added and unified gradually only after features reach ~70%–80% team consensus.

> **Decision priority:** Product intent comes first. Do not blindly follow static design mockups or generic design rules when they conflict with prototype intent or weaken core usability. Developers share responsibility for judging UX/logic soundness: if a design conflicts with product logic or feels unclear, raise the question before implementing. Breaking a general visual baseline is acceptable when it clearly serves product intent.

For any development under `src/ui/terminal/`, also load [Terminal Signing](../rabby-terminal-signing/SKILL.md).

---

## Hard Engineering & Isolation Rules (Always Enforce)

These rules are confirmed engineering boundaries and must not be relaxed:

- **Theme isolation**: `terminal.html` is always dark. Only its entry loads [tokens.css](../../src/ui/terminal/style/tokens.css). Use `term-*` utilities in [tailwind-theme.css](../../src/ui/terminal/style/tailwind-theme.css) only inside `src/ui/terminal/`. Keep popup `--r-*` and `--rb-*` tokens strictly out of Terminal.
- **Tailwind & CSS hygiene**: Write complete Tailwind classes (never build class names dynamically from strings). Merge caller overrides with `cn()` from `@/ui/utils/cn`. Register any new custom theme keys in [cn.ts](../../src/ui/utils/cn.ts). Add no global `.css` files, no `!important`, and no runtime CSS-in-JS (`styled-components`, Emotion). Scoped overrides belong in co-located `.module.css` using `var(--term-*)`.
- **Ant Design integration**: [TerminalAntdProvider](../../src/ui/terminal/style/AntdProvider.tsx) supplies the dark theme without `rabby-*` slot classes. Style parts via the component's `classNames` prop and keep provider literal colors aligned with `tokens.css`.
- **Opaque popovers**: Floating cards and popovers must use an opaque surface (`bg-term-bg-pop` with `shadow-term-pop`), never semi-transparent card layers stacked over content.

---

## Confirmed Product & Interaction Principles

- **Minimize centered modals**: Prefer in-place or trigger-anchored feedback (e.g. anchored popovers, inline expansion) to avoid context switching. Reserve centered modals for security-sensitive confirmations or reusable cross-module selectors (e.g. `NetworkDialog`).
- **Clear clickability cues on primary lists**: High-priority interactive lists (such as Assets Tokens and DeFi positions) should clearly communicate clickability (e.g. standalone row cards with distinct hover/selected states) rather than blending invisibly into the background.
- **Low-pressure forms & explicit numbers**: Keep numeric inputs compact when appropriate to reduce input anxiety (do not inflate input heights merely for uniform component sizing). In number-sensitive flows (e.g. slippage/gas), always display concrete numeric values even when `Auto` is selected. Keep sliders/progress bars on their own row instead of crowding them inline with balance and `Max`.
- **Stable visual framing for charts**: Keep dot-matrix / trend chart backgrounds visually uniform across data, empty, and low-volatility states so volatility differences do not distort the page frame.

---

## Visual Token Baseline (Recommended Defaults — Adaptable)

Colors, font sizes/weights, and spacing below are **starting baselines** from [tokens.css](../../src/ui/terminal/style/tokens.css), not rigid locks. Prefer existing tokens for consistency; introduce local adjustments when prototype intent or dark-mode legibility needs them, and converge back into `tokens.css` once settled.

### Colors

Use `--term-*` utilities as the default palette:

| Key | Value | Typical use |
| --- | --- | --- |
| `brand-1`, `brand-2`, `brand-disable`, `brand-4`, `brand-default` | `#4C65FF` at 12%, 25%, 40%, 70%, 100% | Brand tints, hover/selected fills, borders, primary buttons |
| `title-1` / `text-body` / `text-foot` / `text-sec` / `text-info` | `#EEF2FB` / `#C1C6DE` / `#6E738C` / `#525569` / `#353845` | Primary → secondary → supporting text hierarchy |
| `bg-1`, `bg-pop` | `#18181C`, `#202025` | Main product surface, opaque popovers |
| `card-bg-large`, `card-bg-medium`, `card-bg-small`, `card-bg-input` | `#E8EBF8` at 3%, 4%, 5%; `#000000` at 10% | Card surfaces, standalone row cards, input wells |
| `line-card-lg`, `line-card-sm`, `line` | `#8BA1FE` at 5%, 10%, 10% | Card borders and dividers |
| Semantic families (`red`, `orange`, `green`, `blue`) | `#FF453A`, `#FF9F0A`, `#58C669`, `#0A84FF` (`-bg-1/-bg-2/-disable/-4/-default`) | Errors, cautions, positive states, clickable/in-progress states |

Intentional local colors (such as `--term-tab-active` `#B2B8D3` or chain `All` `#6A7587`) are permitted only when the base tokens lack an appropriate role; prefer `text-term-blue-default` or `text-term-brand-default` for clickable links to keep Terminal consistent.

### Typography

- Default family: `font-term` (`SF Pro Rounded` with system fallbacks).
- Preferred size/line-height utilities: `text-term-tag-label` (10/12), `caption-1` (12/16), `caption-2` (13/16), `body-14` (14/18), `body-16` (16/20), `subtitle-17` (17/22), `subtitle-18` (18/22), `title-20` (20/24), `title-22` (22/28), `title-24` (24/28), `data-28` (28/32), `data-36` (36/44).
- Preferred weights: `font-normal` (400), `font-medium` (500), `font-bold` (700). Because `SF Pro Rounded` renders `700` visibly heavier than standard sans-serif `600`, prefer `font-medium` (500) or `font-normal` (400) in dense list rows to preserve prototype hierarchy; do not let mechanical weight bans override clear primary/secondary contrast.

### Component Baselines (Reference Recipes, Not Rigid Locks)

- **Cards**: Default level-1 cards use `bg-term-card-bg-large border border-solid border-term-line-card-lg rounded-term-card` (12px radius); nested cards may use `card-bg-large`, `card-bg-small`, or subtle brand-tinted surfaces (e.g. Token detail's linked action workspace) whenever visual grouping or emphasis calls for it. Avoid redundant dividers where card boundaries already separate sections.
- **Tabs & Secondary tabs**: Segmented tabs may use `bg-term-card-bg-small rounded-term-element p-4` with `bg-term-tab-active` or brand-tinted active pills depending on context (e.g. linked action workspaces). Secondary section tabs ([SectionTabs](../../src/ui/terminal/layout/SectionTabs.tsx)) omit full-width bottom dividers and reserve bold label width to avoid layout shift.
- **Lists**: Interactive lists (Tokens, DeFi positions) may render each item as a distinct rounded card (`rounded-term-element`, `gap-8`) with clear hover/selected contrast rather than borderless transparent rows.
- **Buttons**: Primary (`bg-term-brand-default text-term-title-1`), Outline (`border-term-brand-4 text-term-brand-default`), Soft (`bg-term-brand-2 text-term-brand-default`). Sizing is context-dependent.
- **Inputs & Selects**: `bg-term-card-bg-input border border-solid border-term-line-card-sm rounded-term-element`. Height follows prototype ergonomics (compact where appropriate). Native `<select>` should add `[color-scheme:dark]` and style `<option>` with `bg-term-bg-1 text-term-text-body`.
- **Loading**: Skeleton rows use an animated flowing gradient from `rgba(232, 235, 248, 0.05)` to `rgba(232, 235, 248, 0.01)`; in-flight buttons disable with spinner + progressive copy.

---

## Intentionally Open / Deferred Areas

Do not treat the following as fixed rules while they remain under active iteration:

- Outer light/dark frame inset padding and border width (moving toward narrower/more immersive framing).
- Top navigation bar height and compact layout.
- Multi-column grid proportions (e.g. 3-column Assets detail, full-width Perps, `<1366px` responsive layouts).
- Activity card colorful tile styling (temporary placeholder).
- Exact 24h dot-chart Y-axis scaling formula and micro-fluctuation tuning.
