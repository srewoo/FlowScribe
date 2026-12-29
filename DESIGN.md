# FlowScribe design contract

Source of truth: `src/styles/tokens.css`. Components use tokens only. `src/content/content.js` is the one exception: its overlays run inside other sites' pages, so they repeat token values as literals.

## Principles

- One focal point and one primary action per view. The Record tab offers Start, then Stop, then Generate.
- One accent (blue), for the primary action, selection, links and focus. Red is only for live recording, errors and destructive actions.
- Text carries meaning; colour supports it.

## Tokens

| Group | Values |
|---|---|
| Spacing | 4, 8, 12, 16, 24, 32, 48 |
| Type | 12, 13, 14, 16, 20, 28; weights 400, 500, 600 |
| Families | System sans for UI; system mono for code, selectors, URLs and the timer |
| Radius | 4 small parts, 8 controls, 12 cards and dialogs |
| Control height | 32 minimum, 44 for main actions |
| Motion | 150ms for state changes, 200ms for entering; off under `prefers-reduced-motion` |

| Colour | Dark | Light |
|---|---|---|
| `surface-base` | `#1a1b26` | `#f6f7fb` |
| `surface-raised` | `#212333` | `#fdfdff` |
| `surface-hover` | `#2a2d41` | `#e9ecf6` |
| `text-primary` | `#dbe1f8` | `#1c2030` |
| `text-secondary` | `#b1b9da` | `#454a62` |
| `text-muted` | `#969dc0` | `#5e647e` |
| `border-control` | `#737aa2` | `#7d839c` |
| `accent` | `#7aa2f7` | `#2f5bc7` |
| `danger` | `#f98ca0` | `#b82c45` |
| `success` | `#9ece6a` | `#3a6e1a` |
| `warning` | `#e0af68` | `#835500` |

Text is at least 4.5:1 and control borders at least 3:1 on every surface. `test/unit/design-tokens.test.js` enforces this.

## Patterns

- **Buttons:** `.btn` with `-primary`, `-danger`, `-quiet` or `-icon`. Icon-only buttons need a `title` and `aria-label`.
- **Dialogs:** native `<dialog>`. Never use `window.confirm()`: Chrome blocks it in the in-page panel.
- **Deleting:** one item deletes at once with Undo; bulk deletes ask first.
- **Errors:** below the field, saying how to fix it. Toasts are for results that have no field.
- **Empty states:** say what belongs there and how to fill it.
- **Icons:** the symbol set in `popup.html`, 24px grid, 2px stroke.

## Banned

Gradients, glow, background blur, pill badges, coloured left stripes, emoji or sparkle icons, decorative dots, endless pulsing (the loading placeholder is the one exception), pure black or grey, raw colours in components, and words such as "supercharge", "seamless" and "unlock".
