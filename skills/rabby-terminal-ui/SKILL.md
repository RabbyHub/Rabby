---
name: rabby-terminal-ui
description: Implement or review Rabby Terminal pages, components, layouts and theme tokens under src/ui/terminal/ against the Rabby-web2026 design system for terminal.html.
---

# Rabby Terminal UI Design System

- **Last synced**: `2026-12-28`
- **Figma source**: [Rabby-web2026 · 108:588](https://www.figma.com/design/ofXmnCk1BKbZYzlZ27GvEJ/Rabby-web2026?node-id=108-588) (`fileKey: ofXmnCk1BKbZYzlZ27GvEJ`, `nodeId: 108:588`)
- **Interactive prototype**: [Rabby Workspace Nav Prototype](https://rabby-workspace-nav.proud-cream-7994.chatgpt.site/) — check this interactive prototype for layout, action-tab flows (Assets token detail: Sell / Bridge / Send / Perps / Gas, review & two-step confirmation states) alongside the `term-*` design tokens below.
- **Spec status**: Living specification (actively updated in Figma)

> **Sync check (required on load):** Because `108:588` is still evolving, whenever you load this skill for a Terminal UI task, briefly inform the user of the `Last synced` date above and ask whether to sync the latest spec from Figma before implementing or reviewing. When syncing updates from Figma, update the affected sections below, refresh **Specification gaps**, and bump `Last synced` to the current date.

For any development under `src/ui/terminal/`, also load [Terminal Signing](../rabby-terminal-signing/SKILL.md).

## Theme and integration

- `terminal.html` is always dark. Only its entry loads [tokens.css](../../src/ui/terminal/style/tokens.css). Use the `term-*` utilities in [tailwind-theme.css](../../src/ui/terminal/style/tailwind-theme.css) only inside `src/ui/terminal/`. Keep popup `--r-*` and `--rb-*` tokens out of Terminal.
- Write complete Tailwind classes. Merge caller overrides with `cn()` from `@/ui/utils/cn`. When extending the theme, update [cn.ts](../../src/ui/utils/cn.ts) so it distinguishes font sizes, colors, radii and shadows. Add no global CSS or `!important`. In a scoped `.module.css`, use `var(--term-*)`.
- [TerminalAntdProvider](../../src/ui/terminal/style/AntdProvider.tsx) supplies the dark theme without `rabby-*` slot classes. Use the component's `classNames` prop for individual parts. Keep the provider's literal colors synchronized with the tokens because antd derives colors in JavaScript.

## Colors

The 39 base colors below use keys relative to `--term-`. For example, `title-1` maps to `--term-title-1` and `text-term-title-1`. Hex values are for comparison. Never hardcode `#18181C` in components.

| Key | Color and opacity | Use |
| --- | --- | --- |
| `brand-1`, `brand-2` | #4C65FF at 12%, 25% | Tag and card backgrounds |
| `brand-disable` | #4C65FF at 40% | Disabled states, tag and card backgrounds |
| `brand-4` | #4C65FF at 70% | Secondary buttons and icons |
| `brand-default` | #4C65FF at 100% | Primary buttons, icons and active states |
| `title-1` | #EEF2FB | Titles |
| `text-body` | #C1C6DE | Body |
| `text-foot` | #6E738C | Secondary body |
| `text-sec` | #525569 | Supporting information and icons |
| `text-info` | #353845 | Placeholders and extra information |
| `bg-1` | #18181C | Product panel |
| `bg-pop` | #202025 | Popovers and floating cards |
| `card-bg-large`, `card-bg-medium`, `card-bg-small` | #E8EBF8 at 3%, 4%, 5% | Card surfaces |
| `card-bg-input` | #000000 at 10% | Inputs, selects and dropdowns |
| `line-card-lg`, `line-card-sm` | #8BA1FE at 5%, 10% | Card and control borders |
| `line` | #8BA1FE at 10% | Dividers |

Each semantic family has five suffixes (`-bg-1`, `-bg-2`, `-disable`, `-4`, `-default`). Opacities vary by family. Use the defined variants, such as `bg-term-red-bg-1` and `text-term-red-default`.

| Family | Base | Meaning |
| --- | --- | --- |
| `red` | #FF453A | Error or warning |
| `orange` | #FF9F0A | Caution or attention |
| `green` | #58C669 | Positive |
| `blue` | #0A84FF | Clickable or in progress |

Keep two Figma instance colors local to their roles. The active tab uses `--term-tab-active` (#B2B8D3). The chain selector's `All` label uses #6A7587. Check the token and utility mappings before use. These colors sit outside the 39 base colors.

## Typography

Use `font-term` (SF Pro Rounded with system fallbacks). The only weights are Regular 400 (`font-normal`), Medium 500 (`font-medium`) and Bold 700 (`font-bold`). Never use `font-semibold` (600). Each size utility sets both size and line height in pixels.

| Utility | Size/line | Utility | Size/line |
| --- | --- | --- | --- |
| `text-term-tag-label` | 10/12 | `text-term-subtitle-18` | 18/22 |
| `text-term-caption-1` | 12/16 | `text-term-title-20` | 20/24 |
| `text-term-caption-2` | 13/16 | `text-term-title-22` | 22/28 |
| `text-term-body-14` | 14/18 | `text-term-title-24` | 24/28 |
| `text-term-body-16` | 16/20 | `text-term-data-28` | 28/32 |
| `text-term-subtitle-17` | 17/22 | `text-term-data-36` | 36/44 |

## Layout and grid

- Place the `bg-term-bg-1 rounded-term-page` product panel (20px radius) on `bg-term-page-bg` (#F5F7FF), inset 20px on all sides.
- Center content with [PageContainer](../../src/ui/terminal/layout/PageContainer.tsx). At viewport widths of 1366–1919px the target is 1316px. At 1920px and above use 70% of the panel width. The shared `--term-content-width` is `max(1316px, 70%)`. Perps is exempt from this width rule.
- Use `grid grid-cols-12 gap-20 p-20` (20px gutters and padding). Recommended splits are 6+6, 4+8, 8+4, 3+9 and 9+3. When a page's content comes close to one of these, adjust its sizes to use exactly that split: 1.1:2.9 or 0.9:3.1 becomes 1:3 (3+9). Allow 60px for the header, 20px below navigation and 20px at the bottom.

## Components

### Cards

**Default nested cards to `card-bg-large` with `line-card-lg`.** Never brighten backgrounds automatically with nesting depth. Reserve `card-bg-small` with `line-card-sm` for cards, tags, inputs or small elements that need emphasis. Tabs and tags are small elements with their own recipes.

- Level-1 cards and groups use `bg-term-card-bg-large border border-solid border-term-line-card-lg rounded-term-card px-16` (12px radius, 16px horizontal padding). Space grouped cards with `gap-12` or compact `gap-8`.
- Inner cards use `bg-term-card-bg-large border border-solid border-term-line-card-lg rounded-term-element px-12` (8px radius, 12px horizontal padding).
- Always use `border-term-line` for dividers, even where a card border has the same color.

### Tab · 152:40818

| Part | Classes |
| --- | --- |
| Container | `bg-term-card-bg-small border border-solid border-term-line-card-lg rounded-term-element p-4 gap-0` |
| Every item | `px-10 py-4 text-term-body-14` |
| Active item | `bg-term-tab-active rounded-[5px] text-term-bg-1 font-bold` |
| Inactive item | `bg-transparent text-term-text-foot font-medium` |

### Secondary tab · 284:6294

An icon and a label, for the pages of a section (Swap, Bridge, Dust Conversion, Wrap). [SectionTabs](../../src/ui/terminal/layout/SectionTabs.tsx) implements it for Trade and Security. Place the row 20px below the header and 20px above the content. Never draw a full-width divider under the row.

| Part | Classes |
| --- | --- |
| Container | `flex gap-8` |
| Every item | `relative flex items-center gap-4 px-6 py-8 text-term-caption-1`, with a 16px icon |
| Active item | `font-bold text-term-text-body`, with an `h-2 rounded-[2px] bg-term-brand-default` line at the bottom, as wide as the icon, gap and label together (`inset-x-6`) |
| Inactive item | `font-medium text-term-text-sec` |

Reserve the bold label's width in every item, so selecting one never moves the others.

### Tag · 152:50592

Use `bg-term-card-bg-small border border-solid border-term-line-card-sm rounded-term-element px-8 py-6 text-term-body-14 font-normal`.

### Button · 284:5646

Width and height are context-dependent (specimen uses `h-[52px] rounded-term-card` / 12px radius, bold label). Use Primary when there is only one button on a page; use Primary for the main action and Secondary for others when hierarchy exists; multiple groups with equal-level primary actions may each use Primary.

| Variant | Default | Disabled |
| --- | --- | --- |
| Primary (主按钮) | `bg-term-brand-default text-term-title-1` | `bg-term-brand-disable text-term-title-1/40` |
| Secondary / Outline (次要按钮) | `bg-transparent border border-solid border-term-brand-4 text-term-brand-default` | `bg-transparent border border-solid border-term-brand-disable text-term-brand-disable` |
| Secondary 2 / Soft (次要按钮2) | `bg-term-brand-2 text-term-brand-default` | `bg-term-brand-1 text-term-brand-disable` |

### Input and select · 152:50626 · 284:4969

Any control involving information entry or selection (text inputs, search boxes, dropdowns, chain/token selectors) uses `bg-term-card-bg-input border border-solid border-term-line-card-sm` with `rounded-term-element` (8px; token pill selectors may use `rounded-[28px]`). Standard single-line height is `h-[40px] px-8 py-6 text-term-body-14 font-normal` (form inputs may scale to `h-[52px] px-16`). For a native `<select>`, add `[color-scheme:dark]` and explicitly style each `<option>` with `bg-term-bg-1 text-term-text-body`.

### Popover · 416:6886

Floating cards / popovers use `bg-term-bg-pop border border-solid border-term-line-card-sm rounded-term-card shadow-term-pop p-16 gap-20` (the shadow is 0 4px 24px, black at 24%). A menu of rows may use less padding, since its rows bring their own. `bg-pop` is opaque: never build it from `card-bg-medium` over `bg-1`. The spec's example is the header's [anti-phishing mark](../../src/ui/terminal/layout/AntiPhishingMark.tsx) (`416:4419`), whose controls use a 6px radius (`rounded-[6px]`). Popover containers do not include the `#18181C` page background.

### Loading · 284:5229

- **Skeleton loading (`284:6330`)**: Render structural placeholders matching the target layout (e.g. `h-[52px] rounded-[6px]` list rows) filled with an animated flowing linear gradient from `rgba(232, 235, 248, 0.05)` to `rgba(232, 235, 248, 0.01)` (`#E8EBF8` 5% → 1%).
- **Action / button loading (`284:5239`)**: Use disabled button surface (`bg-term-brand-disable text-term-title-1/40`), a spinning loading icon (`gap-8`), and progressive copy (e.g. `Deposit` → `Deposit in progress...`). For indeterminate transitional delays, show a spinning loading icon.

### List · 152:40311

Use `h-[52px] px-12 gap-4` with 32px icons. Keep informational rows transparent and borderless at rest, with `rounded-term-element hover:bg-term-card-bg-large`. Selectable options may use cards. Table headers use `text-term-caption-1 font-medium text-term-text-sec` (12/16).

## Specification gaps

Node `108:588` intentionally leaves button width/height context-dependent (`284:5827`), and still leaves modals and backdrops, toasts, empty states and responsive behavior below 1366px unspecified. Reuse existing behavior or consult a dedicated design before defining new tokens. The existing `--term-mask` comes from a prototype. Keep it separate from the Figma base palette.
