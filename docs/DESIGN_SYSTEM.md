# Vermilion design system

Vermilion's UI is calm, dense and monochrome. Colour belongs to the user's designs, not to the chrome around them. Every screen (editor, onboarding, settings, future workspace pages) uses only the tokens below; they live on `:root` in `apps/web/src/app/globals.css`.

## Principles

1. **Monochrome chrome.** Neutral greys only. The primary action is a light button on dark; there is no brand accent colour in the UI. The logo is monochrome too: white chevrons on a near-black tile (`docs/brand`), or chevrons in the current text colour inside the studio.
2. **Borders, not shadows.** Surfaces are separated by 1px hairlines and a one-step change in grey. Only floating layers (menus, popovers, dialogs, toasts) get the single `--shadow-pop`. No glows, no coloured shadows, no gradients, no blur.
3. **Few icons.** Icons are functional only (close, chevrons, check, copy, tool icons). Never decorate headings, cards, chips or list items with icons; use words.
4. **Quiet motion.** Short fades (`--dur-1`/`--dur-2`), optionally with a 4–8px slide for things that enter. No springs, bounces, pulses (except a connecting status dot) or shimmer.
5. **Type does the hierarchy.** Size and weight, never colour effects or gradient text.

## Colour

Neutral scale (dark):

| Token       | Value     | Use                                     |
| ----------- | --------- | --------------------------------------- |
| `--gray-1`  | `#0A0A0B` | App background, canvas area             |
| `--gray-2`  | `#111113` | Panels, top bar, dialogs                |
| `--gray-3`  | `#18181B` | Inputs, cards, secondary buttons, menus |
| `--gray-4`  | `#1F1F23` | Hover                                   |
| `--gray-5`  | `#26262B` | Pressed / selected rows                 |
| `--gray-6`  | `#2E2E33` | Hairline borders                        |
| `--gray-7`  | `#3A3A40` | Input and card borders                  |
| `--gray-8`  | `#4A4A52` | Strong borders, hover borders           |
| `--gray-9`  | `#6B6B74` | Disabled text, placeholders             |
| `--gray-10` | `#8B8B94` | Tertiary text                           |
| `--gray-11` | `#A1A1AA` | Secondary text                          |
| `--gray-12` | `#EDEDEF` | Primary text, primary button background |

Semantic tokens (use these in components, not the raw scale):

| Token                          | Value                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `--bg`                         | `var(--gray-1)`                                                                                 |
| `--panel`                      | `var(--gray-2)`                                                                                 |
| `--panel-2`                    | `var(--gray-3)`                                                                                 |
| `--elevated`                   | `var(--gray-3)`                                                                                 |
| `--hover`                      | `var(--gray-4)`                                                                                 |
| `--active`                     | `var(--gray-5)`                                                                                 |
| `--border`                     | `var(--gray-6)`                                                                                 |
| `--border-strong`              | `var(--gray-7)`                                                                                 |
| `--text`                       | `var(--gray-12)`                                                                                |
| `--muted`                      | `var(--gray-11)`                                                                                |
| `--faint`                      | `var(--gray-10)`                                                                                |
| `--placeholder`                | `var(--gray-9)`                                                                                 |
| `--accent`                     | `var(--gray-12)` (primary button background, selected indicators, progress)                     |
| `--accent-fg`                  | `var(--gray-1)` (text on `--accent`)                                                            |
| `--accent-weak`                | `rgba(255, 255, 255, 0.06)` (selected backgrounds)                                              |
| `--focus`                      | `0 0 0 2px var(--gray-1), 0 0 0 3px var(--gray-11)`                                             |
| `--selection`                  | `#3B82F6` (canvas selection, handles, marquee only)                                             |
| `--guide`                      | `#22D3EE` (snapping guides only)                                                                |
| `--ok` / `--warn` / `--danger` | `#3DD68C` / `#F5A524` / `#F2555A` (status text, dots and error borders only; never large fills) |

## Type

`--font-ui: Inter, system-ui, -apple-system, "Segoe UI", sans-serif` for everything. `--font-mono: "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace` for code. The display face (Unbounded) is used only inside the logo lockup.

| Token        | Size / line height | Use                                                 |
| ------------ | ------------------ | --------------------------------------------------- |
| `--text-xs`  | 11 / 16            | Labels, captions, badges                            |
| `--text-sm`  | 12 / 16            | App chrome default                                  |
| `--text-md`  | 13 / 20            | Body in dialogs, chat                               |
| `--text-lg`  | 14 / 20            | Emphasised body, list titles                        |
| `--text-xl`  | 16 / 24            | Section titles                                      |
| `--text-2xl` | 20 / 28            | Dialog titles                                       |
| `--text-3xl` | 24 / 32            | Page titles                                         |
| `--text-4xl` | 32 / 40            | Onboarding headlines (weight 600, tracking −0.02em) |

Weights: 400 body, 500 labels and buttons, 600 titles.

## Space, size and shape

- 4px grid: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 20, `--space-6` 24, `--space-8` 32, `--space-10` 40, `--space-12` 48.
- Controls: 28px tall in the editor (compact), 36px in dialogs and onboarding.
- Radius: `--radius-sm` 4 (chips, small controls), `--radius-md` 6 (buttons, inputs), `--radius-lg` 8 (cards, menus), `--radius-xl` 12 (dialogs).
- Shadow: `--shadow-pop: 0 8px 24px rgba(0, 0, 0, 0.45)` on floating layers only, always together with a `--border` hairline.

## Components

- **Primary button:** `--accent` background, `--accent-fg` text, weight 500; hover `#FFFFFF`; disabled 40% opacity. One per view.
- **Secondary button:** `--panel-2` background, `--border-strong` border, `--text`; hover `--hover`.
- **Ghost / icon button:** transparent; hover `--hover`; icons 16px, stroke 1.5.
- **Inputs:** `--panel-2` background, `--border-strong` border, focus = border `--gray-8` + `--focus` ring. No glow.
- **Cards / options:** `--panel-2`, `--border` hairline; hover border `--gray-8`; selected = border `--gray-12` + a small check. No shadows.
- **Segmented control:** `--panel-2` track, selected segment `--active` with `--text`.
- **Status dot:** 8px; `--ok` online, `--warn` connecting (the only pulsing element), `--gray-9` offline, `--danger` error, `--text` busy.
- **Menus, popovers, toasts:** `--elevated`, `--border`, `--shadow-pop`, radius `--radius-lg`.
- **Dialogs:** `--panel`, `--border`, `--shadow-pop`, radius `--radius-xl`; backdrop `rgba(0,0,0,0.6)` without blur.

## Motion

`--dur-1` 120ms (hover, press), `--dur-2` 160ms (menus, toasts, step changes), `--ease-out: cubic-bezier(0.2, 0, 0, 1)`. Under `prefers-reduced-motion`, fades only.
