// Talks to YGOPRODeck (https://ygoprodeck.com/api-guide/), a free Yu-Gi-Oh! card database with no sign-up.
// Its rules: stay under 20 requests a second, and keep card pictures on your own computer rather than
// loading them from their server again and again. We pause between requests and cache every picture.
'use strict';

const L = require('../shared/logic.js');
const { makeClient } = require('./http.js');

const request = makeClient({ base: 'https://db.ygoprodeck.com/api/v7', gapMs: 120, label: 'the Yu-Gi-Oh! card service' });
const enc = encodeURIComponent;

/** Name suggestions while typing, best matches first. */
async function autocomplete(text) {
  const t = String(text || '').trim();
  if (t.length < 2) return [];
  const r = await request('/cardinfo.php?fname=' + enc(t) + '&num=40&offset=0');
  const names = [...new Set(((r && r.data) || []).map((c) => c.name))];
  const lower = t.toLowerCase();
  return names
    .sort((a, b) => (a.toLowerCase().startsWith(lower) ? 0 : 1) - (b.toLowerCase().startsWith(lower) ? 0 : 1) || a.length - b.length || a.localeCompare(b))
    .slice(0, 20);
}

/** Names containing the text; if nothing, try its longer words one by one. */
async function namesLike(text) {
  const t = String(text || '').trim();
  let names = await autocomplete(t);
  if (names.length) return names;
  const words = t.split(/\s+/).filter((w) => w.length >= 4).sort((a, b) => b.length - a.length);
  for (const w of words.slice(0, 3)) {
    names = await autocomplete(w);
    if (names.length) return names;
  }
  return [];
}

async function closestName(text) {
  const names = await namesLike(text);
  return names.sort((a, b) => L.nameSimilarity(text, b) - L.nameSimilarity(text, a))[0] || null;
}

/** Every printing (set code and rarity) of a card, by its exact name. */
async function printings(exactName) {
  const r = await request('/cardinfo.php?name=' + enc(exactName));
  const card = r && r.data && r.data[0];
  return card ? L.cardDetailsFromYgoprodeck(card) : [];
}

/** The printing with this set code, e.g. "LOB-EN005", or null. */
async function byCode(code) {
  if (!code) return null;
  const info = await request('/cardsetsinfo.php?setcode=' + enc(code));
  if (!info || !info.name) return null;
  const prints = await printings(info.name);
  const same = prints.filter((p) => p.collectorNumber === code.toUpperCase());
  return same.find((p) => !info.set_rarity || p.rarity === info.set_rarity) || same[0] || null;
}

/** Fresh prices for saved cards: up to 50 cards per request, by card id. */
async function refresh(entries) {
  const out = new Map();
  const ids = [...new Set(entries.map((e) => e.ygoId).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await request('/cardinfo.php?id=' + ids.slice(i, i + 50).join(','));
    for (const card of (r && r.data) || []) {
      for (const p of L.cardDetailsFromYgoprodeck(card)) out.set(L.cardKey(p), p);
    }
  }
  return out;
}

/** Work out which card a photo shows. read: { name, code }. */
async function identify(read) {
  const fromCode = read.code ? await byCode(read.code) : null;
  const name = read.name ? await closestName(read.name) : null;
  const fromName = name ? (await printings(name))[0] || null : null;
  const judged = L.judgeMatch(read, fromCode, fromName);
  const candidates = [];
  const seen = new Set();
  for (const c of [judged.best, fromCode, fromName]) {
    if (c && !seen.has(c.cardId)) {
      seen.add(c.cardId);
      candidates.push(c);
    }
  }
  if (judged.confidence !== 'high' && read.name) {
    for (const n of (await namesLike(read.name)).slice(0, 4)) {
      const p = (await printings(n))[0];
      if (p && !candidates.some((c) => c.name === p.name)) candidates.push(p);
    }
  }
  return { confidence: judged.confidence, best: judged.best, candidates };
}

module.exports = { autocomplete, closestName, printings, refresh, identify };
