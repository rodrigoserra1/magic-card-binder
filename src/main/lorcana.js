// Talks to Lorcast (https://lorcast.com/docs/api), a free Disney Lorcana card database with no sign-up.
// It asks for a short pause between requests (50–100 ms); we wait a little longer and cache card pictures.
// Prices are TCGplayer prices in US dollars, converted to pounds.
'use strict';

const L = require('../shared/logic.js');
const { makeClient } = require('./http.js');

const request = makeClient({ base: 'https://api.lorcast.com/v0', gapMs: 150, label: 'the Lorcana card service' });
const enc = encodeURIComponent;

function listOf(r) {
  if (Array.isArray(r)) return r;
  return (r && (r.results || r.data)) || [];
}

async function search(text) {
  const t = String(text || '').trim();
  if (t.length < 2) return [];
  return listOf(await request('/cards/search?q=' + enc(t))).map(L.cardDetailsFromLorcast);
}

/** Full names ("Mickey Mouse - Brave Little Tailor") while typing, best matches first. */
async function autocomplete(text) {
  const names = [...new Set((await search(text)).map((c) => c.name))];
  const lower = String(text).trim().toLowerCase();
  return names
    .sort((a, b) => (a.toLowerCase().startsWith(lower) ? 0 : 1) - (b.toLowerCase().startsWith(lower) ? 0 : 1) || a.localeCompare(b))
    .slice(0, 20);
}

async function closestName(text) {
  let names = await autocomplete(text);
  if (!names.length) {
    const words = String(text).split(/\s+/).filter((w) => w.length >= 4).sort((a, b) => b.length - a.length);
    for (const w of words.slice(0, 3)) {
      names = await autocomplete(w);
      if (names.length) break;
    }
  }
  return names.sort((a, b) => L.nameSimilarity(text, b) - L.nameSimilarity(text, a))[0] || null;
}

/** Every printing of a card with this full name, newest set first. */
async function printings(fullName) {
  const character = String(fullName).split(' - ')[0];
  const all = await search(character);
  return all
    .filter((c) => c.name === fullName)
    .sort((a, b) => Number(b.set) - Number(a.set) || L.compareNumbers(a.collectorNumber, b.collectorNumber));
}

/** The card with this set number and collector number, e.g. set "1", number "12". */
async function bySetAndNumber(set, number) {
  if (!set || !number) return null;
  const c = await request('/cards/' + enc(set) + '/' + enc(number));
  return c && c.id ? L.cardDetailsFromLorcast(c) : null;
}

/** Fresh prices for saved cards, one card at a time (there's no batch lookup), spaced out. */
async function refresh(entries) {
  const out = new Map();
  const seen = new Set();
  for (const e of entries) {
    const key = e.set + '/' + e.collectorNumber;
    if (seen.has(key)) continue;
    seen.add(key);
    const d = await bySetAndNumber(e.set, e.collectorNumber);
    if (d) out.set(L.cardKey(d), d);
  }
  return out;
}

/** Work out which card a photo shows. read: { name, set, number, total }. */
async function identify(read) {
  const fromNumber = read.set && read.number ? await bySetAndNumber(read.set, read.number) : null;
  let fromName = null;
  let byName = [];
  if (read.name) {
    byName = await search(read.name);
    if (!byName.length) {
      const words = read.name.split(/\s+/).filter((w) => w.length >= 4).sort((a, b) => b.length - a.length);
      for (const w of words.slice(0, 2)) {
        byName = await search(w);
        if (byName.length) break;
      }
    }
    // A card with the number we read is the best of these; otherwise the closest name.
    fromName =
      byName.find((c) => read.number && L.numbersMatch(c.collectorNumber, read.number)) ||
      byName.slice().sort((a, b) => L.nameSimilarity(read.name, b.name) - L.nameSimilarity(read.name, a.name))[0] ||
      null;
  }
  // The name on a Lorcana card is the character; the full name adds the version below it.
  const readForJudge = { ...read, name: read.name && fromNumber ? (fromNumber.name.toLowerCase().startsWith(read.name.toLowerCase()) ? fromNumber.name : read.name) : read.name };
  const judged = L.judgeMatch(readForJudge, fromNumber, fromName);
  const candidates = [];
  const seen = new Set();
  for (const c of [judged.best, fromNumber, fromName, ...byName.slice(0, 6)]) {
    if (c && !seen.has(c.cardId)) {
      seen.add(c.cardId);
      candidates.push(c);
    }
  }
  return { confidence: judged.confidence, best: judged.best, candidates: judged.confidence === 'high' ? candidates.slice(0, 1) : candidates.slice(0, 6) };
}

module.exports = { autocomplete, closestName, printings, refresh, identify };
