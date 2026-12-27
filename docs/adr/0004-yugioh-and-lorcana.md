# ADR 0004: Yu-Gi-Oh! from YGOPRODeck and Lorcana from Lorcast, with dollar prices

- **Status:** accepted
- **Date:** 2026-12-27

## Context

After Pokémon ([ADR 0003](0003-pokemon-cards.md)) the owner asked to add the other card games suggested: Yu-Gi-Oh! and Disney Lorcana. One Piece, Star Wars Unlimited and Flesh and Blood were also mentioned, but free card data and prices for them are patchy, so they are left out for now.

## Decision

- **Yu-Gi-Oh!**: YGOPRODeck (`db.ygoprodeck.com/api/v7`, pictures from `images.ygoprodeck.com`). It's free with no key. Its rules are fewer than 20 requests a second and storing pictures locally; we wait 120 ms between requests and cache every picture. A printing is a set code plus rarity (e.g. `LOB-EN005`, Ultra Rare). Its price is that printing's own price in US dollars, or "No price". We don't fall back to the card's Cardmarket euro price: that's the cheapest version of the card (€0.02 for Dark Magician), so a rare printing would look almost worthless. There's no foil checkbox, because the rarity already says which version it is.
- **Lorcana**: Lorcast (`api.lorcast.com/v0`, pictures from `cards.lorcast.io`). It's free with no key, and asks for 50–100 ms between requests; we wait 150 ms. Prices are TCGplayer US dollars, with a separate foil price.
- **Several currencies**: each entry has a `priceCurrency` (`EUR` by default, or `USD`) with `priceEur*` or `priceUsd*` fields. The exchange-rate lookup now fetches both GBP and USD per euro; pounds per dollar = GBP ÷ USD.
- Photo reading: Yu-Gi-Oh! uses the set code printed under the picture (looked up with `cardsetsinfo.php`); Lorcana uses "number/total • EN • set" from the bottom left.
- If one card service can't be reached during a refresh, the others still refresh. The owner is told which game kept its old prices, and "Prices last updated" only moves when every service answered.

## Consequences

- Four more addresses are contacted: `db.ygoprodeck.com`, `images.ygoprodeck.com`, `api.lorcast.com`, `cards.lorcast.io`.
- Dollar prices are a rougher estimate for a UK collector than Cardmarket euros, and the screens say so.
- Old collections need no migration: missing `priceCurrency` means euros.
