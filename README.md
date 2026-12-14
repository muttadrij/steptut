# Steptut

Steptut records a workflow as ordered steps and turns it into a guide you can export.

- **Records** every click with a screenshot (global mouse hook) plus an optional ffmpeg screen recording.
- **Edits** steps, annotations, click markers, themes and covers, privacy redaction, AI titles and articles, translations and TTS voiceover.
- **Exports** to PDF, HTML, PPTX, Markdown, JSON, GIF and video clips, with assisted publishing to Notion and Medium.
- **Speaks** English and Arabic, with RTL layout for Arabic.

Everything stays local: guides live in a SQLite file in the app's user-data folder and screenshots are plain files on disk. Network access is only used for license verification and for the optional AI and publishing features you configure yourself.

## Requirements

- **Node.js >= 22.5** (the app uses the built-in `node:sqlite`; Electron 41 ships a compatible runtime).
- **npm**.
- **ffmpeg** is bundled through `ffmpeg-static`; nothing to install.
- **Screen and click capture** need X11 or XWayland on Linux. A pure Wayland session records steps without video, because the capture path is X11-only.
- macOS needs Screen Recording and Accessibility permissions on first use.

## Run

```sh
npm install
npm run dev      # STEPTUT_DEV=1: skips the license gate, unpackaged builds only
npm start        # runs with the license gate active, like a packaged build
```

`STEPTUT_USER_DATA=/some/dir` overrides the data directory, which is handy for a portable run or a clean test.

## Build installers

```sh
npm run dist:linux   # AppImage + deb
npm run dist:win     # NSIS installer
npm run dist:mac     # DMG
```

Output lands in `dist/`. Build each platform on that platform: `ffmpeg-static` downloads a binary for the build machine and `uiohook-napi` is a native module, so cross-building does not work. `npm run pack` produces an unpacked directory for a quick check, and `npm run rebuild:native` rebuilds native dependencies against the installed Electron. `npm run icons` regenerates `build/icon.*` from `steptut.png`.

Auto-update stays off until `UPDATE_FEED_URL` is set in `app.config.js` (a directory holding `latest.yml` and the artifacts).

## Tests

```sh
npm run check      # parse every first-party JS file
npm test           # unit tests: plain Node, no Electron needed
npm run test:e2e   # end-to-end: real Electron window driven through puppeteer-core
```

On Linux run the end-to-end suite under a virtual display: `xvfb-run -a npm run test:e2e` (needs `Xvfb` and `scrot`). It launches the app, records a session, and checks the export pipelines, so it needs a display and a working `ffmpeg`.

## Layout

```
src/main      Electron main process: services, AI, injected composer scripts
src/preload   contextBridge bridges for the app pages and the composer windows
src/renderer  dashboard, editor, designer, widget and license pages (plain HTML/CSS/JS)
test/unit     storage, AI providers, opencode bridge
test/e2e      full app under Electron
```

`ARCHITECTURE.md` explains the design decisions, the data model and the v1 migration.

## License

Proprietary, all rights reserved (`UNLICENSED`). License keys are verified against the Gumroad license API.
