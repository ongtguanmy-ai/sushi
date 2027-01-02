// MP3-first Japanese audio runtime with automatic slow fallback, Web Speech cascade,
// Web Audio SFX, visibility/online recovery, and offline cache helper.

const MANIFEST_URL = './audio/manifest.json';
const SPEECH_CASCADE = Object.freeze(['ja-JP', 'ja']);
const VOICES_WAIT_MS = 1200;
const DEFAULT_TIMEOUT_MS = 6000;
const SLOW_MP3_RATE = 0.75;
const NORMAL_SPEECH_RATE = 0.96;
const SLOW_SPEECH_RATE = 0.72;
const AUDIO_CACHE_PREFIX = 'sushi-audio-';
const SILENT_WAV_DATA_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let manifestClips = Object.create(null);
let manifestLoaded = false;
let failedUrls = new Set();
let selectedVoice = null;
let selectedVoiceName = null;
let selectedVoiceLang = null;
let playbackToken = 0;
let activeStop = null;
let audioCtx = null;
let silentLoopEl = null;
let visibilityBound = false;
let onlineWindowRef = null;

function isValidRelativeAssetPath(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('://') || trimmed.includes('\\')) return false;
  return !trimmed.split('/').some((seg) => seg === '..' || seg === '');
}

function normalizeTag(tag) {
  return String(tag ?? '').replace(/_/g, '-').toLowerCase();
}

function getSpeechSynthesis() {
  return globalThis.speechSynthesis ?? globalThis.window?.speechSynthesis ?? null;
}

function getUtteranceCtor() {
  return globalThis.SpeechSynthesisUtterance ?? globalThis.window?.SpeechSynthesisUtterance ?? null;
}

function getAudioContextCtor() {
  return (
    globalThis.AudioContext ??
    globalThis.webkitAudioContext ??
    globalThis.window?.AudioContext ??
    globalThis.window?.webkitAudioContext ??
    null
  );
}

function getAudioCtor() {
  return globalThis.Audio ?? globalThis.window?.Audio ?? null;
}

function pickBestJapaneseVoice(voices) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  for (const preferred of SPEECH_CASCADE) {
    const target = normalizeTag(preferred);
    const exact = voices.find((v) => v && normalizeTag(v.lang) === target);
    if (exact) return exact;
    const regional = voices.find((v) => v && normalizeTag(v.lang).startsWith(`${target}-`));
    if (regional) return regional;
  }
  return null;
}

function refreshSelectedVoice(synth = getSpeechSynthesis()) {
  if (!synth || typeof synth.getVoices !== 'function') {
    selectedVoice = null;
    selectedVoiceName = null;
    selectedVoiceLang = null;
    return null;
  }
  const voices = synth.getVoices();
  const picked = pickBestJapaneseVoice(voices);
  selectedVoice = picked;
  selectedVoiceName = picked?.name ?? null;
  selectedVoiceLang = picked?.lang ?? null;
  return picked;
}

async function waitForVoices(synth) {
  if (!synth || typeof synth.getVoices !== 'function') return null;
  const existing = refreshSelectedVoice(synth);
  if (existing || synth.getVoices().length > 0) return existing;
  if (typeof synth.addEventListener !== 'function') return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', onVoices);
      }
      resolve(refreshSelectedVoice(synth));
    };
    const onVoices = () => finish();
    const timer = setTimeout(finish, VOICES_WAIT_MS);
    synth.addEventListener('voiceschanged', onVoices);
  });
}

function bindVisibilityRecovery() {
  if (typeof globalThis.window !== 'undefined' && globalThis.window !== onlineWindowRef) {
    if (typeof globalThis.window.addEventListener === 'function') {
      onlineWindowRef = globalThis.window;
      globalThis.window.addEventListener('online', () => failedUrls.clear());
    }
  }
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopAudio();
    } else if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  });
}

export async function initAudio(fetchImpl = globalThis.fetch) {
  bindVisibilityRecovery();
  manifestLoaded = false;
  manifestClips = Object.create(null);
  failedUrls.clear();
  refreshSelectedVoice();

  if (typeof fetchImpl === 'function') {
    try {
      const res = await fetchImpl(MANIFEST_URL, { cache: 'no-cache' });
      if (res && res.ok) {
        const data = await res.json();
        if (data && typeof data === 'object' && data.clips && typeof data.clips === 'object') {
          manifestLoaded = true;
          for (const [id, entry] of Object.entries(data.clips)) {
            if (!entry || typeof entry !== 'object') continue;
            if (!isValidRelativeAssetPath(entry.audioUrl)) continue;
            const slowUrl = isValidRelativeAssetPath(entry.slowUrl) ? entry.slowUrl : null;
            manifestClips[id] = {
              ...entry,
              audioUrl: entry.audioUrl.trim(),
              slowUrl,
            };
          }
        }
      }
    } catch {
      manifestLoaded = false;
    }
  }

  return getAudioStatus();
}

export function unlockAudio() {
  const Ctx = getAudioContextCtor();
  if (Ctx) {
    try {
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch {
      // Ignore AudioContext restriction errors.
    }
  }

  try {
    if (globalThis.navigator?.audioSession) {
      globalThis.navigator.audioSession.type = 'playback';
    }
  } catch {
    // Unsupported audioSession API.
  }

  const AudioEl = getAudioCtor();
  if (AudioEl && !silentLoopEl && typeof document !== 'undefined') {
    try {
      silentLoopEl = new AudioEl(SILENT_WAV_DATA_URI);
      silentLoopEl.loop = false;
      silentLoopEl.volume = 0;
      const p = silentLoopEl.play?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      silentLoopEl = null;
    }
  }
}

export function stopAudio() {
  playbackToken += 1;
  if (activeStop) {
    const fn = activeStop;
    activeStop = null;
    try {
      fn();
    } catch {
      // Ignore cleanup errors.
    }
  }
  const synth = getSpeechSynthesis();
  if (synth && typeof synth.cancel === 'function') {
    try {
      synth.cancel();
    } catch {
      // Ignore cancel errors.
    }
  }
}

function tryPlayMp3Url(url, rate, token, timeoutMs, callbacks) {
  const AudioEl = getAudioCtor();
  if (!AudioEl || failedUrls.has(url)) return Promise.resolve('failed');

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const el = new AudioEl(`./${url}`);
    el.playbackRate = rate;
    if ('preservesPitch' in el) el.preservesPitch = true;
    if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = true;
    if ('mozPreservesPitch' in el) el.mozPreservesPitch = true;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      el.onplay = null;
      el.onended = null;
      el.onerror = null;
      if (activeStop === cancel) activeStop = null;
    };

    const finish = (outcome, callEnd) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (callEnd && token === playbackToken) callbacks.onEnd?.();
      resolve(outcome);
    };

    const cancel = () => {
      try {
        el.pause?.();
      } catch {
        // Ignore pause errors.
      }
      finish('cancelled', false);
    };

    if (token !== playbackToken) {
      resolve('cancelled');
      return;
    }

    activeStop = cancel;
    timer = setTimeout(() => {
      try {
        el.pause?.();
      } catch {
        // Ignore pause errors.
      }
      if (token === playbackToken) finish('ok', true);
      else finish('cancelled', false);
    }, timeoutMs);

    el.onplay = () => {
      if (token === playbackToken) callbacks.onStart?.();
    };
    el.onended = () => finish('ok', true);
    el.onerror = () => {
      failedUrls.add(url);
      finish('failed', false);
    };

    try {
      const p = el.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err?.name !== 'NotAllowedError') {
            failedUrls.add(url);
          }
          finish('failed', false);
        });
      }
    } catch (err) {
      if (err?.name !== 'NotAllowedError') {
        failedUrls.add(url);
      }
      finish('failed', false);
    }
  });
}

function playWithSpeech(text, slow, token, timeoutMs, callbacks) {
  const synth = getSpeechSynthesis();
  const Utterance = getUtteranceCtor();
  if (!synth || !Utterance || !text) {
    if (token === playbackToken) callbacks.onEnd?.();
    return Promise.resolve({ source: 'none', stop: () => {} });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const utt = new Utterance(text);
    const voice = selectedVoice || refreshSelectedVoice(synth);
    if (voice) {
      utt.voice = voice;
      utt.lang = voice.lang;
    } else {
      utt.lang = 'ja-JP';
    }
    utt.rate = slow ? SLOW_SPEECH_RATE : NORMAL_SPEECH_RATE;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      utt.onstart = null;
      utt.onend = null;
      utt.onerror = null;
      if (activeStop === cancel) activeStop = null;
    };

    const finish = (source, callEnd) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (callEnd && token === playbackToken) callbacks.onEnd?.();
      resolve({ source, stop: cancel });
    };

    const cancel = () => {
      try {
        synth.cancel?.();
      } catch {
        // Ignore cancel errors.
      }
      finish('none', false);
    };

    if (token !== playbackToken) {
      resolve({ source: 'none', stop: () => {} });
      return;
    }

    callbacks.onFallback?.();
    activeStop = cancel;
    timer = setTimeout(() => {
      try {
        synth.cancel?.();
      } catch {
        // Ignore cancel errors.
      }
      finish('speech', true);
    }, timeoutMs);

    utt.onstart = () => {
      if (token === playbackToken) callbacks.onStart?.();
    };
    utt.onend = () => finish('speech', true);
    utt.onerror = () => finish('speech', true);

    try {
      synth.speak(utt);
    } catch {
      finish('none', true);
    }
  });
}

export async function playClip(clipId, opts = {}) {
  stopAudio();
  const token = playbackToken;
  const slow = Boolean(opts.slow);
  const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
    ? opts.timeoutMs
    : DEFAULT_TIMEOUT_MS;
  const callbacks = {
    onStart: opts.onStart,
    onEnd: opts.onEnd,
    onFallback: opts.onFallback,
  };

  const entry = manifestClips[clipId];
  const text = opts.text ?? entry?.text ?? '';

  if (entry) {
    if (slow && entry.slowUrl) {
      const slowOutcome = await tryPlayMp3Url(entry.slowUrl, 1, token, timeoutMs, callbacks);
      if (slowOutcome === 'cancelled' || token !== playbackToken) {
        return { source: 'none', stop: () => {} };
      }
      if (slowOutcome === 'ok') {
        return { source: 'mp3', stop: stopAudio };
      }
    }

    const rate = slow ? SLOW_MP3_RATE : 1;
    const outcome = await tryPlayMp3Url(entry.audioUrl, rate, token, timeoutMs, callbacks);
    if (outcome === 'cancelled' || token !== playbackToken) {
      return { source: 'none', stop: () => {} };
    }
    if (outcome === 'ok') {
      return { source: 'mp3', stop: stopAudio };
    }
  }

  const synth = getSpeechSynthesis();
  if (synth && !selectedVoice) {
    await waitForVoices(synth);
    if (token !== playbackToken) return { source: 'none', stop: () => {} };
  }
  return playWithSpeech(text, slow, token, timeoutMs, callbacks);
}

export function playSfx(kind, enabled = true) {
  if (!enabled || !audioCtx || audioCtx.state !== 'running') return;
  try {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (kind === 'chime') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (kind === 'complete') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(554.37, now + 0.09);
      osc.frequency.setValueAtTime(659.25, now + 0.18);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.start(now);
      osc.stop(now + 0.37);
    } else if (kind === 'soft') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.12);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (kind === 'pop') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.exponentialRampToValueAtTime(540, now + 0.06);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.start(now);
      osc.stop(now + 0.1);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620, now);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  } catch {
    // Ignore synth errors.
  }
}

export function getClipSource(clipId) {
  return manifestClips[clipId] ? 'mp3' : 'speech';
}

export function getManifestClips() {
  return { ...manifestClips };
}

export function getAudioStatus() {
  const entries = Object.values(manifestClips);
  return {
    manifestLoaded,
    mp3Count: entries.length,
    staleCount: entries.filter((e) => Boolean(e.stale)).length,
    speechAvailable: Boolean(getSpeechSynthesis() && getUtteranceCtor()),
    selectedVoiceName,
    selectedVoiceLang,
  };
}

async function queryWorkerAudioCache(worker) {
  if (!worker || typeof globalThis.MessageChannel !== 'function') return null;
  try {
    const name = await new Promise((resolve) => {
      const ch = new MessageChannel();
      const timer = setTimeout(() => resolve(null), 500);
      ch.port1.onmessage = (ev) => {
        clearTimeout(timer);
        resolve(ev.data?.audioCache ?? null);
      };
      worker.postMessage({ type: 'GET_CACHE_NAMES' }, [ch.port2]);
    });
    return typeof name === 'string' && name.startsWith(AUDIO_CACHE_PREFIX) && name !== 'sushi-audio-runtime'
      ? name
      : null;
  } catch {
    return null;
  }
}

async function resolveAudioCacheName() {
  const sw = globalThis.navigator?.serviceWorker ?? null;
  if (sw?.controller) {
    const fromCtrl = await queryWorkerAudioCache(sw.controller);
    if (fromCtrl) return fromCtrl;
  }

  if (sw?.ready) {
    try {
      const reg = await Promise.race([
        sw.ready,
        new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      const worker = reg?.active ?? reg?.waiting ?? null;
      if (worker) {
        const fromReady = await queryWorkerAudioCache(worker);
        if (fromReady) return fromReady;
      }
    } catch {
      // Fall through to cache key scan.
    }
  }

  if (globalThis.caches && typeof globalThis.caches.keys === 'function') {
    try {
      const keys = await globalThis.caches.keys();
      const found = keys.find((k) => k.startsWith(AUDIO_CACHE_PREFIX) && k !== 'sushi-audio-runtime');
      if (found) return found;
    } catch {
      // Ignore cache lookup failure.
    }
  }

  return null;
}

export async function getOfflineAudioStatus() {
  const entries = Object.values(manifestClips);
  const total = entries.length;
  if (!globalThis.caches || typeof globalThis.caches.open !== 'function' || total === 0) {
    return { available: false, cached: 0, total, cacheName: null };
  }
  try {
    const cacheName = await resolveAudioCacheName();
    if (!cacheName) return { available: false, cached: 0, total, cacheName: null };
    const cache = await globalThis.caches.open(cacheName);
    let cached = 0;
    for (const entry of entries) {
      const hit = await cache.match(`./${entry.audioUrl}`);
      if (hit) cached += 1;
    }
    return { available: true, cached, total, cacheName };
  } catch {
    return { available: false, cached: 0, total, cacheName: null };
  }
}

export async function cacheAllNormalAudio(onProgress) {
  const entries = Object.values(manifestClips);
  const total = entries.length;
  if (total === 0 || !globalThis.caches || typeof globalThis.fetch !== 'function') {
    return { cached: 0, total, failed: 0 };
  }

  const cacheName = await resolveAudioCacheName();
  if (!cacheName) {
    return {
      cached: 0,
      total,
      failed: total,
      error: 'Offline service worker is still starting. Reload once online and try again.',
    };
  }

  const cache = await globalThis.caches.open(cacheName);
  let cached = 0;
  let failed = 0;

  for (let i = 0; i < total; i += 1) {
    const url = `./${entries[i].audioUrl}`;
    try {
      const existing = await cache.match(url);
      if (existing) {
        cached += 1;
      } else {
        const res = await globalThis.fetch(url);
        if (res && res.status === 200) {
          await cache.put(url, res);
          cached += 1;
        } else {
          failed += 1;
        }
      }
    } catch {
      failed += 1;
    }
    onProgress?.(i + 1, total);
  }

  if (cached > 0) failedUrls.clear();
  return { cached, total, failed };
}
