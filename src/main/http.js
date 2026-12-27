// A small, polite web client: one request at a time per service, a pause between requests,
// and a User-Agent naming the app. Used by the Yu-Gi-Oh! and Lorcana lookups.
'use strict';

const { OfflineError } = require('./scryfall.js');

const USER_AGENT = 'MagicCardBinder/0.1 (personal collection app)';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * base: the service's address. gapMs: pause between requests. label: name shown in error messages.
 * Returns request(path) → parsed JSON, or null when the service says "not found".
 */
function makeClient({ base, gapMs, label }) {
  let chain = Promise.resolve();
  let lastAt = 0;

  function queued(fn) {
    const run = chain.then(async () => {
      const gap = lastAt + gapMs - Date.now();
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

  return function request(path) {
    return queued(async () => {
      const go = () => fetch(base + path, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      let res;
      try {
        res = await go();
        if (res.status === 429) {
          await wait(2000);
          res = await go();
        }
      } catch {
        throw new OfflineError('Could not reach ' + label + '. Check your internet connection.');
      }
      // Some services answer "nothing found" with 400 rather than 404.
      if (res.status === 404 || res.status === 400) return null;
      if (!res.ok) throw new Error(label + ' said: ' + res.status + ' ' + res.statusText);
      return res.json();
    });
  };
}

module.exports = { makeClient };
