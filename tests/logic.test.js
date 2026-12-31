const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/shared/logic.js');

const RATE = 0.85;
const card = (over) => ({
  id: Math.random().toString(36).slice(2),
  scryfallId: 'abc',
  name: 'Lightning Bolt',
  set: 'M10',
  setName: 'Magic 2010',
  colors: ['R'],
  priceEur: '2.00',
  priceEurFoil: '10.00',
  quantity: 1,
  condition: 'Near Mint',
  language: 'English',
  foil: false,
  location: 'Binder',
  ...over,
});

test('prices convert from euros to pounds', () => {
  assert.equal(L.unitPriceGbp(card(), RATE), 1.7);
  assert.equal(L.totalPriceGbp(card({ quantity: 3 }), RATE), 5.1);
});

test('foil cards use the foil price and never fall back to the normal price', () => {
  assert.equal(L.unitPriceGbp(card({ foil: true }), RATE), 8.5);
  assert.equal(L.unitPriceGbp(card({ foil: true, priceEurFoil: null }), RATE), null);
});

test('missing price shows "No price"', () => {
  assert.equal(L.formatGbp(L.unitPriceGbp(card({ priceEur: null }), RATE)), 'No price');
  assert.equal(L.formatGbp(1234.5), '£1,234.50');
});

test('totals skip unpriced cards and count them', () => {
  const t = L.collectionTotals([card({ quantity: 2 }), card({ priceEur: null, quantity: 4 })], RATE);
  assert.deepEqual(t, { total: 3.4, copies: 6, unpriced: 4 });
});

test('value of each deck, highest first, including empty decks', () => {
  const rows = L.valueByLocation([card({ location: 'Burn' }), card({ location: 'Binder', priceEur: '20' })], RATE, ['Empty deck']);
  assert.deepEqual(rows.map((r) => r.name), ['Binder', 'Burn', 'Empty deck']);
  assert.equal(rows[0].total, 17);
});

test('the same card is found again only when every detail matches', () => {
  const a = card();
  assert.ok(L.findDuplicate([a], card({ id: 'new' })));
  assert.equal(L.findDuplicate([a], card({ id: 'new', foil: true })), null);
  assert.equal(L.findDuplicate([a], card({ id: 'new', location: 'Deck' })), null);
  assert.equal(L.findDuplicate([a], card({ id: 'new', scryfallId: 'other' })), null);
});

test('filter by colour, set, deck and search text; sort by price', () => {
  const list = [
    card({ name: 'Cheap', priceEur: '1' }),
    card({ name: 'Dear', priceEur: '50' }),
    card({ name: 'Blue one', colors: ['U'], set: 'DOM', priceEur: '5' }),
    card({ name: 'Gold', colors: ['U', 'R'], priceEur: null }),
  ];
  assert.deepEqual(L.filterEntries(list, RATE, {}).map((e) => e.name), ['Dear', 'Blue one', 'Cheap', 'Gold']);
  assert.deepEqual(L.filterEntries(list, RATE, { sort: 'price-asc' }).map((e) => e.name), ['Cheap', 'Blue one', 'Dear', 'Gold']);
  assert.deepEqual(L.filterEntries(list, RATE, { colour: 'Blue' }).map((e) => e.name), ['Blue one', 'Gold']);
  assert.deepEqual(L.filterEntries(list, RATE, { colour: 'Multicolour' }).map((e) => e.name), ['Gold']);
  assert.deepEqual(L.filterEntries(list, RATE, { set: 'DOM' }).map((e) => e.name), ['Blue one']);
  assert.deepEqual(L.filterEntries(list, RATE, { text: 'dea' }).map((e) => e.name), ['Dear']);
});

test('most valuable cards', () => {
  const list = [card({ name: 'A', priceEur: '1' }), card({ name: 'B', priceEur: '9' }), card({ name: 'C', priceEur: null })];
  assert.deepEqual(L.mostValuable(list, RATE, 5).map((e) => e.name), ['B', 'A']);
});

test('spreadsheet export has a header, quotes commas and blocks formulas', () => {
  const csv = L.toCsv([card({ name: 'Ach, Hans', location: '=cmd' }), card({ priceEur: null })], RATE);
  const lines = csv.replace('\uFEFF', '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Game,Name,Set code/);
  assert.match(lines[1], /^Magic,"Ach, Hans"/);
  assert.match(lines[1], /'=cmd/);
  assert.match(lines[2], /No price/);
});

test('reads the card name from the top of the card', () => {
  assert.equal(L.parseNameLine('Lightning Bolt  R\nInstant'), 'Lightning Bolt');
  assert.equal(L.parseNameLine('| Jace, the Mind Sculptor 2UU'), 'Jace, the Mind Sculptor');
  assert.equal(L.parseNameLine('~~\nSerra Angel 3WW'), 'Serra Angel');
});

test('reads set code and collector number from the bottom of the card', () => {
  assert.deepEqual(L.parseSetAndNumber('0123 R\nM21 • EN  Illus. Someone'), { set: 'M21', number: '123' });
  assert.deepEqual(L.parseSetAndNumber('146/274 U\nDOM - EN'), { set: 'DOM', number: '146' });
  assert.deepEqual(L.parseSetAndNumber('nothing useful'), { set: '', number: '' });
});

test('match confidence: never sure without agreement', () => {
  const bolt = { name: 'Lightning Bolt' };
  const angel = { name: 'Serra Angel' };
  assert.equal(L.judgeMatch({ name: 'Lightnmg Bolt' }, bolt, null).confidence, 'high');
  assert.equal(L.judgeMatch({ name: 'Serra Angel' }, bolt, angel).confidence, 'high');
  assert.equal(L.judgeMatch({ name: 'Serra Angel' }, bolt, angel).best, angel);
  assert.equal(L.judgeMatch({ name: 'Sera Agnel' }, null, angel).confidence, 'low');
  assert.equal(L.judgeMatch({ name: '' }, null, null).confidence, 'none');
});

test('keeps the details we need from Scryfall, including double-faced cards', () => {
  const d = L.cardDetailsFromScryfall({
    id: 'x', name: 'Delver of Secrets // Insectile Aberration', set: 'isd', set_name: 'Innistrad', collector_number: '51',
    color_identity: ['U'], finishes: ['nonfoil', 'foil'], prices: { eur: '0.20', eur_foil: null },
    card_faces: [{ image_uris: { normal: 'n.jpg', large: 'l.jpg' } }],
  });
  assert.equal(d.set, 'ISD');
  assert.equal(d.imageUrl, 'n.jpg');
  assert.equal(d.hasFoil, true);
  assert.equal(d.priceEurFoil, null);
});

// ---------- Pokémon ----------

const tcgdexCard = (over) => ({
  id: 'swsh3-136',
  localId: '136',
  name: 'Furret',
  image: 'https://assets.tcgdex.net/en/swsh/swsh3/136',
  category: 'Pokemon',
  stage: 'Stage1',
  rarity: 'Uncommon',
  types: ['Colorless'],
  set: { id: 'swsh3', name: 'Darkness Ablaze', cardCount: { official: 189, total: 201 } },
  variants: { normal: true, reverse: true, holo: false, firstEdition: false },
  pricing: { cardmarket: { unit: 'EUR', avg: 0.1, trend: 0.08, 'avg-holo': 0.3, 'trend-holo': 0.25 } },
  ...over,
});

const pk = (over) => card({ game: 'pokemon', scryfallId: undefined, pokemonId: 'swsh3-136', name: 'Furret', colors: ['Colorless'], ...over });

test('keeps the details we need from a TCGdex Pokémon card', () => {
  const d = L.cardDetailsFromTcgdex(tcgdexCard());
  assert.equal(d.game, 'pokemon');
  assert.equal(d.pokemonId, 'swsh3-136');
  assert.equal(d.set, 'SWSH3');
  assert.equal(d.setName, 'Darkness Ablaze');
  assert.equal(d.setTotal, 189);
  assert.equal(d.collectorNumber, '136');
  assert.equal(d.imageUrl, 'https://assets.tcgdex.net/en/swsh/swsh3/136/high.webp');
  assert.equal(d.priceEur, 0.08);
  assert.equal(d.priceEurFoil, 0.25);
  assert.equal(d.hasFoil, true);
  assert.equal(d.hasNonFoil, true);
});

test('Pokémon cards with no Cardmarket price say "No price"', () => {
  const d = L.cardDetailsFromTcgdex(tcgdexCard({ pricing: undefined, variants: { holo: true, reverse: false } }));
  assert.equal(d.priceEur, null);
  assert.equal(L.formatGbp(L.unitPriceGbp({ ...d, quantity: 1 }, RATE)), 'No price');
  assert.equal(d.hasFoil, false);
  assert.equal(d.hasNonFoil, true);
});

test('reverse holo Pokémon cards use the reverse holo price', () => {
  const d = L.cardDetailsFromTcgdex(tcgdexCard());
  assert.equal(L.unitPriceGbp({ ...d, foil: true }, RATE), 0.21);
  assert.equal(L.foilLabel('pokemon'), 'Reverse holo');
});

test('a Magic and a Pokémon card are never the same card', () => {
  const a = card({ scryfallId: 'x' });
  assert.equal(L.findDuplicate([a], pk({ id: 'new', pokemonId: 'x' })), null);
  assert.ok(L.findDuplicate([pk()], pk({ id: 'new' })));
  assert.equal(L.findDuplicate([pk()], pk({ id: 'new', pokemonId: 'swsh3-1' })), null);
});

test('filter by game and by Pokémon type', () => {
  const list = [card({ name: 'Bolt' }), pk({ name: 'Charmander', colors: ['Fire'] }), pk({ name: 'Ultra Ball', colors: [] })];
  assert.deepEqual(L.filterEntries(list, RATE, { game: 'pokemon', sort: 'name' }).map((e) => e.name), ['Charmander', 'Ultra Ball']);
  assert.deepEqual(L.filterEntries(list, RATE, { game: 'mtg' }).map((e) => e.name), ['Bolt']);
  assert.deepEqual(L.filterEntries(list, RATE, { colour: 'pokemon:Fire' }).map((e) => e.name), ['Charmander']);
  assert.deepEqual(L.filterEntries(list, RATE, { colour: 'pokemon:none' }).map((e) => e.name), ['Ultra Ball']);
  assert.deepEqual(L.filterEntries(list, RATE, { colour: 'Red' }).map((e) => e.name), ['Bolt']);
  assert.deepEqual(L.filterEntries(list, RATE, { text: 'pokémon', sort: 'name' }).map((e) => e.name), ['Charmander', 'Ultra Ball']);
});

test('spreadsheet says which game each card is from', () => {
  const csv = L.toCsv([pk({ foil: true })], RATE);
  const row = csv.replace('\uFEFF', '').trim().split('\r\n')[1];
  assert.match(row, /^Pokémon,Furret/);
  assert.match(row, /Reverse holo/);
});

test('reads a Pokémon name from the top of the card', () => {
  assert.equal(L.parsePokemonName('BASIC Pikachu HP60 @'), 'Pikachu');
  assert.equal(L.parsePokemonName('STAGE 1  Furret  HP 110\nEvolves from Sentret'), 'Furret');
  assert.equal(L.parsePokemonName('Evolves from Charmeleon\nSTAGE2 Charizard ex HP330'), 'Charizard ex');
  assert.equal(L.parsePokemonName('TRAINER\nITEM\nUltra Ball'), 'Ultra Ball');
  assert.equal(L.parsePokemonName("Professor's Research"), "Professor's Research");
});

test('reads a Pokémon card number like 136/189', () => {
  assert.deepEqual(L.parsePokemonNumber('136/189 U'), { set: '', number: '136', total: '189' });
  assert.deepEqual(L.parsePokemonNumber('G OBF EN 023/197 *'), { set: 'OBF', number: '23', total: '197' });
  assert.deepEqual(L.parsePokemonNumber('TG05/TG30'), { set: '', number: 'TG5', total: 'TG30' });
  assert.deepEqual(L.parsePokemonNumber('nothing'), { set: '', number: '', total: '' });
  assert.ok(L.numbersMatch('007', '7'));
  assert.ok(!L.numbersMatch('17', '7'));
});

test('Pokémon match is only sure when one card has the number, set size and name we read', () => {
  const a = L.cardDetailsFromTcgdex(tcgdexCard());
  const b = L.cardDetailsFromTcgdex(tcgdexCard({ id: 'sm1-136', localId: '136', set: { id: 'sm1', name: 'Sun & Moon', cardCount: { official: 149 } } }));
  const c = L.cardDetailsFromTcgdex(tcgdexCard({ id: 'swsh3-20', localId: '20' }));
  const sure = L.judgePokemonMatch({ name: 'Furet', number: '136', total: '189' }, [c, b, a]);
  assert.equal(sure.confidence, 'high');
  assert.equal(sure.best, a);
  const unsure = L.judgePokemonMatch({ name: 'Furret', number: '136', total: '' }, [a, b]);
  assert.equal(unsure.confidence, 'low');
  assert.equal(unsure.candidates.length, 2);
  assert.equal(L.judgePokemonMatch({ name: 'Furret' }, [a]).confidence, 'low');
  assert.equal(L.judgePokemonMatch({ name: '' }, []).confidence, 'none');
});

// ---------- Yu-Gi-Oh! and Lorcana ----------

const RATES = { EUR: 0.85, USD: 0.8 };

const ygoCard = (over) => ({
  id: 46986414,
  name: 'Dark Magician',
  type: 'Normal Monster',
  race: 'Spellcaster',
  attribute: 'DARK',
  card_sets: [
    { set_name: 'Legend of Blue Eyes White Dragon', set_code: 'LOB-EN005', set_rarity: 'Ultra Rare', set_price: '25.50' },
    { set_name: 'Starter Deck: Yugi', set_code: 'SDY-006', set_rarity: 'Ultra Rare', set_price: '0' },
  ],
  card_images: [{ id: 46986414, image_url: 'https://images.ygoprodeck.com/images/cards/46986414.jpg' }],
  card_prices: [{ cardmarket_price: '0.20', tcgplayer_price: '0.25' }],
  ...over,
});

const lorcastCard = (over) => ({
  id: 'crd_abc',
  name: 'Mickey Mouse',
  version: 'Brave Little Tailor',
  set: { id: 'set_1', code: '1', name: 'The First Chapter' },
  collector_number: '115',
  rarity: 'Legendary',
  ink: 'Ruby',
  type: ['Character'],
  image_uris: { digital: { small: 's.avif', normal: 'n.avif', large: 'l.avif' } },
  prices: { usd: '3.10', usd_foil: '12.00' },
  ...over,
});

test('every Yu-Gi-Oh! printing keeps its set code, rarity and own price', () => {
  const prints = L.cardDetailsFromYgoprodeck(ygoCard());
  assert.equal(prints.length, 2);
  assert.equal(prints[0].game, 'yugioh');
  assert.equal(prints[0].collectorNumber, 'LOB-EN005');
  assert.equal(prints[0].set, 'LOB');
  assert.equal(prints[0].rarity, 'Ultra Rare');
  assert.deepEqual(prints[0].colors, ['DARK']);
  assert.equal(L.unitPriceGbp(prints[0], RATES), 20.4); // $25.50 × 0.8
  // No price for that printing: "No price", never the cheapest version's price.
  assert.equal(L.unitPriceGbp(prints[1], RATES), null);
  assert.equal(L.formatGbp(L.unitPriceGbp(prints[1], RATES)), 'No price');
  assert.notEqual(L.cardKey(prints[0]), L.cardKey(prints[1]));
  assert.equal(prints[0].hasFoil, false);
});

test('Yu-Gi-Oh! spells and traps are filtered by kind', () => {
  const [spell] = L.cardDetailsFromYgoprodeck(ygoCard({ id: 1, name: 'Pot of Greed', type: 'Spell Card', attribute: undefined }));
  const [monster] = L.cardDetailsFromYgoprodeck(ygoCard());
  const list = [{ ...spell, id: 'a', quantity: 1 }, { ...monster, id: 'b', quantity: 1 }];
  assert.deepEqual(L.filterEntries(list, RATES, { colour: 'yugioh:Spell' }).map((e) => e.name), ['Pot of Greed']);
  assert.deepEqual(L.filterEntries(list, RATES, { colour: 'yugioh:DARK' }).map((e) => e.name), ['Dark Magician']);
});

test('Lorcana cards keep the full name, ink and dollar prices, with foil price for foils', () => {
  const d = L.cardDetailsFromLorcast(lorcastCard());
  assert.equal(d.name, 'Mickey Mouse - Brave Little Tailor');
  assert.equal(d.set, '1');
  assert.equal(d.collectorNumber, '115');
  assert.deepEqual(d.colors, ['Ruby']);
  assert.equal(d.imageUrlLarge, 'l.avif');
  assert.equal(L.unitPriceGbp({ ...d, quantity: 1 }, RATES), 2.48);
  assert.equal(L.unitPriceGbp({ ...d, foil: true }, RATES), 9.6);
  assert.equal(L.unitPriceGbp({ ...d, priceUsd: null }, RATES), null);
  assert.equal(L.formatOriginal(d), '$3.10');
});

test('totals add up euros and dollars in pounds', () => {
  const lor = { ...L.cardDetailsFromLorcast(lorcastCard()), id: 'l', quantity: 2 };
  const t = L.collectionTotals([card(), lor], RATES);
  assert.equal(t.total, 6.66); // £1.70 + 2 × £2.48
});

test('reads a Yu-Gi-Oh! card code, fixing O read instead of 0', () => {
  assert.equal(L.parseYugiohCode('ATK 2500 / DEF 2100\nLOB-EN005'), 'LOB-EN005');
  assert.equal(L.parseYugiohCode('MP23-EN12O'), 'MP23-EN120');
  assert.equal(L.parseYugiohCode('SDY-006'), 'SDY-006');
  assert.equal(L.parseYugiohCode('LOB-E003'), 'LOB-E003');
  assert.equal(L.parseYugiohCode('YGLD-ENA03'), 'YGLD-ENA03');
  assert.equal(L.parseYugiohCode('nothing here'), '');
});

test('reads a Lorcana number like "115/204 • EN • 1"', () => {
  assert.deepEqual(L.parseLorcanaNumber('115/204 • EN • 1'), { number: '115', total: '204', set: '1' });
  assert.deepEqual(L.parseLorcanaNumber('7/204 EN 3'), { number: '7', total: '204', set: '3' });
  assert.deepEqual(L.parseLorcanaNumber('115/204'), { number: '115', total: '204', set: '' });
  assert.deepEqual(L.parseLorcanaNumber('nothing'), { number: '', total: '', set: '' });
});

test('binder pages hold 9 cards each, with empty sleeves at the end', () => {
  const list = Array.from({ length: 20 }, (_, i) => ({ id: String(i) }));
  const first = L.binderSpread(list, 0, 9, 2);
  assert.equal(first.pages.length, 2);
  assert.equal(first.pages[0].length, 9);
  assert.equal(first.pages[1][8].id, '17');
  assert.deepEqual([first.first, first.last, first.totalPages, first.spreads], [1, 2, 3, 2]);
  const second = L.binderSpread(list, 1, 9, 2);
  assert.equal(second.pages[0][1].id, '19');
  assert.equal(second.pages[0][2], null);
  assert.deepEqual(second.pages[1], Array(9).fill(null));
  assert.deepEqual([second.first, second.last], [3, 3]);
  // Asking for a page past the end shows the last one.
  assert.equal(L.binderSpread(list, 99, 9, 1).spread, 2);
  assert.equal(L.binderSpread([], 0, 9, 2).spreads, 1);
});

test('binder order is set by set, then by card number', () => {
  const list = [
    card({ name: 'C', setName: 'Beta', collectorNumber: '2' }),
    card({ name: 'B', setName: 'Alpha', collectorNumber: '10' }),
    card({ name: 'A', setName: 'Alpha', collectorNumber: '9' }),
  ];
  assert.deepEqual(L.filterEntries(list, RATE, { sort: 'set' }).map((e) => e.name), ['A', 'B', 'C']);
});

test('every game is recognised and unknown games count as Magic', () => {
  assert.equal(L.gameOf({ game: 'lorcana' }), 'lorcana');
  assert.equal(L.gameOf({ game: 'yugioh' }), 'yugioh');
  assert.equal(L.gameOf({ game: 'toString' }), 'mtg');
  assert.equal(L.gameOf({}), 'mtg');
});

// ---------- Shops and wishlist ----------

test('shop links search each shop for the card, for the right game', () => {
  const links = L.shopLinks({ game: 'pokemon', name: 'Charizard VMAX', setName: 'Darkness Ablaze', collectorNumber: '20', setTotal: '189' });
  assert.deepEqual(links.map((l) => l.label), ['Cardmarket', 'eBay UK', 'TCGplayer']);
  assert.equal(links[0].url, 'https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=Charizard%20VMAX');
  assert.equal(links[1].url, 'https://www.ebay.co.uk/sch/i.html?_nkw=' + encodeURIComponent('Charizard VMAX Darkness Ablaze 20/189 pokemon'));
  assert.equal(links[2].url, 'https://www.tcgplayer.com/search/pokemon/product?q=Charizard%20VMAX');
  const ygo = L.shopLinks({ game: 'yugioh', name: 'Dark Magician', setName: 'Legend of Blue Eyes', collectorNumber: 'LOB-005' });
  assert.match(ygo[0].url, /\/en\/YuGiOh\//);
  assert.equal(ygo[1].url, 'https://www.ebay.co.uk/sch/i.html?_nkw=' + encodeURIComponent('Dark Magician LOB-005 yugioh'));
  assert.match(L.shopLinks({ game: 'lorcana', name: 'Mickey Mouse - Brave Little Tailor' })[2].url, /\/search\/lorcana-tcg\/product\?q=Mickey%20Mouse%20-%20Brave/);
  assert.match(L.shopLinks({ name: 'Ach, Hans & Run!' })[0].url, /\/en\/Magic\/.*searchString=Ach%2C%20Hans%20%26%20Run!$/);
  assert.deepEqual(L.shopLinks({ name: '' }), []);
});

test('only the listed shops can be opened', () => {
  assert.ok(L.isShopUrl('https://www.cardmarket.com/en/Magic/Products/Search?searchString=x'));
  assert.ok(L.isShopUrl('https://www.ebay.co.uk/sch/i.html?_nkw=x'));
  assert.ok(!L.isShopUrl('http://www.ebay.co.uk/sch/i.html'));
  assert.ok(!L.isShopUrl('https://www.ebay.co.uk.example.com/'));
  assert.ok(!L.isShopUrl('file:///C:/Windows'));
  assert.ok(!L.isShopUrl('not a link'));
});

test('wishlist knows the same printing, and how many you already own', () => {
  const wish = [{ game: 'mtg', scryfallId: 'a', foil: false }];
  assert.ok(L.findWish(wish, { game: 'mtg', scryfallId: 'a' }));
  assert.equal(L.findWish(wish, { game: 'mtg', scryfallId: 'a', foil: true }), null);
  assert.equal(L.findWish(wish, { game: 'pokemon', pokemonId: 'a' }), null);
  const entries = [
    { game: 'mtg', scryfallId: 'a', quantity: 2 },
    { game: 'mtg', scryfallId: 'a', quantity: 1, foil: true },
    { game: 'mtg', scryfallId: 'b', quantity: 4 },
  ];
  assert.equal(L.ownedCount(entries, { game: 'mtg', scryfallId: 'a' }), 3);
  assert.equal(L.ownedCount(entries, { game: 'mtg', scryfallId: 'z' }), 0);
});

// ---------- Price changes ----------

test('the previous price keeps only the price details', () => {
  const s = L.priceSnapshot({ name: 'X', priceCurrency: 'USD', priceUsd: 2, priceUsdFoil: null, quantity: 3 });
  assert.deepEqual(s, { priceCurrency: 'USD', priceUsd: 2, priceUsdFoil: null });
});

test('price changes list the biggest risers and fallers for all your copies', () => {
  const rate = { EUR: 0.8, USD: 0.5 };
  const entries = [
    { id: 'a', name: 'Up a lot', quantity: 3, priceEur: '15', prevPrices: { priceEur: '10' } },
    { id: 'b', name: 'Up a bit', quantity: 1, priceEur: '2', prevPrices: { priceEur: '1' } },
    { id: 'c', name: 'Down', quantity: 1, priceCurrency: 'USD', priceUsd: 4, prevPrices: { priceCurrency: 'USD', priceUsd: 10 } },
    { id: 'd', name: 'Pennies', quantity: 1, priceEur: '1.05', prevPrices: { priceEur: '1' } },
    { id: 'e', name: 'No price now', quantity: 1, priceEur: null, prevPrices: { priceEur: '5' } },
    { id: 'f', name: 'Never refreshed', quantity: 1, priceEur: '9' },
    { id: 'g', name: 'Foil', quantity: 1, foil: true, priceEur: '1', priceEurFoil: '6', prevPrices: { priceEur: '1', priceEurFoil: '5' } },
  ];
  const ch = L.priceChanges(entries, rate);
  assert.deepEqual(ch.risers.map((c) => c.entry.id), ['a', 'b', 'g']);
  assert.equal(ch.risers[0].diffTotal, 12); // 3 copies × €5 × 0.8
  assert.equal(ch.risers[0].diffEach, 4);
  assert.equal(ch.risers[0].percent, 50);
  assert.equal(ch.risers[0].oldGbp, 8);
  assert.equal(ch.risers[0].newGbp, 12);
  assert.deepEqual(ch.fallers.map((c) => c.entry.id), ['c']);
  assert.equal(ch.fallers[0].diffTotal, -3); // $6 × 0.5
  assert.equal(ch.fallers[0].percent, -60);
  // a, b, c, d and g could be compared; e has no price now and f has nothing to compare with.
  assert.equal(ch.compared, 5);
  assert.equal(ch.change, 12 + 0.8 - 3 + 0.04 + 0.8);
});

test('a card whose price moved to another currency is not compared', () => {
  const ch = L.priceChanges([{ quantity: 1, priceCurrency: 'USD', priceUsd: 5, prevPrices: { priceEur: '1' } }], { EUR: 0.8, USD: 0.5 });
  assert.equal(ch.compared, 0);
  assert.equal(ch.risers.length, 0);
});

// ---------- One Piece, Star Wars Unlimited and Flesh and Blood ----------

test('One Piece printings keep the code, the version and a dollar price', () => {
  const base = {
    card_name: 'Nami', set_name: 'Romance Dawn', set_id: 'OP-01', card_set_id: 'OP01-016', rarity: 'R',
    card_color: 'Red', card_type: 'Character', sub_types: 'Straw Hat Crew', market_price: 2.83,
    card_image_id: 'OP01-016', card_image: 'https://optcgapi.com/media/static/Card_Images/OP01-016.jpg',
  };
  const n = L.cardDetailsFromOptcg(base);
  assert.equal(n.game, 'onepiece');
  assert.equal(n.name, 'Nami');
  assert.equal(n.collectorNumber, 'OP01-016');
  assert.equal(n.cardId, 'OP01-016|OP01-016');
  assert.deepEqual(n.colors, ['Red']);
  assert.equal(L.unitPriceGbp(n, { EUR: 0.85, USD: 0.5 }), 1.42);
  const p = L.cardDetailsFromOptcg({ ...base, card_name: 'Nami (Parallel)', card_image_id: 'OP01-016_p1', market_price: 0, card_color: 'Blue Purple' });
  assert.equal(p.name, 'Nami');
  assert.equal(p.rarity, 'R · Parallel');
  assert.notEqual(p.cardId, n.cardId);
  assert.equal(p.priceUsd, null); // 0 means no price
  assert.deepEqual(p.colors, ['Blue', 'Purple']);
  // "(001)" is numbering, not a version.
  assert.equal(L.cardDetailsFromOptcg({ ...base, card_name: 'Monkey.D.Luffy (001)' }).rarity, 'R');
});

test('the saved Flesh and Blood list keeps only what the app needs', () => {
  const { slim } = require('../src/main/fab.js');
  const out = slim(
    [
      { name: 'Snatch', color: 'Red', types: ['Generic'], functional_text: 'long text', printings: [{ unique_id: 'u1', id: 'WTR163', set_id: 'WTR', foiling: 'S', rarity: 'C', image_url: 'https://example.test/a.png', flavor_text: 'x' }] },
      { name: 'Broken' },
      null,
    ],
    [{ id: 'wtr', name: 'Welcome to Rathe' }],
  );
  assert.deepEqual(out.setNames, { WTR: 'Welcome to Rathe' });
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0].functional_text, undefined);
  assert.equal(out.cards[0].printings[0].flavor_text, undefined);
  assert.equal(out.cards[0].printings[0].id, 'WTR163');
});

test('Star Wars Unlimited printings keep the subtitle, aspects and text prices', () => {
  const c = L.cardDetailsFromSwu({
    Set: 'SOR', Number: '005', Name: 'Luke Skywalker', Subtitle: 'Faithful Friend', Type: 'Leader',
    Aspects: ['Vigilance', 'Heroism'], Traits: ['FORCE', 'REBEL'], Rarity: 'Special', VariantType: 'Normal',
    MarketPrice: '4.09', FrontArt: 'https://cdn.swu-db.com/images/cards/SOR/005.png',
  });
  assert.equal(c.name, 'Luke Skywalker - Faithful Friend');
  assert.equal(c.setName, 'Spark of Rebellion');
  assert.equal(c.cardId, 'SOR-005-Normal');
  assert.equal(c.rarity, 'Special');
  assert.deepEqual(c.colors, ['Vigilance', 'Heroism']);
  assert.equal(c.priceUsd, 4.09);
  const h = L.cardDetailsFromSwu({ Set: 'SOR', Number: '269', Name: 'Luke Skywalker', Subtitle: 'Faithful Friend', VariantType: 'Hyperspace', Rarity: 'Special', MarketPrice: '' });
  assert.equal(h.rarity, 'Special · Hyperspace');
  assert.equal(h.priceUsd, null);
  assert.equal(L.cardDetailsFromSwu({ Set: 'XYZ', Number: '1', Name: 'New' }).setName, 'XYZ');
});

test('Flesh and Blood printings show the pitch colour in the name and never a price', () => {
  const card = { name: 'Snatch', color: 'Red', types: ['Generic', 'Action', 'Attack'], type_text: 'Generic Action - Attack' };
  const p = L.cardDetailsFromFab(card, { unique_id: 'u1', id: 'WTR163', set_id: 'WTR', edition: 'U', foiling: 'R', rarity: 'C', art_variations: [] }, { WTR: 'Welcome to Rathe' });
  assert.equal(p.name, 'Snatch (Red)');
  assert.equal(p.setName, 'Welcome to Rathe');
  assert.equal(p.collectorNumber, 'WTR163');
  assert.equal(p.rarity, 'Common · Rainbow Foil · Unlimited');
  assert.deepEqual(p.colors, ['Red', 'Generic']);
  assert.equal(L.unitPriceGbp(p, { EUR: 0.85, USD: 0.8 }), null);
  const hero = L.cardDetailsFromFab({ name: 'Katsu', color: '', types: ['Ninja', 'Hero'] }, { unique_id: 'u2', id: 'WTR076', set_id: 'WTR', rarity: 'T' }, {});
  assert.equal(hero.name, 'Katsu');
  assert.deepEqual(hero.colors, ['Ninja']);
});

test('the new games have filters and are filtered by colour, aspect or class', () => {
  const list = [
    { game: 'onepiece', name: 'Nami', colors: ['Red'], quantity: 1 },
    { game: 'swu', name: 'Luke', colors: ['Vigilance', 'Heroism'], quantity: 1 },
    { game: 'fab', name: 'Snatch (Red)', colors: ['Red', 'Generic'], quantity: 1 },
  ];
  const rate = { EUR: 0.85, USD: 0.8 };
  assert.deepEqual(L.filterEntries(list, rate, { colour: 'onepiece:Red' }).map((e) => e.name), ['Nami']);
  assert.deepEqual(L.filterEntries(list, rate, { colour: 'swu:Heroism' }).map((e) => e.name), ['Luke']);
  assert.deepEqual(L.filterEntries(list, rate, { colour: 'fab:Generic' }).map((e) => e.name), ['Snatch (Red)']);
  assert.deepEqual(L.filterEntries(list, rate, { game: 'fab' }).map((e) => e.name), ['Snatch (Red)']);
  for (const g of ['onepiece', 'swu', 'fab']) {
    assert.ok(L.GAMES[g]);
    assert.ok(L.GAME_COLOURS[g].options.length > 0);
    assert.equal(L.gameOf({ game: g }), g);
  }
});

test('reads a One Piece code, fixing letters read instead of digits', () => {
  assert.equal(L.parseOnePieceCode('R  OP01-016  Nami'), 'OP01-016');
  assert.equal(L.parseOnePieceCode('op0I-0l6'), 'OP01-016');
  assert.equal(L.parseOnePieceCode('ST10 - 005'), 'ST10-005');
  assert.equal(L.parseOnePieceCode('PRB01-001'), 'PRB01-001');
  assert.equal(L.parseOnePieceCode('promo P-001'), 'P-001');
  assert.equal(L.parseOnePieceCode('nothing here'), '');
});

test('reads a Star Wars Unlimited set and number', () => {
  assert.deepEqual(L.parseSwuNumber('SOR • 005/252 • EN'), { set: 'SOR', number: '005', total: '252' });
  assert.deepEqual(L.parseSwuNumber('12/262 SHD'), { set: 'SHD', number: '012', total: '262' });
  assert.deepEqual(L.parseSwuNumber('no numbers'), { set: '', number: '', total: '' });
});

test('reads a Flesh and Blood code', () => {
  assert.equal(L.parseFabCode('WTR163 Common'), 'WTR163');
  assert.equal(L.parseFabCode('MON 15O'), 'MON150');
  assert.equal(L.parseFabCode(''), '');
});

test('shop links work for the new games', () => {
  const op = L.shopLinks({ game: 'onepiece', name: 'Nami', setName: 'Romance Dawn', collectorNumber: 'OP01-016' });
  assert.match(op[0].url, /\/en\/OnePiece\//);
  assert.equal(op[1].url, 'https://www.ebay.co.uk/sch/i.html?_nkw=' + encodeURIComponent('Nami OP01-016 one piece card'));
  assert.match(op[2].url, /\/search\/one-piece-card-game\//);
  assert.match(L.shopLinks({ game: 'swu', name: 'Luke Skywalker - Faithful Friend', setName: 'Spark of Rebellion', collectorNumber: '005' })[0].url, /StarWarsUnlimited/);
  assert.match(L.shopLinks({ game: 'fab', name: 'Snatch (Red)', collectorNumber: 'WTR163' })[2].url, /flesh-and-blood-tcg/);
});

test('changes are shown with a plus or minus sign', () => {
  assert.equal(L.formatChange(1.2), '+£1.20');
  assert.equal(L.formatChange(-0.45), '−£0.45');
  assert.equal(L.formatChange(0), '£0.00');
});
