'use strict';
/**
 * Title of the foreground application, resolved asynchronously so it never blocks the main
 * process (v1 ran two synchronous `xprop` calls on every recorded click).
 */
const { execFile } = require('child_process');

function run(cmd, args, timeout = 800) {
    return new Promise((resolve) => {
        execFile(cmd, args, { timeout, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
            resolve(err ? '' : String(stdout || '').trim());
        });
    });
}

function shortTitle(full) {
    if (!full) return '';
    const parts = full.split(/\s[-–—|]\s/);
    return (parts[parts.length - 1] || full).trim() || full;
}

async function linuxTitle() {
    const root = await run('xprop', ['-root', '_NET_ACTIVE_WINDOW']);
    const id = root.split(' ').pop();
    if (!id || id === '0x0') return '';
    const name = await run('xprop', ['-id', id, '_NET_WM_NAME', 'WM_NAME']);
    const m = name.match(/=\s*"(.+)"/);
    return m ? shortTitle(m[1]) : '';
}

async function macTitle() {
    const out = await run('osascript', ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'], 1500);
    return out;
}

async function windowsTitle() {
    const script = 'Add-Type @"\nusing System;using System.Runtime.InteropServices;using System.Text;\npublic class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);}\n"@;$b=New-Object System.Text.StringBuilder 512;[void][W]::GetWindowText([W]::GetForegroundWindow(),$b,512);$b.ToString()';
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 2500);
    return shortTitle(out);
}

/** @returns {Promise<string>} '' when unknown */
async function getActiveWindowTitle() {
    try {
        if (process.platform === 'linux') return await linuxTitle();
        if (process.platform === 'darwin') return await macTitle();
        if (process.platform === 'win32') return await windowsTitle();
    } catch (e) { /* ignore */ }
    return '';
}

module.exports = { getActiveWindowTitle };
