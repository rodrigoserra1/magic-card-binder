// Reads text from card photos on this computer with Tesseract (free, no internet, no paid service).
// The English language file ships inside the app, so nothing is downloaded.
'use strict';

const fs = require('fs');
const path = require('path');

let workerPromise = null;

function findLanguageFolder() {
  let base;
  try {
    base = path.dirname(require.resolve('@tesseract.js-data/eng/package.json'));
  } catch {
    base = path.join(__dirname, '..', '..', 'node_modules', '@tesseract.js-data', 'eng');
  }
  for (const sub of ['4.0.0_best_int', '4.0.0', '']) {
    const dir = path.join(base, sub);
    if (fs.existsSync(path.join(dir, 'eng.traineddata.gz'))) return { dir, gzip: true };
    if (fs.existsSync(path.join(dir, 'eng.traineddata'))) return { dir, gzip: false };
  }
  return null;
}

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const lang = findLanguageFolder();
      if (!lang) throw new Error('The photo reader is missing its language file.');
      const { createWorker } = require('tesseract.js');
      // cacheMethod 'none': never write files into the program folder.
      return createWorker('eng', 1, { langPath: lang.dir, gzip: lang.gzip, cacheMethod: 'none' });
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

/**
 * Read the strips of a card photo.
 * images: { top, bottom, full } each a PNG Buffer (any may be missing).
 * Returns { top, bottom, full } text.
 */
async function readCard(images) {
  const worker = await getWorker();
  const out = { top: '', bottom: '', full: '' };
  for (const key of ['top', 'bottom', 'full']) {
    if (!images[key]) continue;
    // A strip is one block of text; the full photo can be anything.
    await worker.setParameters({ tessedit_pageseg_mode: key === 'full' ? '3' : '6' });
    const { data } = await worker.recognize(images[key]);
    out[key] = data.text || '';
  }
  return out;
}

async function shutdown() {
  if (!workerPromise) return;
  try {
    const w = await workerPromise;
    await w.terminate();
  } catch {
    /* already gone */
  }
}

module.exports = { readCard, shutdown };
