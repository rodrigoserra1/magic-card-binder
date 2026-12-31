# ADR 0006 · Shop: links to card shops, and a wishlist

- **Status:** accepted
- **Date:** 2026-12-29

## Context

The owner wants to look up cards they don't have and get to a place to buy them. The brief asks for no paid services and for prices to be marked as estimates.

## Decision

- Add a **Shop** tab that searches the same free card services the app already uses (Scryfall, TCGdex, YGOPRODeck, Lorcast) and shows each printing with its estimated price in pounds.
- Each card gets buttons for **Cardmarket**, **eBay UK** and **TCGplayer**. A button opens that shop's own **search page** in the normal web browser. Only the card's name is sent (plus set and number for eBay, so the search finds the printing).
- The app doesn't buy anything, sign in, read shop pages or show shop prices. Shop sites forbid scraping, and their official seller APIs need business accounts and keys, which the brief rules out.
- No affiliate or referral codes are added to the links.
- The main process opens only `https` links to those three shop hosts.
- A **wishlist** of wanted cards (printing, foil, how many) is kept in the same local file as the collection (schema version 3). Its prices refresh with the collection's.

## Consequences

- Searches land on the shop's results list, not on one exact product. Cardmarket and TCGplayer are searched by name only, because their exact product IDs aren't in the free data for every game.
- Prices in the app and at the shop can differ; the screen says so.
- Adding another shop means one entry in `SHOPS` and its URL in `shopLinks`.
