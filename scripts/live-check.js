// Tries the One Piece, Star Wars Unlimited and Flesh and Blood card services with real requests,
// to check they still answer the way the app expects. Not run by the tests (it needs the internet).
//   node scripts/live-check.js
'use strict';

const os = require('os');
const onepiece = require('../src/main/onepiece.js');
const swu = require('../src/main/swu.js');
const fab = require('../src/main/fab.js');

const short = (c) =>
  c && { name: c.name, cardId: c.cardId, set: c.set, setName: c.setName, no: c.collectorNumber, rarity: c.rarity, colors: c.colors, usd: c.priceUsd, img: c.imageUrl };

(async () => {
  try {
    console.log('ONE PIECE suggestions:', await onepiece.autocomplete('nami'));
    const op = await onepiece.printings('Nami');
    console.log('ONE PIECE Nami printings:', op.length, op.slice(0, 3).map(short));
    const id = await onepiece.identify({ name: 'Nami', code: 'OP01-016' });
    console.log('ONE PIECE identify OP01-016:', id.confidence, id.candidates.slice(0, 2).map(short));
  } catch (e) {
    console.log('ONE PIECE failed:', e.message);
  }
  try {
    console.log('SWU suggestions:', await swu.autocomplete('luke sky'));
    const s = await swu.printings('Luke Skywalker - Faithful Friend');
    console.log('SWU Luke printings:', s.length, s.map(short));
    const r = await swu.refresh([{ set: 'SOR' }]);
    console.log('SWU refresh SOR count:', r.size, [...r.keys()].slice(0, 3));
    console.log('SWU identify:', short((await swu.identify({ name: 'Luke Skywalker', set: 'SOR', number: '005' })).best));
  } catch (e) {
    console.log('SWU failed:', e.message);
  }
  try {
    fab.init(os.tmpdir());
    console.log('FAB suggestions:', await fab.autocomplete('snatch'));
    const f = await fab.printings('Snatch (Red)');
    console.log('FAB Snatch printings:', f.length, f.slice(0, 3).map(short));
    const id = await fab.identify({ name: 'Snatch', code: 'WTR163' });
    console.log('FAB identify WTR163:', id.confidence, id.candidates.slice(0, 2).map(short));
  } catch (e) {
    console.log('FAB failed:', e.message);
  }
})();
