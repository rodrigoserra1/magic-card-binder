// Talks to SWU-DB (https://www.swu-db.com/api), a free Star Wars: Unlimited card database with no sign-up.
// Prices are TCGplayer US dollar market prices. One request at a time, with a pause between them.
'use strict';

const L = require('../shared/logic.js');
const { makeClient } = require('./http.js');

const request = makeClient({ base: 'https://api.swu-db.com', gapMs: 250, label: 'the Star Wars Unlimited card service' });
const enc = encodeURIComponent;
const KEEP_NAMES_FOR = 24 * 60 * 60 * 1000;

let names = null; // { at, list: ["Luke Skywalker - Faithful Friend", ...] }

function listOf(r) {
  if (Array.isArray(r)) return r;
  return (r && (r.data || r.results)) || [];
}

/** Every card name with its subtitle, downloaded once a day for suggestions while typing. */
async function allNames() {
  if (names && Date.now() - names.at < KEEP_NAMES_FOR) return names.list;
  const r = await request('/catalog/card-names');
  const list = listOf(r).filter((n) => typeof n === 'string');
  if (list.length) names = { at: Date.now(), list };
  return list;
}

async function autocomplete(text) {
  const t = String(text || '').trim().toLowerCase();
  if (t.length < 2) return [];
  const found = (await allNames()).filter((n) => n.toLowerCase().includes(t));
  return found
    .sort((a, b) => (a.toLowerCase().startsWith(t) ? 0 : 1) - (b.toLowerCase().startsWith(t) ? 0 : 1) || a.length - b.length || a.localeCompare(b))
    .slice(0, 20);
}

async function closestName(text) {
  let best = null;
  let score = 0;
  for (const n of await allNames()) {
    // The photo usually shows the name without the subtitle, so compare both ways.
    const s = Math.max(L.nameSimilarity(text, n), L.nameSimilarity(text, n.split(' - ')[0]));
    if (s > score) [best, score] = [n, s];
  }
  return score >= 0.5 ? best : null;
}

/** Search the card database; quotes keep names with spaces together. */
async function search(query) {
  return listOf(await request('/cards/search?q=' + enc(query))).map(L.cardDetailsFromSwu);
}

/** Every printing (including Foil, Hyperspace and Showcase versions) of a card with this full name. */
async function printings(fullName) {
  const base = String(fullName).split(' - ')[0].replace(/"/g, '');
  const all = await search('name:"' + base + '" variant:all');
  return all
    .filter((c) => c.name === fullName)
    .sort((a, b) => a.set.localeCompare(b.set) || L.compareNumbers(a.collectorNumber, b.collectorNumber) || a.rarity.length - b.rarity.length);
}

/** The normal printing with this set and number, e.g. "SOR", "005". */
async function bySetAndNumber(set, number) {
  if (!set || !number) return null;
  const c = await request('/cards/' + enc(set.toLowerCase()) + '/' + enc(String(Number(number) || number)));
  return c && c.Name ? L.cardDetailsFromSwu(c) : null;
}

/** Fresh prices: one search per set you have cards from, including every version. */
async function refresh(entries) {
  const out = new Map();
  for (const set of [...new Set(entries.map((e) => e.set).filter(Boolean))]) {
    for (const c of await search('set:' + set.toLowerCase() + ' variant:all')) out.set(L.cardKey(c), c);
  }
  return out;
}

/** Work out which card a photo shows. read: { name, set, number }. */
async function identify(read) {
  const fromNumber = await bySetAndNumber(read.set, read.number);
  const name = read.name ? await closestName(read.name) : null;
  const fromName = name ? (await printings(name))[0] || null : null;
  // The photo shows the name without the subtitle, so judge on the name part only.
  const readForJudge = { ...read, name: read.name && fromNumber && fromNumber.name.toLowerCase().startsWith(read.name.toLowerCase()) ? fromNumber.name : read.name };
  const judged = L.judgeMatch(readForJudge, fromNumber, fromName);
  const candidates = [];
  const seen = new Set();
  for (const c of [judged.best, fromNumber, fromName]) {
    if (c && !seen.has(c.cardId)) {
      seen.add(c.cardId);
      candidates.push(c);
    }
  }
  if (judged.confidence !== 'high' && read.name) {
    for (const n of (await autocomplete(read.name.split(/\s+/).slice(0, 2).join(' '))).slice(0, 4)) {
      const p = (await printings(n))[0];
      if (p && !seen.has(p.cardId)) {
        seen.add(p.cardId);
        candidates.push(p);
      }
    }
  }
  return { confidence: judged.confidence, best: judged.best, candidates };
}

module.exports = { autocomplete, closestName, printings, refresh, identify };
