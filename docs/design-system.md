# Design system: Delantal

Alina's UI tokens live in `packages/ui/src/styles/globals.css` and reach components as Tailwind utilities (`bg-primary`, `text-success`, `rounded-control`, ...). Use tokens, never raw Tailwind palette colors (`green-500`, `amber-700`) or hex values.

The direction was chosen from three prototypes (branch `prototype/design-system`, route `/prototype/design-system?variant=A|B|C`); "Delantal" (A) won.

## Color

| Token | Light | Use |
| --- | --- | --- |
| `primary` | cocoa ink `#2A1F23` | Main action (buttons), strongest emphasis |
| `secondary` | apron pink `#F7CFDD` | Chrome, chips, secondary actions, selected surfaces |
| `accent` | blush `#FBE3EB` | Hover, highlighted rows, menu focus |
| `brand` | rose `#B23A6B` | Focus ring, selection ring, links, small brand accents |
| `background` / `card` | `#FFF8FA` / white | App background / surfaces |
| `muted-foreground` | `#76596A` | Secondary text |

- Apron pink is a **surface**, never text and never a button with white text: it fails contrast.
- In dark mode the roles flip: `primary` becomes apron pink with ink text.
- `chart-1`..`chart-5` color data series (rose, ink, pink, caramel, sage).

## Status

Every state uses a semantic tone with three steps: `<tone>` (text, icons, solid fills), `<tone>-soft` (background), `<tone>-line` (border). Solid fills pair with `<tone>-foreground`.

| Tone | Means | Order / item states |
| --- | --- | --- |
| `warning` | Waiting, needs attention | `pending` |
| `info` | In progress | `in_progress`, `preparing` |
| `success` | Done, free, money received | `ready` (`partially_ready` with a dashed border), free tables |
| `brand` | Handed to the customer | `delivered` (`partially_delivered` dashed) |
| `destructive` | Error, cancelled, overdue | `cancelled` |
| `muted` | Closed | `paid` |

`StatusBadge` (`packages/ui/src/components/pos/status-badge.tsx`) owns the mapping; reuse it instead of styling states by hand.

## Type

- `font-sans`: DM Sans, for everything you operate.
- `font-display`: Fraunces, for page titles (every `h1` gets it) and large numerals such as table numbers. Italic is reserved for the wordmark.
- Both are self-hosted through `@fontsource-variable`; no external font requests.

## Shape and density

- `rounded-control` (pill) for buttons, inputs, selects, tabs and badges; `rounded-surface` (20px) for cards, dialogs and table tiles; `rounded-lg` for menu items.
- Surfaces use `shadow-surface` (rose-tinted) plus a `ring-border` hairline so they still separate in dark mode.
- Controls default to 44px tall (`Button` `default`, `Input`, `Select`): mesera, caja and cocina run on touch tablets. Use `size="sm"` (36px) only in dense admin tables.

## Motion

Follows Emil Kowalski's rules: animate only `transform` and `opacity`, with strong custom curves.

| Utility | Value | Use |
| --- | --- | --- |
| `ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Enter/exit, press feedback |
| `ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | Elements moving on screen |
| `ease-drawer` | `cubic-bezier(0.32, 0.72, 0, 1)` | Sheets and drawers |

- Durations: press 150ms, hover/color 200ms, popovers and menus 150ms, dialogs 200ms, toasts and sheets up to 400ms. UI motion stays under 300ms otherwise.
- Pressable elements scale to `0.97` on `:active` (`active:scale-[0.97] motion-reduce:active:scale-100`).
- Popovers scale from their trigger (`origin-(--transform-origin)`); dialogs stay centered.
- No animation on keyboard-triggered or high-frequency actions, and no stagger on lists the staff open many times a shift.
- Hover effects go behind `@media (hover: hover)`; respect `prefers-reduced-motion` by dropping movement and keeping opacity.
