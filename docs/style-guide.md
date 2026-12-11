# The Flash style guide

The home screen is the template for every page upgraded from here on. A page
built to this guide takes its values from one place and its parts from one
folder, and follows the rules below.

- **Values:** `app/rne-theme/style-guide.ts`. Porcelain (light) and Obsidian
  (dark): colours, surfaces, edge highlights, shadows, corner sizes, spacing,
  type sizes and the font. Read them with `useStyleGuide()`.
- **Parts:** `app/components/style-guide/`. The surface and the hero surface,
  the pill buttons, the round icon button, the two-way switch, the prompt
  pill, the card pill, the activity card and row, the big amount, the floating
  tab bar, the coins, the Flash logo, the glint and the line symbols.
- **Gallery:** every part in both modes, in Storybook under "Style guide"
  (`style-guide.stories.tsx`).

## Rules

1. **No value by hand.** A page never writes a colour, size, radius, shadow or
   font name. It takes it from the style guide, or uses a shared part. A value
   the guide lacks is added to both Porcelain and Obsidian first.
2. **Symbols first, words only where needed.** A control is a symbol with its
   name for screen readers (`accessibilityLabel`). Words appear only for Send,
   Receive, Back up, names, and short labels a symbol cannot carry. Every
   symbol comes from `SgIcon`, in one stroke style.
3. **One accent.** Green (`color.accent`) marks the page's one primary action,
   the current tab and money coming in. Nothing else on the page is green.
4. **Light on edges, depth by layered shadow.** Surfaces are lit by a 1-point
   edge and inset highlights, and lifted by two or three soft shadows. Use
   `Surface`; never draw a border or shadow on a page.
5. **At most three glints a screen.** The home screen uses its three: the
   balance card's corner, the card picture, and Send.
6. **Touch targets of 48 points or more**, every one, including round buttons
   and tab items.
7. **Contrast of 4.5 to 1** for all text against what it sits on, in both
   modes. `__tests__/style-guide/tokens.spec.ts` checks the guide's text
   colours; a new text colour is added to that check.
8. **Amounts use equal-width digits** (`fontVariant: ["tabular-nums"]`), so a
   balance does not jump as it changes. `BigAmount` and the rows do this.
9. **The font is Inter**, in Regular, Medium, SemiBold and Bold.

## What may differ between light and dark

Only the values in `porcelain` and `obsidian`. Both name the same values; a
mode may leave a shadow, an inset or an outline out where it would not show
(Obsidian casts no shadow under most surfaces; Porcelain has no top edge
line). Layout, sizes, spacing, type and the parts themselves are the same in
both. The logo is the one part that changes form: Bevel on Porcelain, Lit
from within on Obsidian. The Visa card is the one object that does not
change with the mode: it is black metal on either page (`visaCard`), so it
always carries the Lit from within logo; only its shadow and rim follow the
page. The app follows the phone's light or dark setting until the user picks
one in Settings.

## Rendering notes

- Shadows use React Native's `boxShadow` (New Architecture). Android draws
  outer shadows from Android 9; on Android 8 a surface keeps its edge and
  highlights but casts no shadow.
- Gradients use `react-native-linear-gradient`; `gradientPoints(angle)` turns a
  CSS angle into its start and end.
- The logo's glows on Obsidian are SVG blur filters (`react-native-svg`).
