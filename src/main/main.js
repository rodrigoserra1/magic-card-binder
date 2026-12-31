'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, session, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const L = require('../shared/logic.js');
const scryfall = require('./scryfall.js');
const pokemon = require('./pokemon.js');
const yugioh = require('./yugioh.js');
const lorcana = require('./lorcana.js');
const onepiece = require('./onepiece.js');
const swu = require('./swu.js');
const fab = require('./fab.js');
const ocr = require('./ocr.js');
const { Store } = require('./store.js');

const APP_NAME = 'Binder Shelf';
// The app was first called "Magic Card Binder". Its data folder keeps that name for good,
// so the collection, photos and settings saved by every earlier version are still found.
const DATA_FOLDER = 'Magic Card Binder';
app.setName(APP_NAME);
app.setPath('userData', path.join(app.getPath('appData'), DATA_FOLDER));
if (process.platform === 'win32') app.setAppUserModelId('BinderShelf');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let store;
let win;
const DAY = 24 * 60 * 60 * 1000;

// ---------- Window ----------

function iconPath() {
  const p = path.join(__dirname, '..', '..', 'assets', 'generated', 'icon.ico');
  return fs.existsSync(p) ? p : undefined;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1000,
    minHeight: 700,
    title: APP_NAME,
    icon: iconPath(),
    backgroundColor: '#17141f',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Links open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://scryfall.com/')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => {
    win = null;
  });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  if (!gotLock) return;
  Menu.setApplicationMenu(null);
  // Allow the camera for our own window only.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(permission === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => permission === 'media');

  store = new Store(app.getPath('userData'));
  fab.init(app.getPath('userData'));
  createWindow();
  // Prices change once a day at Scryfall; refresh quietly if ours are older than that.
  const last = Date.parse(store.data.pricesUpdatedAt || 0) || 0;
  if ((store.data.entries.length || store.data.wishlist.length) && Date.now() - last > DAY) {
    refreshPrices()
      .then(() => win && win.webContents.send('state-changed'))
      .catch(() => {});
  }
});

// Closing the window closes the whole program.
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  ocr.shutdown();
});

// ---------- Helpers ----------

/** Pounds per euro and per US dollar (Lorcana and most Yu-Gi-Oh! prices are in dollars). */
function rate() {
  return { EUR: store.data.eurToGbp || L.DEFAULT_EUR_TO_GBP, USD: store.data.usdToGbp || L.DEFAULT_USD_TO_GBP };
}

function imageFileUrl(entry) {
  if (entry.imageFile) {
    const p = path.join(store.imagesDir, entry.imageFile);
    if (fs.existsSync(p)) return pathToFileURL(p).href;
  }
  return entry.imageUrl || '';
}

function photoFileUrl(entry) {
  if (!entry.photoFile) return '';
  const p = path.join(store.photosDir, entry.photoFile);
  return fs.existsSync(p) ? pathToFileURL(p).href : '';
}

function getState() {
  const d = store.data;
  return {
    entries: d.entries.map((e) => ({ ...e, localImage: imageFileUrl(e), localPhoto: photoFileUrl(e) })),
    wishlist: d.wishlist.map((w) => ({ ...w, localImage: imageFileUrl(w) })),
    locations: d.locations,
    rate: rate(),
    rateIsDefault: !d.eurToGbp || !d.usdToGbp,
    rateUpdatedAt: d.rateUpdatedAt,
    pricesUpdatedAt: d.pricesUpdatedAt,
    changesSince: d.changesSince || null,
  };
}

function safeFileName(id) {
  return String(id).replace(/[^a-zA-Z0-9-]/g, '');
}

function imageFileName(details) {
  const game = L.gameOf(details);
  const ext = (/\.(jpe?g|png|webp|avif)(\?|$)/i.exec(details.imageUrl || '') || [])[1] || 'jpg';
  if (game === 'pokemon') return 'pokemon-' + safeFileName(details.pokemonId) + '.webp';
  // Every printing of a Yu-Gi-Oh! card has the same picture, so keep one per card.
  if (game === 'yugioh') return 'yugioh-' + safeFileName(details.ygoId) + '.' + ext.toLowerCase();
  if (game === 'mtg') return safeFileName(details.scryfallId) + '.jpg';
  // Lorcana, One Piece, Star Wars Unlimited, Flesh and Blood: one picture per printing.
  // The id is hashed so printings whose ids differ only by symbols never share a file.
  const id = crypto.createHash('sha1').update(String(details.cardId)).digest('hex').slice(0, 16);
  if (game === 'lorcana') return 'lorcana-' + safeFileName(details.cardId) + '.' + ext.toLowerCase();
  return game + '-' + safeFileName(details.cardId).slice(0, 40) + '-' + id + '.' + ext.toLowerCase();
}

async function cacheImage(details) {
  const file = imageFileName(details);
  const p = path.join(store.imagesDir, file);
  if (fs.existsSync(p)) return file;
  if (!details.imageUrl || !/^https:\/\//i.test(details.imageUrl)) return null;
  try {
    fs.writeFileSync(p, await scryfall.downloadImage(details.imageUrl));
    return file;
  } catch {
    return null;
  }
}

function savePhoto(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
  const file = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(store.photosDir, file), Buffer.from(m[2], 'base64'));
  return file;
}

function dataUrlToBuffer(dataUrl) {
  const m = /^data:image\/\w+;base64,(.+)$/.exec(dataUrl || '');
  return m ? Buffer.from(m[1], 'base64') : null;
}

async function updateRate() {
  // European Central Bank reference rate, free and without sign-up.
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=GBP,USD', {
      headers: { 'User-Agent': 'MagicCardBinder/0.1', Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return false;
    const json = await res.json();
    const r = json && json.rates && Number(json.rates.GBP);
    const usd = json && json.rates && Number(json.rates.USD);
    if (r > 0.3 && r < 3) {
      store.data.eurToGbp = r;
      // Pounds per dollar = pounds per euro ÷ dollars per euro.
      if (usd > 0.3 && usd < 3) store.data.usdToGbp = r / usd;
      store.data.rateUpdatedAt = new Date().toISOString();
      return true;
    }
  } catch {
    /* keep the last saved rate */
  }
  return false;
}

let refreshing = null;
function refreshPrices() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    await updateRate();
    // Wishlist cards get fresh prices too, so you know what they cost now.
    const entries = [...store.data.entries, ...store.data.wishlist];
    const byKey = new Map();
    const ofGame = (g) => entries.filter((e) => L.gameOf(e) === g);
    // One service at a time; if one can't be reached, the others still refresh.
    const jobs = {
      // Magic: Scryfall, 75 cards per request.
      mtg: async (list) => {
        const ids = [...new Set(list.map((e) => e.scryfallId))];
        for (const c of await scryfall.collection(ids)) {
          const d = L.cardDetailsFromScryfall(c);
          byKey.set(L.cardKey(d), d);
        }
      },
      // Pokémon: TCGdex, one card at a time (it has no batch lookup), spaced out.
      pokemon: async (list) => {
        for (const id of [...new Set(list.map((e) => e.pokemonId))]) {
          const d = await pokemon.card(id);
          if (d) byKey.set(L.cardKey(d), d);
        }
      },
      yugioh: async (list) => {
        for (const [k, d] of await yugioh.refresh(list)) byKey.set(k, d);
      },
      lorcana: async (list) => {
        for (const [k, d] of await lorcana.refresh(list)) byKey.set(k, d);
      },
      onepiece: async (list) => {
        for (const [k, d] of await onepiece.refresh(list)) byKey.set(k, d);
      },
      swu: async (list) => {
        for (const [k, d] of await swu.refresh(list)) byKey.set(k, d);
      },
      // Flesh and Blood has no free price service, so there is nothing to refresh.
    };
    let firstError = null;
    let anyDone = false;
    const failed = [];
    for (const [game, job] of Object.entries(jobs)) {
      const list = ofGame(game);
      if (!list.length) continue;
      try {
        await job(list);
        anyDone = true;
      } catch (err) {
        console.error('refresh', game, err);
        firstError = firstError || err;
        failed.push(L.GAMES[game]);
      }
    }
    if (firstError && !anyDone) throw firstError;
    // The price changes compare with the refresh before this one.
    store.data.changesSince = store.data.pricesUpdatedAt || null;
    const now = new Date().toISOString();
    for (const e of entries) {
      const fresh = byKey.get(L.cardKey(e));
      if (!fresh) continue;
      // Keep the price before this refresh, to show which cards went up or down.
      e.prevPrices = L.priceSnapshot(e);
      e.prevPriceAt = e.priceUpdatedAt || null;
      for (const k of L.PRICE_FIELDS) {
        if (fresh[k] !== undefined) e[k] = fresh[k];
      }
      e.priceUpdatedAt = now;
      if (!e.imageFile) e.imageFile = await cacheImage(fresh);
    }
    // Only say prices are up to date when every service answered.
    if (!firstError) store.data.pricesUpdatedAt = now;
    store.save();
    return { ...getState(), refreshFailed: failed };
  })();
  refreshing.finally(() => {
    refreshing = null;
  }).catch(() => {});
  return refreshing;
}

/** Turn thrown errors into a message the window can show. */
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return { ok: true, value: await fn(...args) };
    } catch (err) {
      console.error(channel, err);
      return { ok: false, offline: err instanceof scryfall.OfflineError, error: err.message || String(err) };
    }
  });
}

// ---------- What the window can ask for ----------

handle('state:get', () => getState());

// Each lookup takes the game: 'mtg' (Scryfall), 'pokemon' (TCGdex), 'yugioh' (YGOPRODeck), 'lorcana' (Lorcast),
// 'onepiece' (OPTCG API), 'swu' (SWU-DB) or 'fab' (The FaB Cube card list).
const otherGames = { pokemon, yugioh, lorcana, onepiece, swu, fab };

/**
 * Flesh and Blood pictures come from hosts the window isn't allowed to load from directly,
 * so the first few printings' pictures are saved on this computer and shown from there.
 */
async function withLocalPictures(list) {
  const out = [];
  for (const [i, p] of list.entries()) {
    const file = i < 16 ? await cacheImage(p) : null;
    const local = file ? pathToFileURL(path.join(store.imagesDir, file)).href : '';
    out.push(local ? { ...p, imageUrl: local, imageUrlLarge: local, remoteImageUrl: p.imageUrl } : p);
  }
  return out;
}

handle('cards:autocomplete', (text, game) => (otherGames[game] ? otherGames[game].autocomplete(text) : scryfall.autocomplete(text)));

handle('cards:named', async (name, game) => {
  if (otherGames[game]) {
    const n = await otherGames[game].closestName(name);
    return n ? { game, name: n } : null;
  }
  const c = await scryfall.namedFuzzy(name);
  return c ? L.cardDetailsFromScryfall(c) : null;
});

handle('cards:printings', async (name, game) => {
  if (game === 'fab') return withLocalPictures(await fab.printings(name));
  return otherGames[game] ? otherGames[game].printings(name) : (await scryfall.printings(name)).map(L.cardDetailsFromScryfall);
});

// Full details and price of one Pokémon printing (the printings list only has short details).
handle('cards:details', (id) => pokemon.card(id));

handle('cards:identify', async (images, game) => {
  const texts = await ocr.readCard({
    top: dataUrlToBuffer(images.top),
    bottom: dataUrlToBuffer(images.bottom),
    full: dataUrlToBuffer(images.full),
  });
  if (game === 'pokemon') {
    const name = L.parsePokemonName(texts.top) || L.parsePokemonName(texts.full);
    let num = L.parsePokemonNumber(texts.bottom);
    if (!num.number) num = L.parsePokemonNumber(texts.full);
    const read = { name, set: num.set, number: num.number, total: num.total };
    const judged = await pokemon.identify(read);
    return { read, confidence: judged.confidence, best: judged.best, candidates: judged.candidates };
  }
  if (game === 'yugioh') {
    const read = {
      name: L.parseNameLine(texts.top) || '',
      code: L.parseYugiohCode(texts.bottom) || L.parseYugiohCode(texts.full),
    };
    const judged = await yugioh.identify(read);
    return { read, ...judged };
  }
  if (game === 'onepiece') {
    const read = { name: L.parseNameLine(texts.top) || '', code: L.parseOnePieceCode(texts.bottom) || L.parseOnePieceCode(texts.full) };
    return { read, ...(await onepiece.identify(read)) };
  }
  if (game === 'swu') {
    let num = L.parseSwuNumber(texts.bottom);
    if (!num.number) num = L.parseSwuNumber(texts.full);
    const read = { name: L.parseNameLine(texts.top) || '', set: num.set, number: num.number, total: num.total };
    return { read, ...(await swu.identify(read)) };
  }
  if (game === 'fab') {
    const read = { name: L.parseNameLine(texts.top) || '', code: L.parseFabCode(texts.bottom) || L.parseFabCode(texts.full) };
    const judged = await fab.identify(read);
    const candidates = await withLocalPictures(judged.candidates);
    const best = judged.best ? candidates.find((c) => c.cardId === judged.best.cardId) || judged.best : null;
    return { read, confidence: judged.confidence, best, candidates };
  }
  if (game === 'lorcana') {
    let num = L.parseLorcanaNumber(texts.bottom);
    if (!num.number) num = L.parseLorcanaNumber(texts.full);
    const read = { name: L.parseNameLine(texts.top) || '', set: num.set, number: num.number, total: num.total };
    const judged = await lorcana.identify(read);
    return { read, ...judged };
  }
  const name = L.parseNameLine(texts.top) || L.parseNameLine(texts.full);
  let sn = L.parseSetAndNumber(texts.bottom);
  if (!sn.set || !sn.number) {
    const fromFull = L.parseSetAndNumber(texts.full);
    sn = { set: sn.set || fromFull.set, number: sn.number || fromFull.number };
  }
  const read = { name, set: sn.set, number: sn.number };

  const byNumber = read.set && read.number ? await scryfall.bySetAndNumber(read.set, read.number) : null;
  const byName = read.name ? await scryfall.namedFuzzy(read.name) : null;
  const judged = L.judgeMatch(read, byNumber, byName);

  // When unsure, gather a few possible cards to choose from.
  const candidates = [];
  const seen = new Set();
  const addCandidate = (c) => {
    if (c && !seen.has(c.name)) {
      seen.add(c.name);
      candidates.push(L.cardDetailsFromScryfall(c));
    }
  };
  addCandidate(judged.best);
  if (judged.confidence !== 'high') {
    addCandidate(byName);
    addCandidate(byNumber);
    if (read.name) {
      const names = await scryfall.autocomplete(read.name);
      for (const n of names.slice(0, 5)) {
        if (!seen.has(n)) addCandidate(await scryfall.namedFuzzy(n));
      }
    }
  }
  return {
    read,
    confidence: judged.confidence,
    best: judged.best ? L.cardDetailsFromScryfall(judged.best) : null,
    candidates,
  };
});

handle('photos:save', (dataUrl) => savePhoto(dataUrl));

handle('collection:findDuplicate', (draft) => {
  const dup = L.findDuplicate(store.data.entries, draft);
  return dup ? { ...dup, localImage: imageFileUrl(dup) } : null;
});

/** The details of one printing that the collection and the wishlist both keep. */
function printingFields(draft, now) {
  if (!draft || !L.printingId(draft)) throw new Error('Pick a printing first.');
  const game = L.gameOf(draft);
  return {
    id: crypto.randomUUID(),
    game,
    scryfallId: game === 'mtg' ? draft.scryfallId : undefined,
    pokemonId: game === 'pokemon' ? draft.pokemonId : undefined,
    cardId: game === 'mtg' || game === 'pokemon' ? undefined : draft.cardId,
    ygoId: game === 'yugioh' ? draft.ygoId : undefined,
    name: draft.name,
    set: draft.set,
    setName: draft.setName,
    setTotal: draft.setTotal || undefined,
    collectorNumber: draft.collectorNumber,
    rarity: draft.rarity,
    colors: draft.colors || [],
    typeLine: draft.typeLine || '',
    // Flesh and Blood search results show a saved copy of the picture; keep the original address.
    imageUrl: draft.remoteImageUrl || draft.imageUrl,
    scryfallUri: draft.scryfallUri || '',
    priceCurrency: L.priceCurrency(draft),
    priceEur: draft.priceEur,
    priceEurFoil: draft.priceEurFoil,
    priceUsd: draft.priceUsd,
    priceUsdFoil: draft.priceUsdFoil,
    priceUpdatedAt: now,
  };
}

handle('collection:add', async (draft, increaseId) => {
  if (increaseId) {
    const e = store.data.entries.find((x) => x.id === increaseId);
    if (!e) throw new Error('That card is no longer in your collection.');
    e.quantity += Math.max(1, Number(draft.quantity) || 1);
    if (draft.photoFile && !e.photoFile) e.photoFile = draft.photoFile;
  } else {
    const now = new Date().toISOString();
    const entry = {
      ...printingFields(draft, now),
      quantity: Math.max(1, Number(draft.quantity) || 1),
      condition: draft.condition || L.CONDITIONS[0],
      language: draft.language || 'English',
      foil: !!draft.foil,
      location: draft.location || store.data.locations[0],
      photoFile: draft.photoFile || null,
      imageFile: null,
      addedAt: now,
    };
    entry.imageFile = await cacheImage(entry);
    store.data.entries.push(entry);
    if (entry.location && !store.data.locations.includes(entry.location)) store.data.locations.push(entry.location);
    if (!store.data.pricesUpdatedAt) store.data.pricesUpdatedAt = now;
  }
  store.save();
  return getState();
});

handle('collection:update', (id, changes) => {
  const e = store.data.entries.find((x) => x.id === id);
  if (!e) throw new Error('That card is no longer in your collection.');
  const allowed = ['quantity', 'condition', 'language', 'foil', 'location'];
  for (const k of allowed) if (k in changes) e[k] = changes[k];
  e.quantity = Math.max(1, Number(e.quantity) || 1);
  e.foil = !!e.foil;
  if (e.location && !store.data.locations.includes(e.location)) store.data.locations.push(e.location);
  // If the edit makes it identical to another entry, merge the two.
  const dup = L.findDuplicate(store.data.entries, e);
  if (dup) {
    dup.quantity += e.quantity;
    store.data.entries = store.data.entries.filter((x) => x !== e);
  }
  store.save();
  return getState();
});

handle('collection:remove', (id) => {
  store.data.entries = store.data.entries.filter((x) => x.id !== id);
  store.save();
  return getState();
});

handle('locations:add', (name) => {
  const n = String(name || '').trim().slice(0, 60);
  if (!n) throw new Error('Please type a name.');
  if (!store.data.locations.includes(n)) store.data.locations.push(n);
  store.save();
  return getState();
});

handle('locations:remove', (name) => {
  if (store.data.entries.some((e) => e.location === name)) throw new Error('Move the cards out of "' + name + '" first.');
  store.data.locations = store.data.locations.filter((l) => l !== name);
  if (store.data.locations.length === 0) store.data.locations = ['Binder'];
  store.save();
  return getState();
});

handle('prices:refresh', () => refreshPrices());

handle('export:csv', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export my collection',
    defaultPath: path.join(app.getPath('documents'), APP_NAME + ' ' + day + '.csv'),
    filters: [{ name: 'Spreadsheet (opens in Excel)', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return null;
  const sorted = L.filterEntries(store.data.entries, rate(), { sort: 'name' });
  fs.writeFileSync(filePath, L.toCsv(sorted, rate()), 'utf8');
  shell.showItemInFolder(filePath);
  return filePath;
});

// ---------- Wishlist: cards you want to buy, kept on this computer with the collection ----------

handle('wishlist:add', async (draft) => {
  const card = { ...draft, foil: !!(draft && draft.foil) };
  const existing = L.findWish(store.data.wishlist, card);
  if (existing) {
    existing.quantity += Math.max(1, Number(card.quantity) || 1);
  } else {
    const item = {
      ...printingFields(card, new Date().toISOString()),
      quantity: Math.max(1, Number(card.quantity) || 1),
      foil: card.foil,
      imageFile: null,
      addedAt: new Date().toISOString(),
    };
    item.imageFile = await cacheImage(item);
    store.data.wishlist.push(item);
  }
  store.save();
  return getState();
});

handle('wishlist:update', (id, changes) => {
  const w = store.data.wishlist.find((x) => x.id === id);
  if (!w) throw new Error('That card is no longer on your wishlist.');
  if ('quantity' in changes) w.quantity = Math.min(999, Math.max(1, Number(changes.quantity) || 1));
  store.save();
  return getState();
});

handle('wishlist:remove', (id) => {
  store.data.wishlist = store.data.wishlist.filter((x) => x.id !== id);
  store.save();
  return getState();
});

// Opens a card shop's search page in the normal web browser. Only the shops listed in the shared logic are allowed.
handle('open:shop', (url) => {
  if (!L.isShopUrl(url)) throw new Error("That link isn't one of the card shops.");
  shell.openExternal(url);
  return true;
});

handle('open:scryfall', (url) => {
  if (typeof url === 'string' && url.startsWith('https://scryfall.com/')) shell.openExternal(url);
  return true;
});
