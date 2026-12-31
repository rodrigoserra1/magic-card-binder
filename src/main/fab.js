// Flesh and Blood cards from "The FaB Cube" (https://github.com/the-fab-cube/flesh-and-blood-cards),
// an open card list the authors invite anyone to use. There is no free price service for this game,
// so these cards show "No price".
// The full list is large (about 20 MB), so it is downloaded once, slimmed down and kept on this computer
// (fab-cards.json in the app's data folder), then checked again every two weeks.
'use strict';

const fs = require('fs');
const path = require('path');
const L = require('../shared/logic.js');
const { OfflineError } = require('./scryfall.js');

const SOURCE = 'https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english/';
const USER_AGENT = 'MagicCardBinder/0.1 (personal collection app)';
const KEEP_FOR = 14 * 24 * 60 * 60 * 1000;

let dataDir = null;
let cache = null; // { at, setNames, cards: [{ name, color, types, type_text, printings: [...] }] }
let loading = null;

/** Where to keep the slimmed-down card list (the app's data folder). */
function init(dir) {
  dataDir = dir;
}

function cacheFile() {
  return dataDir ? path.join(dataDir, 'fab-cards.json') : null;
}

async function download(file) {
  let res;
  try {
    res = await fetch(SOURCE + file, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(180000) });
  } catch {
    throw new OfflineError('Could not reach the Flesh and Blood card list. Check your internet connection.');
  }
  if (!res.ok) throw new Error('The Flesh and Blood card list could not be downloaded (' + res.status + ').');
  return res.json();
}

/** Keep only what the app uses, so the saved copy is small and quick to read. */
function slim(cards, sets) {
  const setNames = {};
  for (const s of Array.isArray(sets) ? sets : []) if (s && s.id) setNames[String(s.id).toUpperCase()] = s.name || s.id;
  const out = [];
  for (const c of Array.isArray(cards) ? cards : []) {
    if (!c || !c.name || !Array.isArray(c.printings)) continue;
    out.push({
      name: c.name,
      color: c.color || '',
      types: Array.isArray(c.types) ? c.types : [],
      type_text: c.type_text || '',
      printings: c.printings.map((p) => ({
        unique_id: p.unique_id,
        id: p.id,
        set_id: p.set_id,
        edition: p.edition,
        foiling: p.foiling,
        rarity: p.rarity,
        art_variations: Array.isArray(p.art_variations) ? p.art_variations : [],
        image_url: p.image_url || '',
      })),
    });
  }
  return { setNames, cards: out };
}

function readSaved() {
  const f = cacheFile();
  if (!f || !fs.existsSync(f)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    return d && Array.isArray(d.cards) ? d : null;
  } catch {
    return null;
  }
}

/** The card list: from memory, from this computer, or downloaded (and saved) when missing or old. */
function list() {
  if (cache && Date.now() - cache.at < KEEP_FOR) return Promise.resolve(cache);
  if (loading) return loading;
  loading = (async () => {
    const saved = cache || readSaved();
    if (saved && Date.now() - (saved.at || 0) < KEEP_FOR) return (cache = saved);
    try {
      const fresh = { at: Date.now(), ...slim(await download('card.json'), await download('set.json')) };
      if (!fresh.cards.length) throw new Error('The Flesh and Blood card list was empty.');
      const f = cacheFile();
      if (f) fs.writeFileSync(f, JSON.stringify(fresh), 'utf8');
      return (cache = fresh);
    } catch (err) {
      // Offline or the list moved: an older saved copy is still fine for finding cards.
      // Try the download again in an hour rather than on every search.
      if (saved) return (cache = { ...saved, at: Date.now() - KEEP_FOR + 60 * 60 * 1000 });
      throw err;
    }
  })();
  loading.finally(() => (loading = null)).catch(() => {});
  return loading;
}

function details(data, card) {
  return card.printings.filter((p) => p.unique_id || p.id).map((p) => L.cardDetailsFromFab(card, p, data.setNames));
}

/** Names as shown in the app: "Snatch (Red)". */
function displayName(card) {
  return card.name + (['Red', 'Yellow', 'Blue'].includes(card.color) ? ' (' + card.color + ')' : '');
}

async function autocomplete(text) {
  const t = String(text || '').trim().toLowerCase();
  if (t.length < 2) return [];
  const data = await list();
  const found = [...new Set(data.cards.filter((c) => c.name.toLowerCase().includes(t)).map(displayName))];
  return found
    .sort((a, b) => (a.toLowerCase().startsWith(t) ? 0 : 1) - (b.toLowerCase().startsWith(t) ? 0 : 1) || a.length - b.length || a.localeCompare(b))
    .slice(0, 20);
}

async function closestName(text) {
  const data = await list();
  let best = null;
  let score = 0;
  for (const c of data.cards) {
    const s = L.nameSimilarity(text, c.name);
    if (s > score) [best, score] = [displayName(c), s];
  }
  return score >= 0.5 ? best : null;
}

/** Every printing of a card with this name (including its pitch colour), newest first. */
async function printings(name) {
  const data = await list();
  return data.cards
    .filter((c) => displayName(c) === name)
    .flatMap((c) => details(data, c))
    .sort((a, b) => b.collectorNumber.localeCompare(a.collectorNumber) || a.rarity.localeCompare(b.rarity));
}

/** The printings with this code, e.g. "WTR001". */
async function byCode(code) {
  if (!code) return [];
  const data = await list();
  const want = code.toUpperCase();
  return data.cards.filter((c) => c.printings.some((p) => String(p.id).toUpperCase() === want))
    .flatMap((c) => details(data, c))
    .filter((p) => p.collectorNumber.toUpperCase() === want);
}

/** Work out which card a photo shows. read: { name, code }. */
async function identify(read) {
  const fromCode = await byCode(read.code);
  const name = read.name ? await closestName(read.name) : null;
  const fromName = name ? (await printings(name))[0] || null : null;
  // The printed name has no colour in it; compare with the name part only.
  const base = (c) => (c ? { ...c, name: c.name.replace(/ \((Red|Yellow|Blue)\)$/, '') } : null);
  const judged = L.judgeMatch(read, base(fromCode[0]), base(fromName));
  const best = judged.best ? [...fromCode, fromName].find((c) => c && c.cardId === judged.best.cardId) : null;
  const candidates = [];
  const seen = new Set();
  for (const c of [best, ...fromCode, fromName]) {
    if (c && !seen.has(c.cardId)) {
      seen.add(c.cardId);
      candidates.push(c);
    }
  }
  // A code is shared by every foiling and edition of that card, so you choose which one.
  const confidence = judged.confidence === 'high' && fromCode.length > 1 ? 'low' : judged.confidence;
  return { confidence, best, candidates: candidates.slice(0, 8) };
}

module.exports = { init, autocomplete, closestName, printings, identify, slim };
