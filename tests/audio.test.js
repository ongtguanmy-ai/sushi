import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initAudio, playClip, stopAudio, getClipSource, getAudioStatus,
  getOfflineAudioStatus, cacheAllNormalAudio,
} from '../js/audio.js';

function makeMockAudioCtor({ failUrls = new Set(), autoEnd = true } = {}) {
  const created = [];
  class MockAudio {
    constructor(src) {
      this.src = src;
      this.playbackRate = 1;
      this.preservesPitch = false;
      this.paused = false;
      this.onplay = null;
      this.onended = null;
      this.onerror = null;
      created.push(this);
    }
    play() {
      if (failUrls.has(this.src)) {
        queueMicrotask(() => this.onerror?.());
        return Promise.reject(new Error('decode failed'));
      }
      queueMicrotask(() => {
        this.onplay?.();
        if (autoEnd) queueMicrotask(() => this.onended?.());
      });
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }
  return { MockAudio, created };
}

function makeMockSpeech(voices = []) {
  const spoken = [];
  let cancelCount = 0;
  const synth = {
    getVoices: () => voices,
    speak: (utt) => {
      spoken.push(utt);
      queueMicrotask(() => {
        utt.onstart?.();
        utt.onend?.();
      });
    },
    cancel: () => { cancelCount += 1; },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.voice = null;
    }
  }
  return { synth, MockUtterance, spoken, getCancelCount: () => cancelCount };
}

function makeMockCaches() {
  const stores = new Map();
  return {
    stores,
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const map = stores.get(name);
      return {
        match: async (req) => map.get(typeof req === 'string' ? req : req.url) ?? undefined,
        put: async (req, res) => { map.set(typeof req === 'string' ? req : req.url, res); },
      };
    },
    keys: async () => [...stores.keys()],
  };
}

test('initAudio handles empty manifest and falls back cleanly to ja-JP speech', async () => {
  const prevAudio = globalThis.Audio;
  const prevSynth = globalThis.speechSynthesis;
  const prevUtt = globalThis.SpeechSynthesisUtterance;
  try {
    const sp = makeMockSpeech([{ name: 'Kyoko', lang: 'ja-JP' }]);
    globalThis.speechSynthesis = sp.synth;
    globalThis.SpeechSynthesisUtterance = sp.MockUtterance;
    globalThis.Audio = makeMockAudioCtor().MockAudio;

    const status = await initAudio(async () => ({
      ok: true,
      json: async () => ({ version: 1, locale: 'ja-JP', clips: {} }),
    }));
    assert.equal(status.manifestLoaded, true);
    assert.equal(status.mp3Count, 0);
    assert.equal(status.selectedVoiceName, 'Kyoko');
    assert.equal(getClipSource('s1_ohayou'), 'speech');

    const res = await playClip('s1_ohayou', { text: 'すみません、コーヒーをひとつください。', slow: true });
    assert.equal(res.source, 'speech');
    assert.equal(sp.spoken.length, 1);
    assert.equal(sp.spoken[0].lang, 'ja-JP');
    assert.equal(sp.spoken[0].rate, 0.72);
  } finally {
    stopAudio();
    globalThis.Audio = prevAudio;
    globalThis.speechSynthesis = prevSynth;
    globalThis.SpeechSynthesisUtterance = prevUtt;
  }
});

test('playClip prefers slowUrl, falls back to pitch-preserved 0.75x MP3, and caches under sushi-audio-', async () => {
  const prevAudio = globalThis.Audio;
  const prevCaches = globalThis.caches;
  const prevFetch = globalThis.fetch;
  try {
    const audioMock = makeMockAudioCtor();
    globalThis.Audio = audioMock.MockAudio;
    const cachesMock = makeMockCaches();
    await cachesMock.open('sushi-audio-abc123');
    globalThis.caches = cachesMock;
    globalThis.fetch = async () => ({ status: 200, ok: true });

    await initAudio(async () => ({
      ok: true,
      json: async () => ({
        version: 1,
        locale: 'ja-JP',
        clips: {
          s1_ohayou: { audioUrl: 'audio/s1_ohayou.mp3', slowUrl: 'audio/s1_ohayou_slow.mp3', text: 'すみません' },
          s1_onigiri: { audioUrl: 'audio/s1_onigiri.mp3', slowUrl: null, text: 'おにぎり' },
        },
      }),
    }));

    assert.equal(getAudioStatus().mp3Count, 2);
    assert.equal(getClipSource('s1_ohayou'), 'mp3');

    const r1 = await playClip('s1_ohayou', { slow: true });
    assert.equal(r1.source, 'mp3');
    assert.equal(audioMock.created[0].src, './audio/s1_ohayou_slow.mp3');
    assert.equal(audioMock.created[0].playbackRate, 1);

    const r2 = await playClip('s1_onigiri', { slow: true });
    assert.equal(r2.source, 'mp3');
    assert.equal(audioMock.created[1].src, './audio/s1_onigiri.mp3');
    assert.equal(audioMock.created[1].playbackRate, 0.75);
    assert.equal(audioMock.created[1].preservesPitch, true);

    const dl = await cacheAllNormalAudio();
    assert.deepEqual(dl, { cached: 2, total: 2, failed: 0 });
    const off = await getOfflineAudioStatus();
    assert.equal(off.available, true);
    assert.equal(off.cached, 2);
    assert.equal(off.cacheName, 'sushi-audio-abc123');
  } finally {
    stopAudio();
    globalThis.Audio = prevAudio;
    globalThis.caches = prevCaches;
    globalThis.fetch = prevFetch;
  }
});

test('playClip rejects unsafe paths in manifest and cancels cleanly', async () => {
  const prevAudio = globalThis.Audio;
  const prevSynth = globalThis.speechSynthesis;
  const prevUtt = globalThis.SpeechSynthesisUtterance;
  try {
    const audioMock = makeMockAudioCtor({ autoEnd: false });
    globalThis.Audio = audioMock.MockAudio;
    const sp = makeMockSpeech([{ name: 'Otoya', lang: 'ja-JP' }]);
    globalThis.speechSynthesis = sp.synth;
    globalThis.SpeechSynthesisUtterance = sp.MockUtterance;

    const status = await initAudio(async () => ({
      ok: true,
      json: async () => ({
        clips: {
          bad_abs: { audioUrl: '/etc/passwd.mp3', slowUrl: null },
          bad_rel: { audioUrl: '../evil.mp3', slowUrl: null },
          ok_clip: { audioUrl: 'audio/ok.mp3', slowUrl: null },
        },
      }),
    }));
    assert.equal(status.mp3Count, 1);

    const p = playClip('ok_clip', { text: 'はい', timeoutMs: 2000 });
    stopAudio();
    const res = await p;
    assert.equal(res.source, 'none');
    assert.equal(audioMock.created[0].paused, true);
  } finally {
    stopAudio();
    globalThis.Audio = prevAudio;
    globalThis.speechSynthesis = prevSynth;
    globalThis.SpeechSynthesisUtterance = prevUtt;
  }
});
