// Builds the finished Windows program into "out/Binder Shelf-win32-x64".
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// The packager unzips Electron with "extract-zip", which quits silently (no error, no output
// folder) on recent Node versions. Swap it for Windows' built-in tar.exe, which reads zip files.
// This must happen before the packager is loaded.
const packagerDir = path.dirname(require.resolve('@electron/packager/package.json'));
const extractZipPath = require.resolve('extract-zip', { paths: [packagerDir] });
const originalExtract = require(extractZipPath);
require.cache[extractZipPath].exports = async function extract(zipPath, opts) {
  const dir = opts.dir;
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  if (process.platform === 'win32' && fs.existsSync(tar)) {
    console.log('Unzipping Electron…');
    execFileSync(tar, ['-xf', zipPath, '-C', dir], { stdio: 'inherit' });
    return;
  }
  return originalExtract(zipPath, opts);
};

const mod = require('@electron/packager');
const packager = mod.packager || mod.default || mod;

// Never let the build end quietly without finishing.
let finished = false;
process.on('beforeExit', () => {
  if (!finished) {
    console.error('Packaging stopped before it finished.');
    process.exit(1);
  }
});

const root = path.join(__dirname, '..');

// Sparkcord may provide the app's own icon for each build. When it's there, use it for the
// program and its window (both read assets/generated/icon.ico); otherwise keep the drawn one.
const providedIcon = path.join(root, '.switchboard', 'icon.ico');
if (fs.existsSync(providedIcon)) {
  fs.mkdirSync(path.join(root, 'assets', 'generated'), { recursive: true });
  fs.copyFileSync(providedIcon, path.join(root, 'assets', 'generated', 'icon.ico'));
  console.log('Using the provided app icon.');
}
// Project folders the program doesn't need at run time.
const skip = /^\/(tests|docs|plan|scripts|agents|out|\.switchboard|\.github|\.git|\.vscode)(\/|$)/;

packager({
  dir: root,
  name: 'Binder Shelf',
  executableName: 'Binder Shelf',
  platform: 'win32',
  arch: 'x64',
  out: path.join(root, 'out'),
  overwrite: true,
  asar: false, // the photo reader loads its files from disk
  prune: true,
  icon: path.join(root, 'assets', 'generated', 'icon.ico'),
  appCopyright: 'Card data and images from Scryfall, TCGdex, YGOPRODeck and Lorcast',
  win32metadata: {
    CompanyName: 'Binder Shelf',
    FileDescription: 'Binder Shelf',
    ProductName: 'Binder Shelf',
  },
  ignore: (p) => skip.test(p.replace(/\\/g, '/')),
})
  .then((paths) => {
    const exe = path.join(root, 'out', 'Binder Shelf-win32-x64', 'Binder Shelf.exe');
    if (!fs.existsSync(exe)) throw new Error('Packaging ended but ' + exe + ' is missing.');
    finished = true;
    console.log('Built:', paths.join(', '));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
