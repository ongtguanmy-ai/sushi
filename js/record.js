// Local memory-only microphone echo-repeat helper.
// Recordings stay strictly in RAM (never uploaded or persisted) and auto-stop after 8s.

const MAX_RECORD_MS = 8000;

let recordToken = 0;
let activeRecorder = null;
let activeStream = null;
let stopTimer = null;
let lastBlobUrl = null;
let lastAudioEl = null;
let visibilityBound = false;

export function isMicSupported() {
  return Boolean(
    typeof globalThis.MediaRecorder === 'function' &&
    globalThis.navigator?.mediaDevices?.getUserMedia,
  );
}

function stopStreamTracks(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore stop error.
    }
  }
}

function releaseStream() {
  if (stopTimer) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (activeStream) {
    stopStreamTracks(activeStream);
    activeStream = null;
  }
  activeRecorder = null;
}

function bindVisibilityStop() {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAll();
  });
}

export async function startRecording(onStateChange) {
  if (!isMicSupported()) {
    onStateChange?.('error', 'Microphone recording is not supported on this browser.');
    return null;
  }

  bindVisibilityStop();
  stopAll();
  const token = ++recordToken;

  try {
    if (globalThis.navigator?.audioSession) {
      globalThis.navigator.audioSession.type = 'play-and-record';
    }
  } catch {
    // Unsupported audioSession API.
  }

  let stream;
  try {
    stream = await globalThis.navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    if (token === recordToken) {
      onStateChange?.('error', 'Microphone access was declined.');
    }
    return null;
  }

  if (token !== recordToken || (typeof document !== 'undefined' && document.hidden)) {
    stopStreamTracks(stream);
    return null;
  }

  activeStream = stream;
  const chunks = [];
  let recorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch {
    releaseStream();
    if (token === recordToken) {
      onStateChange?.('error', 'Could not start microphone recorder.');
    }
    return null;
  }

  activeRecorder = recorder;
  recorder.ondataavailable = (ev) => {
    if (token !== recordToken) return;
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.onstop = () => {
    const stale = token !== recordToken;
    releaseStream();
    try {
      if (globalThis.navigator?.audioSession) {
        globalThis.navigator.audioSession.type = 'playback';
      }
    } catch {
      // Ignore.
    }
    if (stale) return;
    if (chunks.length > 0 && typeof URL?.createObjectURL === 'function') {
      if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      lastBlobUrl = URL.createObjectURL(blob);
    }
    onStateChange?.('stopped');
  };

  const stop = () => {
    if (recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        releaseStream();
        if (token === recordToken) onStateChange?.('stopped');
      }
    }
  };

  try {
    recorder.start();
  } catch {
    releaseStream();
    if (token === recordToken) {
      onStateChange?.('error', 'Could not start microphone recorder.');
    }
    return null;
  }

  onStateChange?.('recording');
  stopTimer = setTimeout(stop, MAX_RECORD_MS);
  return { stop };
}

export async function playLastEcho() {
  if (!lastBlobUrl || typeof globalThis.Audio !== 'function') return false;
  if (lastAudioEl) {
    try {
      lastAudioEl.pause();
    } catch {
      // Ignore.
    }
  }
  const el = new Audio(lastBlobUrl);
  lastAudioEl = el;
  try {
    await el.play();
    return true;
  } catch {
    return false;
  }
}

export function hasLastEcho() {
  return Boolean(lastBlobUrl);
}

export function clearEcho() {
  recordToken += 1;
  if (lastAudioEl) {
    try {
      lastAudioEl.pause();
    } catch {
      // Ignore.
    }
    lastAudioEl = null;
  }
  if (lastBlobUrl && typeof URL?.revokeObjectURL === 'function') {
    URL.revokeObjectURL(lastBlobUrl);
  }
  lastBlobUrl = null;
}

export function stopAll() {
  recordToken += 1;
  if (activeRecorder && activeRecorder.state === 'recording') {
    try {
      activeRecorder.stop();
    } catch {
      releaseStream();
    }
  } else {
    releaseStream();
  }
  if (lastAudioEl) {
    try {
      lastAudioEl.pause();
    } catch {
      // Ignore.
    }
    lastAudioEl = null;
  }
}
