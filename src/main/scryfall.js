// Talks to Scryfall (https://scryfall.com/docs/api) following its usage rules:
// - every request sends a User-Agent naming the app and an Accept header;
// - at most one request at a time, with a pause between requests (well under 10 per second);
// - prices are refreshed in batches with the /cards/collection endpoint, not one card at a time;
// - card details and pictures are kept on this computer so we don't ask again needlessly.
'use strict';

const API = 'https://api.scryfall.com';
const HEADERS = {
  'User-Agent': 'MagicCardBinder/0.1 (personal collection app)',
  Accept: 'application/json;q=0.9,*/*;q=0.8',
};
const GAP_MS = 150;

let chain = Promise.resolve();
let lastAt = 0;

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Run one request at a time, spaced out, in order. */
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

class OfflineError extends Error {}

async function request(path, options) {
  return queued(async () => {
    const headers = { ...HEADERS, ...(options && options.body ? { 'Content-Type': 'application/json' } : {}) };
    const go = () => fetch(API + path, { ...options, headers, signal: AbortSignal.timeout(20000) });
    let res;
    try {
      res = await go();
      if (res.status === 429) {
        // Asked to slow down: wait and try once more.
        await wait(1500);
        res = await go();
      }
    } catch (err) {
      throw new OfflineError('Could not reach Scryfall. Check your internet connection.');
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Scryfall said: ' + res.status + ' ' + res.statusText);
    return res.json();
  });
}

const enc = encodeURIComponent;

/** Name suggestions while typing. */
async function autocomplete(text) {
  if (!text || text.trim().length < 2) return [];
  const r = await request('/cards/autocomplete?q=' + enc(text.trim()));
  return r ? r.data : [];
}

/** Closest card by (possibly misspelt) name. */
function namedFuzzy(name) {
  return request('/cards/named?fuzzy=' + enc(name));
}

function bySetAndNumber(set, number) {
  return request('/cards/' + enc(set.toLowerCase()) + '/' + enc(number));
}

/** Every printing of a card, newest first. */
async function printings(exactName) {
  const out = [];
  let path = '/cards/search?unique=prints&order=released&dir=desc&include_extras=true&q=' + enc('!"' + exactName + '"');
  for (let page = 0; path && page < 4; page++) {
    const r = await request(path);
    if (!r) break;
    out.push(...r.data);
    path = r.has_more && r.next_page ? r.next_page.replace(API, '') : null;
  }
  return out;
}

/** Fresh details for many cards by Scryfall id, 75 per request. */
async function collection(ids) {
  const found = [];
  for (let i = 0; i < ids.length; i += 75) {
    const chunk = ids.slice(i, i + 75).map((id) => ({ id }));
    const r = await request('/cards/collection', { method: 'POST', body: JSON.stringify({ identifiers: chunk }) });
    if (r && r.data) found.push(...r.data);
  }
  return found;
}

/** Download a card picture (pictures come from Scryfall's image server). */
async function downloadImage(url) {
  const res = await fetch(url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error('Could not download the card picture');
  return Buffer.from(await res.arrayBuffer());
}

module.exports = { autocomplete, namedFuzzy, bySetAndNumber, printings, collection, downloadImage, OfflineError };
