const { app, BrowserWindow, ipcMain, screen, nativeImage, shell, clipboard, dialog, safeStorage } = require('electron');
const { execSync, execFile, spawn } = require('child_process');
const path = require('path');
const os = require('os');
const { uIOhook, UiohookKey } = require('uiohook-napi');
const screenshot = require('screenshot-desktop');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const appConfig = require('./app.config.js');

/** Square toolbar / taskbar icon (packaged: extraResources; dev: build/icon.png). */
function resolveAppWindowIcon() {
    const packaged = path.join(process.resourcesPath, 'app-icon.png');
    const devBuild = path.join(__dirname, 'build', 'icon.png');
    const wideFallback = path.join(__dirname, 'steptut.png');
    if (app.isPackaged && fs.existsSync(packaged)) return packaged;
    if (!app.isPackaged && fs.existsSync(devBuild)) return devBuild;
    return fs.existsSync(wideFallback) ? wideFallback : undefined;
}
const APP_WINDOW_ICON = resolveAppWindowIcon();

/** Prefer bundled ffmpeg (ffmpeg-static); fall back to PATH. */
let FFMPEG_PATH = 'ffmpeg';
try {
    const ff = require('ffmpeg-static');
    if (ff && fs.existsSync(ff)) FFMPEG_PATH = ff;
} catch (e) {
    console.warn('[FFmpeg] Using system ffmpeg (ffmpeg-static unavailable)');
}

function ffmpegShellBin() {
    if (FFMPEG_PATH === 'ffmpeg') return 'ffmpeg';
    if (/\s/.test(FFMPEG_PATH)) return `"${FFMPEG_PATH}"`;
    return FFMPEG_PATH;
}

// ========== Persistent File Logger (userData/logs/steptut.log) ==========
const LOG_DIR = path.join(app.getPath('userData'), 'logs');
const LOG_PATH = path.join(LOG_DIR, 'steptut.log');

function logLine(level, msg) {
    const line = '[' + new Date().toISOString() + '] [' + level + '] ' + msg;
    if (level === 'ERROR') console.error(line);
    else if (level === 'WARN') console.warn(line);
    else console.log(line);
    try {
        if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
        try {
            const st = fs.existsSync(LOG_PATH) ? fs.statSync(LOG_PATH) : null;
            if (st && st.size > 2 * 1024 * 1024) {
                fs.writeFileSync(LOG_PATH + '.old', fs.readFileSync(LOG_PATH));
                fs.writeFileSync(LOG_PATH, '');
            }
        } catch (e) { }
        fs.appendFileSync(LOG_PATH, line + '\n', 'utf8');
    } catch (e) { /* logging must never crash the app */ }
}

// Secure config file path
const SECURE_CONFIG_PATH = path.join(app.getPath('userData'), 'secure-ai-keys.json');

// ========== Active Window Title Detection ==========
function getActiveWindowTitle() {
    try {
        // Use xprop on Linux/X11 to get the active window title
        const activeWinId = execSync('xprop -root _NET_ACTIVE_WINDOW 2>/dev/null', { timeout: 500 })
            .toString().trim().split(' ').pop();
        if (!activeWinId || activeWinId === '0x0') return 'سطح المكتب';
        const wmName = execSync(`xprop -id ${activeWinId} WM_NAME 2>/dev/null`, { timeout: 500 })
            .toString().trim();
        // Extract the title from: WM_NAME(UTF8_STRING) = "Title Here"
        const match = wmName.match(/=\s*"(.+)"/);
        if (match && match[1]) {
            // Return just the app name portion (last part after ' - ')
            const parts = match[1].split(' - ');
            return parts[parts.length - 1].trim() || match[1];
        }
        return 'سطح المكتب';
    } catch (e) {
        return 'سطح المكتب';
    }
}

let widgetWindow = null;
let editorWindow = null;

let isRecording = false;
let isPaused = false;
let recordedSteps = [];
let lastCaptureTime = 0;
let stepNumberOffset = 0; // for continue-recording: start numbering after existing steps
const MIN_CAPTURE_INTERVAL = 300;

// Video recording state
let ffmpegProcess = null;
let videoTmpPath = null;
let recordingStartTime = 0;
let stepTimestamps = [];

function createWidgetWindow() {
    widgetWindow = new BrowserWindow({
        width: 380,
        height: 80,
        alwaysOnTop: true,
        frame: false,
        transparent: true,
        resizable: false,
        icon: APP_WINDOW_ICON,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    widgetWindow.loadFile('src/widget.html');

    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.workAreaSize;
    widgetWindow.setPosition(width - 340, height - 100);

    widgetWindow.setMenu(null);
}

function createEditorWindow() {
    if (editorWindow && !editorWindow.isDestroyed()) {
        editorWindow.focus();
        return;
    }
    editorWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: APP_WINDOW_ICON,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });
    const thisWindow = editorWindow;
    editorWindow.loadFile('src/editor.html');
    editorWindow.on('closed', () => {
        if (editorWindow === thisWindow) {
            editorWindow = null;
        }
    });
}

function createDashboardWindow() {
    if (editorWindow && !editorWindow.isDestroyed()) {
        editorWindow.close();
        editorWindow = null;
    }
    const dashboardWindow = new BrowserWindow({
        icon: APP_WINDOW_ICON,
        width: 1000,
        height: 700,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });
    dashboardWindow.loadFile('src/dashboard.html');
}

// ========== Gumroad License System ==========
const LICENSE_PATH = path.join(app.getPath('userData'), 'license.json');
const GUMROAD_PRODUCT_ID = 'FpJLXvcmJUCfMv-RfnDgwQ==';
// Unpackaged dev only: STEPTUT_DEV is ignored for packaged installs (AppImage, NSIS, .app).
const DEV_MODE = !app.isPackaged && (process.env.STEPTUT_DEV === '1' || process.env.STEPTUT_DEV === 'true');

function loadSavedLicense() {
    try {
        if (fs.existsSync(LICENSE_PATH)) {
            return JSON.parse(fs.readFileSync(LICENSE_PATH, 'utf8'));
        }
    } catch (e) { /* corrupt file */ }
    return null;
}

function saveLicense(key, purchaseData) {
    fs.writeFileSync(LICENSE_PATH, JSON.stringify({
        key: key,
        activatedAt: new Date().toISOString(),
        purchase: purchaseData || {}
    }), 'utf8');
}

async function verifyGumroadLicense(licenseKey, incrementUses = true) {
    try {
        const https = require('https');
        const postData = `product_id=${encodeURIComponent(GUMROAD_PRODUCT_ID)}&license_key=${encodeURIComponent(licenseKey)}&increment_uses_count=${incrementUses}`;

        return new Promise((resolve) => {
            const req = https.request({
                hostname: 'api.gumroad.com',
                path: '/v2/licenses/verify',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Content-Length': Buffer.byteLength(postData)
                }
            }, (res) => {
                let data = '';
                res.on('data', (chunk) => data += chunk);
                res.on('end', () => {
                    try {
                        const json = JSON.parse(data);
                        if (json.success) {
                            const purchase = json.purchase || {};
                            if (purchase.refunded) {
                                resolve({ success: false, error: 'This license has been refunded.' });
                            } else if (purchase.disputed) {
                                resolve({ success: false, error: 'This license is under dispute.' });
                            } else {
                                resolve({ success: true, purchase: purchase });
                            }
                        } else {
                            resolve({ success: false, error: json.message || 'Invalid license key.' });
                        }
                    } catch (e) {
                        resolve({ success: false, error: 'Server returned an unexpected response.' });
                    }
                });
            });
            req.on('error', (e) => {
                resolve({ success: false, error: 'Connection failed: ' + e.message });
            });
            req.write(postData);
            req.end();
        });
    } catch (e) {
        return { success: false, error: 'Verification error: ' + e.message };
    }
}

let licenseWindow = null;

function createLicenseWindow() {
    licenseWindow = new BrowserWindow({
        width: 520,
        height: 620,
        resizable: false,
        frame: true,
        icon: APP_WINDOW_ICON,
        webPreferences: {
            preload: path.join(__dirname, 'license-preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        }
    });
    licenseWindow.setMenu(null);
    licenseWindow.loadFile('src/license.html');
}

// IPC: Verify license
ipcMain.handle('verify-license', async (event, key) => {
    return await verifyGumroadLicense(key, true);
});

// IPC: License activated — save and open dashboard
ipcMain.on('license-activated', (event, key) => {
    saveLicense(key, {});
    if (licenseWindow && !licenseWindow.isDestroyed()) {
        licenseWindow.close();
    }
    createDashboardWindow();
});

// IPC: Open external link
ipcMain.on('open-external', (event, url) => {
    shell.openExternal(url);
});

ipcMain.handle('get-public-config', () => ({
    productName: appConfig.PRODUCT_NAME,
    appPublicUrl: appConfig.APP_PUBLIC_URL,
    supportEmail: appConfig.SUPPORT_EMAIL,
    authorName: appConfig.AUTHOR_NAME,
    authorSite: appConfig.AUTHOR_SITE,
    gumroadProductUrl: appConfig.GUMROAD_PRODUCT_URL
}));

ipcMain.handle('get-brand-logo-data-url', () => {
    try {
        const p = path.join(__dirname, 'steptut.png');
        if (!fs.existsSync(p)) return '';
        return 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
    } catch (e) {
        return '';
    }
});

/** Show dashboard if licensed (or dev mode); otherwise license screen. Used on startup and macOS dock re-open. */
async function presentLicenseOrDashboard() {
    if (DEV_MODE) {
        console.log('[License] Unpackaged dev build — STEPTUT_DEV skips Gumroad (not available in production packages)');
        createDashboardWindow();
        return;
    }
    const saved = loadSavedLicense();
    if (saved && saved.key) {
        const result = await verifyGumroadLicense(saved.key, false);
        if (result.success) {
            createDashboardWindow();
        } else {
            try { fs.unlinkSync(LICENSE_PATH); } catch (e) {}
            createLicenseWindow();
        }
    } else {
        createLicenseWindow();
    }
}

app.whenReady().then(async () => {
    await presentLicenseOrDashboard();

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) {
            void presentLicenseOrDashboard();
        }
    });

    // Registering global hooks
    uIOhook.on('mousedown', async (e) => {
        if (!isRecording || isPaused) return;

        // Check if the click is on the widget window
        if (widgetWindow && widgetWindow.isFocused()) return;

        const now = Date.now();
        if (now - lastCaptureTime < MIN_CAPTURE_INTERVAL) return;
        lastCaptureTime = now;

        // Capture the native hook coordinates immediately (physical/X11 root pixels)
        const hookX = e.x;
        const hookY = e.y;

        try {
            const cursorPos = screen.getCursorScreenPoint();
            const activeDisplay = screen.getDisplayNearestPoint(cursorPos);

            // Hide the widget so it doesn't appear in the screenshot
            if (widgetWindow && !widgetWindow.isDestroyed()) {
                widgetWindow.hide();
            }
            await new Promise(r => setTimeout(r, 80));

            const imgBuffer = await screenshot({ screen: activeDisplay.id });

            // Restore the widget
            if (widgetWindow && !widgetWindow.isDestroyed()) {
                widgetWindow.showInactive();
            }
            const imgObj = nativeImage.createFromBuffer(imgBuffer);
            const imgSize = imgObj.getSize();

            const dataUrl = imgObj.toDataURL();

            // Use the actual IMAGE dimensions as the coordinate reference frame.
            // uIOhook e.x/e.y are in physical/X11 root window pixels — same space
            // as the screenshot pixels, eliminating any DIP/physical mismatch.
            let clickX, clickY;

            const scale = activeDisplay.scaleFactor || 1;
            const expectedPhysicalWidth = activeDisplay.bounds.width * scale;

            if (Math.abs(imgSize.width - expectedPhysicalWidth) > 50 && imgSize.width > expectedPhysicalWidth + 100) {
                // scrot captured the entire X root window (multi-monitor)
                // hookX/hookY are already in root window coords → match image directly
                clickX = hookX;
                clickY = hookY;
            } else {
                // Captured a single display — offset by its physical origin
                const displayPhysX = activeDisplay.bounds.x * scale;
                const displayPhysY = activeDisplay.bounds.y * scale;
                clickX = hookX - displayPhysX;
                clickY = hookY - displayPhysY;
            }

            // Clamp to image bounds
            clickX = Math.max(0, Math.min(clickX, imgSize.width));
            clickY = Math.max(0, Math.min(clickY, imgSize.height));

            const stepNumber = stepNumberOffset + recordedSteps.length + 1;
            const activeTitle = getActiveWindowTitle();
            const stepInfo = {
                id: uuidv4(),
                number: stepNumber,
                screenshot: dataUrl,
                title: `الخطوة ${stepNumber}: انقر على ${activeTitle}`,
                pageTitle: activeTitle,
                pageUrl: `Desktop/${activeTitle}`,
                timestamp: new Date(now).toISOString(),
                annotations: [],
                clickInfo: {
                    x: clickX,
                    y: clickY,
                    viewportWidth: imgSize.width,
                    viewportHeight: imgSize.height,
                    element: { tag: 'desktop', text: `نقر على ${activeTitle}` }
                },
                visibleInputs: []
            };

            recordedSteps.push(stepInfo);

            // Save timestamp relative to video start (as {stepNumber, time} object)
            if (recordingStartTime > 0) {
                stepTimestamps.push({
                    stepNumber: stepNumber,
                    time: Date.now() - recordingStartTime
                });
            }

            if (widgetWindow && !widgetWindow.isDestroyed()) {
                widgetWindow.webContents.send('recording-step', stepNumberOffset + recordedSteps.length);
            }
        } catch (err) {
            console.error('Capture error', err);
        }
    });

    uIOhook.start();

    if (app.isPackaged && appConfig.UPDATE_FEED_URL) {
        try {
            const { autoUpdater } = require('electron-updater');
            autoUpdater.setFeedURL({ provider: 'generic', url: appConfig.UPDATE_FEED_URL });
            autoUpdater.autoDownload = false;
            autoUpdater.checkForUpdatesAndNotify().catch((err) => console.warn('[Updater]', err.message));
        } catch (e) {
            console.warn('[Updater] Disabled:', e.message);
        }
    }
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
    uIOhook.stop();
});

// -- IPC Handlers --

function _startRecordingInternal(offset) {
    isRecording = true;
    isPaused = false;
    stepNumberOffset = offset || 0;
    recordedSteps = [];
    stepTimestamps = [];

    if (editorWindow) {
        editorWindow.hide();
    }
    createWidgetWindow();

    // Send initial offset to widget so counter starts from the right number
    if (widgetWindow && !widgetWindow.isDestroyed()) {
        widgetWindow.webContents.once('did-finish-load', () => {
            if (widgetWindow && !widgetWindow.isDestroyed()) {
                widgetWindow.webContents.send('recording-init', { offset: stepNumberOffset });
            }
        });
    }

    // Start ffmpeg screen recording with reduced memory footprint
    // Uses smaller resolution and lower framerate for efficiency
    // Supports both X11 and Wayland (via pipewire)
    try {
        videoTmpPath = path.join(os.tmpdir(), `steptut-rec-${Date.now()}.mkv`);
        recordingStartTime = Date.now();

        const primaryDisplay = screen.getPrimaryDisplay();
        const scaleFactor = primaryDisplay.scaleFactor || 1;

        // Reduce resolution to 720p to save memory (user can change in settings)
        const targetWidth = Math.min(Math.round(primaryDisplay.size.width * scaleFactor), 1280);
        const targetHeight = Math.min(Math.round(primaryDisplay.size.height * scaleFactor), 720);

        // Detect Wayland session for pipewire support
        const isWayland = process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland';
        const inputFormat = isWayland ? 'pipewire' : 'x11grab';
        const inputSource = isWayland ? 'auto' : `:0.0+0,0`;

        ffmpegProcess = spawn(FFMPEG_PATH, [
            '-y',
            '-f', inputFormat,
            '-framerate', '10',  // Reduced from 15 to 10fps - saves memory
            '-video_size', `${targetWidth}x${targetHeight}`,
            '-i', inputSource,
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-crf', '26',  // Higher CRF = smaller files, less memory
            '-pix_fmt', 'yuv420p',
            '-g', '30',
            '-f', 'matroska',
            videoTmpPath
        ], { stdio: ['pipe', 'pipe', 'pipe'] });

        ffmpegProcess.on('error', (err) => {
            console.error('[FFMPEG] Spawn error:', err.message);
            ffmpegProcess = null;
        });

        let stderrChunks = [];
        ffmpegProcess.stderr.on('data', (data) => {
            if (stderrChunks.length < 5) {
                stderrChunks.push(data.toString());
            }
        });

        setTimeout(() => {
            if (ffmpegProcess && ffmpegProcess.exitCode !== null) {
                console.error('[FFMPEG] Exited early! stderr:', stderrChunks.join(''));
                ffmpegProcess = null;
                videoTmpPath = null;
            } else if (ffmpegProcess) {
                console.log('[FFMPEG] Recording confirmed running (MKV):', videoTmpPath, 'Wayland:', isWayland);
            }
        }, 2000);
    } catch (err) {
        console.error('[FFMPEG] Failed to start:', err);
        ffmpegProcess = null;
        videoTmpPath = null;
    }
}

ipcMain.handle('start-recording', async () => {
    _startRecordingInternal(0);
    return true;
});

ipcMain.handle('continue-recording', async (event, existingStepCount) => {
    _startRecordingInternal(existingStepCount || 0);
    return true;
});

ipcMain.handle('pause-recording', async () => {
    isPaused = true;
    // Don't SIGSTOP ffmpeg — let it keep recording the video stream.
    // Only step capture (mousedown handler) is paused via the isPaused flag.
    if (widgetWindow && !widgetWindow.isDestroyed()) {
        widgetWindow.webContents.send('recording-paused', true);
    }
    return true;
});

ipcMain.handle('resume-recording', async () => {
    isPaused = false;
    if (widgetWindow && !widgetWindow.isDestroyed()) {
        widgetWindow.webContents.send('recording-paused', false);
    }
    return true;
});

ipcMain.handle('stop-recording', async () => {
    isRecording = false;
    isPaused = false;

    // Stop ffmpeg recording gracefully
    if (ffmpegProcess && !ffmpegProcess.killed) {
        const proc = ffmpegProcess;
        ffmpegProcess = null;

        await new Promise(resolve => {
            let resolved = false;
            const done = () => { if (!resolved) { resolved = true; resolve(); } };

            // Listen for the process to actually exit
            proc.on('close', done);
            proc.on('exit', done);

            // Try graceful stop: send 'q' to stdin
            try { proc.stdin.write('q\n'); } catch (e) { }

            // Also send SIGINT as backup (Ctrl+C equivalent)
            setTimeout(() => {
                if (!resolved && !proc.killed) {
                    try { proc.kill('SIGINT'); } catch (e) { }
                }
            }, 500);

            // Force kill after 4 seconds if still running
            setTimeout(() => {
                if (!resolved && !proc.killed) {
                    try { proc.kill('SIGKILL'); } catch (e) { }
                }
            }, 4000);

            // Safety timeout — don't block forever
            setTimeout(done, 5000);
        });

        console.log('[FFMPEG] Stopped. Video at:', videoTmpPath);
    }

    // Verify the recorded file is valid, then move to persistent storage
    if (videoTmpPath && fs.existsSync(videoTmpPath)) {
        try {
            const stat = fs.statSync(videoTmpPath);
            if (stat.size < 1024) {
                console.error('[FFMPEG] Recorded file too small:', stat.size, 'bytes — discarding');
                try { fs.unlinkSync(videoTmpPath); } catch (_) {}
                videoTmpPath = null;
            } else {
                console.log('[FFMPEG] Recorded file OK:', (stat.size / 1024 / 1024).toFixed(2), 'MB');
                // Move from /tmp/ to persistent userData directory
                const videosDir = path.join(app.getPath('userData'), 'videos');
                if (!fs.existsSync(videosDir)) fs.mkdirSync(videosDir, { recursive: true });
                const permanentPath = path.join(videosDir, path.basename(videoTmpPath));
                try {
                    fs.copyFileSync(videoTmpPath, permanentPath);
                    fs.unlinkSync(videoTmpPath);
                    videoTmpPath = permanentPath;
                    console.log('[FFMPEG] Moved to permanent storage:', permanentPath);
                } catch (moveErr) {
                    console.warn('[FFMPEG] Could not move to permanent storage, keeping in tmp:', moveErr.message);
                }
            }
        } catch (e) {
            console.error('[FFMPEG] Cannot stat recorded file:', e.message);
            videoTmpPath = null;
        }
    }

    // Close the widget window
    if (widgetWindow && !widgetWindow.isDestroyed()) {
        widgetWindow.close();
        widgetWindow = null;
    }

    // Show and reload the editor window to show new steps
    if (editorWindow && !editorWindow.isDestroyed()) {
        editorWindow.show();
        editorWindow.focus();
        editorWindow.webContents.reload();
    } else {
        editorWindow = null;
        createEditorWindow();
    }

    return true;
});

ipcMain.handle('get-recorded-data', () => {
    if (isRecording) {
        console.log('[IPC] get-recorded-data -> recording active, returning empty to protect steps');
        return [];
    }
    console.log('[IPC] get-recorded-data -> returning', recordedSteps.length, 'steps');
    const stepsToReturn = [...recordedSteps];
    recordedSteps = [];
    return stepsToReturn;
});

ipcMain.handle('get-recorded-video', () => {
    if (isRecording) {
        console.log('[IPC] get-recorded-video -> recording active, returning null to prevent premature consumption');
        return null;
    }
    if (videoTmpPath && fs.existsSync(videoTmpPath)) {
        console.log('[IPC] get-recorded-video -> returning video:', videoTmpPath, 'timestamps:', stepTimestamps.length);
        const result = {
            videoPath: videoTmpPath,
            stepTimestamps: [...stepTimestamps],
            duration: stepTimestamps.length > 0 ? stepTimestamps[stepTimestamps.length - 1].time : 0
        };
        // Clear so subsequent calls (e.g. opening a different guide) don't re-use this
        videoTmpPath = null;
        stepTimestamps = [];
        recordingStartTime = 0;
        return result;
    }
    return null;
});

ipcMain.handle('save-project', async (event, data) => {
    const projectPath = path.join(app.getPath('userData'), 'project.json');
    fs.writeFileSync(projectPath, JSON.stringify(data));
    return true;
});

ipcMain.handle('load-project', async () => {
    const projectPath = path.join(app.getPath('userData'), 'project.json');
    if (fs.existsSync(projectPath)) {
        return JSON.parse(fs.readFileSync(projectPath, 'utf8'));
    }
    return null;
});

// Since the extension uses chrome.storage for sending steps between pages,
// let's use a simple global 'steps' store — PERSISTED to disk.
const dataFilePath = path.join(app.getPath('userData'), 'steptut-data.json');

function loadGlobalSessionData() {
    try {
        if (fs.existsSync(dataFilePath)) {
            const raw = fs.readFileSync(dataFilePath, 'utf8');
            return JSON.parse(raw);
        }
    } catch (e) {
        console.error('[Persistence] Failed to load data file:', e.message);
    }
    return {};
}

function saveGlobalSessionData(data) {
    try {
        fs.writeFileSync(dataFilePath, JSON.stringify(data), 'utf8');
    } catch (e) {
        console.error('[Persistence] Failed to save data file:', e.message);
    }
}

let globalSessionData = loadGlobalSessionData();
console.log('[Persistence] Loaded', Object.keys(globalSessionData).length, 'keys from', dataFilePath);

ipcMain.handle('save-global-steps', (event, data) => {
    console.log('[IPC] save-global-steps -> saved keys:', Object.keys(data || {}));
    globalSessionData = data;
    saveGlobalSessionData(data);
    return true;
});

ipcMain.handle('get-global-steps', () => {
    console.log('[IPC] get-global-steps -> returning keys:', Object.keys(globalSessionData || {}));
    return globalSessionData;
});

ipcMain.handle('open-designer', (event, stepId) => {
    // In Electron, we can open the designer window
    const designerWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: APP_WINDOW_ICON,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });
    // We can pass data via query string or just let designer fetch global steps
    designerWindow.loadFile('src/designer.html');
});

ipcMain.handle('open-export', () => {
    const exportWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: APP_WINDOW_ICON,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });
    exportWindow.loadFile('src/export.html');
});

ipcMain.handle('open-editor', (event, guideId) => {
    if (guideId) {
        globalSessionData.loadGuideId = guideId;
    } else {
        delete globalSessionData.loadGuideId;
        delete globalSessionData.currentRecording;
    }
    saveGlobalSessionData(globalSessionData);

    const senderWindow = BrowserWindow.fromWebContents(event.sender);

    // If the sender is the editor window (e.g. it navigated to dashboard.html),
    // clear the reference before closing to prevent createEditorWindow() from
    // trying to focus a destroyed window (race condition).
    if (senderWindow === editorWindow) {
        editorWindow = null;
    }
    senderWindow.close();

    createEditorWindow();
    return true;
});

ipcMain.handle('open-external-url', (event, url) => {
    shell.openExternal(url);
    return true;
});

// --- Medium Composer Internal Spoofer ---
let mediumExportDataStore = null;

ipcMain.handle('open-medium-composer', (event, data) => {
    mediumExportDataStore = data;

    const mediumWin = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            preload: path.join(__dirname, 'medium-preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    // Spoof User-Agent to bypass Medium's "unsupported browser" restriction
    mediumWin.webContents.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    mediumWin.loadURL('https://medium.com/new-story');

    mediumWin.webContents.on('did-finish-load', () => {
        // Inject the medium-composer.js script into the Medium window
        try {
            const composerCode = fs.readFileSync(path.join(__dirname, 'medium-composer.js'), 'utf8');
            mediumWin.webContents.executeJavaScript(composerCode);
        } catch (err) {
            console.error('Failed to inject medium-composer.js:', err);
        }
    });
});

ipcMain.handle('get-medium-data', () => {
    return mediumExportDataStore;
});

// --- Notion Composer Internal Spoofer ---
let notionExportDataStore = null;

ipcMain.handle('open-notion-composer', (event, data) => {
    notionExportDataStore = data;

    const notionWin = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: APP_WINDOW_ICON,
        webPreferences: {
            preload: path.join(__dirname, 'notion-preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    notionWin.webContents.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    let composerConfirmed = false;
    let retryCount = 0;
    let injectionInterval = null;

    function injectComposer() {
        if (composerConfirmed) return;
        try {
            const composerCode = fs.readFileSync(path.join(__dirname, 'notion-composer.js'), 'utf8');
            notionWin.webContents.executeJavaScript(composerCode);
            console.log('[Notion] Composer injected (attempt', retryCount + 1, ')');
        } catch (err) {
            console.error('[Notion] Failed to inject:', err);
        }
    }

    // Inject once on initial page load
    notionWin.webContents.on('did-finish-load', () => {
        console.log('[Notion] did-finish-load:', notionWin.webContents.getURL());
        if (!composerConfirmed) {
            setTimeout(injectComposer, 2500);
        }
    });

    // Only re-inject on SPA nav if we haven't confirmed yet
    notionWin.webContents.on('did-navigate-in-page', () => {
        console.log('[Notion] SPA navigation:', notionWin.webContents.getURL());
        if (!composerConfirmed) {
            setTimeout(injectComposer, 2500);
        }
    });

    // Periodic retry with a cap of 15 attempts (60 seconds)
    injectionInterval = setInterval(() => {
        if (notionWin.isDestroyed()) {
            clearInterval(injectionInterval);
            return;
        }
        if (composerConfirmed || retryCount >= 15) {
            clearInterval(injectionInterval);
            return;
        }
        retryCount++;
        notionWin.webContents.executeJavaScript('!!document.getElementById("st-panel")').then(panelExists => {
            if (panelExists) {
                composerConfirmed = true;
                console.log('[Notion] Panel confirmed, stopping retries');
                clearInterval(injectionInterval);
            } else {
                console.log('[Notion] Retry', retryCount, '/ 15');
                injectComposer();
            }
        }).catch(() => {});
    }, 4000);

    notionWin.on('closed', () => {
        if (injectionInterval) clearInterval(injectionInterval);
        injectionInterval = null;
    });

    notionWin.loadURL('https://www.notion.so/');
});

ipcMain.handle('get-notion-data', () => {
    return notionExportDataStore;
});

ipcMain.handle('simulate-action', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;

    if (action === 'ctrl-v') {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'V', modifiers: ['control'] });
        win.webContents.sendInputEvent({ type: 'char', keyCode: 'V', modifiers: ['control'] });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'V', modifiers: ['control'] });
    } else if (action === 'backspace') {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
        win.webContents.sendInputEvent({ type: 'char', keyCode: 'Backspace' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
    } else if (action === 'enter') {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
        win.webContents.sendInputEvent({ type: 'char', keyCode: 'Return' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    } else if (action === 'escape') {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    }
    return true;
});

ipcMain.handle('write-image-clipboard', (event, dataUrl) => {
    const img = nativeImage.createFromDataURL(dataUrl);
    clipboard.writeImage(img);
    return true;
});

// ========== Clipboard Rich Text (HTML + plain fallback) ==========
ipcMain.handle('write-clipboard-html', (event, { html, text }) => {
    try {
        clipboard.write({ html: html, text: text || '' });
        return true;
    } catch (e) {
        console.error('[ClipboardHtml] Error:', e);
        return false;
    }
});

// ========== Save Text File (HTML/JSON/etc.) ==========
ipcMain.handle('save-text-file', async (event, { content, defaultName, filters }) => {
    try {
        const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
            title: 'حفظ الملف',
            defaultPath: path.join(os.homedir(), 'Desktop', defaultName || 'export.html'),
            filters: filters || [{ name: 'HTML', extensions: ['html'] }, { name: 'All Files', extensions: ['*'] }]
        });
        if (result.canceled || !result.filePath) return null;
        fs.writeFileSync(result.filePath, content, 'utf8');
        return result.filePath;
    } catch (e) {
        console.error('[SaveTextFile] Error:', e);
        return null;
    }
});

// ========== FFMPEG Export (GIF / Video) ==========
ipcMain.handle('select-save-path', async (event, opts) => {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
        title: opts.title || 'حفظ الملف',
        defaultPath: opts.defaultPath || path.join(os.homedir(), 'export'),
        filters: opts.filters || [{ name: 'All Files', extensions: ['*'] }]
    });
    return result.canceled ? null : result.filePath;
});

ipcMain.handle('export-ffmpeg', async (event, { frames, outputPath, format, fps, width }) => {
    // frames is an array of base64 data URLs (image/png)
    // format: 'gif' or 'mp4'
    // SECURITY: Validate outputPath to prevent command injection
    if (!outputPath) return { success: false, error: 'Output path required' };
    const sanitizedOutputPath = outputPath.replace(/['"`;|$&<>()|\\]/g, '');
    if (sanitizedOutputPath !== outputPath) {
        console.warn('[FFMPEG] Output path contained unsafe characters, sanitized');
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-export-'));

    try {
        // 1. Save all frames as numbered PNGs
        for (let i = 0; i < frames.length; i++) {
            const base64Data = frames[i].replace(/^data:image\/\w+;base64,/, '');
            const framePath = path.join(tmpDir, `frame_${String(i).padStart(5, '0')}.png`);
            fs.writeFileSync(framePath, Buffer.from(base64Data, 'base64'));
        }

        // 2. Use spawn with array args (safer than execSync with strings)
        const ff = ffmpegShellBin();
        const inputPattern = path.join(tmpDir, 'frame_%05d.png');

        if (format === 'gif') {
            const palettePath = path.join(tmpDir, 'palette.png');
            const paletteArgs = ['-y', '-framerate', String(fps || 1), '-i', inputPattern,
                '-vf', `fps=${fps || 1},scale=${width || -1}:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=diff`,
                palettePath];
            await new Promise((resolve, reject) => {
                const proc = spawn(ff, paletteArgs, { timeout: 60000, windowsHide: true });
                let err = '';
                proc.stderr.on('data', d => err += d.toString());
                proc.on('error', reject);
                proc.on('close', code => code === 0 ? resolve() : reject(new Error(err)));
            });

            const gifArgs = ['-y', '-framerate', String(fps || 1), '-i', inputPattern,
                '-i', palettePath,
                '-lavfi', `fps=${fps || 1},scale=${width || -1}:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
                sanitizedOutputPath];
            await new Promise((resolve, reject) => {
                const proc = spawn(ff, gifArgs, { timeout: 120000, windowsHide: true });
                let err = '';
                proc.stderr.on('data', d => err += d.toString());
                proc.on('error', reject);
                proc.on('close', code => code === 0 ? resolve() : reject(new Error(err)));
            });
        } else {
            const mp4Args = ['-y', '-framerate', String(fps || 1), '-i', inputPattern,
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'slow',
                '-crf', '18', '-vf', `scale=${width || -1}:-2:flags=lanczos,pad=ceil(iw/2)*2:ceil(ih/2)*2`,
                sanitizedOutputPath];
            await new Promise((resolve, reject) => {
                const proc = spawn(ff, mp4Args, { timeout: 120000, windowsHide: true });
                let err = '';
                proc.stderr.on('data', d => err += d.toString());
                proc.on('error', reject);
                proc.on('close', code => code === 0 ? resolve() : reject(new Error(err)));
            });
        }

        // 3. Cleanup temp files
        if (fs.existsSync(tmpDir)) {
            const tmpFiles = fs.readdirSync(tmpDir);
            tmpFiles.forEach(f => { try { fs.unlinkSync(path.join(tmpDir, f)); } catch (e) { } });
            fs.rmdirSync(tmpDir);
        }

        return { success: true, path: sanitizedOutputPath };
    } catch (err) {
        // Cleanup on error
        try {
            if (fs.existsSync(tmpDir)) {
                const tmpFiles = fs.readdirSync(tmpDir);
                tmpFiles.forEach(f => { try { fs.unlinkSync(path.join(tmpDir, f)); } catch (e) { } });
                fs.rmdirSync(tmpDir);
            }
        } catch (e) { }
        console.error('[FFMPEG Export Error]', err);
        return { success: false, error: err.message || String(err) };
    }
});

// ========== OpenCode local bridge (free-tier models only work from within OpenCode) ==========
function resolveOpencodeBin() {
    const candidates = [];
    if (process.env.OPENCODE_BIN) candidates.push(process.env.OPENCODE_BIN);
    const home = os.homedir();
    candidates.push(path.join(home, '.opencode', 'bin', 'opencode'));
    candidates.push(path.join(home, '.local', 'bin', 'opencode'));
    try {
        const { execFileSync } = require('child_process');
        const which = process.platform === 'win32' ? 'where' : 'which';
        const found = execFileSync(which, ['opencode'], { encoding: 'utf8', timeout: 3000, shell: false }).split(/\r?\n/)[0].trim();
        if (found) candidates.push(found);
    } catch (e) { }
    for (const c of candidates) {
        try { if (c && fs.existsSync(c)) return c; } catch (e) { }
    }
    return null;
}

let _ocServe = null; // { url, password, proc, readyAt }

async function ensureOpencodeServe(timeoutMs = 45000) {
    if (_ocServe && _ocServe.proc && !_ocServe.proc.killed) {
        try {
            const health = await ocHttp(_ocServe, 'GET', '/global/health', null, 3000);
            if (health && !health.error) return _ocServe;
        } catch (e) { /* restart below */ }
        try { _ocServe.proc.kill(); } catch (e) { }
        _ocServe = null;
    }
    const bin = resolveOpencodeBin();
    if (!bin) return { error: 'opencode CLI not found — install from https://opencode.ai' };

    const password = process.env.OPENCODE_SERVER_PASSWORD || require('crypto').randomBytes(18).toString('base64');
    // Prefer an ephemeral high port to avoid clashing with a user-started server
    const port = 43000 + (Date.now() % 2000);
    const env = Object.assign({}, process.env, { OPENCODE_SERVER_PASSWORD: password });
    delete env.OPENCODE_CLIENT;
    // If OPENCODE_CLIENT was set, drop related bits that can confuse serve
    const proc = spawn(bin, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], {
        env: env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false
    });
    let stderrBuf = '';
    proc.stderr.on('data', (d) => { stderrBuf += String(d); if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000); });
    proc.stdout.on('data', () => { });
    proc.on('error', (e) => { logLine('ERROR', '[OpenCode] serve spawn error: ' + e.message); });
    proc.on('exit', (code) => {
        logLine('WARN', '[OpenCode] serve exited code=' + code + (stderrBuf ? ' err=' + stderrBuf.slice(-300) : ''));
        if (_ocServe && _ocServe.proc === proc) _ocServe = null;
    });

    const candidate = { url: 'http://127.0.0.1:' + port, password, proc, port };
    let lastHealth = '';
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 400));
        if (proc.killed || proc.exitCode != null) {
            return { error: 'opencode serve failed to start: ' + (stderrBuf.slice(-400) || 'exit ' + proc.exitCode) };
        }
        try {
            const health = await ocHttp(candidate, 'GET', '/global/health', null, 3000);
            if (health && !health.error) {
                _ocServe = candidate;
                logLine('INFO', '[OpenCode] local serve ready at ' + candidate.url);
                return _ocServe;
            }
            if (health && health.status) lastHealth = health.status + ':' + String(health.error || '').slice(0, 80);
        } catch (e) { /* not up yet */ }
    }
    try { proc.kill(); } catch (e) { }
    return { error: 'opencode serve timed out: ' + (lastHealth || stderrBuf.slice(-400) || 'no response') };
}

async function ocHttp(serve, method, pathname, body, timeoutMs = 30000) {
    const http = require('http');
    return new Promise((resolve) => {
        try {
            const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
            const headers = { 'Content-Type': 'application/json' };
            if (serve.password) headers['Authorization'] = 'Basic ' + Buffer.from('opencode:' + serve.password).toString('base64');
            if (payload) headers['Content-Length'] = payload.length;
            const u = new URL(serve.url + pathname);
            const req = http.request({
                hostname: u.hostname,
                port: u.port,
                path: u.pathname + u.search,
                method: method,
                headers: headers,
                timeout: timeoutMs
            }, (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (c) => { data += c; if (data.length > 8 * 1024 * 1024) { try { res.destroy(); } catch (e) { } } });
                res.on('end', () => {
                    if (res.statusCode && res.statusCode >= 400) {
                        let msg = data.slice(0, 400);
                        try { const j = JSON.parse(data); msg = j.message || j.error || msg; } catch (e) { }
                        resolve({ error: 'HTTP ' + res.statusCode + ': ' + msg, status: res.statusCode, data: data });
                        return;
                    }
                    try { resolve({ ok: true, json: JSON.parse(data), data, status: res.statusCode }); }
                    catch (e) { resolve({ ok: true, json: null, data, status: res.statusCode }); }
                });
            });
            req.on('error', (e) => resolve({ error: e.message }));
            req.on('timeout', () => { try { req.destroy(); } catch (e) { } resolve({ error: 'timeout' }); });
            if (payload) req.write(payload);
            req.end();
        } catch (e) {
            resolve({ error: e.message });
        }
    });
}

/** Parse a full OpenAI-compatible completion body → text + diagnostics (never silent-empty). */
function extractOpenAiChatResult(json) {
    const choice = json && json.choices && json.choices[0];
    if (!choice) {
        return { text: '', finishReason: null, usage: json && json.usage, emptyReason: 'no_choices', rawKeys: json ? Object.keys(json).slice(0, 20) : [] };
    }
    const msg = choice.message || {};
    let text = '';
    const content = msg.content;
    if (Array.isArray(content)) {
        text = content.map((p) => (typeof p === 'string' ? p : (p && p.text) || '')).join('');
    } else if (typeof content === 'string') {
        text = content;
    }
    const finishReason = choice.finish_reason || choice.stop_reason || null;
    const reasoning = String(msg.reasoning_content || msg.reasoning || '');
    const textStr = String(text || '');
    if (!textStr.trim()) {
        let emptyReason = 'empty_content';
        if (finishReason === 'length') emptyReason = 'max_tokens_hit';
        else if (reasoning && reasoning.trim()) emptyReason = 'reasoning_only';
        else if (msg.refusal) emptyReason = 'refusal:' + msg.refusal;
        else if (!choice) emptyReason = 'no_choices';
        return {
            text: '',
            finishReason,
            usage: json && json.usage,
            emptyReason,
            reasoningChars: reasoning.length,
            messageKeys: Object.keys(msg),
            rawSnippet: JSON.stringify(json).slice(0, 400)
        };
    }
    return { text: textStr.trim(), finishReason, usage: json && json.usage, emptyReason: null };
}

function emptyCompletionError(diag, provider, model) {
    const fr = diag && diag.finishReason;
    const reason = (diag && diag.emptyReason) || 'empty';
    let hint = '';
    if (reason === 'max_tokens_hit') hint = ' — كل الـ tokens راحت على التفكير/الإجابة قصّت. جرّب maxTokens أعلى أو موديل أسرع.';
    else if (reason === 'reasoning_only') hint = ' — الموديل رجّع thinking بس من غير نص. جرّب stream أو موديل تاني.';
    else if (reason === 'refusal') hint = ' — الموديل رفض الإجابة.';
    else hint = ' — الاتصال نجح بس الموديل مرجّع نص فاضي. جرّب موديل 👓 تاني أو أعد المحاولة.';
    const usage = diag && diag.usage;
    let usageBit = '';
    if (usage) {
        const pt = usage.prompt_tokens != null ? usage.prompt_tokens : '?';
        const ct = usage.completion_tokens != null ? usage.completion_tokens : '?';
        usageBit = ' usage=p' + pt + '/c' + ct;
    }
    return 'رد فاضي من ' + provider + '/' + model + ' (finish_reason=' + (fr || 'null') + usageBit + ')' + hint;
}

/** Bridge OpenCode free models through a local `opencode serve` process (free tier blocks external callers). */
async function opencodeBridgeChat({ messages, model, maxTokens, temperature, timeoutMs, stream, event, imgCount }) {
    const serve = await ensureOpencodeServe(45000);
    if (serve && serve.error) return { error: serve.error };

    // Normalize model id → { providerID, modelID }
    let providerID = 'opencode';
    let modelID = String(model || '');
    if (modelID.includes('/')) {
        const slash = modelID.indexOf('/');
        providerID = modelID.slice(0, slash);
        modelID = modelID.slice(slash + 1);
    }
    if (!modelID) return { error: 'No model selected for OpenCode bridge' };

    // Flatten chat → system + user text + image parts (data URLs)
    let systemText = '';
    const textChunks = [];
    const fileParts = [];
    (messages || []).forEach((m) => {
        const role = m.role || 'user';
        const pushText = (t) => {
            if (!t) return;
            if (role === 'system') systemText += (systemText ? '\n\n' : '') + t;
            else textChunks.push('[' + role + '] ' + t);
        };
        if (Array.isArray(m.content)) {
            m.content.forEach((p) => {
                if (p.type === 'text' && p.text) pushText(p.text);
                else if (p.type === 'image_url' && p.image_url && p.image_url.url) {
                    // No hard cap — send every frame/screenshot the UI provided
                    fileParts.push({
                        type: 'file',
                        mime: 'image/png',
                        filename: 'frame-' + (fileParts.length + 1) + '.png',
                        url: p.image_url.url
                    });
                }
            });
        } else if (typeof m.content === 'string' && m.content) {
            pushText(m.content);
        }
    });
    const prompt = textChunks.join('\n\n');
    if (!prompt && !fileParts.length) return { error: 'Empty prompt for OpenCode bridge' };

    // Default system: free models love meta preambles — force final output only
    const defaultSystem = 'You produce the FINAL requested output directly and completely.\n' +
        'Never announce the task. Never say "I will", "I\'ll draft", "Here is", or ask questions.\n' +
        'If the user is asking for a voiceover/narration script for a how-to / tutorial video:\n' +
        '- You are writing high-quality spoken narration the voice actor will read over the screen recording.\n' +
        '- Cover every step the user is learning, in order, at natural speaking pace — no fixed word budget, no artificial shortening.\n' +
        '- Friendly, clear, professional; concrete actions (what to click and why); plain spoken English only.\n' +
        '- No markdown, no headings, no emojis, no stage directions, no timestamps in the output.\n' +
        'Output only the finished content — no meta commentary before or after.';
    const sys = (systemText ? systemText + '\n\n' : '') + defaultSystem;

    const parts = [];
    if (prompt) parts.push({ type: 'text', text: prompt });
    fileParts.forEach((f) => parts.push(f));

    function isMetaOnly(text) {
        const t = String(text || '').trim();
        if (!t) return true;
        const startsIntent = /^(i['’]?ll|i will|let me|allow me|sure[,\s]|of course[,\s]|okay[,\s]|ok[,\s])/i.test(t);
        if (startsIntent) {
            // Intent line with no real body after it
            const stripped = stripMetaPreamble(t);
            if (stripped.length < 40) return true;
            // Single-sentence "I'll …" plan (no newline, short)
            if (!/\n/.test(t) && t.split(/\s+/).length < 50) return true;
            // Still leading with another intent phrase
            if (/^(i['’]?ll|i will|let me)\b/i.test(stripped) && stripped.split(/\s+/).length < 40) return true;
        }
        if (t.length < 80) {
            if (startsIntent) return true;
            if (/\b(draft|write|create|generate|prepare)\b[\s\S]{0,80}\b(script|article|response|answer|voiceover)\b/i.test(t) && t.split(/\s+/).length < 40) return true;
        }
        return false;
    }

    function stripMetaPreamble(text) {
        let t = String(text || '').trim();
        // Drop leading intent sentence(s) if a real body follows
        const m = t.match(/^(?:i['’]?ll|i will|let me|allow me|sure[,\s]+|of course[,\s]+|okay[,\s]+|ok[,\s]+)[^\n]{0,200}[.:]\s*(?:\n|$)/i);
        if (m && t.length > m[0].length + 40) t = t.slice(m[0].length).trim();
        else {
            // one-line intent covering the whole string → empty (meta-only)
            const mWhole = t.match(/^(?:i['’]?ll|i will|let me|allow me)\b[^\n]{0,200}[.:]\s*$/i);
            if (mWhole) return '';
        }
        const m2 = t.match(/^(?:here(?:'s| is)|the (?:script|article|output)(?: is)?|below is)[\s:]+\n?/i);
        if (m2 && t.length > m2[0].length + 40) t = t.slice(m2[0].length).trim();
        return t;
    }

    async function runOnce(systemOverride) {
        const created = await ocHttp(serve, 'POST', '/session', { title: 'steptut-ai' }, 15000);
        if (created.error || !created.json) {
            return { error: 'OpenCode session create failed: ' + (created.error || 'no body') };
        }
        const sessionID = created.json.id || created.json.sessionID || created.json;
        if (!sessionID || typeof sessionID !== 'string') {
            return { error: 'OpenCode session create returned no id: ' + JSON.stringify(created.json).slice(0, 200) };
        }

        const body = {
            model: { providerID: providerID, modelID: modelID },
            system: systemOverride || sys,
            parts: parts,
            tools: {}
        };

        const sent = await ocHttp(serve, 'POST', '/session/' + encodeURIComponent(sessionID) + '/prompt_async', body, 30000);
        if (sent.error) {
            try { await ocHttp(serve, 'DELETE', '/session/' + encodeURIComponent(sessionID), null, 5000); } catch (e) { }
            return { error: 'OpenCode prompt failed: ' + sent.error };
        }

        let lastText = '';
        let sawError = null;
        const deadline = Date.now() + Math.min(timeoutMs || 180000, Math.max(30000, (timeoutMs || 180000)));
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 900));
            const list = await ocHttp(serve, 'GET', '/session/' + encodeURIComponent(sessionID) + '/message?limit=20', null, 15000);
            if (list.error) { sawError = list.error; continue; }
            const parsed = parseBridgeMessages(list.json);
            if (parsed.err) sawError = parsed.err;
            if (parsed.acc) {
                if (stream && event && parsed.acc !== lastText) {
                    try { event.sender.send('ai-article-stream', { text: parsed.acc, done: false }); } catch (e) { }
                }
                lastText = parsed.acc;
            }
            if (lastText.trim() && parsed.completed) break;
            if (parsed.done && lastText.trim()) break;
            if (parsed.done && !lastText.trim() && sawError) break;
            if (parsed.done && !lastText.trim()) {
                await new Promise((r) => setTimeout(r, 500));
                const list2 = await ocHttp(serve, 'GET', '/session/' + encodeURIComponent(sessionID) + '/message?limit=20', null, 15000);
                if (!list2.error) {
                    const p2 = parseBridgeMessages(list2.json);
                    if (p2.acc) lastText = p2.acc;
                    if (p2.err) sawError = p2.err;
                }
                break;
            }
        }

        try { await ocHttp(serve, 'DELETE', '/session/' + encodeURIComponent(sessionID), null, 5000); } catch (e) { /* keep server */ }
        return { text: lastText, sawError: sawError };
    }

    function parseBridgeMessages(listJson) {
        const arr = Array.isArray(listJson) ? listJson
            : (listJson && (listJson.messages || listJson.items)) || [];
        let acc = '';
        let done = false;
        let err = null;
        let completed = false;
        for (const item of arr) {
            const info = item.info || item;
            const role = info.role || item.role;
            if (role !== 'assistant') continue;
            const partsArr = item.parts || info.parts || [];
            for (const part of partsArr) {
                if (part.type === 'text' && part.text) acc += part.text;
            }
            const e = info.error || item.error;
            if (e) {
                done = true;
                let msg = e;
                if (typeof e === 'object') {
                    msg = (e.data && (e.data.message || e.data.error)) || e.message || e.name || JSON.stringify(e);
                }
                err = String(msg).slice(0, 500);
            }
            const st = info.status || item.status;
            const time = info.time || item.time;
            if (st === 'completed' || st === 'error' || st === 'idle') {
                done = true;
                if (st === 'completed' || st === 'idle') completed = true;
            }
            if (time && time.completed) { done = true; completed = true; }
        }
        return { acc, done, err, completed, count: arr.length };
    }

    const t0 = Date.now();
    let result = await runOnce();
    if (result.error) return result;

    let lastText = stripMetaPreamble(result.text);
    let sawError = result.sawError;

    // If model returned only "I'll draft…" meta — retry with a harder system
    if (isMetaOnly(lastText) || !lastText.trim()) {
        logLine('WARN', '[OpenCode] bridge meta/empty (' + String(result.text || '').trim().length + ' chars) — retrying');
        const hardSystem = defaultSystem + '\n' +
            'CRITICAL: Your FIRST words must be real content from the task itself, not a plan.\n' +
            'If asked for a script or article, start immediately with the first sentence of that text.\n' +
            'Never describe the task. Never say "I\'ll draft/prepare/write". Just output the finished text.';
        for (let attempt = 0; attempt < 2 && (isMetaOnly(lastText) || !lastText.trim()); attempt++) {
            const retry = await runOnce(hardSystem + (attempt ? '\nAttempt ' + (attempt + 2) + ': still emit only final content.' : ''));
            if (retry && !retry.error) {
                const stripped = stripMetaPreamble(retry.text);
                if (stripped.trim() && !isMetaOnly(stripped)) {
                    lastText = stripped;
                    sawError = retry.sawError || sawError;
                } else if (!lastText.trim()) {
                    lastText = stripped || lastText;
                    sawError = retry.sawError || sawError;
                }
            } else if (retry && retry.text && !lastText.trim()) {
                lastText = stripMetaPreamble(retry.text);
                sawError = retry.sawError || sawError;
            } else if (retry && retry.error && !lastText.trim()) {
                return retry;
            }
        }
    }

    lastText = stripMetaPreamble(lastText);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (lastText && lastText.trim()) {
        logLine('INFO', '[OpenCode] bridge ok model=' + providerID + '/' + modelID + ' in ' + secs + 's chars=' + lastText.trim().length);
        if (stream && event) {
            try { event.sender.send('ai-article-stream', { text: lastText.trim(), done: true }); } catch (e) { }
        }
        return { text: lastText.trim(), bridge: 'opencode-serve' };
    }
    const errMsg = sawError || 'no assistant text in ' + secs + 's';
    logLine('ERROR', '[OpenCode] bridge empty/error: ' + errMsg);
    const prettyErr = sawError
        ? 'OpenCode bridge فشل: ' + errMsg
        : emptyCompletionError({ emptyReason: 'bridge_empty' }, 'opencode', providerID + '/' + modelID);
    return { error: prettyErr, empty: true };
}

// ========== Translation via Google Translate (Free API) with retry and rate limiting ==========
const translateCache = new Map(); // Simple in-memory cache
let lastTranslateTime = 0;

ipcMain.handle('translate-text', async (event, text, fromLang, toLang) => {
    if (!text || !text.trim()) return '';

    const cacheKey = `${fromLang}:${toLang}:${text}`;
    if (translateCache.has(cacheKey)) {
        return translateCache.get(cacheKey);
    }

    // Rate limiting: minimum 100ms between requests
    const now = Date.now();
    if (now - lastTranslateTime < 100) {
        await new Promise(r => setTimeout(r, 100 - (now - lastTranslateTime)));
    }
    lastTranslateTime = Date.now();

    const https = require('https');
    const encodedText = encodeURIComponent(text);
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${fromLang || 'ar'}&tl=${toLang || 'en'}&dt=t&q=${encodedText}`;

    const maxRetries = 3;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            const result = await new Promise((resolve, reject) => {
                https.get(url, (res) => {
                    let data = '';
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => resolve({ statusCode: res.statusCode, data }));
                }).on('error', reject);
            });

            if (result.statusCode === 429) {
                // Rate limited - wait and retry
                await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
                continue;
            }

            if (result.statusCode !== 200) {
                throw new Error(`HTTP ${result.statusCode}`);
            }

            const parsed = JSON.parse(result.data);
            let translated = '';
            if (parsed && parsed[0]) {
                parsed[0].forEach(segment => {
                    if (segment && segment[0]) translated += segment[0];
                });
            }
            const finalText = translated || text;
            translateCache.set(cacheKey, finalText);
            return finalText;
        } catch (e) {
            console.error(`[Translate] Attempt ${attempt + 1} failed:`, e.message);
            if (attempt === maxRetries - 1) return text; // Return original on final failure
            await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
        }
    }
    return text;
});

// ========== Save Video File (Copy to User-Chosen Location) ==========
ipcMain.handle('save-video-file', async (event, srcPath, defaultName, blurRegions) => {
    try {
        if (!srcPath || !fs.existsSync(srcPath)) return null;
        const ext = path.extname(srcPath).toLowerCase();
        const filters = ext === '.mkv'
            ? [{ name: 'Matroska Video', extensions: ['mkv'] }, { name: 'MP4 Video', extensions: ['mp4'] }]
            : [{ name: 'MP4 Video', extensions: ['mp4'] }, { name: 'Matroska Video', extensions: ['mkv'] }];
        const result = await dialog.showSaveDialog({
            title: 'حفظ الفيديو',
            defaultPath: defaultName || 'video' + ext,
            filters: filters
        });
        if (result.canceled || !result.filePath) return null;
        const destExt = path.extname(result.filePath).toLowerCase();
        const hasBlur = blurRegions && blurRegions.length > 0;

        if (hasBlur) {
            // Use trunc(iw/2)*2 to ensure even dimensions but preserve original resolution
            const scaleFilter = "scale=trunc(iw/2)*2:trunc(ih/2)*2";
            const fullFilter = _buildBlurFilterChain(blurRegions, scaleFilter, 0);
            execSync(`${ffmpegShellBin()} -y -i "${srcPath}" -vf "${fullFilter}" -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p "${result.filePath}"`, { timeout: 120000, windowsHide: true });
        } else if (destExt === ext) {
            fs.copyFileSync(srcPath, result.filePath);
        } else {
            execSync(`${ffmpegShellBin()} -y -i "${srcPath}" -c copy "${result.filePath}"`, { timeout: 60000, windowsHide: true });
        }
        return result.filePath;
    } catch (e) {
        console.error('[SaveVideoFile] Error:', e);
        return null;
    }
});

// ========== Read File as Base64 (For Embedding Extracted Clips) ==========
ipcMain.handle('read-file-base64', (event, filePath) => {
    try {
        if (!fs.existsSync(filePath)) return null;
        const ext = path.extname(filePath).toLowerCase();
        const mimeMap = { '.gif': 'image/gif', '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
        const mime = mimeMap[ext] || 'application/octet-stream';
        const base64 = fs.readFileSync(filePath).toString('base64');
        return `data:${mime};base64,${base64}`;
    } catch (e) {
        console.error('[ReadFileBase64] Error:', e);
        return null;
    }
});

// ========== Extract Single Frame from Video (for OCR) ==========
ipcMain.handle('extract-video-frame', async (event, videoPath, timestampMs, maxWidth) => {
    try {
        if (!videoPath || !fs.existsSync(videoPath)) return null;
        const tmpFrame = path.join(os.tmpdir(), `gf-frame-${Date.now()}.png`);
        const tSec = (timestampMs / 1000).toFixed(3);
        const scaleFilter = maxWidth ? ` -vf "scale='min(${maxWidth},iw)':-2"` : '';
        execSync(`${ffmpegShellBin()} -y -ss ${tSec} -i "${videoPath}" -frames:v 1 -q:v 2${scaleFilter} "${tmpFrame}"`, { timeout: 15000, windowsHide: true });
        if (!fs.existsSync(tmpFrame)) return null;
        const base64 = fs.readFileSync(tmpFrame).toString('base64');
        try { fs.unlinkSync(tmpFrame); } catch (e) { }
        return 'data:image/png;base64,' + base64;
    } catch (e) {
        console.error('[ExtractFrame] Error:', e.message);
        return null;
    }
});

// ========== Extract Video Clip via FFMPEG ==========

function _buildBlurFilterChain(blurRegions, scaleFilter, clipStartSec) {
    if (!blurRegions || blurRegions.length === 0) return scaleFilter;

    // Apply scale first, then draw opaque black boxes over each region.
    // Auto-detected regions carry start/end (seconds) → only draw while visible.
    // Manual regions without timing stay full-length.
    const clipStart = Number.isFinite(clipStartSec) ? clipStartSec : 0;
    let filters = scaleFilter;
    for (let i = 0; i < blurRegions.length; i++) {
        const r = blurRegions[i];
        const x = `iw*${parseFloat(r.x.toFixed(4))}`;
        const y = `ih*${parseFloat(r.y.toFixed(4))}`;
        const w = `iw*${parseFloat(r.w.toFixed(4))}`;
        const h = `ih*${parseFloat(r.h.toFixed(4))}`;
        let enable = '';
        if (Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start) {
            const s = Math.max(0, r.start - clipStart);
            const e = Math.max(s + 0.05, r.end - clipStart);
            enable = `:enable='between(t,${s.toFixed(3)},${e.toFixed(3)})'`;
        }
        filters += `,drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=black:t=fill${enable}`;
    }
    return filters;
}

ipcMain.handle('extract-video-clip', async (event, { videoPath, startMs, endMs, outputPath, format, blurRegions }) => {
    if (!videoPath || !fs.existsSync(videoPath)) {
        return { success: false, error: 'ملف الفيديو غير موجود: ' + (videoPath || '(فارغ)') };
    }

    // Verify file has actual content
    let fileSize = 0;
    try {
        fileSize = fs.statSync(videoPath).size;
        if (fileSize < 4096) {
            return { success: false, error: 'ملف الفيديو فارغ أو تالف (حجمه ' + fileSize + ' بايت). سجّل مرة أخرى.' };
        }
    } catch (e) {
        return { success: false, error: 'تعذر قراءة ملف الفيديو' };
    }

    console.log('[Extract Clip] Input:', videoPath, '(' + (fileSize / 1024 / 1024).toFixed(2) + ' MB)',
        'start:', startMs, 'end:', endMs, 'format:', format,
        'blurRegions:', (blurRegions || []).length);

    try {
        const startSec = (startMs / 1000).toFixed(3);
        const durationSec = ((endMs - startMs) / 1000).toFixed(3);
        // Remove the min(1280,iw) scale to prevent zooming/cropping. Just ensure even dimensions for x264.
        const scaleFilter = "scale=trunc(iw/2)*2:trunc(ih/2)*2";
        const fullFilter = _buildBlurFilterChain(blurRegions, scaleFilter, startSec);

        if (format === 'gif') {
            const tmpPalette = path.join(os.tmpdir(), `palette-${Date.now()}.png`);
            execSync(`${ffmpegShellBin()} -y -ss ${startSec} -t ${durationSec} -i "${videoPath}" -vf "fps=10,${fullFilter},palettegen" "${tmpPalette}"`, { timeout: 30000, windowsHide: true });
            execSync(`${ffmpegShellBin()} -y -ss ${startSec} -t ${durationSec} -i "${videoPath}" -i "${tmpPalette}" -lavfi "fps=10,${fullFilter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5" "${outputPath}"`, { timeout: 60000, windowsHide: true });
            try { fs.unlinkSync(tmpPalette); } catch (e) { }
        } else {
            execSync(`${ffmpegShellBin()} -y -ss ${startSec} -t ${durationSec} -i "${videoPath}" -vf "${fullFilter}" -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p "${outputPath}"`, { timeout: 60000, windowsHide: true });
        }

        // Verify output
        if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 1024) {
            return { success: false, error: 'فشل إنتاج ملف التصدير — حاول مرة أخرى' };
        }

        return { success: true, path: outputPath };
    } catch (err) {
        const stderr = err.stderr ? err.stderr.toString().slice(-500) : '';
        console.error('[Extract Clip Error]', err.message, stderr);

        // Provide user-friendly error
        if (stderr.includes('moov atom not found') || stderr.includes('Invalid data')) {
            return { success: false, error: 'ملف الفيديو تالف (تم تسجيله بنسخة قديمة). سجّل شرح جديد وسيعمل بشكل سليم.' };
        }
        return { success: false, error: 'خطأ في التصدير: ' + (err.message || String(err)).slice(0, 200) };
    }
});

// ========== AI Chat Completion ==========
ipcMain.handle('ai-chat-completion', async (event, { provider, apiKey, model, messages, customBaseUrl, maxTokens, temperature, timeoutMs, stream }) => {
    const https = require('https');
    const http = require('http');

    // Count images in the payload for logging
    let imgCount = 0;
    try {
        (messages || []).forEach(m => {
            if (Array.isArray(m.content)) m.content.forEach(p => { if (p.type === 'image_url') imgCount++; });
        });
    } catch (e) { }
    const payloadKB = Math.round((JSON.stringify(messages || {}).length) / 1024);
    logLine('INFO', '[AI] request start: provider=' + provider + ' model=' + model + ' stream=' + !!stream + ' images=' + imgCount + ' payloadKB=' + payloadKB);
    const t0 = Date.now();

    // OpenCode free-tier only works from within OpenCode — bridge via local `opencode serve`
    if (provider === 'opencode') {
        try {
            const bridged = await opencodeBridgeChat({
                messages: messages || [],
                model: model,
                maxTokens: maxTokens,
                temperature: temperature,
                timeoutMs: timeoutMs || 180000,
                stream: !!stream,
                event: event,
                imgCount: imgCount
            });
            if (bridged && !bridged.error) return bridged;
            if (bridged && bridged.error && !/HTTP 403|FreeTier|free tier/i.test(String(bridged.error))) {
                return bridged;
            }
            logLine('WARN', '[OpenCode] bridge failed (' + (bridged && bridged.error) + ') — falling back to direct Zen API');
        } catch (e) {
            logLine('WARN', '[OpenCode] bridge exception: ' + e.message + ' — falling back to direct Zen API');
        }
    }

    // Drop extra images down to keepN (in place) — for models that accept a limited number of images per prompt
    function throttleImages(msgs, keepN) {
        let kept = 0;
        (msgs || []).forEach(m => {
            if (!Array.isArray(m.content)) return;
            m.content = m.content.filter(p => {
                if (p.type !== 'image_url') return true;
                if (kept < keepN) { kept++; return true; }
                return false;
            });
        });
        let lastText = null;
        (msgs || []).forEach(m => {
            if (Array.isArray(m.content)) m.content.forEach(p => { if (p.type === 'text' && p.text) lastText = p; });
        });
        if (lastText) lastText.text += '\n\n(Note: screenshots from some steps were omitted due to model image limits — the step titles/descriptions below still describe the full workflow.)';
        return kept;
    }

    // Known per-prompt image limits: NVIDIA llama-3.2 vision models accept at most 1 image
    const IMAGE_LIMITS = {
        'meta/llama-3.2-11b-vision-instruct': 1,
        'meta/llama-3.2-90b-vision-instruct': 1
    };
    const knownLimit = IMAGE_LIMITS[String(model)];
    if (knownLimit && imgCount > knownLimit) {
        const kept = throttleImages(messages, knownLimit);
        logLine('INFO', '[AI] model ' + model + ' accepts ' + knownLimit + ' image(s)/prompt — sending ' + kept + ' of ' + imgCount + ' (others described textually)');
    }

    // --- Google Gemini: completely different API format ---
    if (provider === 'gemini') {
        return new Promise((resolve) => {
            try {
                // Translate OpenAI messages to Gemini parts format
                const parts = [];
                (messages || []).forEach(msg => {
                    if (Array.isArray(msg.content)) {
                        msg.content.forEach(item => {
                            if (item.type === 'text') {
                                parts.push({ text: item.text });
                            } else if (item.type === 'image_url' && item.image_url && item.image_url.url) {
                                const match = item.image_url.url.match(/^data:(image\/[a-z]+);base64,(.+)$/);
                                if (match) {
                                    parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
                                }
                            }
                        });
                    } else if (typeof msg.content === 'string') {
                        parts.push({ text: msg.content });
                    }
                });

                const body = JSON.stringify({
                    contents: [{ parts: parts }],
                    generationConfig: { maxOutputTokens: (maxTokens || 1024), temperature: (temperature != null ? temperature : 0.3) }
                });

                const gemPath = stream
                    ? `/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`
                    : `/v1beta/models/${model}:generateContent?key=${apiKey}`;

                function pushDelta(delta) {
                    try { event.sender.send('ai-article-stream', { text: delta, done: false }); } catch (e) { }
                }

                const req = https.request({
                    hostname: 'generativelanguage.googleapis.com',
                    path: gemPath,
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
                    timeout: (timeoutMs || 30000)
                }, (res) => {
                    if (stream && res.statusCode === 200) {
                        // SSE streaming — deltas flow continuously, so no idle-timeout issues
                        let acc = '';
                        let buf = '';
                        res.setEncoding('utf8');
                        res.on('data', (chunk) => {
                            buf += chunk;
                            let idx;
                            while ((idx = buf.indexOf('\n')) >= 0) {
                                const line = buf.slice(0, idx).replace(/\r$/, '');
                                buf = buf.slice(idx + 1);
                                if (!line || line.charAt(0) === ':') continue;
                                if (line.indexOf('data:') !== 0) continue;
                                const payload = line.slice(5).trim();
                                if (!payload || payload === '[DONE]') continue;
                                try {
                                    const j = JSON.parse(payload);
                                    let delta = '';
                                    if (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) {
                                        delta = j.candidates[0].content.parts.map(p => p.text || '').join('');
                                    }
                                    if (delta) { acc += delta; pushDelta(delta); }
                                } catch (e) { /* ignore malformed line */ }
                            }
                        });
                        res.on('end', () => {
                            logLine('INFO', '[AI] gemini stream done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + acc.length);
                            resolve({ text: acc.trim() });
                        });
                        res.on('error', (e) => {
                            if (acc.trim()) { logLine('WARN', '[AI] gemini stream interrupted: ' + e.message + ' — returning partial text'); resolve({ text: acc.trim(), partial: true }); }
                            else resolve({ error: e.message });
                        });
                        return;
                    }
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        try {
                            const json = JSON.parse(data);
                            if (res.statusCode !== 200) {
                                const raw = json.error?.message || JSON.stringify(json).slice(0, 200);
                                logLine('ERROR', '[AI] gemini ' + model + ' -> HTTP ' + res.statusCode + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's: ' + String(raw).slice(0, 300));
                                resolve({ error: 'HTTP ' + res.statusCode + ': ' + raw });
                                return;
                            }
                            const text = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts)
                                ? json.candidates[0].content.parts.map(p => p.text || '').join('')
                                : '';
                            logLine('INFO', '[AI] gemini done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + text.length);
                            resolve({ text: text.trim() });
                        } catch (e) {
                            resolve({ error: 'فشل تحليل رد Gemini: ' + data.slice(0, 200) });
                        }
                    });
                });
                req.on('error', (e) => { logLine('ERROR', '[AI] gemini request error: ' + e.message); resolve({ error: e.message }); });
                req.on('timeout', () => {
                    req.destroy();
                    logLine('ERROR', '[AI] gemini timeout after ' + ((timeoutMs || 30000) / 1000) + 's idle');
                    resolve({ error: 'انتهت مهلة الاتصال (لا استجابة لمدة ' + Math.round((timeoutMs || 30000) / 1000) + ' ثانية) — جرّب موديل أسرع أو بروفايدر تاني' });
                });
                req.write(body);
                req.end();
            } catch (e) {
                resolve({ error: e.message });
            }
        });
    }

    // --- All other providers (OpenAI-compatible + Anthropic) ---
    const endpoints = {
        openai:    'https://api.openai.com/v1/chat/completions',
        openrouter:'https://openrouter.ai/api/v1/chat/completions',
        groq:      'https://api.groq.com/openai/v1/chat/completions',
        anthropic: 'https://api.anthropic.com/v1/messages',
        deepseek:  'https://api.deepseek.com/chat/completions',
        mistral:   'https://api.mistral.ai/v1/chat/completions',
        together:  'https://api.together.xyz/v1/chat/completions',
        fireworks: 'https://api.fireworks.ai/inference/v1/chat/completions',
        cerebras:  'https://api.cerebras.ai/v1/chat/completions',
        deepinfra: 'https://api.deepinfra.com/v1/openai/chat/completions',
        novita:    'https://api.novita.ai/v3/openai/chat/completions',
        nvidia:    'https://integrate.api.nvidia.com/v1/chat/completions',
        opencode:  'https://opencode.ai/zen/v1/chat/completions'
    };

    let url = endpoints[provider];
    if (!url) {
        // Custom URL: append /chat/completions
        if (customBaseUrl) {
            try {
                const parsed = new URL(customBaseUrl);
                url = parsed.origin + parsed.pathname.replace(/\/+$/, '') + '/chat/completions';
            } catch (e) {
                return { error: 'رابط غير صالح' };
            }
        } else {
            return { error: 'رابط غير صالح' };
        }
    }

    return new Promise((resolve, reject) => {
        try {
            const parsedUrl = new URL(url);
            const isAnthropic = provider === 'anthropic';

            // Translate OpenAI vision format to Anthropic vision format
            if (isAnthropic && Array.isArray(messages)) {
                messages = messages.map(msg => {
                    if (Array.isArray(msg.content)) {
                        const newContent = msg.content.map(part => {
                            if (part.type === 'image_url' && part.image_url && part.image_url.url) {
                                const match = part.image_url.url.match(/^data:(image\/[a-z]+);base64,(.+)$/);
                                if (match) {
                                    return {
                                        type: 'image',
                                        source: { type: 'base64', media_type: match[1], data: match[2] }
                                    };
                                }
                            }
                            return part;
                        });
                        return { ...msg, content: newContent };
                    }
                    return msg;
                });
            }

            // Build request body (flags allow auto-retry variants)
            const effTemp = (temperature != null ? temperature : 0.3);
            const effMax = (maxTokens || 1024);

            function buildBody(useTemp, useMaxComp, withStream) {
                if (isAnthropic) {
                    const b = { model: model, max_tokens: effMax, messages: messages };
                    if (useTemp) b.temperature = effTemp;
                    if (withStream) b.stream = true;
                    return JSON.stringify(b);
                }
                const b = { model: model, messages: messages };
                if (useMaxComp) b.max_completion_tokens = effMax;
                else b.max_tokens = effMax;
                if (useTemp) b.temperature = effTemp;
                if (withStream) b.stream = true;
                return JSON.stringify(b);
            }

            function buildHeaders() {
                const headers = {
                    'Content-Type': 'application/json',
                    'Content-Length': 0
                };
                if (isAnthropic) {
                    headers['x-api-key'] = apiKey;
                    headers['anthropic-version'] = '2023-06-01';
                } else {
                    headers['Authorization'] = 'Bearer ' + apiKey;
                }
                if (provider === 'openrouter') {
                    headers['HTTP-Referer'] = appConfig.APP_PUBLIC_URL;
                    headers['X-Title'] = appConfig.PRODUCT_NAME;
                }
                return headers;
            }

            // Human-friendly error with actionable hints (esp. OpenRouter-style errors)
            function friendlyError(status, rawMsg) {
                const m = String(rawMsg || '');
                // OpenCode Zen free-tier blocks external (non-OpenCode) callers
                if (/FreeTierError|free tier can only be used from within OpenCode/i.test(m)) {
                    return 'موديلات OpenCode المجانية متاحة جوه تطبيق OpenCode بس — مش من بره. الحل: استخدم Google Gemini (ممتاز للفيديو/الصور) أو غيّر الموديل، أو جيب مفتاح OpenCode مدفوع من opencode.ai/auth';
                }
                if (/Invalid API key/i.test(m) && /opencode/i.test(m)) {
                    return 'مفتاح OpenCode غير صالح — جيب مفتاح جديد من opencode.ai/auth أو استخدم مزوّد تاني (Gemini مثلاً)';
                }
                let hint = '';
                if (status === 401) hint = ' — تحقق من مفتاح الـ API';
                else if (status === 402) hint = ' — لا يوجد رصيد كافٍ (اشحن حسابك)';
                else if (status === 404) hint = ' — الموديل غير موجود أو لا توجد endpoints متاحة له';
                else if (status === 429) hint = ' — تم تجاوز حد الاستخدام، انتظر قليلاً وحاول مجدداً';
                else if (/provider returned error/i.test(m)) hint = ' — مزوّد النموذج نفسه فشل مؤقتاً، جرّب موديل آخر';
                else if (/image|vision/i.test(m)) hint = ' — يبدو أن الموديل لا يدعم الصور، اختر موديل 👓 Vision';
                return 'HTTP ' + status + ': ' + (m.slice(0, 300) || 'Unknown error') + hint;
            }

            function pushDelta(delta) {
                try { event.sender.send('ai-article-stream', { text: delta, done: false }); } catch (e) { }
            }

            const reqModule = parsedUrl.protocol === 'https:' ? https : http;

            // SSE streaming — deltas flow continuously, so no idle-timeout / proxy-kill issues.
            // If the stream breaks mid-way, the partial text is returned instead of being lost.
            // NOTE: uses the OUTER promise's resolve directly (same pattern as attemptRequest) —
            // wrapping in its own new Promise would resolve an inner promise nobody awaits.
            function streamRequest(body, retriesLeft) {
                let acc = '';
                let buf = '';
                let settled = false; // guards against timeout->destroy()->error() racing the retry
                let lastFinishReason = null;
                const headers = buildHeaders();
                headers['Content-Length'] = Buffer.byteLength(body);
                headers['Accept'] = 'text/event-stream';

                const req = reqModule.request({
                    hostname: parsedUrl.hostname,
                    port: parsedUrl.port,
                    path: parsedUrl.pathname + parsedUrl.search,
                    method: 'POST',
                    headers: headers,
                    timeout: (timeoutMs || 30000)
                }, (res) => {
                    if (res.statusCode !== 200) {
                        let errData = '';
                        res.on('data', (c) => errData += c);
                        res.on('end', () => {
                            let raw = '';
                            try { const j = JSON.parse(errData); raw = j.error?.message || j.message || ''; } catch (e) { raw = errData.slice(0, 300); }
                            logLine('ERROR', '[AI-stream] ' + provider + ' ' + model + ' -> HTTP ' + res.statusCode + ': ' + String(raw).slice(0, 300));
                            // Retry on transient upstream failures
                            if (!settled && retriesLeft > 0 && res.statusCode >= 500) {
                                settled = true;
                                setTimeout(() => streamRequest(body, retriesLeft - 1), 1500);
                                return;
                            }
                            if (settled) return;
                            settled = true;
                            resolve({ error: friendlyError(res.statusCode, raw) });
                        });
                        return;
                    }
                    res.setEncoding('utf8');
                    res.on('data', (chunk) => {
                        buf += chunk;
                        let idx;
                        while ((idx = buf.indexOf('\n')) >= 0) {
                            const line = buf.slice(0, idx).replace(/\r$/, '');
                            buf = buf.slice(idx + 1);
                            if (!line || line.charAt(0) === ':') continue;
                            if (line.indexOf('data:') !== 0) continue;
                            const payload = line.slice(5).trim();
                            if (!payload || payload === '[DONE]') continue;
                            try {
                                const j = JSON.parse(payload);
                                let delta = '';
                                if (isAnthropic) {
                                    if (j.type === 'content_block_delta' && j.delta && j.delta.text) delta = j.delta.text;
                                }
                                if (j.choices && j.choices[0] && j.choices[0].finish_reason) lastFinishReason = j.choices[0].finish_reason;
                                if (!delta && j.choices && j.choices[0] && j.choices[0].delta && typeof j.choices[0].delta.content === 'string') {
                                    delta = j.choices[0].delta.content;
                                } else if (!delta && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) {
                                    delta = j.candidates[0].content.parts.map(p => p.text || '').join('');
                                }
                                if (delta) { acc += delta; pushDelta(delta); }
                            } catch (e) { /* ignore malformed line */ }
                        }
                    });
                    res.on('end', () => {
                        if (settled) return;
                        settled = true;
                        logLine('INFO', '[AI] stream done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + acc.length);
                        if (!acc.trim()) {
                            const err = emptyCompletionError({ emptyReason: 'stream_empty', finishReason: lastFinishReason }, provider, model);
                            logLine('WARN', '[AI] empty stream completion: ' + err);
                            resolve({ error: err, empty: true, finishReason: lastFinishReason });
                            return;
                        }
                        resolve({ text: acc.trim() });
                    });
                    res.on('error', (e) => {
                        if (settled) return;
                        settled = true;
                        if (acc.trim()) { logLine('WARN', '[AI] stream interrupted: ' + e.message + ' — returning partial text (' + acc.length + ' chars)'); resolve({ text: acc.trim(), partial: true }); }
                        else resolve({ error: e.message });
                    });
                });
                req.on('error', (e) => {
                    if (settled) return; // timeout path already handled this (destroy() triggers ECONNRESET)
                    settled = true;
                    if (acc.trim()) { logLine('WARN', '[AI] stream request error mid-way: ' + e.message + ' — returning partial text'); resolve({ text: acc.trim(), partial: true }); }
                    else { logLine('ERROR', '[AI] stream request error: ' + e.message); resolve({ error: e.message }); }
                });
                req.on('timeout', () => {
                    req.destroy();
                    logLine('ERROR', '[AI] stream timeout after ' + ((timeoutMs || 30000) / 1000) + 's idle, chars=' + acc.length);
                    if (settled) return;
                    if (acc.trim()) { settled = true; resolve({ text: acc.trim(), partial: true }); return; }
                    // Model never sent anything — often means the provider queue is busy. Retry once.
                    if (retriesLeft > 0) {
                        settled = true;
                        logLine('INFO', '[AI] stream timed out with no data (model likely busy/queued) — auto-retrying (' + retriesLeft + ' left)');
                        setTimeout(() => streamRequest(body, retriesLeft - 1), 2000);
                        return;
                    }
                    settled = true;
                    resolve({ error: 'انتهت مهلة الاتصال (لا استجابة لمدة ' + Math.round((timeoutMs || 30000) / 1000) + ' ثانية) — غالباً الموديل مزدحم؛ جرّب موديل آخر أو أعد المحاولة' });
                });
                req.write(body);
                req.end();
            }

            function attemptRequest(useTemp, useMaxComp, retriesLeft) {
                const body = buildBody(useTemp, useMaxComp, false);

                const headers = buildHeaders();
                headers['Content-Length'] = Buffer.byteLength(body);

                const req = reqModule.request({
                    hostname: parsedUrl.hostname,
                    port: parsedUrl.port,
                    path: parsedUrl.pathname + parsedUrl.search,
                    method: 'POST',
                    headers: headers,
                    timeout: (timeoutMs || 30000)
                }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        try {
                            const json = JSON.parse(data);
                            if (res.statusCode !== 200) {
                                const raw = json.error?.message || json.message || JSON.stringify(json).slice(0, 300);
                                logLine('ERROR', '[AI] ' + provider + ' ' + model + ' -> HTTP ' + res.statusCode + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's: ' + String(raw).slice(0, 300));
                                // Auto-retry: some reasoning models reject custom temperature
                                if (retriesLeft > 0 && useTemp && /temperature|unsupported parameter/i.test(String(raw))) {
                                    return attemptRequest(false, useMaxComp, retriesLeft - 1);
                                }
                                // Auto-retry: some models want max_completion_tokens instead of max_tokens
                                if (retriesLeft > 0 && !useMaxComp && /max_tokens|max_completion_tokens/i.test(String(raw))) {
                                    return attemptRequest(useTemp, true, retriesLeft - 1);
                                }
                                // Auto-retry: model image limit exceeded — drop extra images and retry
                                if (retriesLeft > 0 && imgCount > 0 && /image[s]?\s*(limit|may be provided|exceed)|too many images|multiple images/i.test(String(raw))) {
                                    const kept = throttleImages(messages, 1);
                                    logLine('INFO', '[AI] image-limit error — dropped to ' + kept + ' image(s), retrying');
                                    return attemptRequest(useTemp, useMaxComp, retriesLeft - 1);
                                }
                                resolve({ error: friendlyError(res.statusCode, raw) });
                                return;
                            }
                            // Extract text from response (with finish_reason diagnostics — never silent-empty)
                            let text = '';
                            let emptyDiag = null;
                            if (isAnthropic && json.content) {
                                text = json.content.map(c => c.text || '').join('');
                                if (!String(text).trim()) {
                                    emptyDiag = { finishReason: json.stop_reason || null, emptyReason: 'empty_content', usage: json.usage };
                                }
                            } else {
                                const ex = extractOpenAiChatResult(json);
                                text = ex.text || '';
                                if (ex.emptyReason) emptyDiag = ex;
                            }
                            logLine('INFO', '[AI] ' + provider + ' ' + model + ' done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + String(text).length +
                                (emptyDiag ? ' emptyReason=' + emptyDiag.emptyReason + ' finish=' + (emptyDiag.finishReason || 'null') : '') +
                                (emptyDiag && emptyDiag.reasoningChars ? ' reasoningChars=' + emptyDiag.reasoningChars : ''));
                            if (!String(text).trim()) {
                                const err = emptyCompletionError(emptyDiag || { emptyReason: 'empty_content' }, provider, model);
                                logLine('WARN', '[AI] empty completion: ' + err);
                                // Non-stream empty — one auto-retry via SSE often recovers free/reasoning models
                                if (retriesLeft > 0) {
                                    logLine('INFO', '[AI] empty non-stream completion — auto-retrying with stream');
                                    return streamRequest(buildBody(useTemp, useMaxComp, true), 1);
                                }
                                resolve({ error: err, empty: true, finishReason: emptyDiag && emptyDiag.finishReason, usage: emptyDiag && emptyDiag.usage });
                                return;
                            }
                            resolve({ text: String(text).trim() });
                        } catch (e) {
                            resolve({ error: 'فشل تحليل الرد: ' + data.slice(0, 200) });
                        }
                    });
                });
                req.on('error', (e) => { logLine('ERROR', '[AI] request error: ' + e.message); resolve({ error: e.message }); });
                req.on('timeout', () => {
                    req.destroy();
                    logLine('ERROR', '[AI] timeout after ' + ((timeoutMs || 30000) / 1000) + 's idle (non-streaming)');
                    resolve({ error: 'انتهت مهلة الاتصال (لا استجابة لمدة ' + Math.round((timeoutMs || 30000) / 1000) + ' ثانية) — جرّب موديل أسرع أو بروفايدر تاني' });
                });
                req.write(body);
                req.end();
            }

            if (stream) {
                streamRequest(buildBody(true, false, true), 1);
            } else {
                attemptRequest(true, false, 2);
            }
        } catch (e) {
            resolve({ error: e.message });
        }
    });
});

// ========== AI Article PDF Export (print-ready HTML -> hidden window -> printToPDF) ==========
ipcMain.handle('article-export-pdf', async (event, { html, suggestedName }) => {
    if (!html) return { error: 'no content' };
    let win = null;
    let tmpPath = null;
    try {
        tmpPath = path.join(app.getPath('temp'), 'steptut-print-' + Date.now() + '.html');
        fs.writeFileSync(tmpPath, html);
        win = new BrowserWindow({
            show: false,
            webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false }
        });
        await win.loadFile(tmpPath);
        const pdfData = await win.webContents.printToPDF({
            pageSize: 'A4',
            printBackground: true,
            margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 }
        });
        try { win.destroy(); } catch (e) { }
        win = null;
        fs.unlink(tmpPath, () => { });
        tmpPath = null;
        const parentWin = BrowserWindow.fromWebContents(event.sender);
        const { canceled, filePath } = await dialog.showSaveDialog(parentWin, {
            defaultPath: suggestedName || 'article.pdf',
            filters: [{ name: 'PDF', extensions: ['pdf'] }]
        });
        if (canceled || !filePath) return { canceled: true };
        fs.writeFileSync(filePath, pdfData);
        logLine('INFO', '[Export] AI article PDF saved: ' + filePath + ' (' + Math.round(pdfData.length / 1024) + ' KB)');
        return { ok: true, filePath };
    } catch (err) {
        if (win) { try { win.destroy(); } catch (e) { } }
        if (tmpPath) { try { fs.unlinkSync(tmpPath); } catch (e) { } }
        logLine('ERROR', '[Export] AI article PDF failed: ' + err.message);
        return { error: err.message };
    }
});

// ========== Secure Storage Handlers ==========
// Crypto module for fallback encryption when OS encryption is unavailable
const crypto = require('crypto');

function getEncryptionKey() {
    const keyPath = path.join(app.getPath('userData'), '.encryption-key');
    if (fs.existsSync(keyPath)) {
        try { return fs.readFileSync(keyPath, 'utf8'); } catch (e) { }
    }
    // Generate a new key if missing (should not happen in normal usage)
    const newKey = crypto.randomBytes(32).toString('hex');
    try { fs.writeFileSync(keyPath, newKey, { mode: 0o600 }); } catch (e) { }
    return newKey;
}

function encryptKeyFallback(key) {
    if (!key) return null;
    try {
        const keyBuffer = Buffer.from(getEncryptionKey(), 'hex');
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv('aes-256-cbc', keyBuffer, iv);
        const encrypted = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
        return JSON.stringify({ v: 2, data: (Buffer.concat([iv, encrypted])).toString('base64') });
    } catch (e) { return null; }
}

function decryptKeyFallback(encrypted) {
    if (!encrypted) return null;
    try {
        const parsed = JSON.parse(encrypted);
        if (!parsed.v || !parsed.data) return null;
        const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(getEncryptionKey(), 'hex'), Buffer.from(parsed.data, 'base64').subarray(0, 16));
        const decrypted = Buffer.concat([decipher.update(Buffer.from(parsed.data, 'base64').subarray(16), 'utf8'), decipher.final()]);
        return decrypted.toString('utf8');
    } catch (e) { return null; }
}

ipcMain.handle('save-secure-key', (event, provider, key) => {
    try {
        let config = {};
        if (fs.existsSync(SECURE_CONFIG_PATH)) {
            try { config = JSON.parse(fs.readFileSync(SECURE_CONFIG_PATH, 'utf8')); } catch (e) { }
        }
        if (key) {
            if (safeStorage.isEncryptionAvailable()) {
                config[provider] = safeStorage.encryptString(key).toString('base64');
            } else {
                config[provider] = encryptKeyFallback(key);
            }
        } else {
            delete config[provider];
        }
        fs.writeFileSync(SECURE_CONFIG_PATH, JSON.stringify(config));
        return true;
    } catch (e) {
        console.error('Save secure key error:', e);
        return false;
    }
});

ipcMain.handle('get-secure-key', (event, provider) => {
    try {
        if (!fs.existsSync(SECURE_CONFIG_PATH)) return '';
        const config = JSON.parse(fs.readFileSync(SECURE_CONFIG_PATH, 'utf8'));
        const encrypted = config[provider];
        if (!encrypted) return '';

        if (safeStorage.isEncryptionAvailable()) {
            try {
                return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
            } catch (e) {
                console.warn('[Secure keys] Decrypt failed via safeStorage:', e.message);
                return '';
            }
        }

        // Try fallback decryption
        const decrypted = decryptKeyFallback(encrypted);
        if (decrypted) return decrypted;

        // Legacy: handle base64-only encoded keys (migration path)
        if (/^[A-Za-z0-9+/=]+$/.test(encrypted) && encrypted.length > 20) {
            try {
                const decoded = Buffer.from(encrypted, 'base64').toString('utf8');
                if (/^[A-Za-z0-9]{32,}$/.test(decoded)) {
                    console.warn('[Secure keys] Legacy base64 key detected — please re-enter to re-encrypt');
                }
            } catch (e) { }
        }
        return '';
    } catch (e) {
        return '';
    }
});

// ========== Mistral Voxtral TTS (voiceover) ==========
const VOICEOVER_DIR = path.join(app.getPath('userData'), 'voiceover');
const VOXTRAL_TTS_MODEL = 'voxtral-mini-tts-2603';

function ensureVoiceoverDir() {
    try { fs.mkdirSync(VOICEOVER_DIR, { recursive: true }); } catch (e) { }
    return VOICEOVER_DIR;
}

// Last generated VO audio path (shared with the voiceover panel)
ipcMain.handle('voiceover-status', async () => {
    const audioPath = path.join(VOICEOVER_DIR, 'last_voiceover.mp3');
    return {
        audioPath,
        exists: fs.existsSync(audioPath),
        bytes: fs.existsSync(audioPath) ? fs.statSync(audioPath).size : 0,
        dir: VOICEOVER_DIR
    };
});

function mistralHttpsRequest(opts, body) {
    const https = require('https');
    return new Promise((resolve, reject) => {
        try {
            const req = https.request(opts, (res) => {
                const chunks = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => resolve({
                    statusCode: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks)
                }));
            });
            req.on('error', reject);
            req.on('timeout', () => { req.destroy(new Error('timeout')); });
            req.setTimeout(30000);
            if (body) req.write(body);
            req.end();
        } catch (e) { reject(e); }
    });
}

ipcMain.handle('tts-list-voices', async (event, { apiKey } = {}) => {
    if (!apiKey) return { error: 'no api key' };
    try {
        const res = await mistralHttpsRequest({
            hostname: 'api.mistral.ai',
            path: '/v1/audio/voices?type=preset',
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + apiKey, 'Accept': 'application/json' },
            timeout: 15000
        });
        if (res.statusCode !== 200) {
            const raw = res.body.toString('utf8').slice(0, 300);
            logLine('WARN', '[TTS] list-voices HTTP ' + res.statusCode + ': ' + raw);
            return { error: 'HTTP ' + res.statusCode + (raw ? ': ' + raw : '') };
        }
        let json;
        try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'bad voices payload' }; }
        const items = Array.isArray(json) ? json : (json.items || json.data || []);
        const voices = items.map(v => ({
            id: v.id || v.voice_id || v.name,
            name: v.name || v.id || v.voice_id,
            gender: v.gender || v.sex || ''
        })).filter(v => v.id);
        logLine('INFO', '[TTS] loaded ' + voices.length + ' preset voices');
        return { voices };
    } catch (e) {
        logLine('ERROR', '[TTS] list-voices failed: ' + e.message);
        return { error: e.message };
    }
});

ipcMain.handle('tts-generate', async (event, { apiKey, text, voiceId, model } = {}) => {
    if (!apiKey) return { error: 'no api key' };
    if (!text || !String(text).trim()) return { error: 'empty script' };
    try {
        const payload = JSON.stringify({
            input: String(text),
            model: model || VOXTRAL_TTS_MODEL,
            voice_id: voiceId || 'Ferran',
            response_format: 'mp3',
            stream: false
        });
        logLine('INFO', '[TTS] generate: model=' + (model || VOXTRAL_TTS_MODEL) + ' voice=' + (voiceId || 'Ferran') + ' chars=' + String(text).length);
        const res = await mistralHttpsRequest({
            hostname: 'api.mistral.ai',
            path: '/v1/audio/speech',
            method: 'POST',
            headers: {
                'Authorization': 'Bearer ' + apiKey,
                'Content-Type': 'application/json',
                'Accept': 'application/json, audio/mpeg'
            },
            timeout: 120000
        }, payload);
        if (res.statusCode !== 200) {
            const raw = res.body.toString('utf8').slice(0, 400);
            logLine('WARN', '[TTS] generate HTTP ' + res.statusCode + ': ' + raw);
            if (res.statusCode === 401) return { error: 'HTTP 401: Invalid Mistral API key' };
            if (res.statusCode === 403) return { error: 'HTTP 403: Content blocked by moderation — rephrase the script' };
            if (res.statusCode === 404) return { error: 'HTTP 404: TTS model/endpoint not available on this key' };
            if (res.statusCode === 429) return { error: 'HTTP 429: Rate limited — wait a moment and retry' };
            return { error: 'HTTP ' + res.statusCode + ': ' + (raw || 'Unknown error') };
        }

        const ct = String(res.headers['content-type'] || '');
        let audioBuf;
        if (ct.includes('application/json')) {
            let json;
            try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'bad TTS payload' }; }
            const b64 = json.audio_data || json.audio || (json.data && (json.data.audio_data || json.data)) || '';
            if (!b64) return { error: 'TTS response missing audio_data' };
            audioBuf = Buffer.from(String(b64), 'base64');
        } else {
            audioBuf = res.body;
        }
        if (!audioBuf || audioBuf.length < 100) return { error: 'TTS returned empty audio' };

        const outPath = path.join(ensureVoiceoverDir(), 'last_voiceover.mp3');
        fs.writeFileSync(outPath, audioBuf);
        const audioDataUrl = 'data:audio/mpeg;base64,' + audioBuf.toString('base64');
        logLine('INFO', '[TTS] generated ' + audioBuf.length + ' bytes -> ' + outPath);
        return { ok: true, filePath: outPath, audioDataUrl, bytes: audioBuf.length };
    } catch (e) {
        logLine('ERROR', '[TTS] generate failed: ' + e.message);
        return { error: e.message };
    }
});

ipcMain.handle('voiceover-attach', async (event, { videoPath, audioPath, outputPath, mode } = {}) => {
    if (!videoPath || !fs.existsSync(videoPath)) return { error: 'video not found' };
    if (!audioPath || !fs.existsSync(audioPath)) return { error: 'audio not found' };
    if (!outputPath) return { error: 'no output path' };

    // Probe duration (seconds). ffmpeg-static HANGS on `apad -shortest`, so replace mode
    // needs an explicit duration: apad=whole_dur=DUR + -t DUR.
    function probeDurationSec(file) {
        try {
            const out = execSync('ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "' + file + '"',
                { timeout: 15000, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
            const d = parseFloat(String(out).trim());
            if (isFinite(d) && d > 0) return d;
        } catch (e) { /* ffprobe missing — fall through */ }
        try {
            execSync(ffmpegShellBin() + ' -i "' + file + '"',
                { timeout: 15000, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
            const stderr = String(e.stderr || e.message || '');
            const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
            if (m) return (parseInt(m[1], 10) * 3600) + (parseInt(m[2], 10) * 60) + parseFloat(m[3]);
        }
        return 0;
    }

    try {
        const ff = ffmpegShellBin();
        const q = (p) => '"' + p + '"';
        let cmd;
        if (mode === 'mix') {
            // Mix voiceover with original audio (voice slightly louder)
            const filter = '[0:a][1:a]amix=inputs=2:duration=first:dropout_transition=2,volume=1.15[a]';
            cmd = `${ff} -y -i ${q(videoPath)} -i ${q(audioPath)} -filter_complex "${filter}" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -movflags +faststart ${q(outputPath)}`;
        } else {
            // Replace original audio; pad voiceover with silence up to exact video length.
            // (Do NOT use `apad -shortest` — ffmpeg-static deadlocks on it.)
            const dur = probeDurationSec(videoPath);
            if (dur > 0) {
                const d3 = dur.toFixed(3);
                cmd = `${ff} -y -i ${q(videoPath)} -i ${q(audioPath)} -map 0:v -map 1:a -c:v copy -af "apad=whole_dur=${d3}" -t ${d3} -c:a aac -b:a 192k -movflags +faststart ${q(outputPath)}`;
            } else {
                logLine('WARN', '[TTS] attach: duration probe failed — falling back to -shortest (may truncate)');
                cmd = `${ff} -y -i ${q(videoPath)} -i ${q(audioPath)} -map 0:v -map 1:a -c:v copy -shortest -c:a aac -b:a 192k -movflags +faststart ${q(outputPath)}`;
            }
        }
        logLine('INFO', '[TTS] attach mode=' + (mode || 'replace'));
        execSync(cmd, { timeout: 600000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        if (!fs.existsSync(outputPath)) return { error: 'ffmpeg produced no output' };
        const stats = fs.statSync(outputPath);
        logLine('INFO', '[TTS] attached voiceover -> ' + outputPath + ' (' + stats.size + ' bytes)');
        return { ok: true, path: outputPath, size: stats.size };
    } catch (e) {
        const msg = (e.stderr && e.stderr.toString().slice(-500)) || e.message;
        logLine('ERROR', '[TTS] attach failed: ' + msg);
        return { error: msg };
    }
});

// ========== Fetch AI Models ==========
ipcMain.handle('fetch-ai-models', async (event, { provider, apiKey, customBaseUrl }) => {
    if (!apiKey && provider !== 'custom' && provider !== 'opencode') return { error: 'Please provide an API key' };

    const https = require('https');
    const http = require('http');

    // ---- Verified vision detection (tri-state) ----
    // vision: true | false | null (null = unknown → no 👓 badge, no hard guard)
    // visionSource: 'api' | 'catalog' | null

    // Curated high-confidence VISION patterns (provider-agnostic, name-based)
    const VISION_CATALOG = [
        /(^|[^a-z])vision([^a-z]|$)/,
        /-vl\b/, /-vl-/, /\.vl\b/,
        /multimodal/,
        /llava/, /cogvlm/, /molmo/, /internvl/,
        /pixtral/,
        /qwen.*-vl/, /qwen\d*\.?\d*-vl/,
        /deepseek-vl/,
        /gpt-4o/, /gpt-4-turbo/, /gpt-4\.1/, /gpt-4\.5/, /gpt-5/,
        /claude-3/, /claude-4/, /claude-5/,
        /claude-(sonnet|opus|haiku|fable)/,
        /gemini-(1\.5|2\.|flash|pro)/,
        /gemma/,
        /llama-4/, /llama4/,
        /llama-3\.2-.*vision/,
        /glm-4v/,
        /kimi-k2/,
        /minimax-m2/,
        /grok-4/, /grok-vision/,
        /muse-spark/,
        /scout/, /maverick/
    ];

    // Curated hard NEGATIVE patterns (these are definitively NOT vision)
    const NON_VISION_CATALOG = [
        /embedding/, /embeddings/,
        /whisper/, /tts/, /audio/,
        /dall-e/, /dall-e/, /image-search/,
        /moderation/,
        /rerank/,
        /guard/,
        /realtime/,
        /transcribe/,
        /speech/
    ];

    // Parse API metadata → true | false | null
    function visionFromApiMeta(m) {
        if (!m || typeof m !== 'object') return null;
        // OpenRouter architecture
        if (m.architecture) {
            const im = m.architecture.input_modalities;
            if (Array.isArray(im)) {
                if (im.includes('image')) return true;
                if (im.length > 0 && !im.includes('image')) return false;
            }
            const mod = String(m.architecture.modality || '');
            if (mod) {
                if (/image/i.test(mod)) return true;
                if (mod.includes('text') && !mod.includes('image')) return false;
            }
        }
        // Common boolean / array fields
        for (const key of ['modalities', 'input_modalities', 'capabilities', 'supports_vision', 'vision']) {
            const v = m[key];
            if (typeof v === 'boolean') return v;
            if (Array.isArray(v)) {
                if (v.some(x => typeof x === 'string' && /image|vision/i.test(x))) return true;
                if (v.length > 0) return false;
            }
            if (typeof v === 'string') {
                if (/image|vision/i.test(v)) return true;
                if (v === 'text' || v === 'text-only') return false;
            }
        }
        return null;
    }

    // Catalog check → true | false | null
    function visionFromCatalog(modelId) {
        const lower = String(modelId || '').toLowerCase();
        if (!lower) return null;
        if (NON_VISION_CATALOG.some(re => re.test(lower))) return false;
        if (VISION_CATALOG.some(re => re.test(lower))) return true;
        return null;
    }

    // Resolve vision: API meta first, then curated catalog, else unknown
    function resolveVision(modelId, apiModel) {
        const fromApi = visionFromApiMeta(apiModel);
        if (fromApi !== null) return { vision: fromApi, visionSource: 'api' };
        const fromCatalog = visionFromCatalog(modelId);
        if (fromCatalog !== null) return { vision: fromCatalog, visionSource: 'catalog' };
        return { vision: null, visionSource: null };
    }

    // Provider endpoint mapping
    const endpoints = {
        openai:    'https://api.openai.com/v1/models',
        openrouter:'https://openrouter.ai/api/v1/models',
        groq:      'https://api.groq.com/openai/v1/models',
        deepseek:  'https://api.deepseek.com/models',
        mistral:   'https://api.mistral.ai/v1/models',
        together:  'https://api.together.xyz/v1/models',
        fireworks: 'https://api.fireworks.ai/inference/v1/models',
        cerebras:  'https://api.cerebras.ai/v1/models',
        deepinfra: 'https://api.deepinfra.com/v1/openai/models',
        novita:    'https://api.novita.ai/v3/openai/models',
        nvidia:    'https://integrate.api.nvidia.com/v1/models',
        opencode:  'https://opencode.ai/zen/v1/models'
    };

    // --- Anthropic: uses x-api-key header and anthropic-version ---
    if (provider === 'anthropic') {
        return new Promise((resolve) => {
            try {
                const req = https.request({
                    hostname: 'api.anthropic.com',
                    path: '/v1/models?limit=100',
                    method: 'GET',
                    headers: {
                        'x-api-key': apiKey,
                        'anthropic-version': '2023-06-01'
                    },
                    timeout: 12000
                }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        if (res.statusCode !== 200) {
                            resolve({ error: `Anthropic HTTP ${res.statusCode}` });
                            return;
                        }
                        try {
                            const json = JSON.parse(data);
                            let models = (json.data || []).map(m => {
                                const v = resolveVision(m.id, m);
                                return {
                                    id: m.id,
                                    name: m.display_name || m.id,
                                    vision: v.vision,
                                    visionSource: v.visionSource
                                };
                            }).sort((a,b) => a.id.localeCompare(b.id));
                            resolve({ models });
                        } catch (e) {
                            resolve({ error: 'Failed to parse Anthropic models' });
                        }
                    });
                });
                req.on('error', (e) => resolve({ error: e.message }));
                req.on('timeout', () => { req.destroy(); resolve({ error: 'Timeout' }); });
                req.end();
            } catch (e) {
                resolve({ error: e.message });
            }
        });
    }

    // --- Google Gemini: uses separate endpoint structure ---
    if (provider === 'gemini') {
        return new Promise((resolve) => {
            try {
                const req = https.request({
                    hostname: 'generativelanguage.googleapis.com',
                    path: `/v1beta/models?key=${apiKey}&pageSize=200`,
                    method: 'GET',
                    timeout: 12000
                }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        if (res.statusCode !== 200) {
                            resolve({ error: `Gemini HTTP ${res.statusCode}` });
                            return;
                        }
                        try {
                            const json = JSON.parse(data);
                            let models = (json.models || [])
                                .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
                                .map(m => {
                                    const id = (m.name || '').replace('models/', '');
                                    const v = resolveVision(id, m);
                                    return {
                                        id: id,
                                        name: m.displayName || id,
                                        vision: v.vision,
                                        visionSource: v.visionSource
                                    };
                                })
                                .sort((a,b) => a.id.localeCompare(b.id));
                            resolve({ models });
                        } catch (e) {
                            resolve({ error: 'Failed to parse Gemini models' });
                        }
                    });
                });
                req.on('error', (e) => resolve({ error: e.message }));
                req.on('timeout', () => { req.destroy(); resolve({ error: 'Timeout' }); });
                req.end();
            } catch (e) {
                resolve({ error: e.message });
            }
        });
    }

    // --- OpenCode: list free models via local CLI (Zen HTTP API blocks external free-tier) ---
    if (provider === 'opencode') {
        try {
            const bin = resolveOpencodeBin();
            if (bin) {
                const { execFileSync } = require('child_process');
                const out = execFileSync(bin, ['models', 'opencode', '--verbose'], {
                    encoding: 'utf8',
                    timeout: 20000,
                    env: process.env,
                    stdio: ['ignore', 'pipe', 'pipe']
                });
                // Format: bare ids interleaved with optional JSON blobs (one model each)
                const lines = String(out || '').split(/\r?\n/);
                const models = [];
                let pendingId = null;
                let jsonBuf = '';
                for (const line of lines) {
                    const t = line.trim();
                    if (!t) continue;
                    if (t.startsWith('{') || jsonBuf) {
                        jsonBuf += (jsonBuf ? '\n' : '') + line;
                        let depth = 0, done = false;
                        for (const ch of jsonBuf) {
                            if (ch === '{') depth++;
                            else if (ch === '}') { depth--; if (depth === 0) { done = true; break; } }
                        }
                        if (!done) continue;
                        try {
                            const obj = JSON.parse(jsonBuf);
                            const id = obj.id ? ('opencode/' + obj.id) : pendingId;
                            if (id) {
                                const img = obj.capabilities && obj.capabilities.input && obj.capabilities.input.image;
                                const v = img === true ? true : (img === false ? false : resolveVision(id, obj).vision);
                                models.push({
                                    id: id,
                                    name: (obj.name || obj.id || id),
                                    vision: v,
                                    visionSource: (img != null) ? 'api' : resolveVision(id, obj).visionSource
                                });
                            }
                        } catch (e) { /* partial */ }
                        jsonBuf = '';
                        pendingId = null;
                        continue;
                    }
                    if (/^opencode\//.test(t) || /^[a-z0-9._-]+$/i.test(t)) {
                        // bare model line: keep as id (prefer opencode/ prefix form)
                        pendingId = t.includes('/') ? t : ('opencode/' + t);
                        // don't push yet — wait for optional JSON that may follow; if next is another bare id, push previous
                        // handled by checking below when we see another bare id without JSON
                        if (models.length && models[models.length - 1].id !== pendingId) {
                            // fall through: if no JSON arrives, the loop won't push — so push bare ids immediately
                        }
                        // Push immediately as fallback; JSON overwrite if follows
                        const bare = pendingId;
                        if (!models.some(m => m.id === bare)) {
                            const v = resolveVision(bare, null);
                            models.push({ id: bare, name: bare.replace(/^opencode\//, ''), vision: v.vision, visionSource: v.visionSource });
                        }
                    }
                }
                if (models.length) {
                    logLine('INFO', '[OpenCode] loaded ' + models.length + ' models via CLI');
                    return { models: models.sort((a, b) => a.id.localeCompare(b.id)) };
                }
            }
        } catch (e) {
            logLine('WARN', '[OpenCode] CLI models failed: ' + e.message + ' — falling back to HTTP');
        }
    }

    // --- All other OpenAI-compatible providers ---
    let urlStr = endpoints[provider];
    if (!urlStr) {
        // Custom URL
        if (customBaseUrl) {
            try {
                const parsed = new URL(customBaseUrl);
                urlStr = parsed.origin + (parsed.pathname.replace(/\/+$/, '')) + '/models';
            } catch (e) {
                return { error: 'رابط غير صالح' };
            }
        } else {
            return { error: 'رجاءً أدخل رابط الـ API' };
        }
    }

    return new Promise((resolve) => {
        try {
            const parsedUrl = new URL(urlStr);
            const headers = {};
            if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
            if (provider === 'openrouter') {
                headers['HTTP-Referer'] = appConfig.APP_PUBLIC_URL;
                headers['X-Title'] = appConfig.PRODUCT_NAME;
            }

            const reqModule = parsedUrl.protocol === 'https:' ? https : http;
            const req = reqModule.request({
                hostname: parsedUrl.hostname,
                port: parsedUrl.port,
                path: parsedUrl.pathname + parsedUrl.search,
                method: 'GET',
                headers: headers,
                timeout: 15000
            }, (res) => {
                let data = '';
                res.on('data', (chunk) => data += chunk);
                res.on('end', () => {
                    if (res.statusCode !== 200) {
                        resolve({ error: `HTTP Error ${res.statusCode}` });
                        return;
                    }
                    try {
                        const json = JSON.parse(data);
                        let modelsList = [];
                        if (json.data && Array.isArray(json.data)) {
                            modelsList = json.data.map(m => {
                                const v = resolveVision(m.id, m);
                                return {
                                    id: m.id,
                                    name: m.name || m.id,
                                    vision: v.vision,
                                    visionSource: v.visionSource
                                };
                            }).sort((a,b) => a.id.localeCompare(b.id));
                        }
                        resolve({ models: modelsList });
                    } catch (e) {
                        resolve({ error: 'فشل تحليل الموديلات المتاحة' });
                    }
                });
            });
            req.on('error', (e) => resolve({ error: e.message }));
            req.on('timeout', () => { req.destroy(); resolve({ error: 'انتهت مهلة جلب الموديلات' }); });
            req.end();
        } catch (e) {
            resolve({ error: e.message });
        }
    });
});

