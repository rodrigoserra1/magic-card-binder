/* global Logic */
'use strict';

const api = window.binder;
const L = Logic;
const $ = (id) => document.getElementById(id);

let state = { entries: [], wishlist: [], locations: ['Binder'], rate: L.DEFAULT_EUR_TO_GBP, rateIsDefault: true };
const NEW_LOCATION = '__new__';

/** The id of a printing, whichever game it's from. */
const printingId = L.printingId;

/** "#136/189" for Pokémon, the printed code ("LOB-EN005", "OP01-016", "WTR001") where there is one, "#12" for the others. */
function numberText(e) {
  const g = L.gameOf(e);
  if (L.CODE_NUMBER_GAMES.includes(g)) return e.collectorNumber || '';
  return '#' + e.collectorNumber + (g === 'pokemon' && e.setTotal ? '/' + e.setTotal : '');
}

function gamesInCollection() {
  return Object.keys(L.GAMES).filter((g) => state.entries.some((e) => L.gameOf(e) === g));
}

let bothGamesCache = false;
function hasBothGames() {
  return bothGamesCache;
}

const EXAMPLES = {
  mtg: 'e.g. Lightning Bolt',
  pokemon: 'e.g. Pikachu',
  yugioh: 'e.g. Dark Magician',
  lorcana: 'e.g. Mickey Mouse',
  onepiece: 'e.g. Nami',
  swu: 'e.g. Luke Skywalker',
  fab: 'e.g. Snatch',
};

// ---------- Small helpers ----------

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function show(node, yes) {
  node.classList.toggle('hidden', !yes);
}

let messageTimer;
function message(text, kind) {
  const m = $('message');
  m.textContent = text;
  m.className = 'message ' + (kind || 'info');
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => show(m, false), kind === 'error' ? 9000 : 5000);
}

/** Call the main process; show a friendly message if it fails. */
async function call(fn, ...args) {
  const r = await fn(...args);
  if (!r.ok) {
    message(r.offline ? "You're offline. Your collection still works, but finding new cards and prices needs the internet." : r.error, 'error');
    throw new Error(r.error);
  }
  return r.value;
}

function fmtDate(iso) {
  if (!iso) return 'never';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fillSelect(select, options, value) {
  select.replaceChildren(...options.map((o) => {
    const opt = typeof o === 'string' ? { value: o, label: o } : o;
    return el('option', { value: opt.value }, opt.label);
  }));
  if (value !== undefined) select.value = value;
}

function locationOptions() {
  return [...state.locations.map((l) => ({ value: l, label: l })), { value: NEW_LOCATION, label: '+ New deck or binder…' }];
}

/** Dialog that asks a question, optionally with a text box. Resolves to text/true, or null if cancelled. */
function ask(text, withInput) {
  return new Promise((resolve) => {
    const d = $('ask-dialog');
    $('ask-text').textContent = text;
    const input = $('ask-input');
    show(input, !!withInput);
    input.value = '';
    d.returnValue = '';
    d.onclose = () => resolve(d.returnValue === 'ok' ? (withInput ? input.value.trim() || null : true) : null);
    d.showModal();
    if (withInput) input.focus();
  });
}

/** When "+ New deck or binder…" is picked, ask for the name and select it. */
function watchNewLocation(select) {
  let previous = select.value;
  select.addEventListener('focus', () => (previous = select.value));
  select.addEventListener('change', async () => {
    if (select.value !== NEW_LOCATION) {
      previous = select.value;
      return;
    }
    const name = await ask('Name of the new deck or binder:', true);
    if (name) {
      state = await call(api.addLocation, name).catch(() => state);
      fillSelect(select, locationOptions(), name);
      renderFilters();
      renderValues();
    } else {
      select.value = previous;
    }
  });
}

// ---------- Tabs ----------

function goTo(view) {
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t.dataset.view === view);
  for (const v of ['binders', 'cards', 'add', 'values', 'shop']) show($('view-' + v), v === view);
  if (view !== 'add') stopCamera();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  // "My binders" always brings you back to the shelf.
  if (t.dataset.view === 'binders' && openGame) closeBinder();
  goTo(t.dataset.view);
}));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => goTo(b.dataset.goto)));

// ---------- Prices bar ----------

function renderPriceBar() {
  const totals = L.collectionTotals(state.entries, state.rate);
  $('top-total').textContent = L.formatGbp(totals.total);
  $('price-note').textContent =
    'Prices are estimates converted to pounds: Magic and Pokémon from euros, the other games from US dollars; Flesh and Blood has no free prices (€1 = £' +
    L.rateFor(state.rate, 'EUR').toFixed(4) + ', $1 = £' + L.rateFor(state.rate, 'USD').toFixed(4) + ')' +
    (state.rateIsDefault ? ' (approximate rate until the next refresh)' : '');
  $('price-updated').textContent = 'Prices last updated: ' + fmtDate(state.pricesUpdatedAt);
}

$('btn-refresh').addEventListener('click', async () => {
  const b = $('btn-refresh');
  b.disabled = true;
  b.textContent = 'Refreshing…';
  try {
    state = await call(api.refreshPrices);
    renderAll();
    const failed = state.refreshFailed || [];
    if (failed.length) message(`Prices updated, except ${failed.join(' and ')}: that card service couldn't be reached. Those cards keep their last saved prices.`, 'error');
    else message('Prices updated.', 'ok');
  } catch {
    /* message already shown */
  } finally {
    b.disabled = false;
    b.textContent = 'Refresh prices';
  }
});

$('btn-export').addEventListener('click', async () => {
  try {
    const file = await call(api.exportCsv);
    if (file) message('Saved your collection to ' + file, 'ok');
  } catch {
    /* shown */
  }
});

// ---------- My cards ----------

/** Magic colours, Pokémon types, Yu-Gi-Oh! kinds, Lorcana inks: for the chosen game, or grouped for all games. */
function renderColourOptions() {
  const game = $('f-game').value;
  const before = $('f-colour').value;
  const opts = (g) => L.GAME_COLOURS[g].options.map((o) => el('option', { value: o.value }, o.label));
  const first = el('option', { value: '' }, game === 'mtg' ? 'All colours' : game ? 'All types' : 'All colours and types');
  if (game) $('f-colour').replaceChildren(first, ...opts(game));
  else $('f-colour').replaceChildren(first, ...Object.keys(L.GAME_COLOURS).map((g) => el('optgroup', { label: L.GAME_COLOURS[g].label }, ...opts(g))));
  $('f-colour').value = [...$('f-colour').querySelectorAll('option')].some((o) => o.value === before) ? before : '';
}
$('f-game').addEventListener('input', renderColourOptions);
renderColourOptions();

function renderFilters() {
  const keep = (id) => $(id).value;
  const game = $('f-game').value;
  const forGame = state.entries.filter((e) => !game || L.gameOf(e) === game);
  // Set codes can repeat between games, so each choice is "game|code".
  const sets = [...new Map(forGame.map((e) => [L.gameOf(e) + '|' + e.set, e.setName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const s = keep('f-set');
  fillSelect($('f-set'), [{ value: '', label: 'All sets' }, ...sets.map(([key, name]) => ({ value: key, label: name + ' (' + key.split('|')[1] + ')' + (game ? '' : ' · ' + L.GAMES[key.split('|')[0]]) }))]);
  $('f-set').value = sets.some(([c]) => c === s) ? s : '';
  const usedLocations = new Set([...state.locations, ...state.entries.map((e) => e.location || 'Unsorted')]);
  const l = keep('f-location');
  fillSelect($('f-location'), [{ value: '', label: 'All decks and binders' }, ...[...usedLocations].map((x) => ({ value: x, label: x }))]);
  $('f-location').value = usedLocations.has(l) ? l : '';
}

function priceLine(entry) {
  const each = L.unitPriceGbp(entry, state.rate);
  if (each === null) return 'No price';
  if (entry.quantity > 1) return L.formatGbp(each) + ' each · ' + L.formatGbp(L.totalPriceGbp(entry, state.rate));
  return L.formatGbp(each);
}

function cardTile(entry) {
  return el('button', { class: 'tile', onclick: () => openEdit(entry.id), title: entry.name },
    el('div', { class: 'tile-image' },
      el('img', { class: 'card-image', src: entry.localImage || '', alt: entry.name, loading: 'lazy' }),
      entry.quantity > 1 ? el('span', { class: 'badge qty' }, '×' + entry.quantity) : null,
      entry.foil ? el('span', { class: 'badge foil' }, L.foilLabel(L.gameOf(entry))) : null,
      hasBothGames() ? el('span', { class: 'badge game ' + L.gameOf(entry) }, L.GAMES[L.gameOf(entry)]) : null),
    el('div', { class: 'tile-name' }, entry.name),
    el('div', { class: 'tile-meta' }, entry.setName + ' · ' + numberText(entry)),
    el('div', { class: 'tile-meta' }, entry.location || 'Unsorted'),
    el('div', { class: 'tile-price' + (L.unitPriceGbp(entry, state.rate) === null ? ' none' : '') }, priceLine(entry)));
}

function renderCards() {
  const [setGame, setCode] = $('f-set').value ? $('f-set').value.split('|') : ['', ''];
  let list = L.filterEntries(state.entries, state.rate, {
    text: $('f-text').value,
    game: $('f-game').value,
    colour: $('f-colour').value,
    set: setCode,
    location: $('f-location').value,
    sort: $('f-sort').value,
  });
  if (setGame) list = list.filter((e) => L.gameOf(e) === setGame);
  $('card-grid').replaceChildren(...list.map(cardTile));
  const copies = list.reduce((n, e) => n + e.quantity, 0);
  const totals = L.collectionTotals(list, state.rate);
  $('cards-count').textContent = state.entries.length
    ? `Showing ${copies} card${copies === 1 ? '' : 's'} worth ${L.formatGbp(totals.total)}` + (totals.unpriced ? ` (${totals.unpriced} with no price)` : '')
    : '';
  show($('cards-empty'), state.entries.length === 0);
}

for (const id of ['f-text', 'f-colour', 'f-set', 'f-location', 'f-sort']) $(id).addEventListener('input', renderCards);
$('f-game').addEventListener('input', () => {
  renderFilters();
  renderCards();
});

// ---------- Edit a card ----------

let editingId = null;

function openEdit(id) {
  const e = state.entries.find((x) => x.id === id);
  if (!e) return;
  editingId = id;
  $('e-image').src = e.localImage || '';
  $('e-name').textContent = e.name;
  const game = L.gameOf(e);
  $('e-printing').textContent = `${L.GAMES[game]} · ${e.setName}` + (L.CODE_NUMBER_GAMES.includes(game) ? '' : ` (${e.set})`) + ` · ${numberText(e)}` + (e.rarity ? ` · ${e.rarity}` : '');
  $('e-price').textContent = (e.foil ? L.foilLabel(game) + ' price: ' : 'Price: ') + priceLine(e) + ' · updated ' + fmtDate(e.priceUpdatedAt);
  $('e-quantity').value = e.quantity;
  $('e-foil').checked = !!e.foil;
  $('e-foil-label').textContent = L.foilLabel(game);
  show($('e-scryfall'), game === 'mtg' && !!e.scryfallUri);
  $('e-shops').replaceChildren(...shopButtons(e));
  fillSelect($('e-condition'), L.CONDITIONS, e.condition);
  fillSelect($('e-language'), L.LANGUAGES, e.language);
  if (e.location && !state.locations.includes(e.location)) state.locations.push(e.location);
  fillSelect($('e-location'), locationOptions(), e.location);
  show($('e-photo-wrap'), !!e.localPhoto);
  $('e-photo').src = e.localPhoto || '';
  $('edit-dialog').returnValue = '';
  $('edit-dialog').showModal();
}
watchNewLocation($('e-location'));

$('edit-dialog').addEventListener('close', async () => {
  if ($('edit-dialog').returnValue !== 'save' || !editingId) return;
  try {
    state = await call(api.update, editingId, {
      quantity: Number($('e-quantity').value) || 1,
      foil: $('e-foil').checked,
      condition: $('e-condition').value,
      language: $('e-language').value,
      location: $('e-location').value === NEW_LOCATION ? state.locations[0] : $('e-location').value,
    });
    renderAll();
    message('Saved.', 'ok');
  } catch {
    /* shown */
  }
});

$('e-remove').addEventListener('click', async () => {
  const e = state.entries.find((x) => x.id === editingId);
  if (!e) return;
  $('edit-dialog').close('cancel');
  if (!(await ask(`Remove ${e.quantity} × ${e.name} from your collection?`))) return;
  state = await call(api.remove, e.id).catch(() => state);
  renderAll();
  message('Removed.', 'ok');
});

$('e-wish').addEventListener('click', () => {
  const e = state.entries.find((x) => x.id === editingId);
  if (e) addWish(e, e.foil);
});

$('e-scryfall').addEventListener('click', () => {
  const e = state.entries.find((x) => x.id === editingId);
  if (e && e.scryfallUri) api.openScryfall(e.scryfallUri);
});

// ---------- Values ----------

function renderValues() {
  const totals = L.collectionTotals(state.entries, state.rate);
  $('v-total').textContent = L.formatGbp(totals.total);
  const perGame = hasBothGames()
    ? ' · ' + gamesInCollection().map((g) => `${L.GAMES[g]} ${L.formatGbp(L.collectionTotals(state.entries.filter((e) => L.gameOf(e) === g), state.rate).total)}`).join(' · ')
    : '';
  $('v-sub').textContent = `${totals.copies} cards` + perGame + (totals.unpriced ? ` · ${totals.unpriced} with no price` : '') + ' · prices updated ' + fmtDate(state.pricesUpdatedAt);
  const top = L.mostValuable(state.entries, state.rate, 10);
  $('v-top').replaceChildren(...(top.length ? top.map((e) => el('button', { class: 'top-card', onclick: () => openEdit(e.id) },
    el('img', { class: 'card-image', src: e.localImage || '', alt: e.name }),
    el('div', { class: 'tile-name' }, e.name),
    el('div', { class: 'tile-price' }, L.formatGbp(L.unitPriceGbp(e, state.rate)) + (e.foil ? ' (' + L.foilLabel(L.gameOf(e)).toLowerCase() + ')' : '')))) : [el('p', { class: 'muted' }, 'No priced cards yet.')]));
  renderPriceChanges();
  const rows = L.valueByLocation(state.entries, state.rate, state.locations);
  $('v-locations').replaceChildren(...rows.map((r) => el('tr', {},
    el('td', {}, el('button', { class: 'link', onclick: () => showLocation(r.name) }, r.name)),
    el('td', {}, String(r.copies)),
    el('td', {}, L.formatGbp(r.total)),
    el('td', {}, r.copies === 0 && state.locations.includes(r.name)
      ? el('button', { class: 'btn subtle small', onclick: () => removeLocation(r.name) }, 'Remove')
      : ''))));
}

/** One card in the "Gone up" or "Gone down" list. */
function changeRow(c) {
  const e = c.entry;
  const up = c.diffTotal > 0;
  const pct = c.percent === null ? '' : ` (${up ? '+' : '−'}${Math.abs(c.percent).toLocaleString('en-GB')}%)`;
  return el('button', { class: 'change-row', onclick: () => openEdit(e.id), title: e.name + ' · ' + e.setName },
    el('img', { class: 'change-img', src: e.localImage || '', alt: '' }),
    el('div', { class: 'change-text' },
      el('div', { class: 'tile-name' }, e.name),
      el('div', { class: 'tile-meta' }, `${L.GAMES[L.gameOf(e)]} · ${e.setName}` + (e.foil ? ' · ' + L.foilLabel(L.gameOf(e)) : '')),
      el('div', { class: 'tile-meta' }, `${L.formatGbp(c.oldGbp)} → ${L.formatGbp(c.newGbp)} each${pct}`)),
    el('div', { class: 'change-amount ' + (up ? 'up' : 'down') },
      L.formatChange(c.diffTotal),
      e.quantity > 1 ? el('div', { class: 'tile-meta' }, `for your ${e.quantity}`) : null));
}

function renderPriceChanges() {
  const ch = L.priceChanges(state.entries, state.rate, { minGbp: 0.1, limit: 10 });
  const any = ch.risers.length + ch.fallers.length > 0;
  show($('v-changes'), any);
  let text;
  if (!ch.compared) {
    text = state.entries.length
      ? 'Nothing to compare yet. Changes appear after the next price refresh.'
      : 'Add some cards to see how their prices change.';
  } else {
    const since = state.changesSince ? 'Since the refresh on ' + fmtDate(state.changesSince) : 'Since the last refresh';
    text = ch.change === 0
      ? `${since}, your collection's value hasn't changed.`
      : `${since}, your collection went ${ch.change > 0 ? 'up' : 'down'} ${L.formatGbp(Math.abs(ch.change))}.`;
    if (!any) text += ' No card changed by 10p or more.';
    text += ' Changes are measured in each card\'s own currency, so exchange-rate moves are left out.';
  }
  $('v-change-sum').textContent = text;
  $('v-risers').replaceChildren(...(ch.risers.length ? ch.risers.map(changeRow) : [el('p', { class: 'muted' }, 'No cards went up.')]));
  $('v-fallers').replaceChildren(...(ch.fallers.length ? ch.fallers.map(changeRow) : [el('p', { class: 'muted' }, 'No cards went down.')]));
}

function showLocation(name) {
  $('f-location').value = name;
  goTo('cards');
  renderCards();
}

async function removeLocation(name) {
  state = await call(api.removeLocation, name).catch(() => state);
  renderAll();
}

$('new-location-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const name = $('new-location').value.trim();
  if (!name) return;
  state = await call(api.addLocation, name).catch(() => state);
  $('new-location').value = '';
  renderAll();
});

// ---------- My binders: a shelf with one binder per game ----------

const BINDER_TAGLINES = {
  mtg: 'Magic: The Gathering',
  pokemon: 'Pokémon Trading Card Game',
  yugioh: 'Yu-Gi-Oh! Trading Card Game',
  lorcana: 'Disney Lorcana',
  onepiece: 'One Piece Card Game',
  swu: 'Star Wars: Unlimited',
  fab: 'Flesh and Blood TCG',
};
let openGame = null; // the game whose binder is open, or null for the shelf
let spreadIndex = 0;

function entriesOf(game) {
  return state.entries.filter((e) => L.gameOf(e) === game);
}

function binderCover(game) {
  const list = entriesOf(game);
  const totals = L.collectionTotals(list, state.rate);
  const star = L.mostValuable(list, state.rate, 1)[0] || list[0];
  return el('button', { class: 'binder-cover theme-' + game, onclick: () => openBinder(game), title: 'Open your ' + L.GAMES[game] + ' binder' },
    el('div', { class: 'cover-spine' }, el('span', { class: 'ring' }), el('span', { class: 'ring' }), el('span', { class: 'ring' })),
    el('div', { class: 'cover-body' },
      el('div', { class: 'cover-name' }, L.GAMES[game]),
      el('div', { class: 'cover-tagline' }, BINDER_TAGLINES[game]),
      el('div', { class: 'cover-window' },
        star && star.localImage ? el('img', { src: star.localImage, alt: '' }) : el('span', { class: 'cover-empty' }, list.length ? '' : 'Empty')),
      el('div', { class: 'cover-stats' },
        el('span', {}, `${totals.copies} card${totals.copies === 1 ? '' : 's'}`),
        el('span', { class: 'cover-value' }, list.length ? L.formatGbp(totals.total) : ''))));
}

function renderShelf() {
  $('binder-shelf').replaceChildren(...Object.keys(L.GAMES).map(binderCover));
}

/** Pockets per page and pages shown side by side: two 3×3 pages when there's room, one otherwise. */
function pagesShown() {
  return window.innerWidth >= 1150 ? 2 : 1;
}

function openBinder(game) {
  openGame = game;
  spreadIndex = 0;
  $('b-text').value = '';
  $('b-sort').value = 'set';
  goTo('binders');
  renderBinder();
}

function closeBinder() {
  openGame = null;
  renderBinder();
}

function renderBinderFilters() {
  const keepColour = $('b-colour').value;
  const colours = L.GAME_COLOURS[openGame];
  $('b-colour').replaceChildren(el('option', { value: '' }, openGame === 'mtg' ? 'All colours' : 'All types'),
    ...colours.options.map((o) => el('option', { value: o.value }, o.label)));
  $('b-colour').value = colours.options.some((o) => o.value === keepColour) ? keepColour : '';
  const keepLoc = $('b-location').value;
  const locs = [...new Set(entriesOf(openGame).map((e) => e.location || 'Unsorted'))].sort();
  $('b-location').replaceChildren(el('option', { value: '' }, 'All decks and binders'), ...locs.map((l) => el('option', { value: l }, l)));
  $('b-location').value = locs.includes(keepLoc) ? keepLoc : '';
}

function pocket(entry) {
  if (!entry) return el('div', { class: 'pocket empty-pocket' });
  const each = L.unitPriceGbp(entry, state.rate);
  return el('button', { class: 'pocket', onclick: () => openEdit(entry.id), title: entry.name + ' · ' + entry.setName },
    el('img', { class: 'pocket-card', src: entry.localImage || '', alt: entry.name, loading: 'lazy' }),
    entry.quantity > 1 ? el('span', { class: 'badge qty' }, '×' + entry.quantity) : null,
    entry.foil ? el('span', { class: 'badge foil' }, L.foilLabel(L.gameOf(entry))) : null,
    el('span', { class: 'pocket-price' + (each === null ? ' none' : '') }, L.formatGbp(each)));
}

function renderBinder() {
  const opened = !!openGame;
  show($('shelf'), !opened);
  show($('binder-open'), opened);
  if (!opened) {
    renderShelf();
    return;
  }
  const all = entriesOf(openGame);
  $('binder-open').className = 'binder-open theme-' + openGame;
  $('binder-name').textContent = 'My ' + L.GAMES[openGame] + ' binder';
  const totals = L.collectionTotals(all, state.rate);
  $('binder-stats').textContent = `${totals.copies} card${totals.copies === 1 ? '' : 's'} · worth ${L.formatGbp(totals.total)}` +
    (totals.unpriced ? ` · ${totals.unpriced} with no price` : '') + ' · prices updated ' + fmtDate(state.pricesUpdatedAt);
  renderBinderFilters();
  const list = L.filterEntries(all, state.rate, {
    text: $('b-text').value,
    colour: $('b-colour').value,
    location: $('b-location').value,
    sort: $('b-sort').value,
  });
  show($('binder-book'), list.length > 0);
  show($('binder-empty'), list.length === 0);
  $('binder-empty-text').textContent = all.length ? 'No cards in this binder match your search.' : `Your ${L.GAMES[openGame]} binder is empty.`;
  show($('btn-binder-add-empty'), all.length === 0);
  if (!list.length) return;
  const view = L.binderSpread(list, spreadIndex, 9, pagesShown());
  spreadIndex = view.spread;
  $('binder-spread').replaceChildren(...view.pages.map((pockets) => el('div', { class: 'binder-page' }, ...pockets.map(pocket))));
  $('b-page').textContent = view.first === view.last ? `Page ${view.first} of ${view.totalPages}` : `Pages ${view.first}–${view.last} of ${view.totalPages}`;
  $('b-prev').disabled = view.spread === 0;
  $('b-next').disabled = view.spread >= view.spreads - 1;
}

function turnPage(step) {
  spreadIndex += step;
  renderBinder();
}

$('btn-close-binder').addEventListener('click', closeBinder);
$('b-prev').addEventListener('click', () => turnPage(-1));
$('b-next').addEventListener('click', () => turnPage(1));
for (const id of ['b-text', 'b-colour', 'b-location', 'b-sort']) {
  $(id).addEventListener('input', () => {
    spreadIndex = 0;
    renderBinder();
  });
}
function addToOpenBinder() {
  setAddGame(openGame);
  goTo('add');
}
$('btn-binder-add').addEventListener('click', addToOpenBinder);
$('btn-binder-add-empty').addEventListener('click', addToOpenBinder);
// Arrow keys turn the pages, like flicking through the binder.
document.addEventListener('keydown', (ev) => {
  if (!openGame || $('view-binders').classList.contains('hidden') || document.querySelector('dialog[open]')) return;
  if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
  if (ev.key === 'ArrowRight' && !$('b-next').disabled) turnPage(1);
  if (ev.key === 'ArrowLeft' && !$('b-prev').disabled) turnPage(-1);
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => openGame && renderBinder(), 150);
});

// ---------- Shop: find a card, open a shop's search in the browser, keep a wishlist ----------

let shopGame = L.gameOf({ game: localStorage.getItem('shopGame') });
let shopPrintings = []; // printings found by the last search
let shopSeq = 0;

/** Buttons that open each shop's search for this card in the web browser. */
function shopButtons(card) {
  return L.shopLinks(card).map((s) => el('button', {
    type: 'button',
    class: 'btn small shop-btn shop-' + s.id,
    title: 'Search ' + s.label + ' for this card (opens your web browser)',
    onclick: () => call(api.openShop, s.url).catch(() => {}),
  }, s.label + ' ↗'));
}

function estimateText(card) {
  const normal = card.hasNonFoil === false ? null : L.unitPriceGbp({ ...card, foil: false }, state.rate);
  const foil = card.hasFoil ? L.unitPriceGbp({ ...card, foil: true }, state.rate) : null;
  const bits = [];
  if (normal !== null) bits.push('Estimate ' + L.formatGbp(normal));
  if (foil !== null) bits.push(L.foilLabel(L.gameOf(card)) + ' ' + L.formatGbp(foil));
  return bits.length ? bits.join(' · ') : 'No price';
}

function ownedNote(card) {
  const n = L.ownedCount(state.entries, card);
  return n ? el('div', { class: 'owned' }, `You have ${n}`) : null;
}

/** Pokémon search results only have short details: load the price and foil versions of one. */
async function fullPrinting(card) {
  if (!card.brief) return card;
  const full = await call(api.details, card.pokemonId);
  if (!full) throw new Error('not found');
  const i = shopPrintings.indexOf(card);
  if (i >= 0) shopPrintings[i] = full;
  return full;
}

function searchTile(card) {
  const foilBox = el('input', { type: 'checkbox' });
  const foilLabel = card.hasFoil && card.hasNonFoil !== false
    ? el('label', { class: 'check small' }, foilBox, ' ' + L.foilLabel(L.gameOf(card)))
    : null;
  const priceLine = card.brief
    ? el('button', { type: 'button', class: 'btn subtle small', onclick: () => showPriceOf(card) }, 'Show price')
    : el('div', { class: 'tile-price' + (estimateText(card) === 'No price' ? ' none' : '') }, estimateText(card));
  return el('div', { class: 'shop-tile' },
    el('img', { class: 'card-image', src: card.imageUrl || '', alt: card.name, loading: 'lazy' }),
    el('div', { class: 'tile-name' }, card.name),
    el('div', { class: 'tile-meta' }, [card.setName, numberText(card), card.rarity].filter(Boolean).join(' · ')),
    priceLine,
    ownedNote(card),
    el('div', { class: 'shop-buttons' }, ...shopButtons(card)),
    el('div', { class: 'row tight' },
      foilLabel,
      el('button', { type: 'button', class: 'btn primary small', onclick: () => addWish(card, card.hasFoil && card.hasNonFoil === false ? true : foilBox.checked) }, 'Add to wishlist')));
}

async function showPriceOf(card) {
  try {
    await fullPrinting(card);
    renderShopResults();
  } catch {
    /* message shown */
  }
}

function renderShopResults() {
  $('shop-results').replaceChildren(...shopPrintings.map(searchTile));
}

async function shopSearch(name, fuzzy) {
  const mine = ++shopSeq;
  $('shop-status').textContent = 'Looking up ' + name + '…';
  $('shop-results').replaceChildren();
  try {
    let exact = name;
    if (fuzzy) {
      const card = await call(api.named, name, shopGame);
      if (!card) {
        if (mine === shopSeq) $('shop-status').textContent = `I couldn't find a ${L.GAMES[shopGame]} card called "${name}". Check the spelling or pick from the list.`;
        return;
      }
      exact = card.name;
    }
    const printings = await call(api.printings, exact, shopGame);
    if (mine !== shopSeq) return;
    shopPrintings = printings;
    $('shop-status').textContent = printings.length
      ? `${printings.length} printing${printings.length === 1 ? '' : 's'} of ${exact}. Pick the one you want.`
      : 'No printings found for ' + exact + '.';
    renderShopResults();
  } catch {
    if (mine === shopSeq) $('shop-status').textContent = '';
  }
}

async function addWish(card, foil) {
  try {
    const full = await fullPrinting(card);
    state = await call(api.wishAdd, { ...full, foil: !!foil, quantity: 1 });
    renderAll();
    message(`Added ${full.name} to your wishlist.`, 'ok');
  } catch {
    /* message shown */
  }
}

function wishTile(w) {
  const each = L.unitPriceGbp(w, state.rate);
  const qty = el('input', { type: 'number', min: '1', max: '999', value: String(w.quantity), class: 'qty-input', 'aria-label': 'How many you want' });
  qty.addEventListener('change', async () => {
    state = await call(api.wishUpdate, w.id, { quantity: Number(qty.value) || 1 }).catch(() => state);
    renderAll();
  });
  return el('div', { class: 'shop-tile' },
    el('img', { class: 'card-image', src: w.localImage || w.imageUrl || '', alt: w.name, loading: 'lazy' }),
    el('div', { class: 'tile-name' }, w.name),
    el('div', { class: 'tile-meta' }, [L.GAMES[L.gameOf(w)], w.setName, numberText(w), w.foil ? L.foilLabel(L.gameOf(w)) : ''].filter(Boolean).join(' · ')),
    el('div', { class: 'tile-price' + (each === null ? ' none' : '') },
      each === null ? 'No price' : L.formatGbp(each) + ' each' + (w.quantity > 1 ? ' · ' + L.formatGbp(L.totalPriceGbp(w, state.rate)) : '')),
    ownedNote(w),
    el('div', { class: 'shop-buttons' }, ...shopButtons(w)),
    el('div', { class: 'row tight' },
      el('label', { class: 'small' }, 'Want ', qty),
      el('button', { type: 'button', class: 'btn subtle small', onclick: () => removeWish(w) }, 'Remove')));
}

async function removeWish(w) {
  state = await call(api.wishRemove, w.id).catch(() => state);
  renderAll();
}

function renderWishlist() {
  const list = state.wishlist || [];
  const totals = L.collectionTotals(list, state.rate);
  $('wish-count').textContent = totals.copies ? '(' + totals.copies + ')' : '';
  $('wish-total').textContent = L.formatGbp(totals.total);
  $('wish-sub').textContent = `${totals.copies} card${totals.copies === 1 ? '' : 's'} wanted` +
    (totals.unpriced ? ` · ${totals.unpriced} with no price` : '') + ' · prices updated ' + fmtDate(state.pricesUpdatedAt);
  $('wish-list').replaceChildren(...list.map(wishTile));
  show($('wish-empty'), list.length === 0);
  // Search results show "You have N", which changes as you add cards.
  if (shopPrintings.length && !$('view-shop').classList.contains('hidden')) renderShopResults();
}

function setShopGame(game) {
  shopGame = L.gameOf({ game });
  localStorage.setItem('shopGame', shopGame);
  for (const b of document.querySelectorAll('.shop-game')) {
    const on = b.dataset.game === shopGame;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  $('shop-input').placeholder = EXAMPLES[shopGame];
}
document.querySelectorAll('.shop-game').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.game === shopGame) return;
  setShopGame(b.dataset.game);
  shopSeq++;
  shopPrintings = [];
  $('shop-input').value = '';
  $('shop-status').textContent = '';
  renderShopResults();
  showShopPart('search');
  $('shop-input').focus();
}));
setShopGame(shopGame);

function showShopPart(part) {
  show($('shop-search'), part === 'search');
  show($('shop-wish'), part === 'wish');
  $('shop-show-search').classList.toggle('active', part === 'search');
  $('shop-show-wish').classList.toggle('active', part === 'wish');
}
$('shop-show-search').addEventListener('click', () => showShopPart('search'));
$('shop-show-wish').addEventListener('click', () => showShopPart('wish'));

function renderAll() {
  bothGamesCache = gamesInCollection().length > 1;
  renderPriceBar();
  renderBinder();
  renderFilters();
  renderCards();
  renderValues();
  renderWishlist();
}

// ---------- Adding cards ----------

// One "job" per card being added: from typing, from the camera or from one uploaded photo.
let queue = []; // photos still waiting: { file } or { dataUrl }
let queueTotal = 0;
let current = null; // { photoDataUrl, result, printings, chosen }

function showAddPanel(name) {
  for (const p of ['type', 'camera', 'working', 'confirm']) show($('panel-' + p), p === name);
}

function resetAdd() {
  queue = [];
  queueTotal = 0;
  current = null;
  cameraMode = false;
  stopCamera();
  showAddPanel(null);
}

$('btn-cancel-add').addEventListener('click', resetAdd);

// --- Which game: Magic or Pokémon ---

let addGame = L.gameOf({ game: localStorage.getItem('addGame') });

function setAddGame(game, keepPanel) {
  addGame = L.gameOf({ game });
  localStorage.setItem('addGame', addGame);
  for (const b of document.querySelectorAll('.game-option:not(.shop-game)')) {
    const on = b.dataset.game === addGame;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  const example = EXAMPLES[addGame];
  $('type-input').placeholder = example;
  $('retry-input').placeholder = example;
  if (!keepPanel) {
    const typing = !$('panel-type').classList.contains('hidden');
    resetAdd();
    if (typing) {
      showAddPanel('type');
      $('type-input').value = '';
      $('type-input').focus();
    }
  }
}
document.querySelectorAll('.game-option:not(.shop-game)').forEach((b) => b.addEventListener('click', () => setAddGame(b.dataset.game)));
setAddGame(addGame, true);

// --- Type the name ---

$('choose-type').addEventListener('click', () => {
  resetAdd();
  showAddPanel('type');
  $('type-input').value = '';
  $('type-input').focus();
});

function wireAutocomplete(input, list, onPick, gameOfList = () => addGame) {
  let timer;
  let seq = 0;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (text.length < 2) return show(list, false);
    // Wait until typing pauses so we don't ask Scryfall on every key press.
    timer = setTimeout(async () => {
      const mine = ++seq;
      const names = await call(api.autocomplete, text, gameOfList()).catch(() => []);
      if (mine !== seq) return;
      list.replaceChildren(...names.slice(0, 12).map((n) => el('li', { onclick: () => { show(list, false); onPick(n); } }, n)));
      show(list, names.length > 0);
    }, 300);
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && input.value.trim()) {
      ev.preventDefault();
      clearTimeout(timer);
      show(list, false);
      onPick(input.value.trim(), true);
    }
  });
}

async function pickByName(name, fuzzy) {
  showAddPanel('working');
  $('working-text').textContent = 'Looking up ' + name + '…';
  try {
    const card = fuzzy ? await call(api.named, name, addGame) : null;
    if (fuzzy && !card) {
      message(`I couldn't find a ${L.GAMES[addGame]} card called "${name}". Check the spelling or pick from the list.`, 'error');
      showAddPanel('type');
      return;
    }
    const exactName = card ? card.name : name;
    await chooseCard(exactName, null, { confidence: 'typed', read: null, candidates: [] });
  } catch {
    showAddPanel('type');
  }
}

wireAutocomplete($('type-input'), $('type-suggestions'), (n, typed) => pickByName(n, typed));
wireAutocomplete($('retry-input'), $('retry-suggestions'), (n, typed) => pickByName(n, typed));
wireAutocomplete($('shop-input'), $('shop-suggestions'), (n, typed) => shopSearch(n, typed), () => shopGame);

// --- Upload photos ---

$('choose-upload').addEventListener('click', () => {
  resetAdd();
  $('file-input').value = '';
  $('file-input').click();
});

$('file-input').addEventListener('change', () => {
  const files = [...$('file-input').files];
  if (!files.length) return;
  queue = files.map((file) => ({ file }));
  queueTotal = files.length;
  nextPhoto();
});

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

async function nextPhoto() {
  const job = queue.shift();
  if (!job) {
    if (cameraMode) {
      // Ready for the next card straight away.
      resetAdd();
      showAddPanel('camera');
      startCamera(lastCameraId);
      return;
    }
    if (queueTotal > 1) message('All photos done.', 'ok');
    resetAdd();
    // Back to the binder you were adding to, or to all cards.
    goTo(openGame ? 'binders' : 'cards');
    return;
  }
  try {
    const dataUrl = job.dataUrl || (await readFileAsDataUrl(job.file));
    await identifyPhoto(dataUrl, !!job.dataUrl);
  } catch (err) {
    message('Could not open that photo: ' + err.message, 'error');
    nextPhoto();
  }
}

// --- Camera ---

let stream = null;
let cameraMode = false;
let lastCameraId = null;

async function startCamera(deviceId) {
  stopCamera();
  cameraMode = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (err) {
    message("Couldn't start the camera. Check it's plugged in and not used by another program.", 'error');
    showAddPanel(null);
    return;
  }
  $('camera-video').srcObject = stream;
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const active = stream.getVideoTracks()[0].getSettings().deviceId;
  lastCameraId = active || null;
  fillSelect($('camera-select'), cams.map((c, i) => ({ value: c.deviceId, label: c.label || 'Camera ' + (i + 1) })), active);
  show($('camera-select'), cams.length > 1);
}

function stopCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  const v = $('camera-video');
  if (v) v.srcObject = null;
}

$('choose-camera').addEventListener('click', () => {
  resetAdd();
  showAddPanel('camera');
  startCamera();
});
$('camera-select').addEventListener('change', () => startCamera($('camera-select').value));
$('btn-camera-stop').addEventListener('click', resetAdd);

$('btn-snap').addEventListener('click', () => {
  const v = $('camera-video');
  if (!v.videoWidth) return;
  // Keep only what's inside the on-screen card outline (same maths as the CSS outline).
  const vw = v.videoWidth;
  const vh = v.videoHeight;
  const h = vh * 0.9;
  const w = h * (63 / 88);
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  c.getContext('2d').drawImage(v, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL('image/jpeg', 0.92);
  stopCamera();
  queue = [{ dataUrl, fromCamera: true }];
  queueTotal = 1;
  nextPhoto();
});

// --- Reading a photo ---

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('not a picture this app can read'));
    img.src = src;
  });
}

/** Cut a strip out of the photo, enlarge it, make it black and white with strong contrast. */
function strip(img, x, y, w, h, targetWidth) {
  const sx = img.naturalWidth * x;
  const sy = img.naturalHeight * y;
  const sw = img.naturalWidth * w;
  const sh = img.naturalHeight * h;
  const scale = Math.min(4, targetWidth / sw);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height);
  const d = px.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const g = ((d[i] - min) * 255) / range;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(px, 0, 0);
  return c.toDataURL('image/png');
}

/** Smaller copy of the photo to keep on this computer. */
function shrink(img, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

async function identifyPhoto(dataUrl) {
  goTo('add');
  showAddPanel('working');
  const n = queueTotal - queue.length;
  $('working-text').textContent = queueTotal > 1 ? `Reading photo ${n} of ${queueTotal}…` : 'Reading the card…';
  const img = await loadImage(dataUrl);
  const game = addGame;
  // Where to look on each kind of card: [left, top, width, height] as parts of the photo.
  const AREAS = {
    // Magic: name line at the top; set code and number bottom left.
    mtg: { top: [0.03, 0.025, 0.94, 0.11], bottom: [0.0, 0.88, 0.62, 0.12] },
    // Pokémon: name at the top (Trainer names sit a little lower); "136/189" along the bottom.
    pokemon: { top: [0.03, 0.02, 0.94, 0.16], bottom: [0.0, 0.88, 1.0, 0.12] },
    // Yu-Gi-Oh!: name in the top bar; set code like "LOB-EN005" just under the picture on the right.
    yugioh: { top: [0.04, 0.025, 0.8, 0.09], bottom: [0.4, 0.68, 0.58, 0.1] },
    // Lorcana: character name below the picture; "12/204 • EN • 1" bottom left.
    lorcana: { top: [0.04, 0.5, 0.92, 0.17], bottom: [0.0, 0.9, 0.62, 0.1] },
    // One Piece: name in the lower band; code like "OP01-016" bottom right.
    onepiece: { top: [0.08, 0.8, 0.84, 0.09], bottom: [0.55, 0.9, 0.45, 0.1] },
    // Star Wars Unlimited: name at the top; "SOR • 005/252" along the bottom.
    swu: { top: [0.08, 0.02, 0.84, 0.12], bottom: [0.0, 0.9, 1.0, 0.1] },
    // Flesh and Blood: name at the top; code like "WTR001" at the bottom.
    fab: { top: [0.12, 0.03, 0.76, 0.09], bottom: [0.0, 0.9, 1.0, 0.1] },
  };
  const area = AREAS[game] || AREAS.mtg;
  const images = {
    top: strip(img, ...area.top, 1600),
    bottom: strip(img, ...area.bottom, 1600),
    full: shrink(img, 2000),
  };
  const photo = shrink(img, 1600);
  let result;
  try {
    result = await call(api.identify, images, game);
  } catch {
    result = { read: { name: '', set: '', number: '' }, confidence: 'none', best: null, candidates: [] };
  }
  current = { photoDataUrl: photo, result };
  if (result.confidence === 'high') {
    await chooseCard(result.best.name, printingId(result.best), result);
  } else {
    showResultScreen(result);
  }
}

function describeRead(read) {
  if (!read) return '';
  const bits = [];
  if (read.name) bits.push(`name "${read.name}"`);
  if (read.code) bits.push(`card code ${read.code}`);
  if (read.set) bits.push(`set ${read.set}`);
  if (read.number) bits.push(`number ${read.number}${read.total ? '/' + read.total : ''}`);
  return bits.length ? 'From the photo I read: ' + bits.join(', ') + '.' : "I couldn't read any text on the photo.";
}

function updateQueueInfo() {
  const n = queueTotal - queue.length;
  $('queue-info').textContent = queueTotal > 1 ? `Photo ${n} of ${queueTotal}` : '';
  show($('btn-skip'), queueTotal > 0);
  show($('confirm-photo-wrap'), !!(current && current.photoDataUrl));
  $('confirm-photo').src = (current && current.photoDataUrl) || '';
}

/** Low confidence or nothing found: show a few possible cards, or ask for the name. */
function showResultScreen(result) {
  showAddPanel('confirm');
  updateQueueInfo();
  show($('card-form'), false);
  $('confirm-read').textContent = describeRead(result.read);
  $('confirm-image').src = '';
  show($('confirm-image'), false);
  const cands = result.candidates || [];
  if (cands.length) {
    $('confirm-title').textContent = "I'm not sure which card this is. Which one is it?";
    $('candidates').replaceChildren(...cands.map((c) => el('button', { class: 'candidate', onclick: () => chooseCard(c.name, printingId(c), result) },
      el('img', { class: 'card-image', src: c.imageUrl, alt: c.name }),
      el('div', { class: 'tile-name' }, c.name),
      // Matches can be the same name from different sets, so say which.
      L.gameOf(c) !== 'mtg' ? el('div', { class: 'tile-meta' }, c.setName + ' · ' + numberText(c)) : null)));
    show($('candidates'), true);
    show($('not-found'), true);
    $('retry-input').value = '';
  } else {
    $('confirm-title').textContent = "I couldn't recognise this card.";
    show($('candidates'), false);
    show($('not-found'), true);
    $('retry-input').value = (result.read && result.read.name) || '';
  }
}

/** A card name has been chosen: load its printings and show the form to confirm. */
async function chooseCard(name, preferId, result) {
  showAddPanel('working');
  $('working-text').textContent = 'Finding every printing of ' + name + '…';
  const game = (result && result.best && L.gameOf(result.best)) || addGame;
  let printings;
  try {
    printings = await call(api.printings, name, game);
    // Use the full details we already have from the photo match instead of looking them up again.
    const known = new Map(((result && result.candidates) || []).map((c) => [printingId(c), c]));
    printings = printings.map((p) => (p.brief && known.has(printingId(p)) ? known.get(printingId(p)) : p));
  } catch {
    if (result && result.confidence !== 'typed') showResultScreen(result);
    else showAddPanel('type');
    return;
  }
  if (!printings.length) {
    message('No printings found for ' + name, 'error');
    showAddPanel('type');
    return;
  }
  if (!current) current = { photoDataUrl: null, result };
  current.result = result;
  current.printings = printings;
  const chosen = printings.find((p) => printingId(p) === preferId) || printings[0];
  showConfirm(chosen);
}

function printingLabel(p) {
  const each = p.brief ? null : L.unitPriceGbp({ ...p, foil: false }, state.rate);
  const price = each !== null ? ' · ' + L.formatGbp(each) : '';
  if (L.CODE_NUMBER_GAMES.includes(L.gameOf(p))) return `${p.setName} · ${numberText(p)}${p.rarity ? ' · ' + p.rarity : ''}${price}`;
  if (L.gameOf(p) === 'swu') return `${p.setName} ${numberText(p)}${p.rarity ? ' · ' + p.rarity : ''}${price}`;
  return `${p.setName} (${p.set}) ${numberText(p)}${price}`;
}

function showConfirm(chosen) {
  showAddPanel('confirm');
  updateQueueInfo();
  const result = current.result || {};
  const fromPhoto = result.confidence && result.confidence !== 'typed';
  $('confirm-title').textContent = fromPhoto
    ? result.confidence === 'high' ? 'Is this your card?' : 'Check this is your card'
    : 'Check the details and save';
  $('confirm-read').textContent = fromPhoto ? describeRead(result.read) + ' Choose a different printing below if it doesn\'t match.' : 'Pick the exact printing (set and number) of your card.';
  // Keep the other possibilities visible if we weren't sure.
  show($('candidates'), fromPhoto && result.confidence !== 'high' && (result.candidates || []).length > 1);
  show($('not-found'), false);
  show($('card-form'), true);
  show($('confirm-image'), true);

  fillSelect($('c-printing'), current.printings.map((p) => ({ value: printingId(p), label: printingLabel(p) })), printingId(chosen));
  $('c-foil-label').textContent = L.foilLabel(L.gameOf(chosen));
  $('c-quantity').value = 1;
  fillSelect($('c-condition'), L.CONDITIONS, L.CONDITIONS[0]);
  fillSelect($('c-language'), L.LANGUAGES, 'English');
  const lastLocation = localStorage.getItem('lastLocation');
  fillSelect($('c-location'), locationOptions(), state.locations.includes(lastLocation) ? lastLocation : state.locations[0]);
  $('c-foil').checked = false;
  applyPrinting();
}

function selectedPrinting() {
  return current.printings.find((p) => printingId(p) === $('c-printing').value);
}

function saveButton() {
  return $('card-form').querySelector('button[type=submit]');
}

let detailsSeq = 0;

async function applyPrinting() {
  let p = selectedPrinting();
  if (!p) return;
  $('confirm-image').src = p.imageUrlLarge || p.imageUrl;
  $('confirm-image').alt = p.name;
  saveButton().disabled = false;
  if (p.brief) {
    // Pokémon printings list only has short details: fetch the price and foil versions for this one.
    const mine = ++detailsSeq;
    saveButton().disabled = true;
    $('c-price').textContent = 'Looking up the price…';
    let full = null;
    try {
      full = await call(api.details, p.pokemonId);
    } catch {
      /* message shown */
    }
    if (mine !== detailsSeq || selectedPrinting() !== p) return;
    if (!full) {
      $('c-price').textContent = "Couldn't load this printing. Check your internet connection, then pick it again.";
      return;
    }
    current.printings[current.printings.indexOf(p)] = full;
    p = full;
    const opt = [...$('c-printing').options].find((o) => o.value === printingId(p));
    if (opt) opt.textContent = printingLabel(p);
    if (p.imageUrlLarge) $('confirm-image').src = p.imageUrlLarge;
    saveButton().disabled = false;
  }
  const foil = $('c-foil');
  if (!p.hasFoil) foil.checked = false;
  if (!p.hasNonFoil && p.hasFoil) foil.checked = true;
  foil.disabled = !p.hasFoil || !p.hasNonFoil;
  updatePricePreview();
}

function updatePricePreview() {
  const p = selectedPrinting();
  if (!p || p.brief) return;
  const draft = { ...p, foil: $('c-foil').checked, quantity: Number($('c-quantity').value) || 1 };
  const each = L.unitPriceGbp(draft, state.rate);
  const foilWord = L.foilLabel(L.gameOf(p)).toLowerCase();
  $('c-price').textContent = each === null
    ? 'No price' + (draft.foil ? ` for the ${foilWord} version` : '')
    : `Estimated value: ${L.formatGbp(each)} each${draft.foil ? ` (${foilWord} price)` : ''}`;
}

$('c-printing').addEventListener('change', applyPrinting);
$('c-foil').addEventListener('change', updatePricePreview);
$('c-quantity').addEventListener('input', updatePricePreview);
watchNewLocation($('c-location'));

$('btn-wrong').addEventListener('click', () => {
  const r = current && current.result;
  if (r && r.confidence && r.confidence !== 'typed') {
    showResultScreen({ ...r, candidates: r.candidates || [] });
    $('confirm-title').textContent = (r.candidates || []).length ? 'Pick the right card, or type its name' : 'Type the name of the card';
  } else {
    showAddPanel('type');
    $('type-input').focus();
  }
});

$('btn-skip').addEventListener('click', () => {
  current = null;
  nextPhoto();
});

$('card-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const p = selectedPrinting();
  if (!p || p.brief) return;
  const location = $('c-location').value === NEW_LOCATION ? state.locations[0] : $('c-location').value;
  const draft = {
    ...p,
    quantity: Math.max(1, Number($('c-quantity').value) || 1),
    foil: $('c-foil').checked,
    condition: $('c-condition').value,
    language: $('c-language').value,
    location,
  };
  localStorage.setItem('lastLocation', location);
  try {
    const dup = await call(api.findDuplicate, draft);
    let increaseId = null;
    if (dup) {
      $('d-image').src = dup.localImage || p.imageUrl;
      $('d-text').textContent =
        `You already have ${dup.quantity} × ${dup.name} (${dup.setName}, ${dup.condition}, ${dup.language}${dup.foil ? ', ' + L.foilLabel(L.gameOf(dup)).toLowerCase() : ''}) in ${dup.location}. ` +
        `Add ${draft.quantity} more to make ${dup.quantity + draft.quantity}?`;
      const answer = await new Promise((resolve) => {
        const d = $('dup-dialog');
        d.returnValue = '';
        d.onclose = () => resolve(d.returnValue);
        d.showModal();
      });
      if (answer !== 'increase') return;
      increaseId = dup.id;
    }
    if (current && current.photoDataUrl && !increaseId) draft.photoFile = await call(api.savePhoto, current.photoDataUrl);
    state = await call(api.add, draft, increaseId);
    renderAll();
    message(increaseId ? `Added ${draft.quantity} more ${draft.name}.` : `Saved ${draft.name}.`, 'ok');
    current = null;
    if (queueTotal > 0) nextPhoto();
    else {
      showAddPanel('type');
      $('type-input').value = '';
      $('type-input').focus();
    }
  } catch {
    /* message shown */
  }
});

// ---------- Start ----------

async function load() {
  try {
    state = await call(api.getState);
  } catch {
    /* keep defaults */
  }
  renderAll();
}

api.onStateChanged(load);
load();
