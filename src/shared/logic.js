// Pure helpers shared by the main process, the window and the tests.
// No Electron, no network, no file access in here.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
  const LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Japanese', 'Korean', 'Russian', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Other'];
  const COLOURS = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
  const DEFAULT_EUR_TO_GBP = 0.85;
  const DEFAULT_USD_TO_GBP = 0.79;
  const GAMES = { mtg: 'Magic', pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!', lorcana: 'Lorcana' };
  const POKEMON_TYPES = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy', 'Dragon', 'Colorless'];
  const YUGIOH_ATTRIBUTES = ['DARK', 'LIGHT', 'EARTH', 'WATER', 'FIRE', 'WIND', 'DIVINE'];
  const LORCANA_INKS = ['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel'];

  /** What the colour filter offers for each game: Magic colours, Pokémon types, Yu-Gi-Oh! attributes, Lorcana inks. */
  const GAME_COLOURS = {
    mtg: { label: 'Magic colours', options: ['White', 'Blue', 'Black', 'Red', 'Green', 'Multicolour', 'Colourless'].map((c) => ({ value: c, label: c })) },
    pokemon: { label: 'Pokémon types', options: [...POKEMON_TYPES.map((t) => ({ value: 'pokemon:' + t, label: t })), { value: 'pokemon:none', label: 'No type (Trainers and Energy)' }] },
    yugioh: { label: 'Yu-Gi-Oh! kinds', options: [...YUGIOH_ATTRIBUTES.map((a) => ({ value: 'yugioh:' + a, label: a[0] + a.slice(1).toLowerCase() + ' monsters' })), { value: 'yugioh:Spell', label: 'Spells' }, { value: 'yugioh:Trap', label: 'Traps' }] },
    lorcana: { label: 'Lorcana inks', options: LORCANA_INKS.map((i) => ({ value: 'lorcana:' + i, label: i })) },
  };

  /** Which game an entry belongs to. Cards saved before other games were added are Magic. */
  function gameOf(entry) {
    const g = entry && entry.game;
    return g && Object.prototype.hasOwnProperty.call(GAMES, g) ? g : 'mtg';
  }

  /** What the foil checkbox means for each game. */
  function foilLabel(game) {
    return game === 'pokemon' ? 'Reverse holo' : 'Foil';
  }

  /** The id of a printing, whatever the game. */
  function printingId(p) {
    const g = gameOf(p);
    if (g === 'mtg') return p.scryfallId;
    if (g === 'pokemon') return p.pokemonId;
    return p.cardId;
  }

  /** One id per printing, whatever the game. */
  function cardKey(entry) {
    return gameOf(entry) + ':' + printingId(entry);
  }

  // ---------- Prices ----------

  function toNumber(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  /** Which currency an entry's prices are in: euros (most) or US dollars (Lorcana, most Yu-Gi-Oh!). */
  function priceCurrency(entry) {
    return entry.priceCurrency === 'USD' ? 'USD' : 'EUR';
  }

  /** Price for one copy in its own currency, or null when there is none. Foil uses the foil price only. */
  function unitPriceOriginal(entry) {
    if (priceCurrency(entry) === 'USD') return toNumber(entry.foil ? entry.priceUsdFoil : entry.priceUsd);
    return toNumber(entry.foil ? entry.priceEurFoil : entry.priceEur);
  }

  /** Euro price for one copy, or null for no price or a price in another currency. */
  function unitPriceEur(entry) {
    return priceCurrency(entry) === 'EUR' ? unitPriceOriginal(entry) : null;
  }

  /** rate is { EUR, USD } (pounds per euro / per dollar), or just the euro rate as a number. */
  function rateFor(rate, currency) {
    if (typeof rate === 'number') return currency === 'EUR' ? rate : DEFAULT_USD_TO_GBP;
    const r = rate && rate[currency];
    return r > 0 ? r : currency === 'EUR' ? DEFAULT_EUR_TO_GBP : DEFAULT_USD_TO_GBP;
  }

  function unitPriceGbp(entry, rate) {
    const v = unitPriceOriginal(entry);
    return v === null ? null : round2(v * rateFor(rate, priceCurrency(entry)));
  }

  function formatOriginal(entry) {
    const v = unitPriceOriginal(entry);
    if (v === null) return '';
    return (priceCurrency(entry) === 'USD' ? '$' : '€') + v.toFixed(2);
  }

  function totalPriceGbp(entry, rate) {
    const unit = unitPriceGbp(entry, rate);
    return unit === null ? null : round2(unit * (entry.quantity || 0));
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function formatGbp(value) {
    if (value === null || value === undefined) return 'No price';
    return '£' + value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** Sum of all priced entries plus how many copies had no price. */
  function collectionTotals(entries, rate) {
    let total = 0;
    let copies = 0;
    let unpriced = 0;
    for (const e of entries) {
      copies += e.quantity || 0;
      const t = totalPriceGbp(e, rate);
      if (t === null) unpriced += e.quantity || 0;
      else total += t;
    }
    return { total: round2(total), copies, unpriced };
  }

  /** Value of each deck or binder, highest first. */
  function valueByLocation(entries, rate, locations) {
    const map = new Map();
    for (const l of locations || []) map.set(l, { name: l, total: 0, copies: 0 });
    for (const e of entries) {
      const name = e.location || 'Unsorted';
      if (!map.has(name)) map.set(name, { name, total: 0, copies: 0 });
      const row = map.get(name);
      row.copies += e.quantity || 0;
      row.total = round2(row.total + (totalPriceGbp(e, rate) || 0));
    }
    return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }

  /** Most valuable entries by price of a single copy. */
  function mostValuable(entries, rate, limit) {
    return entries
      .filter((e) => unitPriceGbp(e, rate) !== null)
      .sort((a, b) => unitPriceGbp(b, rate) - unitPriceGbp(a, rate))
      .slice(0, limit || 10);
  }

  // ---------- Collection ----------

  /** The same card means: same game and printing, foil, condition, language and deck/binder. */
  function sameCard(a, b) {
    return (
      cardKey(a) === cardKey(b) &&
      !!a.foil === !!b.foil &&
      a.condition === b.condition &&
      a.language === b.language &&
      (a.location || '') === (b.location || '')
    );
  }

  function findDuplicate(entries, candidate) {
    return entries.find((e) => e.id !== candidate.id && sameCard(e, candidate)) || null;
  }

  /** Copy the details we keep from a Scryfall card object. */
  function cardDetailsFromScryfall(card) {
    const face = card.card_faces && card.card_faces[0];
    const images = card.image_uris || (face && face.image_uris) || {};
    return {
      game: 'mtg',
      scryfallId: card.id,
      name: card.name,
      set: (card.set || '').toUpperCase(),
      setName: card.set_name || '',
      collectorNumber: card.collector_number || '',
      rarity: card.rarity || '',
      colors: card.color_identity || card.colors || (face && face.colors) || [],
      typeLine: card.type_line || (face && face.type_line) || '',
      imageUrl: images.normal || images.large || images.small || '',
      imageUrlLarge: images.large || images.normal || '',
      priceEur: card.prices ? card.prices.eur : null,
      priceEurFoil: card.prices ? card.prices.eur_foil : null,
      hasFoil: card.finishes ? card.finishes.includes('foil') || card.finishes.includes('etched') : card.foil !== false,
      hasNonFoil: card.finishes ? card.finishes.includes('nonfoil') : card.nonfoil !== false,
      scryfallUri: card.scryfall_uri || '',
    };
  }

  /**
   * Copy the details we keep from a TCGdex Pokémon card.
   * Prices are Cardmarket euros: "trend" for the normal (or holo) card, "trend-holo" for the reverse holo.
   */
  function cardDetailsFromTcgdex(card) {
    const set = card.set || {};
    const cm = (card.pricing && card.pricing.cardmarket) || {};
    const v = card.variants || null;
    const base = card.image || '';
    return {
      game: 'pokemon',
      pokemonId: card.id,
      name: card.name,
      set: String(set.id || '').toUpperCase(),
      setName: set.name || '',
      setTotal: (set.cardCount && set.cardCount.official) || null,
      collectorNumber: String(card.localId || ''),
      rarity: card.rarity || '',
      colors: Array.isArray(card.types) ? card.types : [],
      typeLine: [card.category, card.stage].filter(Boolean).join(' · '),
      imageUrl: base ? base + '/high.webp' : '',
      imageUrlLarge: base ? base + '/high.webp' : '',
      priceEur: firstPrice(cm.trend, cm.avg, cm.avg30),
      priceEurFoil: firstPrice(cm['trend-holo'], cm['avg-holo'], cm['avg30-holo']),
      hasFoil: v ? !!v.reverse : true,
      hasNonFoil: v ? !!(v.normal || v.holo || v.firstEdition || v.wPromo) || !v.reverse : true,
      scryfallUri: '',
    };
  }

  function firstPrice(...values) {
    for (const x of values) {
      const n = Number(x);
      if (x !== null && x !== undefined && x !== '' && Number.isFinite(n) && n > 0) return n;
    }
    return null;
  }

  /**
   * Every printing of a YGOPRODeck Yu-Gi-Oh! card: one per set code and rarity (e.g. "LOB-EN005", Ultra Rare).
   * Price: the printing's own price in US dollars, or "No price". We don't fall back to the card's Cardmarket
   * price: that's the cheapest version of the card, so a rare printing would look almost worthless.
   */
  function cardDetailsFromYgoprodeck(card) {
    const img = (card.card_images || [])[0] || {};
    const type = String(card.type || '');
    const colors = card.attribute ? [String(card.attribute).toUpperCase()] : /spell/i.test(type) ? ['Spell'] : /trap/i.test(type) ? ['Trap'] : [];
    const base = {
      game: 'yugioh',
      ygoId: card.id,
      name: card.name,
      rarity: '',
      colors,
      typeLine: [type, card.race].filter(Boolean).join(' · '),
      imageUrl: img.image_url || '',
      imageUrlLarge: img.image_url || '',
      hasFoil: false,
      hasNonFoil: true,
      scryfallUri: '',
    };
    const sets = Array.isArray(card.card_sets) ? card.card_sets : [];
    const priceOf = (usd) => ({ priceCurrency: 'USD', priceUsd: usd, priceUsdFoil: null, priceEur: null, priceEurFoil: null });
    if (!sets.length) {
      return [{ ...base, cardId: String(card.id), set: '', setName: 'No set listed', collectorNumber: '', ...priceOf(null) }];
    }
    return sets.map((s) => {
      const code = String(s.set_code || '').toUpperCase();
      return {
        ...base,
        cardId: card.id + '|' + code + '|' + (s.set_rarity || ''),
        set: code.split('-')[0],
        setName: s.set_name || '',
        collectorNumber: code,
        rarity: s.set_rarity || '',
        ...priceOf(firstPrice(s.set_price)),
      };
    });
  }

  /** Copy the details we keep from a Lorcast Disney Lorcana card. Prices are TCGplayer US dollars. */
  function cardDetailsFromLorcast(card) {
    const set = card.set || {};
    const imgs = (card.image_uris && card.image_uris.digital) || {};
    const prices = card.prices || {};
    const inks = Array.isArray(card.inks) && card.inks.length ? card.inks : card.ink ? [card.ink] : [];
    return {
      game: 'lorcana',
      cardId: card.id,
      name: card.version ? card.name + ' - ' + card.version : card.name,
      set: String(set.code || ''),
      setName: set.name || '',
      collectorNumber: String(card.collector_number || ''),
      rarity: String(card.rarity || '').replace(/_/g, ' '),
      colors: inks,
      typeLine: (Array.isArray(card.type) ? card.type : [card.type]).filter(Boolean).join(' · '),
      imageUrl: imgs.normal || imgs.large || imgs.small || '',
      imageUrlLarge: imgs.large || imgs.normal || '',
      priceCurrency: 'USD',
      priceUsd: firstPrice(prices.usd),
      priceUsdFoil: firstPrice(prices.usd_foil),
      hasFoil: true,
      hasNonFoil: true,
      scryfallUri: '',
    };
  }

  function colourGroup(entry) {
    if (gameOf(entry) !== 'mtg') {
      const t = entry.colors || [];
      return t.length ? t[0] : 'No type';
    }
    const c = entry.colors || [];
    if (c.length === 0) return 'Colourless';
    if (c.length > 1) return 'Multicolour';
    return COLOURS[c[0]] || 'Colourless';
  }

  /**
   * Search, filter and sort the collection.
   * opts: { text, game, colour, set, location, sort } where sort is
   * 'price-desc' | 'price-asc' | 'name' | 'newest' | 'set'.
   * game is a key of GAMES. colour is a Magic colour, or "<game>:<type>" for the other games
   * (e.g. "pokemon:Fire", "yugioh:DARK", "lorcana:Ruby"), with "<game>:none" for cards with no type.
   */
  function filterEntries(entries, rate, opts) {
    const o = opts || {};
    const text = (o.text || '').trim().toLowerCase();
    let list = entries.filter((e) => {
      if (o.game && gameOf(e) !== o.game) return false;
      if (text) {
        const hay = [e.name, e.setName, e.set, e.typeLine, e.location, GAMES[gameOf(e)]].join(' ').toLowerCase();
        if (!hay.includes(text)) return false;
      }
      if (o.colour && o.colour.includes(':')) {
        const [game, type] = o.colour.split(/:(.*)/s);
        if (gameOf(e) !== game) return false;
        const types = e.colors || [];
        if (type === 'none' ? types.length > 0 : !types.includes(type)) return false;
      } else if (o.colour) {
        if (gameOf(e) !== 'mtg') return false;
        if (['White', 'Blue', 'Black', 'Red', 'Green'].includes(o.colour)) {
          const letter = Object.keys(COLOURS).find((k) => COLOURS[k] === o.colour);
          if (!(e.colors || []).includes(letter)) return false;
        } else if (colourGroup(e) !== o.colour) return false;
      }
      if (o.set && e.set !== o.set) return false;
      if (o.location && (e.location || 'Unsorted') !== o.location) return false;
      return true;
    });
    const price = (e) => unitPriceGbp(e, rate);
    const byName = (a, b) => a.name.localeCompare(b.name);
    switch (o.sort) {
      case 'price-asc':
        list.sort((a, b) => nullLast(price(a), price(b), 1) || byName(a, b));
        break;
      case 'name':
        list.sort(byName);
        break;
      case 'newest':
        list.sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
        break;
      case 'set':
        // The order cards sit in a real binder: set by set, then by number.
        list.sort((a, b) => String(a.setName || '').localeCompare(String(b.setName || '')) || compareNumbers(a.collectorNumber || '', b.collectorNumber || '') || byName(a, b));
        break;
      default:
        list.sort((a, b) => nullLast(price(a), price(b), -1) || byName(a, b));
    }
    return list;
  }

  /**
   * One opened spread of a binder: pocketsPerPage pockets on each page (9, like a real 3×3 page),
   * pagesShown pages side by side. Empty pockets are null so they can be drawn as empty sleeves.
   * Returns { pages: [[entry|null, …], …], spread, spreads, first, last } (first/last are 1-based page numbers).
   */
  function binderSpread(list, spread, pocketsPerPage, pagesShown) {
    const perSpread = pocketsPerPage * pagesShown;
    const spreads = Math.max(1, Math.ceil(list.length / perSpread));
    const s = Math.min(Math.max(0, spread | 0), spreads - 1);
    const pages = [];
    for (let p = 0; p < pagesShown; p++) {
      const start = s * perSpread + p * pocketsPerPage;
      const pockets = [];
      for (let i = 0; i < pocketsPerPage; i++) pockets.push(list[start + i] || null);
      pages.push(pockets);
    }
    const totalPages = Math.max(1, Math.ceil(list.length / pocketsPerPage));
    const first = s * pagesShown + 1;
    return { pages, spread: s, spreads, first, last: Math.min(first + pagesShown - 1, totalPages), totalPages };
  }

  // Cards with no price always go to the end, whichever way we sort.
  function nullLast(a, b, dir) {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a - b) * dir;
  }

  // ---------- Spreadsheet export ----------

  function csvCell(v) {
    const s = v === null || v === undefined ? '' : String(v);
    // Stop spreadsheet programs treating text as a formula.
    const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
  }

  function toCsv(entries, rate) {
    const header = ['Game', 'Name', 'Set code', 'Set', 'Collector number', 'Rarity', 'Colours or types', 'Quantity', 'Condition', 'Language', 'Foil or reverse holo', 'Deck or binder', 'Price each (GBP, estimate)', 'Total (GBP, estimate)', 'Price each (original currency)', 'Prices updated', 'Added', 'Scryfall link'];
    const rows = entries.map((e) => {
      const each = unitPriceGbp(e, rate);
      const total = totalPriceGbp(e, rate);
      const game = gameOf(e);
      return [
        GAMES[game], e.name, e.set, e.setName, e.collectorNumber, e.rarity, (e.colors || []).join(game === 'mtg' ? '' : ', '), e.quantity, e.condition, e.language,
        e.foil ? foilLabel(game) : 'No', e.location || 'Unsorted',
        each === null ? 'No price' : each.toFixed(2),
        total === null ? 'No price' : total.toFixed(2),
        formatOriginal(e),
        e.priceUpdatedAt || '', e.addedAt || '', e.scryfallUri || '',
      ];
    });
    // Byte order mark so Excel opens accented names correctly.
    return '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  // ---------- Reading text from a card photo ----------

  const LANG_CODES = ['EN', 'ES', 'FR', 'DE', 'IT', 'PT', 'JA', 'JP', 'KO', 'RU', 'ZHS', 'ZHT', 'CS', 'CT', 'PH'];

  /** Best guess at the card name from text read off the top of the card. */
  function parseNameLine(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      // Keep letters (including accents), spaces and the punctuation card names use.
      const cleaned = line
        .replace(/[^A-Za-zÀ-ÿ' ,\-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      // Drop stray one or two letter bits at the end (usually mana symbols read as letters).
      const words = cleaned.split(' ');
      while (words.length > 1 && words[words.length - 1].length <= 2 && !/^(of|to|the|a|an)$/i.test(words[words.length - 1])) words.pop();
      while (words.length > 1 && words[0].length <= 1) words.shift();
      const name = words.join(' ').replace(/^[ ,\-']+|[ ,\-']+$/g, '');
      const letters = name.replace(/[^A-Za-zÀ-ÿ]/g, '').length;
      if (letters >= 3) return name;
    }
    return '';
  }

  /**
   * Find set code and collector number in text read off the bottom of the card.
   * Modern cards print e.g. "0123 R" over "M21 • EN", or "123/280 R".
   */
  function parseSetAndNumber(text) {
    const t = String(text || '').toUpperCase().replace(/[•·*°]/g, ' ');
    let set = '';
    let number = '';
    const langRe = new RegExp('\\b([A-Z0-9]{3,5})\\s*[.\\-]?\\s*(' + LANG_CODES.join('|') + ')\\b');
    const lm = t.match(langRe);
    if (lm && /[A-Z]/.test(lm[1])) set = lm[1];
    const slash = t.match(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/);
    if (slash) number = slash[1];
    if (!number) {
      const rarity = t.match(/\b(\d{1,4}[A-Z]?)\s+[CURMSLT]\b/);
      if (rarity) number = rarity[1];
    }
    if (!number) {
      const lone = t.match(/\b(\d{3,4})\b/);
      if (lone) number = lone[1];
    }
    if (number) number = number.replace(/^0+(?=\d)/, '');
    return { set, number };
  }

  /** How alike two card names are, from 0 to 1. */
  function nameSimilarity(a, b) {
    const x = normaliseName(a);
    const y = normaliseName(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    const d = levenshtein(x, y);
    return 1 - d / Math.max(x.length, y.length);
  }

  function normaliseName(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    const prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      let diag = prev[0];
      prev[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
        diag = tmp;
      }
    }
    return prev[b.length];
  }

  /**
   * Decide how sure we are about a photo match.
   * read: { name, set, number } from the photo.
   * byNumber: card found by set + number (or null). byName: card found by name (or null).
   * Returns { confidence: 'high' | 'low' | 'none', best }.
   * 'high' still needs the owner to confirm; it only means we show one main suggestion.
   */
  function judgeMatch(read, byNumber, byName) {
    if (byNumber && read.name && nameSimilarity(read.name, byNumber.name) >= 0.75) return { confidence: 'high', best: byNumber };
    if (byNumber && byName && byNumber.name === byName.name) return { confidence: 'high', best: byNumber };
    if (byName && read.name && nameSimilarity(read.name, byName.name) >= 0.9) return { confidence: 'high', best: byName };
    if (byName) return { confidence: 'low', best: byName };
    if (byNumber) return { confidence: 'low', best: byNumber };
    return { confidence: 'none', best: null };
  }

  // ---------- Pokémon photos ----------

  // Words printed around a Pokémon card's name that aren't part of it.
  const POKEMON_NOISE = new Set(['basic', 'stage', 'stagel', 'stagei', 'hp', 'trainer', 'item', 'supporter', 'stadium', 'tool', 'energy', 'special', 'pokemon', 'pokémon', 'ace', 'spec', 'rule']);
  const POKEMON_SUFFIXES = new Set(['v', 'ex', 'gx', 'vmax', 'vstar', 'lv', 'break', 'prime', 'legend', 'δ']);

  /** Best guess at the card name from text read off the top of a Pokémon card. */
  function parsePokemonName(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      // "Evolves from …" and "Put … on the Stage 1 card" are never the name.
      if (/evolves|put .* on|\bfrom\b/i.test(line)) continue;
      const words = line
        .replace(/HP\s*\d+/gi, ' ')
        .replace(/[^A-Za-zÀ-ÿ'’.\- ]/g, ' ')
        .replace(/[’]/g, "'")
        .split(/\s+/)
        .filter(Boolean)
        .filter((w) => !POKEMON_NOISE.has(w.toLowerCase().replace(/[^a-zà-ÿ]/g, '')));
      while (words.length > 1 && words[words.length - 1].length <= 2 && !POKEMON_SUFFIXES.has(words[words.length - 1].toLowerCase())) words.pop();
      while (words.length > 1 && words[0].replace(/[^A-Za-zÀ-ÿ]/g, '').length <= 1) words.shift();
      const name = words.join(' ').replace(/^[ .,\-']+|[ ,\-']+$/g, '');
      if (name.replace(/[^A-Za-zÀ-ÿ]/g, '').length >= 3) return name;
    }
    return '';
  }

  /**
   * Find the card number from the bottom of a Pokémon card, e.g. "136/189", "TG05/TG30" or "OBF EN 123/197".
   * Returns { set, number, total } with empty strings for anything not found.
   */
  function parsePokemonNumber(text) {
    const t = String(text || '').toUpperCase().replace(/[|]/g, '/');
    let number = '';
    let total = '';
    const m = t.match(/\b([A-Z]{0,4}\d{1,3})\s*\/\s*([A-Z]{0,4}\d{1,3})\b/);
    if (m) {
      number = m[1];
      total = m[2];
    }
    const sm = t.match(/\b([A-Z]{3})\s+EN\b/);
    const set = sm ? sm[1] : '';
    const strip = (s) => s.replace(/^([A-Z]*)0+(?=\d)/, '$1');
    return { set, number: strip(number), total: strip(total) };
  }

  /** "007" and "7" are the same number; "TG05" and "TG5" too. */
  function numbersMatch(a, b) {
    if (a === null || a === undefined || b === null || b === undefined || a === '' || b === '') return false;
    const n = (s) => String(s).toUpperCase().replace(/\s+/g, '').replace(/^([A-Z]*)0+(?=\d)/, '$1');
    return n(a) === n(b);
  }

  function compareNumbers(a, b) {
    const na = parseInt(String(a).replace(/^\D+/, ''), 10);
    const nb = parseInt(String(b).replace(/^\D+/, ''), 10);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a).localeCompare(String(b));
  }

  /**
   * How sure we are about a Pokémon photo match.
   * read: { name, number, total }. cards: details of possible cards.
   * 'high' only when exactly one card has the number (and set size) we read and a matching name.
   * Even then the owner still confirms before anything is saved.
   */
  function judgePokemonMatch(read, cards) {
    const list = (cards || []).slice();
    if (!list.length) return { confidence: 'none', best: null, candidates: [] };
    const score = (c) =>
      (read.name ? nameSimilarity(read.name, c.name) : 0) +
      (read.number && numbersMatch(c.collectorNumber, read.number) ? 2 : 0) +
      (read.total && numbersMatch(c.setTotal, read.total) ? 1 : 0);
    list.sort((a, b) => score(b) - score(a));
    const exact = read.number
      ? list.filter((c) => numbersMatch(c.collectorNumber, read.number) && (!read.total || numbersMatch(c.setTotal, read.total)))
      : [];
    const sure = exact.length === 1 && read.name && nameSimilarity(read.name, exact[0].name) >= 0.75;
    return { confidence: sure ? 'high' : 'low', best: sure ? exact[0] : list[0], candidates: list };
  }

  // ---------- Yu-Gi-Oh! and Lorcana photos ----------

  /**
   * Find a Yu-Gi-Oh! set code like "LOB-EN005" or "MP23-EN123" (printed under the picture on the right).
   * Photo text often mixes up O and 0 in the number part, so that's fixed.
   */
  function parseYugiohCode(text) {
    const t = String(text || '').toUpperCase().replace(/[—–_]/g, '-');
    // Older and special codes have letters before the number too: "LOB-E003", "YGLD-ENA03".
    const m = t.match(/\b([A-Z0-9]{2,5})\s?-\s?([A-Z]{0,3})([0-9OQDIL]{2,3})\b/);
    if (!m || !/[A-Z]/.test(m[1])) return '';
    const digits = m[3].replace(/[OQD]/g, '0').replace(/[IL]/g, '1');
    return m[1] + '-' + m[2] + digits;
  }

  /**
   * Find a Lorcana card number from the bottom left, printed like "12/204 • EN • 1"
   * (number / cards in set, language, set number). Returns { set, number, total }.
   */
  function parseLorcanaNumber(text) {
    const t = String(text || '').toUpperCase();
    const full = t.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\s*[^A-Z0-9\n]{0,4}\s*([A-Z]{2})\s*[^A-Z0-9\n]{0,4}\s*(\d{1,2})\b/);
    if (full) return { number: String(Number(full[1])), total: String(Number(full[2])), set: String(Number(full[4])) };
    const part = t.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/);
    if (part) return { number: String(Number(part[1])), total: String(Number(part[2])), set: '' };
    return { number: '', total: '', set: '' };
  }

  return {
    CONDITIONS, LANGUAGES, COLOURS, DEFAULT_EUR_TO_GBP, DEFAULT_USD_TO_GBP, GAMES, GAME_COLOURS, POKEMON_TYPES,
    gameOf, foilLabel, printingId, cardKey, priceCurrency, unitPriceOriginal, formatOriginal, rateFor,
    unitPriceEur, unitPriceGbp, totalPriceGbp, formatGbp, collectionTotals, valueByLocation, mostValuable,
    sameCard, findDuplicate, cardDetailsFromScryfall, cardDetailsFromTcgdex, cardDetailsFromYgoprodeck, cardDetailsFromLorcast,
    colourGroup, filterEntries, binderSpread, parseYugiohCode, parseLorcanaNumber,
    toCsv, csvCell,
    parseNameLine, parseSetAndNumber, nameSimilarity, normaliseName, judgeMatch,
    parsePokemonName, parsePokemonNumber, numbersMatch, compareNumbers, judgePokemonMatch,
  };
});
