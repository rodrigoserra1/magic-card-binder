# ADR 0003: Pokémon cards from TCGdex

- **Status:** accepted
- **Date:** 2026-12-25

## Context

The owner wants to keep their Pokémon cards in the same app as their Magic cards. Scryfall is Magic only, so Pokémon cards need another free source of card details, official pictures and prices, with no paid service and no sign-up.

## Decision

Use **TCGdex** (`https://api.tcgdex.net/v2/en`, pictures from `assets.tcgdex.net`):

- free, open source, no API key;
- includes Cardmarket prices in **euros**, so the same euro-to-pound conversion and "estimate" wording apply to both games;
- card ids are `<set id>-<number>`, which lets the app match the "136/189" printed on the card.

Each collection entry gets a `game` field. Magic keeps `scryfallId`; Pokémon uses `pokemonId`. The two never count as the same card. The "foil" flag means **reverse holo** for Pokémon, priced with Cardmarket's `trend-holo`.

The Pokémon TCG API (pokemontcg.io) was considered. Its free tier needs a key for reasonable limits and its prices are mainly in US dollars, so it was not used.

## Consequences

- The app now contacts two more addresses: `api.tcgdex.net` and `assets.tcgdex.net`.
- TCGdex has no batch lookup, so refreshing Pokémon prices asks for one card at a time, spaced out.
- The app keeps the name "Magic Card Binder" and its data folder, so existing collections carry on unchanged.
