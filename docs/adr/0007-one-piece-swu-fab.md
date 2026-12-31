# ADR 0007 · One Piece, Star Wars Unlimited and Flesh and Blood

- **Status:** accepted
- **Date:** 2026-12-30

## Context

The owner asked to add One Piece, Star Wars: Unlimited and Flesh and Blood. These were left out earlier (ADR 0004) because free price data for them is patchy. The owner agreed to add a game even if its cards have to show "No price".

## Decision

| Game | Card data | Prices | How we use it |
|---|---|---|---|
| One Piece (`onepiece`) | OPTCG API, `optcgapi.com/api` (free, no key) | `market_price`, a bare number refreshed daily. The source and currency aren't stated; we treat it as US dollars and label it an estimate. `0` means no price. | The author asks for few calls, so the whole list (`/allSetCards/`, `/allSTCards/`, `/allPromoCards/`, about 1 MB) is downloaded at most every 12 hours and searched in the app. Parallels share a card code and are told apart by `card_image_id`. |
| Star Wars: Unlimited (`swu`) | SWU-DB, `api.swu-db.com` (free, no key) | `MarketPrice` (text, US dollars, TCGplayer) | Names for suggestions come from `/catalog/card-names` (cached for a day). Printings come from `/cards/search?q=name:"…" variant:all`, and a refresh does one search per set. Foil, Hyperspace and Showcase versions are separate printings. |
| Flesh and Blood (`fab`) | The FaB Cube open card list on GitHub (`card.json`, about 22 MB; `set.json`) | none, so "No price" | Downloaded the first time it's needed, slimmed down and saved as `fab-cards.json` in the data folder, then checked every 14 days. An older copy is used offline. Pictures come from the official addresses in the list; they are saved on this computer before they are shown, because the window may only load pictures from known hosts. The colour is part of the name ("Snatch (Red)"), because cards with the same name and a different pitch are different cards. |

- Photo reading uses each game's printed code: "OP01-016", "SOR • 005/252", "WTR163". A code shared by several versions (parallels, foilings) always asks the owner to choose.
- All requests go through the same polite queue (one at a time, with a pause, and the app's User-Agent).

## Consequences

- One Piece prices depend on an unofficial source whose currency is assumed. If it turns out to be different, only `cardDetailsFromOptcg` changes.
- Flesh and Blood values are always "No price" until a free price source exists.
- The SWU search wrapper and the `variant:all` filter were taken from SWU-DB's docs and should be checked against live answers. Unknown shapes are handled (a bare array, or `data`, or `results`).
