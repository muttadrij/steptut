# Steptut - Security Fixes & Architecture Refactor Proposal

## 🔒 Security Fixes Applied

### 1. API Key Encryption (Critical)
**File:** `main.js` lines 2170-2240
- **Problem:** API keys stored as base64 when OS encryption unavailable
- **Fix:** Added AES-256-CBC fallback encryption with persistent key derivation
- **Impact:** Keys now always encrypted at rest, even without OS keychain

### 2. XSS Vulnerabilities (High)
**Files Fixed:**
- `src/designer.js` - Added `htmlEscape()` for SVG placeholders
- `src/dashboard.js` - Added `esc()` for guide names, thumbnails
- `src/export.js` - Added `esc()` and `escAttr()` for all user content in HTML output
- `src/editor.js` - Added `esc()` utility

**Problem:** User-controlled data (guide names, step titles, HTML content) rendered via `innerHTML` without sanitization
**Fix:** All dynamic content now escaped before insertion

### 3. Command Injection in FFmpeg (High)
**File:** `main.js` lines 979-1030
- **Problem:** `outputPath` directly interpolated into shell command string
- **Fix:** Replaced `execSync` with `spawn()` using array arguments + path sanitization

### 4. Translation API Hardening (Medium)
**File:** `main.js` lines 1467-1550
- **Problem:** No rate limiting, no retries, no caching
- **Fix:** Added in-memory cache, 100ms rate limiting, exponential backoff retries (3 attempts)

### 5. Wayland Support (Medium)
**File:** `main.js` lines 470-525
- **Problem:** Recording only worked on X11 (`x11grab`)
- **Fix:** Auto-detect Wayland via env vars, use `pipewire` input

### 6. ID Collision Fix (Low)
**File:** `src/editor.js` lines 977-988
- **Problem:** `Date.now()` could collide for rapid guide creation
- **Fix:** Use `crypto.randomUUID()` with fallback

---

## ⚡ Performance & Memory Issues

### Current Memory Problems:
1. **Video recording at full resolution** - 4K/1440p captures consume massive RAM
2. **Base64 screenshot storage** - Each step stores full screenshot as data URL in memory
3. **No cleanup of old recordings** - Temp files accumulate in `/tmp`
4. **Single-threaded Electron main process** - FFmpeg blocks event loop

### Applied Optimizations:
- Reduced recording resolution to 720p max
- Reduced framerate from 15 to 10 fps
- Increased CRF from 23 to 26 (smaller files)
- MKV container (crash-resilient)

---

## 🏗️ Recommended Modern Stack (Lightweight & Open Source Ready)

### Option A: Tauri v2 + Rust Backend (Recommended)
| Aspect | Current (Electron) | Proposed (Tauri) |
|--------|-------------------|------------------|
| Binary size | ~150 MB | ~15-25 MB |
| RAM (idle) | 80-120 MB | 30-50 MB |
| RAM (recording) | 400-800 MB | 150-300 MB |
| Startup time | 2-4s | 0.5-1s |
| Security | Medium (Node.js) | High (Rust sandbox) |
| Platform support | Linux/Win/Mac | Linux/Win/Mac/mobile |

**Architecture:**
```
┌─────────────────────────────────────────────┐
│  Frontend: React + TypeScript + Vite        │
│  (or keep vanilla JS for lighter weight)    │
├─────────────────────────────────────────────┤
│  Tauri IPC (type-safe commands/events)      │
├─────────────────────────────────────────────┤
│  Backend: Rust                              │
│  - Screen capture: screenshots-rs / wlroots │
│  - Video encoding: ffmpeg-next / rav1e      │
│  - AI: local models via candle/onnxruntime  │
│  - Storage: sqlite (sled/redb)              │
│  - Crypto: ring / aes-gcm                   │
└─────────────────────────────────────────────┘
```

### Option B: Wails v3 (Go Backend)
- Similar benefits to Tauri
- Go ecosystem for concurrent video processing
- Single binary distribution

### Option C: Keep Electron but Modernize
If you must stay with Electron:
1. **Move video recording to worker process** (not main)
2. **Use `sharp` + `canvas` for image processing** instead of base64
3. **Implement streaming screenshots** (write to disk, not memory)
4. **Use SQLite** (`better-sqlite3`) instead of JSON files
5. **Add `contextIsolation: true` everywhere** (already mostly done)

---

## 📦 Open Source Readiness Checklist

### Legal & Licensing
- [ ] Choose license (MIT / Apache-2.0 recommended)
- [ ] Add `LICENSE` file
- [ ] Add `CONTRIBUTING.md`
- [ ] Add `CODE_OF_CONDUCT.md`
- [ ] Add `SECURITY.md` for vulnerability reporting

### Code Quality
- [ ] Add ESLint + Prettier config
- [ ] Add TypeScript (gradual migration)
- [ ] Add unit tests (Vitest)
- [ ] Add integration tests (Playwright)
- [ ] GitHub Actions CI pipeline

### Security
- [ ] Dependency scanning (Dependabot)
- [ ] SAST (CodeQL)
- [ ] No secrets in repo history
- [ ] CSP headers for all windows

### Distribution
- [ ] GitHub Releases with auto-generated changelog
- [ ] Homebrew tap (macOS)
- [ ] Chocolatey/Scoop (Windows)
- [ ] AUR/Flatpak/AppImage (Linux)
- [ ] Auto-updater via GitHub Releases

### Documentation
- [ ] README with badges, screenshots, install instructions
- [ ] Architecture docs
- [ ] Plugin/extension API docs (if applicable)
- [ ] Translation guide (i18n)

---

## 🚀 Migration Path (Electron → Tauri)

### Phase 1: Prepare (2-3 weeks)
1. Extract business logic from `main.js` into pure JS/TS modules
2. Replace `chrome.storage` polyfill with proper IPC
3. Add TypeScript types for all IPC channels
4. Unit test core logic (independent of Electron)

### Phase 2: Tauri Setup (1 week)
1. `cargo install tauri-cli && npm create tauri-app`
2. Port frontend (HTML/JS → React/Vue/Svelte or keep vanilla)
3. Implement Rust commands for:
   - Screen capture (platform-specific)
   - Video encoding
   - File dialogs
   - Secure storage

### Phase 3: Feature Parity (3-4 weeks)
1. Port all editor features
2. Port export pipeline
3. Port AI integrations
4. Test on all platforms

### Phase 4: Polish (1-2 weeks)
1. Auto-updater
2. Installer branding
3. Performance profiling
4. Accessibility audit

---

## 🎯 Quick Wins for Current Codebase (Before Migration)

| Fix | Effort | Impact |
|-----|--------|--------|
| Move FFmpeg to Worker Thread | Medium | High (unblocks UI) |
| Stream screenshots to disk | Low | High (RAM) |
| Replace JSON storage with SQLite | Medium | High (speed + concurrency) |
| Add CSP to all BrowserWindows | Low | High (security) |
| Lazy-load heavy modules (designer, export) | Low | Medium (startup) |
| Debounce auto-save (currently 30s) | Low | Medium (CPU) |

---

## 📊 Estimated Resource Usage After Migration

| Scenario | Electron (Current) | Tauri (Projected) |
|----------|-------------------|-------------------|
| Idle | ~100 MB | ~35 MB |
| Recording 720p@10fps | ~500 MB | ~180 MB |
| Exporting PDF (50 steps) | ~400 MB | ~120 MB |
| AI Article generation | ~300 MB | ~100 MB |
| Binary size | 150 MB | 18 MB |

---

## 🔗 Useful Resources

- Tauri v2: https://tauri.app/v2/
- screenshots-rs: https://github.com/emilk/screenshots-rs
- ffmpeg-next: https://github.com/tauri-apps/ffmpeg-next
- candle (local AI): https://github.com/huggingface/candle
- redb (embedded DB): https://github.com/cberner/redb
- Wails alternative: https://wails.io/