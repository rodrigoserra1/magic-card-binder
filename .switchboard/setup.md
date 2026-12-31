# Setup notes for an AI assistant

Binder Shelf (it used to be called Magic Card Binder) is a Windows desktop app for keeping a trading card collection with estimated prices in pounds. It handles seven games: Magic: The Gathering, Pokémon, Yu-Gi-Oh!, Disney Lorcana, One Piece, Star Wars: Unlimited and Flesh and Blood. It also has a Shop tab that opens card shops' search pages in the web browser, and a wishlist. It is a single-user app: no accounts, no server, no sign-in. The project and Git repository are still named "Magic Deck Inventory"; that doesn't affect the app.

## What it is made with

- **Electron** (v39) with plain HTML, CSS and JavaScript. No framework, no bundler, no TypeScript.
- **tesseract.js** for reading text from card photos, with the English language data shipped inside the app (`@tesseract.js-data/eng`), so photo reading works offline and costs nothing.
- **@electron/packager** to build the Windows program. There is no installer.
- Tests use Node's built-in test runner (`node --test`).

Layout:

| Path | What it does |
|---|---|
| `src/main/main.js` | Electron main process: window, storage, price refresh, exchange rates, photo reading, wishlist, opening shop links, CSV export. |
| `src/main/scryfall.js` | Scryfall client (Magic). |
| `src/main/pokemon.js` | TCGdex client (Pokémon). |
| `src/main/yugioh.js` | YGOPRODeck client (Yu-Gi-Oh!). |
| `src/main/lorcana.js` | Lorcast client (Lorcana). |
| `src/main/onepiece.js` | OPTCG API client (One Piece). Downloads the whole card list at most every 12 hours and searches it locally. |
| `src/main/swu.js` | SWU-DB client (Star Wars: Unlimited). |
| `src/main/fab.js` | Flesh and Blood card list from The FaB Cube on GitHub, slimmed down and saved locally, checked every 14 days. No prices. |
| `src/main/http.js` | Shared polite request helper (one at a time, fixed gap) used by the Yu-Gi-Oh!, Lorcana, One Piece and Star Wars Unlimited clients. |
| `src/main/ocr.js` | Tesseract wrapper. |
| `src/main/store.js` | Saves the collection and wishlist to one JSON file. |
| `src/main/preload.js` | The bridge the window uses (`window.binder`). |
| `src/shared/logic.js` | Pure rules: prices and currencies, totals, price changes, duplicates, filters, CSV, shop links, parsing OCR text, match confidence, binder page layout (`binderSpread`). Loaded by both the main process and the window. |
| `src/renderer/` | The window: `index.html`, `app.js`, `styles.css`. Five tabs: My binders (a shelf with one binder per game that opens into 3×3 pages), All cards, Add cards, Values, Shop (card search with shop links, and the wishlist). |
| `scripts/` | Icon drawing, packaging, and `live-check.js` (tries the One Piece, Star Wars Unlimited and Flesh and Blood services with real requests; needs internet, not part of the tests). |
| `docs/02-architecture.md`, `docs/adr/` | Architecture and decisions (ADR 0004 covers Yu-Gi-Oh! and Lorcana, 0005 the rename, 0006 the Shop and wishlist, 0007 One Piece, Star Wars Unlimited and Flesh and Blood). Read these first. |

## Build, start and test

Needs Node.js (a current LTS) on Windows.

```
npm install
npm start          # draws the icon, then opens the app with Electron
npm test           # unit tests in tests/ (logic and storage)
npm run package    # builds "out/Binder Shelf-win32-x64/Binder Shelf.exe"
```

`npm run package` replaces the packager's zip extraction with Windows' built-in `tar.exe`, because `extract-zip` fails silently on recent Node versions. `asar` is off on purpose: the photo reader loads its language files from disk. If a file `.switchboard/icon.ico` exists, packaging uses it as the program icon instead of the drawn one (it is ignored by Git).

## Where it keeps what people enter

Everything is local, in `%APPDATA%\Magic Card Binder\`. The folder keeps the app's first name on purpose (`DATA_FOLDER` in `main.js`), so collections from earlier versions are still found.

- `collection.json`: cards, wishlist, decks and binders, the last exchange rates, when prices were last refreshed, and when the refresh before that happened (`changesSince`). Each card keeps its previous prices in `prevPrices` to show price changes. The file has a `version` field (3 since the wishlist), and `migrate()` in the store upgrades older files. Writes go to a temp file first, and the previous copy is kept as `collection.json.bak`.
- `fab-cards.json`: the slimmed-down Flesh and Blood card list. Safe to delete; it is downloaded again when needed.
- `card-images\`: official card pictures, downloaded once per printing so the app works offline.
- `photos\`: the person's own card photos, shrunk to at most 1600 px.

The window also keeps three small preferences in `localStorage`: the last game chosen on Add cards, the last game chosen on Shop, and the last deck or binder used.

Exports are CSV files of the collection (not the wishlist), saved wherever the person chooses (Documents is suggested, named "Binder Shelf" plus the date). Cell values starting with `=`, `+`, `-`, `@` are escaped against formula injection.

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
- `optcgapi.com` (`/api`): One Piece card list, pictures and a daily `market_price`. Its currency isn't stated; the app treats it as US dollars and labels it an estimate. `0` means no price.
- `api.swu-db.com`: Star Wars: Unlimited card names, printings and TCGplayer US dollar prices. Foil, Hyperspace and Showcase versions are separate printings.
- `cdn.swu-db.com`: Star Wars: Unlimited card pictures.
- `raw.githubusercontent.com`: The FaB Cube Flesh and Blood card list (about 22 MB), downloaded the first time it's needed and then every 14 days. Flesh and Blood pictures come from the addresses in that list and are saved locally before being shown.
- `api.frankfurter.dev`: ECB rates for euro to pound and euro to dollar (pounds per dollar = GBP ÷ USD). If unreachable, the last saved rates are used; before the first refresh an approximate 0.85 £/€ is used and labelled as approximate.
- `www.cardmarket.com`, `www.ebay.co.uk`, `www.tcgplayer.com`: never called by the app. Their search pages are only opened in the person's web browser when they press a shop button. Only the card's name is sent (plus set and number for eBay). No affiliate codes.

Prices refresh when **Refresh prices** is pressed, and automatically at start-up if the saved prices are more than a day old. Wishlist cards are refreshed too. Flesh and Blood has no price source and is skipped. If one card service fails, the others still refresh, the person is told which game kept its old prices, and "Prices last updated" only moves when every service answered.

## Before changing it

- **Respect each service's usage rules.** Requests go one at a time with a gap: Scryfall 150 ms, TCGdex 120 ms, YGOPRODeck 120 ms, Lorcast 150 ms, SWU-DB 250 ms, OPTCG API 500 ms (and its full list is fetched at most every 12 hours). Each sends a `User-Agent` (the string still says "MagicCardBinder"). Keep it that way; don't add parallel requests.
- **Never save a card the person hasn't confirmed.** Photo matches are judged `high`, `low` or `none`. Only `high` shows a single "Is this your card?"; otherwise the person picks from candidates or types the name. A printed code shared by several versions (One Piece parallels, Flesh and Blood foilings) always asks the person to choose. Don't let the app guess silently.
- **Prices are estimates.** Each entry has a `priceCurrency` (`EUR` by default, or `USD`) with matching `priceEur*` / `priceUsd*` fields; old entries without it are euros. Foil (or reverse holo for Pokémon) uses its own price and never falls back to the normal price. Yu-Gi-Oh! uses only the printing's own price and has no foil checkbox because the rarity says which version it is; One Piece, Star Wars Unlimited and Flesh and Blood also have no foil checkbox, because versions are separate printings. A missing price shows "No price", never £0. Keep the "estimate" wording on screen.
- **Price changes** compare each card's old and new price in its own currency, so exchange-rate moves don't count, and leave out changes under 10p.
- **Shops:** the app never buys, signs in, or reads shop pages, and doesn't show shop prices. The main process only opens `https` links to the three shop hosts (`isShopUrl`). Adding a shop means one entry in `SHOPS` and its URL in `shopLinks`.
- **Security settings in the window:** context isolation and sandbox are on, Node integration is off, and the Content Security Policy in `index.html` blocks all network calls from the window (`connect-src 'none'`); images are allowed only from the listed picture hosts and local files. Network access happens only in the main process. If you add a new image source or service, update the CSP and the main process, not the window.
- **Keep the data folder name.** Renaming `DATA_FOLDER` would make existing collections disappear. The window title, program file, build folder (`agents/windows.yaml` points at it), icon and export name use "Binder Shelf". If you change the shape of `collection.json`, bump `version` and add a step to `migrate()`.
- Each card entry has a `game` (`mtg`, `pokemon`, `yugioh`, `lorcana`, `onepiece`, `swu` or `fab`); entries from different games are never treated as the same card. Flesh and Blood names include the pitch colour ("Snatch (Red)"), because those are different cards.
- Binder covers use colours only, with no game logos or artwork. Keep it that way.
- Put new rules in `src/shared/logic.js` and cover them with tests in `tests/`.
- The project's own rules for AI agents are in `AGENTS.md` (branching, small pull requests, Conventional Commits).
