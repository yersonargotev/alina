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

## Theme

- Light is the default and the system preference is ignored (`ThemeProvider defaultTheme="light" enableSystem={false}` in `__root.tsx`). The user's choice persists per device through next-themes' localStorage.
- `ThemeToggle` flips light/dark in one click. Its Sun/Moon swap is CSS only (`dark:` variants: opacity, scale 0.5→1, 2px blur, 200ms `ease-out`), so the server render and hydration agree; reduced motion keeps only the crossfade.

## App shell

Every role renders inside `AppShell` (`apps/web/src/components/app-shell`). A role layout (`routes/<role>/route.tsx`) keeps its guard, `useLiveSession` and role-specific logic, and passes the shell its nav: groups (label + tone) of items (label, icon, `to`, `exact`, optional live count) plus one primary action. The URL is the source of truth for the active item (TanStack Router `Link` with `activeOptions`).

- **Frame**: header and rail sit on `bg-muted`; the content area is `bg-background` with `md:rounded-tr-surface md:ring-1 ring-border`, like Chrome's content area.
- **Header**: wordmark + area label on the left; on the right only notifications, the theme toggle and the profile menu (name, email, role-specific settings such as caja's "Gestionar entregas", Cerrar sesión). Nothing else goes in the header; page actions belong in the page header.
- **Desktop rail (`md+`)**: a 56px icon rail docked right. Rows are `[label … count][36px icon box]` so icons stay in the rail column and never move. Hover with a 120ms intent delay (mouse only) or keyboard focus reveals the 264px panel over the content with a `clip-path: inset()` wipe (200ms `ease-out` open, 150ms close, `shadow-xl`); the content does not reflow. Touch taps navigate without opening it. The top button pins the panel open (the aside takes 264px and the content makes room); the pin is remembered per device. The panel has a section search, tab groups (colored header with a pill in the rail and a thin colored line along the group), the active item as a lifted tab (`bg-card ring-1 ring-border shadow-sm`), count dots on the rail and count badges when expanded, and the primary action as the last row.
- **Mobile (< `md`)**: no rail. A thumb-reach pill fixed bottom-right (current section + a square with the number of sections) opens a right `Sheet` with the grouped list (48px rows) and the primary action at the bottom. The content gets bottom padding so the pill never covers it; a page with its own fixed bottom bar sets `staticData: { mobileBottomBar: true }` and the pill moves above the bar. Safe-area insets are respected.
- Live counts reuse the query (and key) of the page they point at, so the shell adds no extra requests.

## Pages and lists

- Every page is `<Page>` + `<PageHeader title description actions>` (`packages/ui/src/components/page.tsx`): a Fraunces `h1`, one line of description, and the page's primary action on the right. Loading and error states keep the header.
- Lists use `DataList` (`packages/ui/src/components/data-list.tsx`): a table on desktop (`md+`), cards on mobile.
  - Toolbar (`DataListToolbar`): a segmented filter of status pills with counts (horizontal scroll when they don't fit; a status with no rows gets no pill) plus a search input.
  - Desktop: the table sits in a surface (`bg-card rounded-surface ring-1 shadow-sm`) with a muted sticky header, 56px rows, secondary columns hidden below `lg`/`xl`, the row action as a ghost `sm` button (the whole row also triggers it) and an "X de Y" footer.
  - Mobile: cards with title + `StatusBadge`/`ToneBadge`, a subtitle, a meta row with the amount, and the row action as the card's footer.
  - Money and short labels are `whitespace-nowrap tabular-nums`.
- Pages that aren't lists (Cobrar, Cierre, Nuevo pedido, Reportes, the kitchen board) keep their layout but use the page header, surfaces and tokens.

## Motion

Follows Emil Kowalski's rules: animate only `transform`, `opacity` and `clip-path`, with strong custom curves.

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
