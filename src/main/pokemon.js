// Talks to TCGdex (https://tcgdex.dev), a free and open Pokémon card database with no sign-up.
// Prices come from Cardmarket, in euros, so they're converted to pounds the same way as Magic prices.
// Like the Scryfall code we stay polite: one request at a time with a short pause in between,
// a User-Agent naming the app, and card pictures kept on this computer.
'use strict';

const L = require('../shared/logic.js');
const { OfflineError } = require('./scryfall.js');

const API = 'https://api.tcgdex.net/v2/en';
const HEADERS = { 'User-Agent': 'MagicCardBinder/0.1 (personal collection app)', Accept: 'application/json' };
const GAP_MS = 120;

let chain = Promise.resolve();
let lastAt = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function queued(fn) {
  const run = chain.then(async () => {
    const gap = lastAt + GAP_MS - Date.now();
    if (gap > 0) await wait(gap);
    try {
      return await fn();
    } finally {
      lastAt = Date.now();
    }
  });
  chain = run.catch(() => {});
  return run;
}

async function request(path) {
  return queued(async () => {
    const go = () => fetch(API + path, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
    let res;
    try {
      res = await go();
      if (res.status === 429) {
        await wait(1500);
        res = await go();
      }
    } catch {
      throw new OfflineError('Could not reach the Pokémon card service. Check your internet connection.');
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('The Pokémon card service said: ' + res.status + ' ' + res.statusText);
    return res.json();
  });
}

const enc = encodeURIComponent;

// ---------- Sets (kept in memory for the session) ----------

let setsPromise = null;

/** Map of set id -> { id, name, official, order }. Leaves out the phone-only "TCG Pocket" sets. */
function sets() {
  if (!setsPromise) {
    setsPromise = (async () => {
      const [all, pocket] = await Promise.all([request('/sets'), request('/series/tcgp').catch(() => null)]);
      const skip = new Set(((pocket && pocket.sets) || []).map((s) => s.id));
      const map = new Map();
      (all || []).forEach((s, i) => {
        if (skip.has(s.id)) return;
        map.set(s.id, { id: s.id, name: s.name, official: s.cardCount && s.cardCount.official, order: i });
      });
      return map;
    })();
    setsPromise.catch(() => {
      setsPromise = null;
    });
  }
  return setsPromise;
}

/** Card ids look like "swsh3-136": the set id, a dash, then the number in the set. */
function setIdOf(card) {
  const id = String(card.id || '');
  const local = String(card.localId || '');
  if (local && id.endsWith('-' + local)) return id.slice(0, id.length - local.length - 1);
  const i = id.lastIndexOf('-');
  return i > 0 ? id.slice(0, i) : id;
}

/** Turn a short search result into a printing we can list, or null for cards we don't show. */
function briefToPrinting(card, setMap) {
  const setId = setIdOf(card);
  const set = setMap.get(setId);
  if (!set) return null;
  return {
    game: 'pokemon',
    brief: true,
    pokemonId: card.id,
    name: card.name,
    set: setId.toUpperCase(),
    setName: set.name,
    setTotal: set.official || null,
    collectorNumber: String(card.localId || ''),
    imageUrl: card.image ? card.image + '/low.webp' : '',
    imageUrlLarge: card.image ? card.image + '/high.webp' : '',
    order: set.order,
  };
}

// ---------- Searching ----------

/** Name suggestions while typing, best matches first. */
async function autocomplete(text) {
  const t = String(text || '').trim();
  if (t.length < 2) return [];
  const [list, setMap] = await Promise.all([request('/cards?name=' + enc(t) + '&pagination:itemsPerPage=250'), sets()]);
  const names = new Map();
  for (const c of list || []) {
    if (!setMap.has(setIdOf(c))) continue;
    if (!names.has(c.name)) names.set(c.name, c.name);
  }
  const lower = t.toLowerCase();
  return [...names.keys()]
    .sort((a, b) => {
      const sa = a.toLowerCase().startsWith(lower) ? 0 : 1;
      const sb = b.toLowerCase().startsWith(lower) ? 0 : 1;
      return sa - sb || a.length - b.length || a.localeCompare(b);
    })
    .slice(0, 20);
}

/** The closest card name to what was typed (or read off a photo). */
async function closestName(text) {
  const names = await namesLike(text);
  if (!names.length) return null;
  return names.sort((a, b) => L.nameSimilarity(text, b) - L.nameSimilarity(text, a))[0];
}

/** Names containing the text; if nothing, try its longer words one by one (photo text is often a bit off). */
async function namesLike(text) {
  const t = String(text || '').trim();
  if (t.length < 2) return [];
  let names = await autocomplete(t);
  if (names.length) return names;
  const words = t.split(/\s+/).filter((w) => w.replace(/[^A-Za-zÀ-ÿ]/g, '').length >= 4).sort((a, b) => b.length - a.length);
  for (const w of words.slice(0, 3)) {
    names = await autocomplete(w);
    if (names.length) return names;
  }
  return [];
}

/** Every printing of a card name, newest set first. Short details only (no prices yet). */
async function printings(exactName) {
  const [list, setMap] = await Promise.all([request('/cards?name=' + enc('eq:' + exactName)), sets()]);
  return (list || [])
    .map((c) => briefToPrinting(c, setMap))
    .filter(Boolean)
    .sort((a, b) => b.order - a.order || L.compareNumbers(a.collectorNumber, b.collectorNumber));
}

/** Full details and prices for one card. */
async function card(id) {
  const c = await request('/cards/' + enc(id));
  return c ? L.cardDetailsFromTcgdex(c) : null;
}

/** Cards with this number whose set has this many cards, e.g. "136/189". */
async function byNumber(number, total) {
  if (!number || !total) return [];
  const n = String(number).replace(/^0+(?=\d)/, '');
  const [list, setMap] = await Promise.all([request('/cards?localId=' + enc(n)), sets()]);
  return (list || [])
    .map((c) => briefToPrinting(c, setMap))
    .filter((p) => p && L.numbersMatch(p.setTotal, total) && L.numbersMatch(p.collectorNumber, number));
}

/**
 * Work out which card a photo shows from the text read off it.
 * read: { name, number, total, set }
 */
async function identify(read) {
  const found = new Map(); // pokemonId -> brief printing
  let namesTried = [];
  if (read.name) {
    const names = (await namesLike(read.name)).sort((a, b) => L.nameSimilarity(read.name, b) - L.nameSimilarity(read.name, a));
    namesTried = names.slice(0, 3);
    for (const n of namesTried) {
      const prints = await printings(n);
      const sameNumber = read.number ? prints.filter((p) => L.numbersMatch(p.collectorNumber, read.number)) : [];
      // The printings with the number we read, or else just the newest one of this name.
      for (const p of sameNumber.length ? sameNumber : prints.slice(0, 1)) found.set(p.pokemonId, p);
    }
  }
  if (read.number && read.total) {
    for (const p of await byNumber(read.number, read.total)) if (!found.has(p.pokemonId)) found.set(p.pokemonId, p);
  }
  // Full details (picture, set size, price) for the most likely few.
  const briefs = [...found.values()]
    .sort((a, b) => scoreBrief(read, b) - scoreBrief(read, a))
    .slice(0, 6);
  const details = [];
  for (const b of briefs) {
    const d = await card(b.pokemonId);
    if (d) details.push(d);
  }
  return L.judgePokemonMatch(read, details);
}

function scoreBrief(read, p) {
  let s = read.name ? L.nameSimilarity(read.name, p.name) : 0;
  if (read.number && L.numbersMatch(p.collectorNumber, read.number)) s += 2;
  if (read.total && L.numbersMatch(p.setTotal, read.total)) s += 1;
  return s;
}

module.exports = { autocomplete, closestName, printings, card, identify, setIdOf };
