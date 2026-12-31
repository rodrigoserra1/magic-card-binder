// Keeps the collection in one file on this computer:
//   %APPDATA%\Magic Card Binder\collection.json
// (the app's first name; kept after the rename to Binder Shelf so nothing is lost)
// with card pictures in "card-images" and the owner's photos in "photos" next to it.
// The folder name never changes between versions, so updates keep everything.
'use strict';

const fs = require('fs');
const path = require('path');

// 1: first version (Magic only). 2: Pokémon cards added; every entry says which game it's from.
// 3: wishlist of cards to buy.
const SCHEMA_VERSION = 3;

function emptyData() {
  return {
    version: SCHEMA_VERSION,
    entries: [],
    wishlist: [],
    locations: ['Binder'],
    eurToGbp: null,
    rateUpdatedAt: null,
    pricesUpdatedAt: null,
    // When the refresh before the last one happened: price changes are measured from then.
    // Each card keeps its price from that refresh in "prevPrices".
    changesSince: null,
  };
}

/** Bring a file saved by any older version up to date. */
function migrate(data) {
  const d = { ...emptyData(), ...(data || {}) };
  if (!Array.isArray(d.entries)) d.entries = [];
  if (!Array.isArray(d.wishlist)) d.wishlist = [];
  if (!Array.isArray(d.locations) || d.locations.length === 0) d.locations = ['Binder'];
  // Cards saved before Pokémon was added are all Magic cards.
  d.entries = d.entries.map((e) => (e && e.game ? e : { ...e, game: 'mtg' }));
  d.version = SCHEMA_VERSION;
  return d;
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'collection.json');
    this.imagesDir = path.join(dir, 'card-images');
    this.photosDir = path.join(dir, 'photos');
    for (const d of [dir, this.imagesDir, this.photosDir]) fs.mkdirSync(d, { recursive: true });
    this.data = this.load();
  }

  load() {
    for (const f of [this.file, this.file + '.bak']) {
      try {
        return migrate(JSON.parse(fs.readFileSync(f, 'utf8')));
      } catch (err) {
        if (err.code !== 'ENOENT') console.error('Could not read', f, err.message);
      }
    }
    return emptyData();
  }

  /** Write to a temporary file first so a crash never leaves a half-written collection. */
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, migrate, emptyData, SCHEMA_VERSION };
