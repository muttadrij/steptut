# Steptut 2 — Architecture

Steptut records a user's clicks (screenshot + position + screen video) and turns them into
step-by-step guides that can be annotated, redacted, branded and exported (PDF, PPTX, HTML,
Markdown, GIF/MP4, JSON, Notion, Medium) — with AI titles, AI articles, translation and voiceover.

Version 2 keeps every v1 feature and the v1 UI, but rebuilds the foundations.

## Layout

```
src/
  main/                     Electron main process (Node)
    index.js                composition root: builds services, protocol, IPC, license gate
    paths.js                userData layout
    logger.js               async buffered file logger
    protocol.js             steptut://app/ protocol (pages, media, thumbnails, ranged video)
    windows.js              WindowManager: one main window + widget + license + composer windows
    ipc.js                  every IPC endpoint (thin: validate → delegate to a service)
    services/
      db.js                 SQLite via built-in node:sqlite (WAL), schema migrations
      media-store.js        screenshots as files, lazy thumbnails, inlining for exports, GC
      library.js            guide repository (SQLite docs + media externalisation)
      settings.js           key/value settings + designer documents
      legacy-migration.js   one-time import of the v1 JSON store (kept as backup)
      recorder.js           global click hook → screenshot file; ffmpeg screen video
      active-window.js      async foreground-app title (Linux / macOS / Windows)
      ffmpeg.js             async spawn runner, duration probe, blur filter chain
      media-tools.js        clips, frames, GIF/MP4 encoding, video export, voiceover mux
      composers.js          Medium / Notion publishing windows
      secure-keys.js        API keys: OS keychain (safeStorage) or AES-256-GCM
      license.js            Gumroad licensing (offline-tolerant)
    ai/                     chat (all providers + SSE), models, OpenCode bridge, translate, TTS
    injected/               composer scripts injected into medium.com / notion.so
  preload/
    app.js                  window.electronAPI for our pages (sandboxed, context-isolated)
    license.js, composer.js minimal bridges for the license dialog / remote composer pages
  renderer/                 served from steptut://app/
    dashboard.html/.js      guide library (summaries + thumbnails, search)
    editor.html             editor shell; logic in editor/*.js (see below)
    designer.html/.js       visual block designer for cover / conclusion / custom pages
    widget.html/.js         floating recording controls
    license.html            activation dialog
    shared/lib-loader.js    on-demand loading of heavy libraries
    i18n.js, templates.js, lib/ (jsPDF, html2canvas, PptxGenJS, Tesseract, QR, GIF encoder)
test/
  unit/storage.test.js      storage layer (plain Node: `npm test`)
  e2e/run.js                full app under Electron + puppeteer (21 checks)
  e2e/recording.js          real XTest clicks → recorder → persisted guide
```

### Editor modules

`EditorController` is split by feature; each file attaches methods to the prototype and is
loaded in order by `editor.html`:

| file | responsibility |
|---|---|
| `core.js` | state, event wiring, guide loading, dialogs, shared helpers |
| `history.js` | undo/redo snapshots, autosave, unload flush |
| `steps.js` | step list rendering, selection, reorder, upload, copy, thumbnails |
| `annotations.js` | annotation canvas (cached layer, native-resolution output) |
| `image-bake.js` | click markers / logo baked into export images |
| `video.js` | player, blur regions, OCR on video, AI voiceover |
| `ai.js` | AI titles and AI article writer |
| `translate.js` | translation workflow |
| `privacy.js` | sensitive data detection (regex + OCR) and redaction |
| `theme-studio.js`, `brand.js` | export theming, live preview, fonts, logo, brand palette |
| `export-*.js` | PDF, HTML (+designer blocks), PPTX, JSON/Markdown/Notion/Medium, GIF/MP4 |
| `boot.js` | global error toasts, controller instance |

## Key design decisions

**Images are files, guides are small documents.** v1 stored every screenshot as a base64 PNG inside
one JSON file and copied the *entire* store across IPC on every read and write (then rewrote it
with `writeFileSync`). v2 writes each screenshot once to `userData/media/<uuid>.png`; guides in
SQLite reference it as `steptut://app/media/<uuid>.png`. A save is a few KB. Data URLs produced by
editing (annotations, uploads, redaction) are externalised on the next save, and the renderer swaps
in the returned URLs.

**One origin for pages and media.** Pages are served from `steptut://app/` (not `file://`), so canvases
drawing screenshots stay untainted (annotation, PDF, GIF) and Chromium streams/decodes images itself.
Thumbnails (`/media/thumbs/<id>.jpg`, 360 px) are generated lazily and cached. Recordings are served
through `/file?p=` with HTTP Range support (seeking), restricted to the app's data and temp folders.

**Exports stay self-contained.** Anything that leaves the app (HTML, Markdown, JSON, clipboard HTML,
article PDF, AI payloads, composer data) has media URLs inlined as data URLs by the main process.

**Nothing blocks the main process.** All ffmpeg work uses `spawn` with argument arrays (no shell),
window-title detection is async, logging is buffered, and file writes are async (the only synchronous
writes are the explicit unload flushes).

**Recording persists itself.** On stop, the recorder appends steps to the guide (continue recording)
or creates a new guide in the library and opens it — no polyfill side channels or "pending" keys.
The global mouse hook only runs while recording.

**Renderer performance.**
- selecting a step toggles classes instead of re-rendering the page;
- sidebar uses thumbnails; full screenshots use `loading="lazy" decoding="async"`;
- undo snapshots replace large data URLs by tokens (KB-sized) — and undo now reverts image edits;
- autosave runs ~1.5 s after the last change; a synchronous flush runs on window close;
- the annotation canvas caches committed shapes and repaints once per frame while dragging;
- jsPDF, html2canvas, PptxGenJS, Tesseract and the GIF encoder load on first use.

**Security.** `contextIsolation`, `sandbox`, no `nodeIntegration` in every window; navigation is locked
to `steptut://app/` (web links open in the system browser); CSP on every page; renderer-supplied output
paths must come from a save dialog or the temp folder; local file reads are restricted to app folders.

## Data & migration

`userData/` contains `steptut.db` (guides, settings, designer docs), `media/` (+`thumbs/`), `videos/`,
`voiceover/`, `logs/`, `license.json`, `secure-ai-keys.json`.

On first start, v2 imports `steptut-data.json` (guides, unsaved recording, designer blocks/pages,
settings, legacy video data URLs) and renames it to `steptut-data.v1-backup.json`. The import is
idempotent and covered by `test/unit/storage.test.js`.

Housekeeping (30 s after start): removes media files no guide references (older than 24 h) and stale
temp files. Deleting a guide removes its unshared screenshots and its recording.

## Commands

```
npm start            run the app (packaged-like: license gate active)
npm run dev          run with STEPTUT_DEV=1 (skips license check, unpackaged only)
npm test             unit tests (storage, migration, media, AI providers, Voxtral TTS)
npm run check        syntax check of all first-party JS
npm run test:e2e     end-to-end suite (Linux: xvfb-run -a npm run test:e2e)
npm run dist:linux   AppImage + deb   (dist:win / dist:mac on those platforms)
```

`STEPTUT_USER_DATA=/path` overrides the data directory (tests, portable runs).

## Platform notes

- Video capture: Linux/X11 (`x11grab`, also XWayland), Windows (`gdigrab`), macOS (`avfoundation`,
  requires Screen Recording permission). Pure Wayland sessions record steps without video.
- `ffmpeg-static` downloads the binary for the *build* machine — build each OS on that OS (or CI matrix).
