# trio-tui

A single-player card-matching game for the terminal. Find groups of cards where
every feature (color, shape, shading, count) is all the same or all different.

```sh
npx trio-tui          # menu
npx trio-tui chain    # jump straight into a mode
```

Cards are drawn as images in terminals that support the kitty graphics protocol
(kitty, Ghostty, Rex, …) and as Unicode cards everywhere else. Use `--text` or
`--graphics` to override detection.

## Modes

| Mode    | Goal                                                        |
| ------- | ----------------------------------------------------------- |
| Classic | Find 3 cards where each feature is all same or all different |
| Junior  | Classic with only solid cards (27-card deck)                 |
| Chain   | Every trio must reuse one card from the previous trio        |
| Ultra   | Find 4 cards: two pairs that each need the same third card   |

## Keys

Each card shows its key (or click a card). The keys match the web version's QWERTY layouts:

- landscape (default): columns of 3, `q a z`, `w s x`, `e d c`, …
- portrait: rows of 3, `1 2 3`, `q w e`, `a s d`, …

`'` flips the board between landscape and portrait, `;` rotates the cards 90°,
`esc` clears the selection (press again to leave), `/` reveals a hint, and
`ctrl+c` quits. Hinted runs don't count toward best times.

Best times and layout settings are stored in `~/.config/trio-tui/`.

## Development

```sh
npm install
npm run dev        # run from source
npm test           # rules engine tests
npm run build      # bundle to dist/cli.js
```
