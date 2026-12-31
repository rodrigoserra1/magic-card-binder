// Talks to OPTCG API (https://optcgapi.com), a free One Piece card list with daily prices and no sign-up.
// Its author pays for the server and asks people not to make lots of calls, so we download the whole
// list (booster sets, starter decks and promos: three requests) at most twice a day and search it here.
// Prices are bare numbers; we treat them as US dollar market prices and show them as estimates.
'use strict';

const L = require('../shared/logic.js');
const { makeClient } = require('./http.js');

const request = makeClient({ base: 'https://optcgapi.com/api', gapMs: 500, label: 'the One Piece card service' });
const KEEP_FOR = 12 * 60 * 60 * 1000;

let cache = null; // { at, cards: [details] }
let loading = null;

/** Every One Piece printing, downloaded once and kept for 12 hours. */
function allCards(fresh) {
  if (!fresh && cache && Date.now() - cache.at < KEEP_FOR) return Promise.resolve(cache.cards);
  if (loading) return loading;
  loading = (async () => {
    const lists = [];
    for (const path of ['/allSetCards/', '/allSTCards/', '/allPromoCards/']) {
      const r = await request(path);
      lists.push(Array.isArray(r) ? r : []);
    }
    const seen = new Set();
    const cards = [];
    for (const raw of lists.flat()) {
      if (!raw || !raw.card_set_id) continue;
      const d = L.cardDetailsFromOptcg(raw);
      if (seen.has(d.cardId)) continue;
      seen.add(d.cardId);
      cards.push(d);
    }
    if (!cards.length) throw new Error('The One Piece card service sent an empty list. Try again later.');
    cache = { at: Date.now(), cards };
    return cards;
  })();
  loading.finally(() => (loading = null)).catch(() => {});
  return loading;
}

function rankNames(names, text) {
  const lower = String(text).trim().toLowerCase();
  return names
    .sort((a, b) => (a.toLowerCase().startsWith(lower) ? 0 : 1) - (b.toLowerCase().startsWith(lower) ? 0 : 1) || a.length - b.length || a.localeCompare(b))
    .slice(0, 20);
}

async function autocomplete(text) {
  const t = String(text || '').trim().toLowerCase();
  if (t.length < 2) return [];
  const names = [...new Set((await allCards()).filter((c) => c.name.toLowerCase().includes(t)).map((c) => c.name))];
  return rankNames(names, t);
}

async function closestName(text) {
  const all = [...new Set((await allCards()).map((c) => c.name))];
  let best = null;
  let score = 0;
  for (const n of all) {
    const s = L.nameSimilarity(text, n);
    if (s > score) [best, score] = [n, s];
  }
  return score >= 0.5 ? best : null;
}

/** Every printing of a card with this name, newest set first. */
async function printings(name) {
  return (await allCards())
    .filter((c) => c.name === name)
    .sort((a, b) => b.set.localeCompare(a.set) || a.collectorNumber.localeCompare(b.collectorNumber) || a.rarity.localeCompare(b.rarity));
}

/** The printings with this code, e.g. "OP01-016" (the normal one first). */
async function byCode(code) {
  if (!code) return [];
  const want = code.toUpperCase();
  return (await allCards())
    .filter((c) => c.collectorNumber === want)
    .sort((a, b) => a.rarity.length - b.rarity.length);
}

/** Fresh prices: download the list again and look up each saved printing. */
async function refresh(entries) {
  const out = new Map();
  if (!entries.length) return out;
  const cards = await allCards(true);
  const wanted = new Set(entries.map((e) => L.cardKey(e)));
  for (const c of cards) if (wanted.has(L.cardKey(c))) out.set(L.cardKey(c), c);
  return out;
}

/** Work out which card a photo shows. read: { name, code }. Parallels share a code, so you pick. */
async function identify(read) {
  const fromCode = await byCode(read.code);
  const name = read.name ? await closestName(read.name) : null;
  const fromName = name ? (await printings(name))[0] || null : null;
  const judged = L.judgeMatch(read, fromCode[0] || null, fromName);
  const candidates = [];
  const seen = new Set();
  for (const c of [judged.best, ...fromCode, fromName]) {
    if (c && !seen.has(c.cardId)) {
      seen.add(c.cardId);
      candidates.push(c);
    }
  }
  // Only sure when the code points at one printing; with parallels you choose which one.
  const confidence = judged.confidence === 'high' && fromCode.length > 1 ? 'low' : judged.confidence;
  return { confidence, best: judged.best, candidates: candidates.slice(0, 8) };
}

module.exports = { autocomplete, closestName, printings, refresh, identify };
