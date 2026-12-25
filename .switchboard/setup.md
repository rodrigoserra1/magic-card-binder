# Setup notes for an AI assistant

Magic Card Binder is a Windows desktop app for keeping a Magic: The Gathering and Pokémon card collection with estimated prices in pounds. It is a single-user app: no accounts, no server, no sign-in.

## What it is made with

- **Electron** (v39) with plain HTML, CSS and JavaScript. No framework, no bundler, no TypeScript.
- **tesseract.js** for reading text from card photos, with the English language data shipped inside the app (`@tesseract.js-data/eng`), so photo reading works offline and costs nothing.
- **@electron/packager** to build the Windows program. There is no installer.
- Tests use Node's built-in test runner (`node --test`).

Layout:

| Path | What it does |
|---|---|
| `src/main/main.js` | Electron main process: window, storage, price refresh, exchange rate, photo reading, CSV export. |
| `src/main/scryfall.js` | Scryfall client (Magic). |
| `src/main/pokemon.js` | TCGdex client (Pokémon). |
| `src/main/ocr.js` | Tesseract wrapper. |
| `src/main/store.js` | Saves the collection to one JSON file. |
| `src/main/preload.js` | The bridge the window uses (`window.binder`). |
| `src/shared/logic.js` | Pure rules: prices, totals, duplicates, filters, CSV, parsing OCR text, match confidence. Loaded by both the main process and the window. |
| `src/renderer/` | The window: `index.html`, `app.js`, `styles.css`. |
| `scripts/` | Icon drawing and packaging. |
| `docs/02-architecture.md`, `docs/adr/` | Architecture and decisions. Read these first. |

## Build, start and test

Needs Node.js (a current LTS) on Windows.

```
npm install
npm start          # draws the icon, then opens the app with Electron
npm test           # unit tests in tests/ (logic and storage)
npm run package    # builds "out/Magic Card Binder-win32-x64/Magic Card Binder.exe"
```

`npm run package` replaces the packager's zip extraction with Windows' built-in `tar.exe`, because `extract-zip` fails silently on recent Node versions. `asar` is off on purpose: the photo reader loads its language files from disk.

## Where it keeps what people enter

Everything is local, in `%APPDATA%\Magic Card Binder\` (the same folder for every version):

- `collection.json`: cards, decks and binders, the last euro-to-pound rate and when prices were last refreshed. It has a `version` field, and `migrate()` in the store upgrades older files. Writes go to a temp file first, and the previous copy is kept as `collection.json.bak`.
- `card-images\`: official card pictures, downloaded once per printing so the app works offline.
- `photos\`: the person's own card photos, shrunk to at most 1600 px.

The window also keeps two small preferences in `localStorage`: the last game chosen (Magic or Pokémon) and the last deck or binder used.

Exports are CSV files saved wherever the person chooses (Documents is suggested). Cell values starting with `=`, `+`, `-`, `@` are escaped against formula injection.

## What it connects to

All free, no API keys, nothing to sign up for. **Nothing has to be filled in** and there is no `.env`.

- `api.scryfall.com`: Magic card search, printings and prices (`prices.eur`, `prices.eur_foil`). Price refresh is batched through `/cards/collection`.
- `cards.scryfall.io`: Magic card pictures.
- `scryfall.com`: only opened in the person's web browser when they press **View on Scryfall**.
- `api.tcgdex.net` (`/v2/en`): Pokémon card search, printings and Cardmarket prices. TCGdex has no batch lookup, so Pokémon prices are refreshed one card at a time.
- `assets.tcgdex.net`: Pokémon card pictures.
- `api.frankfurter.dev`: the ECB euro-to-pound rate. If unreachable, the last saved rate is used; before the first refresh an approximate 0.85 is used and labelled as approximate.

Prices refresh when **Refresh prices** is pressed, and automatically at start-up if the saved prices are more than a day old.

## Before changing it

- **Respect Scryfall's usage rules.** Requests go one at a time with a 150 ms gap and send a `User-Agent` and `Accept` header. TCGdex calls are spaced 120 ms apart. Keep it that way; don't add parallel requests.
- **Never save a card the person hasn't confirmed.** Photo matches are judged `high`, `low` or `none` (`judgeMatch` / `judgePokemonMatch`). Only `high` shows a single "Is this your card?"; otherwise the person picks from candidates or types the name. Don't let the app guess silently.
- **Prices are estimates.** Foil (or reverse holo for Pokémon) uses its own price and never falls back to the normal price. A missing price shows "No price", never £0. Keep the "estimate" wording on screen.
- **Security settings in the window:** context isolation and sandbox are on, Node integration is off, and the Content Security Policy in `index.html` blocks all network calls from the window (`connect-src 'none'`). Network access happens only in the main process. If you add a new image source or service, update the CSP and the main process, not the window.
- **Keep the data folder name.** The app is still called "Magic Card Binder" even though the project is named Magic Deck Inventory; changing the name would make existing collections disappear. If you change the shape of `collection.json`, bump `version` and add a step to `migrate()`.
- Each card entry has a `game` (`mtg` or `pokemon`). Magic uses `scryfallId`, Pokémon uses `pokemonId`; the two are never treated as the same card.
- Put new rules in `src/shared/logic.js` and cover them with tests in `tests/`.
- The project's own rules for AI agents are in `AGENTS.md` (branching, small pull requests, Conventional Commits).
