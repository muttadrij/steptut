<div align="center">

[![Website](https://img.shields.io/badge/website-steptut.pages.dev-2ea44f?style=for-the-badge)](https://steptut.pages.dev)
[![Download](https://img.shields.io/badge/download-latest_release-0969da?style=for-the-badge)](https://github.com/muttadrij/steptut/releases/latest)
[![Licence](https://img.shields.io/badge/licence-MIT-yellow?style=for-the-badge)](https://github.com/muttadrij/steptut/blob/master/LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/muttadrij/steptut?style=for-the-badge&label=stars)](https://github.com/muttadrij/steptut/stargazers)
[![Support](https://img.shields.io/badge/support-buy_me_a_coffee-ff813f?style=for-the-badge)](https://muttadrij.gumroad.com/coffee)

**Record a workflow once, hand over a guide instead of a screen recording.**

<sub>Free and open source under the MIT licence. If Steptut saves you time, you can <a href="https://muttadrij.gumroad.com/coffee">buy me a coffee</a>. It is optional and buys nothing extra, because the app is already free.</sub>

</div>

# Steptut

![The Steptut editor with a three-step guide open: the step list on one side, the screenshots in the middle, step properties on the other](docs/editor-english.jpg)

Steptut records a workflow as ordered steps and turns it into a guide you can export.

- **Records** every click with a screenshot (global mouse hook) plus an optional ffmpeg screen recording.
- **Edits** steps, annotations, click markers, themes and covers, privacy redaction, AI titles and articles, translations and TTS voiceover.
- **Exports** to PDF, HTML, PPTX, Markdown, JSON, GIF and video clips, with assisted publishing to Notion and Medium.
- **Speaks** English and Arabic, with RTL layout for Arabic.

Everything stays local: guides live in a SQLite file in the app's user-data folder and screenshots are plain files on disk. Nothing needs to be activated, and no account is required. Network access is used only for the optional Notion/Medium publishing helpers and for any AI provider you configure yourself.

Free and open source under the MIT licence.

## Screenshots

| | |
|:--|:--|
| ![Guide library](docs/library-english.jpg) | ![Export menu](docs/export-menu.jpg) |
| **Guide library.** Every guide in one place, with instant search and thumbnails. | **Export menu.** PDF, HTML, PPTX, Markdown, JSON, GIF, MP4, Notion and Medium from one menu. |
| ![Theme studio](docs/theme-studio.jpg) | ![The same editor in Arabic, right to left](docs/editor-arabic.jpg) |
| **Theme studio.** Ready themes, brand colour, font and a live preview before export. | **Arabic and RTL.** The same editor mirrored. RTL is the layout here, not a translation layer. |

## Requirements

- **Node.js >= 22.5** (the app uses the built-in `node:sqlite`; Electron 41 ships a compatible runtime).
- **npm**.
- **ffmpeg** is bundled through `ffmpeg-static`; nothing to install.
- **Screen and click capture** need X11 or XWayland on Linux, plus ImageMagick (`import`) for the screenshots. A pure Wayland session records steps without video, because the capture path is X11-only.
- macOS needs Screen Recording and Accessibility permissions on first use.

## Run

```sh
npm install
npm start
```

`STEPTUT_USER_DATA=/some/dir` overrides the data directory, which is handy for a portable run or a clean test.

## Build installers

```sh
npm run dist:linux   # AppImage + deb
npm run dist:win     # NSIS installer
npm run dist:mac     # DMG
```

Output lands in `dist/`. Build each platform on that platform: `ffmpeg-static` downloads a binary for the build machine and `uiohook-napi` is a native module, so cross-building does not work. `npm run pack` produces an unpacked directory for a quick check, and `npm run rebuild:native` rebuilds native dependencies against the installed Electron. `npm run icons` regenerates `build/icon.*` from `steptut.png`.

CI builds Windows, Linux and macOS installers on every pull request; the artifacts are attached to each run. The builds are unsigned, so Windows will show a SmartScreen warning and macOS will need the dmg allowed through Gatekeeper once.

## Tests

```sh
npm run check      # parse every first-party JS file
npm test           # unit tests: plain Node, no Electron needed
npm run test:e2e   # end-to-end: real Electron window driven through puppeteer-core
```

On Linux run the end-to-end suite under a virtual display: `xvfb-run -a npm run test:e2e` (needs `Xvfb` and `scrot`). It launches the app, records a session, and checks the export pipelines, so it needs a display and a working `ffmpeg`.

The end-to-end suite does not cover screen capture or the global mouse hook on a real desktop, and it does not publish to Notion or Medium. Those need a real machine and real accounts.

## Layout

```
src/main      Electron main process: services, AI, injected composer scripts
src/preload   contextBridge bridges for the app pages and the composer windows
src/renderer  dashboard, editor, designer and widget pages (plain HTML/CSS/JS)
test/unit     storage, AI providers, opencode bridge
test/e2e      full app under Electron
```

`ARCHITECTURE.md` explains the design decisions, the data model and the v1 migration.

## Contributing

Contributions are welcome: open an issue to discuss a change first if it is large, then send a pull request. Please run `npm run check`, `npm test` and the end-to-end suite before opening it.

## Licence

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 Mohamed Ali.

Built by [Mohamed Ali](https://muttadrij.pages.dev) · [muttadrij.pages.dev](https://muttadrij.pages.dev)
