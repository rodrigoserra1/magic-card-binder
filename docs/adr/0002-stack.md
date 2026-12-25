# ADR 0002: Stack: Electron, plain JavaScript, Tesseract

- **Status:** accepted
- **Date:** 2026-12-25

## Context

The owner wants a Windows program with its own window and icon, camera access, offline photo reading without a paid service, offline viewing of the collection, and a spreadsheet export. It must run on a PC with nothing else installed.

## Decision

- **Electron** for the window. It brings its own runtime (no Node, .NET or browser needed), has camera access through the built-in Chromium, and packages to a folder with `@electron/packager`.
- **Plain HTML/CSS/JS**, no framework or bundler: fewer moving parts for a three-screen app.
- **tesseract.js** for reading card text on the computer, with the English language file shipped from `@tesseract.js-data/eng` so nothing is downloaded at run time. Runs in the main process (Node worker threads). The app is packaged without asar so its files can be loaded from disk.
- **A JSON file** for storage instead of a database: a personal collection is small, and it avoids native modules that complicate building.
- **CSV** for the spreadsheet export (opens in Excel), written with a byte-order mark and formula-injection protection.
- **Frankfurter (ECB rates)** for euro → pound, free and without sign-up.

## Consequences

- The program folder is large (~250 MB) because Electron includes Chromium.
- OCR quality depends on the photo. The app never saves without the owner confirming, and falls back to a list of possible cards or typing the name.
- Non-English cards are matched by set code and number; the name line may not read well.
