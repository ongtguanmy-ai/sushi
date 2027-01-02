// Audio QA, offline MP3 download, local mic test, SSH1. backup/restore, and confirmed reset.

import { SCENES, getAllAudioClips } from './scenes.js';
import {
  createEmptyState, loadState, saveState, loadPrefs, savePrefs,
  sceneStats, overallStats, encodeBackup, decodeBackup,
} from './session.js';
import {
  initAudio, unlockAudio, playClip, getClipSource, getManifestClips,
  getAudioStatus, getOfflineAudioStatus, cacheAllNormalAudio,
} from './audio.js';
import { isMicSupported, startRecording, playLastEcho, hasLastEcho, clearEcho } from './record.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function bootstrapCheck() {
  const allClips = getAllAudioClips();
  let state = loadState();
  let prefs = loadPrefs();
  let qaFilter = 'all';
  let activeMic = null;
  let micRecording = false;

  const live = document.getElementById('live-region');
  const audioSummary = document.getElementById('audio-summary');
  const voiceSummary = document.getElementById('voice-summary');
  const offlineStatus = document.getElementById('offline-status');
  const downloadBtn = document.getElementById('download-audio-btn');
  const downloadProgress = document.getElementById('download-progress');
  const downloadFeedback = document.getElementById('download-feedback');
  const sfxToggleBtn = document.getElementById('sfx-toggle-btn');
  const micTestBtn = document.getElementById('mic-test-btn');
  const micPlayBtn = document.getElementById('mic-play-btn');
  const micFeedback = document.getElementById('mic-feedback');
  const progressBody = document.getElementById('progress-table-body');
  const backupExport = document.getElementById('backup-export');
  const copyBackupBtn = document.getElementById('copy-backup-btn');
  const backupImport = document.getElementById('backup-import');
  const restoreBackupBtn = document.getElementById('restore-backup-btn');
  const backupFeedback = document.getElementById('backup-feedback');
  const qaList = document.getElementById('qa-list');
  const openResetBtn = document.getElementById('open-reset-btn');
  const resetDialog = document.getElementById('reset-dialog');

  function announce(msg) {
    if (!live) return;
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, 20);
  }

  function showMessage(el, msg, ok = true) {
    if (!el) return;
    el.hidden = false;
    el.textContent = msg;
    el.className = `feedback-msg ${ok ? 'is-ok' : 'is-err'}`;
    announce(msg);
  }

  function renderProgress() {
    if (!progressBody) return;
    const rows = SCENES.map((s) => {
      const st = sceneStats(state, s.id);
      return `
        <tr>
          <th scope="row">${esc(s.titleEn)}</th>
          <td>${st.practised}/${st.totalLines}</td>
          <td>${st.sticking}/${st.totalLines}</td>
          <td>${st.caught}/${st.totalReplies}</td>
        </tr>
      `;
    });
    const tot = overallStats(state);
    rows.push(`
      <tr>
        <th scope="row">Total (${tot.pinnedCount} pinned)</th>
        <td>${tot.practised}/${tot.totalLines}</td>
        <td>${tot.sticking}/${tot.totalLines}</td>
        <td>${tot.caught}/${tot.totalReplies}</td>
      </tr>
    `);
    progressBody.innerHTML = rows.join('');
    if (backupExport) backupExport.value = encodeBackup(state);
  }

  function renderSfx() {
    if (!sfxToggleBtn) return;
    sfxToggleBtn.setAttribute('aria-pressed', prefs.sfx ? 'true' : 'false');
    sfxToggleBtn.textContent = `Sound effects: ${prefs.sfx ? 'on' : 'off'}`;
  }

  function renderMic() {
    if (!micTestBtn || !micFeedback) return;
    if (!isMicSupported()) {
      micTestBtn.disabled = true;
      micFeedback.textContent = 'Microphone recording is not available in this browser.';
      return;
    }
    micTestBtn.textContent = micRecording ? 'Stop recording' : 'Test microphone echo';
    if (micPlayBtn) micPlayBtn.hidden = !hasLastEcho();
  }

  async function renderAudioPanel() {
    const status = getAudioStatus();
    if (audioSummary) {
      const staleNote = status.staleCount > 0 ? ` (${status.staleCount} stale)` : '';
      audioSummary.textContent = `${status.mp3Count} of ${allClips.length} MP3 clips synced${staleNote}`;
    }
    if (voiceSummary) {
      if (status.selectedVoiceName) {
        voiceSummary.textContent = `Browser fallback voice: ${status.selectedVoiceName} (${status.selectedVoiceLang}).`;
      } else if (status.speechAvailable) {
        voiceSummary.textContent = 'Browser speech is available (no dedicated Japanese voice reported yet).';
      } else {
        voiceSummary.textContent = 'Browser speech is unavailable on this device.';
      }
    }

    if (status.mp3Count === 0) {
      if (downloadBtn) downloadBtn.disabled = true;
      if (offlineStatus) {
        offlineStatus.textContent = 'No MP3 clips synced yet. Browser Japanese voice fallback is active.';
      }
    } else {
      if (downloadBtn) downloadBtn.disabled = false;
      const off = await getOfflineAudioStatus();
      if (offlineStatus) {
        offlineStatus.textContent = off.available
          ? `${off.cached} of ${off.total} normal MP3 clips saved for offline Japan use.`
          : 'Offline cache storage is unavailable in this browser.';
      }
    }
  }

  function renderQaList() {
    if (!qaList) return;
    const manifest = getManifestClips();
    const filtered = allClips.filter((clip) => {
      const src = getClipSource(clip.id);
      const isStale = Boolean(manifest[clip.id]?.stale);
      if (qaFilter === 'mp3') return src === 'mp3';
      if (qaFilter === 'speech') return src === 'speech';
      if (qaFilter === 'stale') return isStale;
      return true;
    });

    if (filtered.length === 0) {
      qaList.innerHTML = '<li class="qa-row"><span class="muted small">No clips match this filter.</span></li>';
      return;
    }

    qaList.innerHTML = filtered.map((clip) => {
      const src = getClipSource(clip.id);
      const isStale = Boolean(manifest[clip.id]?.stale);
      const stateLabel = isStale ? 'Stale MP3' : (src === 'mp3' ? 'MP3 ready' : 'Voice fallback');
      return `
        <li class="qa-row">
          <div class="qa-text">
            <strong lang="ja">${esc(clip.text)}</strong>
            <div class="small muted">${esc(clip.id)} (${esc(clip.voice)}, ${stateLabel})</div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary" data-qa-play="${esc(clip.id)}">Play</button>
            <button type="button" class="btn btn-quiet" data-qa-slow="${esc(clip.id)}">Slow</button>
          </div>
        </li>
      `;
    }).join('');
  }

  downloadBtn?.addEventListener('click', async () => {
    downloadBtn.disabled = true;
    if (downloadProgress) {
      downloadProgress.hidden = false;
      downloadProgress.value = 0;
    }
    const res = await cacheAllNormalAudio((done, total) => {
      if (downloadProgress) {
        downloadProgress.max = Math.max(1, total);
        downloadProgress.value = done;
      }
    });
    downloadBtn.disabled = false;
    if (res.error) {
      showMessage(downloadFeedback, res.error, false);
    } else if (res.failed === 0) {
      showMessage(downloadFeedback, `Saved ${res.cached} of ${res.total} audio clips for offline use.`, true);
    } else {
      showMessage(downloadFeedback, `Saved ${res.cached} of ${res.total} clips (${res.failed} failed). Try again online.`, false);
    }
    renderAudioPanel();
  });

  sfxToggleBtn?.addEventListener('click', () => {
    prefs = { sfx: !prefs.sfx };
    savePrefs(prefs);
    renderSfx();
    announce(prefs.sfx ? 'Sound effects turned on.' : 'Sound effects turned off.');
  });

  micTestBtn?.addEventListener('click', async () => {
    if (micRecording && activeMic) {
      activeMic.stop();
      return;
    }
    unlockAudio();
    activeMic = await startRecording((status, msg) => {
      micRecording = status === 'recording';
      if (micFeedback) {
        micFeedback.textContent = msg || (status === 'recording'
          ? 'Recording locally (up to 8 seconds)…'
          : 'Saved in memory. Tap Play recording to listen back.');
      }
      renderMic();
    });
  });

  micPlayBtn?.addEventListener('click', () => {
    playLastEcho();
  });

  copyBackupBtn?.addEventListener('click', async () => {
    const code = backupExport?.value || encodeBackup(state);
    try {
      await navigator.clipboard.writeText(code);
      showMessage(backupFeedback, 'Backup code copied.', true);
    } catch {
      backupExport?.select();
      showMessage(backupFeedback, 'Select and copy the highlighted backup code above.', true);
    }
  });

  restoreBackupBtn?.addEventListener('click', () => {
    const raw = backupImport?.value ?? '';
    const decoded = decodeBackup(raw);
    if (!decoded.ok) {
      showMessage(backupFeedback, `${decoded.error} Your existing progress was kept safe.`, false);
      return;
    }
    state = decoded.state;
    saveState(state);
    renderProgress();
    showMessage(backupFeedback, 'Progress restored from backup code.', true);
  });

  document.querySelectorAll('[data-qa-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      qaFilter = btn.dataset.qaFilter;
      document.querySelectorAll('[data-qa-filter]').forEach((b) => {
        b.setAttribute('aria-pressed', b.dataset.qaFilter === qaFilter ? 'true' : 'false');
      });
      renderQaList();
    });
  });

  qaList?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    const id = btn.dataset.qaPlay || btn.dataset.qaSlow;
    if (!id) return;
    const clip = allClips.find((c) => c.id === id);
    if (!clip) return;
    unlockAudio();
    playClip(clip.id, { text: clip.text, slow: Boolean(btn.dataset.qaSlow) });
  });

  openResetBtn?.addEventListener('click', () => {
    if (resetDialog && typeof resetDialog.showModal === 'function') {
      resetDialog.returnValue = '';
      resetDialog.showModal();
    }
  });

  resetDialog?.addEventListener('close', () => {
    const choice = resetDialog.returnValue;
    resetDialog.returnValue = '';
    if (choice === 'reset') {
      clearEcho();
      state = createEmptyState();
      saveState(state);
      renderProgress();
      if (backupImport) backupImport.value = '';
      showMessage(backupFeedback, 'All progress on this device has been reset.', true);
    }
  });

  renderProgress();
  renderSfx();
  renderMic();
  renderQaList();
  initAudio().then(() => {
    renderAudioPanel();
    renderQaList();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapCheck);
  } else {
    bootstrapCheck();
  }
}
