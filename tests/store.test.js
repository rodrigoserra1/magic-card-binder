const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store, migrate } = require('../src/main/store.js');

test('older or damaged files are brought up to date', () => {
  const d = migrate({ entries: 'oops' });
  assert.deepEqual(d.entries, []);
  assert.deepEqual(d.locations, ['Binder']);
  assert.equal(d.version, 2);
});

test('cards saved by the Magic-only version are kept and marked as Magic', () => {
  const d = migrate({ version: 1, entries: [{ id: '1', scryfallId: 'abc', name: 'Lightning Bolt', quantity: 3 }] });
  assert.equal(d.entries[0].game, 'mtg');
  assert.equal(d.entries[0].quantity, 3);
  const p = migrate({ entries: [{ id: '2', game: 'pokemon', pokemonId: 'swsh3-136' }] });
  assert.equal(p.entries[0].game, 'pokemon');
});

test('the collection survives closing and reopening', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'binder-'));
  const a = new Store(dir);
  a.data.entries.push({ id: '1', name: 'Lightning Bolt', quantity: 2 });
  a.save();
  a.save(); // second save makes a backup
  const b = new Store(dir);
  assert.equal(b.data.entries[0].quantity, 2);
  assert.ok(fs.existsSync(path.join(dir, 'collection.json.bak')));
  assert.ok(fs.existsSync(path.join(dir, 'photos')));
  fs.rmSync(dir, { recursive: true, force: true });
});
