let isRecording = true;
let isPaused = false;
let stepOffset = 0;

const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');
const stepCount = document.getElementById('stepCount');
const recordingDot = document.getElementById('recordingDot');
const statusLabel = document.getElementById('statusLabel');

if (window.AppI18n) {
    AppI18n.applyLanguage(AppI18n.currentLang);
}

function wgt(k, vars) {
    if (!window.AppI18n) return k;
    return vars ? AppI18n.format(k, vars) : AppI18n.get(k);
}

function refreshStepCount(n) {
    stepCount.textContent = wgt('wgt_steps', { n: n });
}

let captureFailed = false;

function updateUI() {
    if (!isRecording) {
        recordingDot.className = 'dot stopped';
        statusLabel.textContent = wgt('wgt_stopped');
        statusLabel.className = 'status-label';
        pauseBtn.style.display = 'none';
        return;
    }

    if (captureFailed) {
        recordingDot.className = 'dot error';
        statusLabel.textContent = wgt('wgt_capture_error');
        statusLabel.className = 'status-label error-text';
        return;
    }

    if (isPaused) {
        recordingDot.className = 'dot paused';
        statusLabel.textContent = wgt('wgt_paused');
        statusLabel.className = 'status-label paused-text';
        pauseBtn.innerHTML = '<span class="btn-icon">▶</span> ' + wgt('wgt_resume');
        pauseBtn.className = 'ctrl-btn btn-resume';
        pauseBtn.title = wgt('wgt_resume_title');
    } else {
        recordingDot.className = 'dot';
        statusLabel.textContent = wgt('wgt_recording');
        statusLabel.className = 'status-label recording';
        pauseBtn.innerHTML = '<span class="btn-icon">⏸</span> ' + wgt('wgt_pause');
        pauseBtn.className = 'ctrl-btn btn-pause';
        pauseBtn.title = wgt('wgt_pause_title');
    }
}

pauseBtn.addEventListener('click', async () => {
    if (isPaused) {
        await window.electronAPI.resumeRecording();
        isPaused = false;
    } else {
        await window.electronAPI.pauseRecording();
        isPaused = true;
    }
    updateUI();
});

stopBtn.addEventListener('click', async () => {
    // Give immediate feedback: finishing the video file can take a moment.
    isRecording = false;
    stopBtn.disabled = true;
    updateUI();
    await window.electronAPI.stopRecording();
});

window.electronAPI.onRecordingStep((count) => {
    refreshStepCount(count);
    stepCount.style.transform = 'scale(1.15)';
    setTimeout(() => stepCount.style.transform = 'scale(1)', 200);
});

window.electronAPI.onRecordingInit((data) => {
    stepOffset = data.offset || 0;
    if (stepOffset > 0) {
        stepCount.textContent = wgt('wgt_continue_steps', { n: stepOffset });
        statusLabel.textContent = wgt('wgt_continuing');
    } else {
        refreshStepCount(0);
    }
});

window.electronAPI.onRecordingPaused((paused) => {
    isPaused = paused;
    updateUI();
});

if (window.electronAPI.onRecordingError) {
    window.electronAPI.onRecordingError(() => {
        captureFailed = true;
        updateUI();
    });
}

updateUI();
if (stepOffset === 0) {
    refreshStepCount(0);
}