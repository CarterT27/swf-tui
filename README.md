# swf-tui

A single-player card-matching game for the terminal. Find groups of cards where
every feature (color, shape, shading, count) is all the same or all different.

```sh
npx github:CarterT27/swf-tui           # menu
npx github:CarterT27/swf-tui chain     # jump straight into a mode
npx github:CarterT27/swf-tui history   # statistics and past games
```

No clone needed: npx fetches the repo and builds it on first run (requires Node 18+).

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

Best times and layout settings are stored in `~/.config/swf-tui/`. Every game,
finished or not, is appended to `games.jsonl` there (one JSON object per line, no
limit): the mode, start and completion times, the shuffled deck, each group found
with its timestamp, and hint timestamps. That is enough to replay any game.

Press `h` in the menu for your history: per-mode statistics (finished games,
total groups, average groups per game, fastest game, average length) and a list
of finished games. Open one to see every group found, with its time and split.
Like the web version's profile page, only finished games played without hints
are counted.

## Development

```sh
npm install
npm run dev        # run from source
npm test           # rules engine tests
npm run build      # bundle to dist/cli.js
```
