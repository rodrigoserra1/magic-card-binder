# Setup notes for an AI assistant

Binder Shelf (it used to be called Magic Card Binder) is a Windows desktop app for keeping a trading card collection with estimated prices in pounds. It handles four games: Magic: The Gathering, Pokémon, Yu-Gi-Oh! and Disney Lorcana. It is a single-user app: no accounts, no server, no sign-in. The project and Git repository are still named "Magic Deck Inventory"; that doesn't affect the app.

## What it is made with

- **Electron** (v39) with plain HTML, CSS and JavaScript. No framework, no bundler, no TypeScript.
- **tesseract.js** for reading text from card photos, with the English language data shipped inside the app (`@tesseract.js-data/eng`), so photo reading works offline and costs nothing.
- **@electron/packager** to build the Windows program. There is no installer.
- Tests use Node's built-in test runner (`node --test`).

Layout:

| Path | What it does |
|---|---|
| `src/main/main.js` | Electron main process: window, storage, price refresh, exchange rates, photo reading, CSV export. |
| `src/main/scryfall.js` | Scryfall client (Magic). |
| `src/main/pokemon.js` | TCGdex client (Pokémon). |
| `src/main/yugioh.js` | YGOPRODeck client (Yu-Gi-Oh!). |
| `src/main/lorcana.js` | Lorcast client (Lorcana). |
| `src/main/http.js` | Shared polite request helper (one at a time, fixed gap) used by the Yu-Gi-Oh! and Lorcana clients. |
| `src/main/ocr.js` | Tesseract wrapper. |
| `src/main/store.js` | Saves the collection to one JSON file. |
| `src/main/preload.js` | The bridge the window uses (`window.binder`). |
| `src/shared/logic.js` | Pure rules: prices and currencies, totals, duplicates, filters, CSV, parsing OCR text, match confidence, binder page layout (`binderSpread`). Loaded by both the main process and the window. |
| `src/renderer/` | The window: `index.html`, `app.js`, `styles.css`. Four tabs: My binders (a shelf with one binder per game that opens into 3×3 pages), All cards, Add cards, Values. |
| `scripts/` | Icon drawing and packaging. |
| `docs/02-architecture.md`, `docs/adr/` | Architecture and decisions (ADR 0004 covers Yu-Gi-Oh! and Lorcana, ADR 0005 the rename). Read these first. |

## Build, start and test

Needs Node.js (a current LTS) on Windows.

```
npm install
npm start          # draws the icon, then opens the app with Electron
npm test           # unit tests in tests/ (logic and storage)
npm run package    # builds "out/Binder Shelf-win32-x64/Binder Shelf.exe"
```

`npm run package` replaces the packager's zip extraction with Windows' built-in `tar.exe`, because `extract-zip` fails silently on recent Node versions. `asar` is off on purpose: the photo reader loads its language files from disk.

## Where it keeps what people enter

Everything is local, in `%APPDATA%\Magic Card Binder\`. The folder keeps the app's first name on purpose (`DATA_FOLDER` in `main.js`), so collections from earlier versions are still found.

- `collection.json`: cards, decks and binders, the last exchange rates and when prices were last refreshed. It has a `version` field, and `migrate()` in the store upgrades older files. Writes go to a temp file first, and the previous copy is kept as `collection.json.bak`.
- `card-images\`: official card pictures, downloaded once per printing so the app works offline.
- `photos\`: the person's own card photos, shrunk to at most 1600 px.

The window also keeps two small preferences in `localStorage`: the last game chosen and the last deck or binder used.

Exports are CSV files saved wherever the person chooses (Documents is suggested, named "Binder Shelf" plus the date). Cell values starting with `=`, `+`, `-`, `@` are escaped against formula injection.

## What it connects to

All free, no API keys, nothing to sign up for. **Nothing has to be filled in** and there is no `.env`.

- `api.scryfall.com`: Magic card search, printings and prices in euros (`prices.eur`, `prices.eur_foil`). Price refresh is batched through `/cards/collection`.
- `cards.scryfall.io`: Magic card pictures.
- `scryfall.com`: only opened in the person's web browser when they press **View on Scryfall**.
- `api.tcgdex.net` (`/v2/en`): Pokémon card search, printings and Cardmarket euro prices. No batch lookup, so prices are refreshed one card at a time.
- `assets.tcgdex.net`: Pokémon card pictures.
- `db.ygoprodeck.com` (`/api/v7`): Yu-Gi-Oh! card search, printings (set code plus rarity) and each printing's own US dollar price.
- `images.ygoprodeck.com`: Yu-Gi-Oh! card pictures, cached locally as YGOPRODeck asks.
- `api.lorcast.com` (`/v0`): Lorcana card search, printings and TCGplayer US dollar prices (normal and foil).
- `cards.lorcast.io`: Lorcana card pictures.
- `api.frankfurter.dev`: ECB rates for euro to pound and euro to dollar (pounds per dollar = GBP ÷ USD). If unreachable, the last saved rates are used; before the first refresh an approximate 0.85 £/€ is used and labelled as approximate.

Prices refresh when **Refresh prices** is pressed, and automatically at start-up if the saved prices are more than a day old. If one card service fails, the others still refresh, the person is told which game kept its old prices, and "Prices last updated" only moves when every service answered.

## Before changing it

- **Respect each service's usage rules.** Requests go one at a time with a gap: Scryfall 150 ms, TCGdex 120 ms, YGOPRODeck 120 ms, Lorcast 150 ms. Each sends a `User-Agent` and `Accept` header (the User-Agent string still says "MagicCardBinder"). Keep it that way; don't add parallel requests.
- **Never save a card the person hasn't confirmed.** Photo matches are judged `high`, `low` or `none`. Only `high` shows a single "Is this your card?"; otherwise the person picks from candidates or types the name. Don't let the app guess silently.
- **Prices are estimates.** Each entry has a `priceCurrency` (`EUR` by default, or `USD`) with matching `priceEur*` / `priceUsd*` fields; old entries without it are euros. Foil (or reverse holo for Pokémon) uses its own price and never falls back to the normal price. Yu-Gi-Oh! uses only the printing's own price, never the card's cheapest-version Cardmarket price, and has no foil checkbox because the rarity says which version it is. A missing price shows "No price", never £0. Keep the "estimate" wording on screen.
- **Security settings in the window:** context isolation and sandbox are on, Node integration is off, and the Content Security Policy in `index.html` blocks all network calls from the window (`connect-src 'none'`); images are allowed only from the four picture hosts. Network access happens only in the main process. If you add a new image source or service, update the CSP and the main process, not the window.
- **Keep the data folder name.** Renaming `DATA_FOLDER` would make existing collections disappear. The window title, program file, build folder (`agents/windows.yaml` points at it), icon and export name use "Binder Shelf". If you change the shape of `collection.json`, bump `version` and add a step to `migrate()`.
- Each card entry has a `game` (`mtg`, `pokemon`, `yugioh` or `lorcana`); entries from different games are never treated as the same card.
- Binder covers use colours only, with no game logos or artwork. Keep it that way.
- Put new rules in `src/shared/logic.js` and cover them with tests in `tests/`.
- The project's own rules for AI agents are in `AGENTS.md` (branching, small pull requests, Conventional Commits).
