/* global Logic */
'use strict';

const api = window.binder;
const L = Logic;
const $ = (id) => document.getElementById(id);

let state = { entries: [], locations: ['Binder'], rate: L.DEFAULT_EUR_TO_GBP, rateIsDefault: true };
const NEW_LOCATION = '__new__';

/** The id of a printing, whichever game it's from. */
function printingId(p) {
  return L.gameOf(p) === 'pokemon' ? p.pokemonId : p.scryfallId;
}

/** "136/189" for Pokémon cards when we know the set size, otherwise just the number. */
function numberText(e) {
  return e.collectorNumber + (L.gameOf(e) === 'pokemon' && e.setTotal ? '/' + e.setTotal : '');
}

function hasBothGames() {
  const games = new Set(state.entries.map(L.gameOf));
  return games.size > 1;
}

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
  for (const v of ['cards', 'add', 'values']) show($('view-' + v), v === view);
  if (view !== 'add') stopCamera();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => goTo(t.dataset.view)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => goTo(b.dataset.goto)));

// ---------- Prices bar ----------

function renderPriceBar() {
  const totals = L.collectionTotals(state.entries, state.rate);
  $('top-total').textContent = L.formatGbp(totals.total);
  $('price-note').textContent =
    'Prices are estimates in euros (Magic from Scryfall, Pokémon from Cardmarket via TCGdex), converted to pounds at €1 = £' + state.rate.toFixed(4) +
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
    message('Prices updated.', 'ok');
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

/** Colours for Magic, types for Pokémon; both when showing both games. */
function renderColourOptions() {
  const game = $('f-game').value;
  const before = $('f-colour').value;
  const mtg = ['White', 'Blue', 'Black', 'Red', 'Green', 'Multicolour', 'Colourless'].map((c) => el('option', { value: c }, c));
  const pk = [...L.POKEMON_TYPES.map((t) => el('option', { value: 'pokemon:' + t }, t)), el('option', { value: 'pokemon:none' }, 'No type (Trainers and Energy)')];
  const first = el('option', { value: '' }, game === 'mtg' ? 'All colours' : game === 'pokemon' ? 'All types' : 'All colours and types');
  if (game === 'mtg') $('f-colour').replaceChildren(first, ...mtg);
  else if (game === 'pokemon') $('f-colour').replaceChildren(first, ...pk);
  else $('f-colour').replaceChildren(first, el('optgroup', { label: 'Magic colours' }, ...mtg), el('optgroup', { label: 'Pokémon types' }, ...pk));
  $('f-colour').value = [...$('f-colour').querySelectorAll('option')].some((o) => o.value === before) ? before : '';
}
$('f-game').addEventListener('input', renderColourOptions);
renderColourOptions();

function renderFilters() {
  const keep = (id) => $(id).value;
  const game = $('f-game').value;
  const forGame = state.entries.filter((e) => !game || L.gameOf(e) === game);
  const sets = [...new Map(forGame.map((e) => [e.set, e.setName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const s = keep('f-set');
  fillSelect($('f-set'), [{ value: '', label: 'All sets' }, ...sets.map(([code, name]) => ({ value: code, label: name + ' (' + code + ')' }))]);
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
    el('div', { class: 'tile-meta' }, entry.setName + ' · #' + numberText(entry)),
    el('div', { class: 'tile-meta' }, entry.location || 'Unsorted'),
    el('div', { class: 'tile-price' + (L.unitPriceGbp(entry, state.rate) === null ? ' none' : '') }, priceLine(entry)));
}

function renderCards() {
  const list = L.filterEntries(state.entries, state.rate, {
    text: $('f-text').value,
    game: $('f-game').value,
    colour: $('f-colour').value,
    set: $('f-set').value,
    location: $('f-location').value,
    sort: $('f-sort').value,
  });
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
  $('e-printing').textContent = `${L.GAMES[game]} · ${e.setName} (${e.set}) · #${numberText(e)}` + (e.rarity ? ` · ${e.rarity}` : '');
  $('e-price').textContent = (e.foil ? L.foilLabel(game) + ' price: ' : 'Price: ') + priceLine(e) + ' · updated ' + fmtDate(e.priceUpdatedAt);
  $('e-quantity').value = e.quantity;
  $('e-foil').checked = !!e.foil;
  $('e-foil-label').textContent = L.foilLabel(game);
  show($('e-scryfall'), game === 'mtg' && !!e.scryfallUri);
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

$('e-scryfall').addEventListener('click', () => {
  const e = state.entries.find((x) => x.id === editingId);
  if (e && e.scryfallUri) api.openScryfall(e.scryfallUri);
});

// ---------- Values ----------

function renderValues() {
  const totals = L.collectionTotals(state.entries, state.rate);
  $('v-total').textContent = L.formatGbp(totals.total);
  const perGame = hasBothGames()
    ? ' · ' + Object.keys(L.GAMES).map((g) => `${L.GAMES[g]} ${L.formatGbp(L.collectionTotals(state.entries.filter((e) => L.gameOf(e) === g), state.rate).total)}`).join(' · ')
    : '';
  $('v-sub').textContent = `${totals.copies} cards` + perGame + (totals.unpriced ? ` · ${totals.unpriced} with no price` : '') + ' · prices updated ' + fmtDate(state.pricesUpdatedAt);
  const top = L.mostValuable(state.entries, state.rate, 10);
  $('v-top').replaceChildren(...(top.length ? top.map((e) => el('button', { class: 'top-card', onclick: () => openEdit(e.id) },
    el('img', { class: 'card-image', src: e.localImage || '', alt: e.name }),
    el('div', { class: 'tile-name' }, e.name),
    el('div', { class: 'tile-price' }, L.formatGbp(L.unitPriceGbp(e, state.rate)) + (e.foil ? ' (' + L.foilLabel(L.gameOf(e)).toLowerCase() + ')' : '')))) : [el('p', { class: 'muted' }, 'No priced cards yet.')]));
  const rows = L.valueByLocation(state.entries, state.rate, state.locations);
  $('v-locations').replaceChildren(...rows.map((r) => el('tr', {},
    el('td', {}, el('button', { class: 'link', onclick: () => showLocation(r.name) }, r.name)),
    el('td', {}, String(r.copies)),
    el('td', {}, L.formatGbp(r.total)),
    el('td', {}, r.copies === 0 && state.locations.includes(r.name)
      ? el('button', { class: 'btn subtle small', onclick: () => removeLocation(r.name) }, 'Remove')
      : ''))));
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

function renderAll() {
  renderPriceBar();
  renderFilters();
  renderCards();
  renderValues();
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

let addGame = localStorage.getItem('addGame') === 'pokemon' ? 'pokemon' : 'mtg';

function setAddGame(game, keepPanel) {
  addGame = game === 'pokemon' ? 'pokemon' : 'mtg';
  localStorage.setItem('addGame', addGame);
  for (const b of document.querySelectorAll('.game-option')) {
    const on = b.dataset.game === addGame;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  const example = addGame === 'pokemon' ? 'e.g. Pikachu' : 'e.g. Lightning Bolt';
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
document.querySelectorAll('.game-option').forEach((b) => b.addEventListener('click', () => setAddGame(b.dataset.game)));
setAddGame(addGame, true);

// --- Type the name ---

$('choose-type').addEventListener('click', () => {
  resetAdd();
  showAddPanel('type');
  $('type-input').value = '';
  $('type-input').focus();
});

function wireAutocomplete(input, list, onPick) {
  let timer;
  let seq = 0;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (text.length < 2) return show(list, false);
    // Wait until typing pauses so we don't ask Scryfall on every key press.
    timer = setTimeout(async () => {
      const mine = ++seq;
      const names = await call(api.autocomplete, text, addGame).catch(() => []);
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
    goTo('cards');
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
  const images = game === 'pokemon'
    ? {
        // Pokémon: name at the top (Trainer names sit a little lower), number like "136/189" along the bottom.
        top: strip(img, 0.03, 0.02, 0.94, 0.16, 1600),
        bottom: strip(img, 0.0, 0.88, 1.0, 0.12, 1800),
        full: shrink(img, 2000),
      }
    : {
        top: strip(img, 0.03, 0.025, 0.94, 0.11, 1600), // name line
        bottom: strip(img, 0.0, 0.88, 0.62, 0.12, 1400), // set code and collector number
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
      // Pokémon matches can be the same name from different sets, so say which.
      L.gameOf(c) === 'pokemon' ? el('div', { class: 'tile-meta' }, c.setName + ' · #' + numberText(c)) : null)));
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
  const price = p.priceEur ? ' · ' + L.formatGbp(L.unitPriceGbp({ priceEur: p.priceEur }, state.rate)) : '';
  return `${p.setName} (${p.set}) #${numberText(p)}${price}`;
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
