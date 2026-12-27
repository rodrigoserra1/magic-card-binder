# ADR 0005: Rename to Binder Shelf, with one binder per game

- **Status:** accepted
- **Date:** 2026-12-27

## Context

The app now holds Magic, Pokémon, Yu-Gi-Oh! and Lorcana cards ([ADR 0003](0003-pokemon-cards.md), [ADR 0004](0004-yugioh-and-lorcana.md)), so "Magic Card Binder" no longer fits. The owner asked for a rebrand where each game feels like its own binder that you open, and for a new name.

## Decision

- **Name:** "Binder Shelf". It's short, it covers any card game, and it describes the new home screen. The window, program file (`Binder Shelf.exe`), build folder (`out/Binder Shelf-win32-x64`), icon and spreadsheet file name all use it.
- **Data folder unchanged:** the collection stays in `%APPDATA%\Magic Card Binder\` (`DATA_FOLDER` in `main.js`), so collections, photos and saved choices from earlier versions carry on without any moving.
- **Home screen:** "My binders" is a shelf with one themed binder cover per game. Each cover shows the number of cards, their value and the most valuable card. Opening a binder shows that game's cards in 3×3 pages (two pages side by side when the window is wide enough), in set-and-number order by default. You turn pages with buttons or the arrow keys, and can search, filter by type and deck, and add cards straight into that binder.
- "All cards" keeps the full grid across every game. Values and Add cards are unchanged.
- The covers use colours only, with no game logos or artwork.
- The Switchboard project and Git repository keep the name "Magic Deck Inventory". Renaming them is the owner's choice and doesn't affect the app.

## Consequences

- Switchboard installs the program under its new file name, as set in `agents/windows.yaml`.
- `binderSpread` in `src/shared/logic.js` works out the pages and is unit-tested.
