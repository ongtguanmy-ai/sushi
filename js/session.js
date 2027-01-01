// Pure state, Leitner SRS, Catch-the-Reply planner, Pocket search, and SSH1. backup codec.
// Zero DOM imports so it runs identically in browsers and Node tests.

import {
  SCENES, LINES, REPLIES, LESSONS,
  getLineById, getReplyById, getLessonById, getPhraseById,
} from './scenes.js';

export const STATE_KEY = 'ssh1-state';
export const PREFS_KEY = 'ssh1-prefs';
export const BACKUP_PREFIX = 'SSH1.';
export const NEW_PER_DAY = 5;
export const GAPS = Object.freeze([1, 2, 4, 7]);

const MAX_BOX = GAPS.length;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function today(now = new Date()) {
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
}

export function createEmptyState() {
  return { v: 1, lines: {}, replies: {}, pins: [], lessons: {} };
}

function isValidItemId(id) {
  return typeof id === 'string' && Boolean(getLineById(id) || getReplyById(id));
}

export function readState(raw) {
  const out = createEmptyState();
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return out;
    }
  }
  if (!isPlainObject(data)) return out;

  if (isPlainObject(data.lines)) {
    for (const [id, entry] of Object.entries(data.lines)) {
      if (
        getLineById(id) &&
        isPlainObject(entry) &&
        Number.isInteger(entry.box) &&
        Number.isInteger(entry.due) &&
        Number.isInteger(entry.first)
      ) {
        out.lines[id] = {
          box: Math.max(0, Math.min(MAX_BOX, entry.box)),
          due: entry.due,
          first: entry.first,
        };
      }
    }
  }

  if (isPlainObject(data.replies)) {
    for (const [id, entry] of Object.entries(data.replies)) {
      if (
        getReplyById(id) &&
        isPlainObject(entry) &&
        Number.isInteger(entry.box) &&
        Number.isInteger(entry.seen) &&
        entry.seen >= 0 &&
        Number.isInteger(entry.correct) &&
        entry.correct >= 0 &&
        entry.correct <= entry.seen &&
        Number.isInteger(entry.lastSeen)
      ) {
        out.replies[id] = {
          box: Math.max(0, Math.min(MAX_BOX, entry.box)),
          seen: entry.seen,
          correct: entry.correct,
          lastSeen: entry.lastSeen,
        };
      }
    }
  }

  if (isPlainObject(data.lessons)) {
    for (const [id, day] of Object.entries(data.lessons)) {
      if (getLessonById(id) && Number.isInteger(day)) out.lessons[id] = day;
    }
  }

  if (Array.isArray(data.pins)) {
    const seen = new Set();
    for (const id of data.pins) {
      if (isValidItemId(id) && !seen.has(id)) {
        seen.add(id);
        out.pins.push(id);
      }
    }
  }

  return out;
}

export function loadState(storage = getDefaultStorage()) {
  if (!storage) return createEmptyState();
  try {
    return readState(storage.getItem(STATE_KEY));
  } catch {
    return createEmptyState();
  }
}

export function saveState(state, storage = getDefaultStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(STATE_KEY, JSON.stringify(readState(state)));
    return true;
  } catch {
    return false;
  }
}

export function loadPrefs(storage = getDefaultStorage()) {
  const defaults = { sfx: true };
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return defaults;
    return { sfx: typeof parsed.sfx === 'boolean' ? parsed.sfx : true };
  } catch {
    return defaults;
  }
}

export function savePrefs(prefs, storage = getDefaultStorage()) {
  if (!storage) return false;
  try {
    const safe = { sfx: Boolean(prefs?.sfx) };
    storage.setItem(PREFS_KEY, JSON.stringify(safe));
    return true;
  } catch {
    return false;
  }
}

export function nextLesson(state) {
  return LESSONS.find((l) => !(l.id in (state.lessons ?? {}))) ?? null;
}

export function completeLesson(state, lessonId, day) {
  if (!getLessonById(lessonId)) return state;
  return { ...state, lessons: { ...state.lessons, [lessonId]: day } };
}

// Two phrases at a time. What the learner says: hear and repeat both, recognise both, say both.
// What a local says (a reply) only needs understanding: hear it, recognise it, and again at the end.
export function planLesson(lessonId) {
  const ids = getLessonById(lessonId)?.phrases ?? [];
  const steps = [];
  for (let i = 0; i < ids.length; i += 2) {
    const pair = ids.slice(i, i + 2);
    for (const id of pair) {
      steps.push({ kind: 'listen', id });
      if (!getReplyById(id)) steps.push({ kind: 'repeat', id });
    }
    for (const id of [...pair].reverse()) steps.push({ kind: 'recognise', id });
    for (const id of pair) if (!getReplyById(id)) steps.push({ kind: 'say', id });
  }
  for (const id of ids) if (getReplyById(id)) steps.push({ kind: 'recognise', id });
  return steps;
}

export function pickMeaningChoices(phraseId, lessonId, seed = 1) {
  const rng = mulberry32(seed);
  const tooAlike = getReplyById(phraseId)?.tooAlike ?? [];
  const others = (getLessonById(lessonId)?.phrases ?? [])
    .filter((id) => id !== phraseId && !tooAlike.includes(id));
  const ids = [phraseId, ...shuffleWithRng(others, rng).slice(0, 2)];
  return shuffleWithRng(ids, rng)
    .map((id) => ({ id, en: getPhraseById(id).en, correct: id === phraseId }));
}

// Revision only until every lesson is done, so a beginner is never asked for an untaught line.
export function planTodayQueue(state, day, extraNew = 0) {
  const safeExtra = Number.isInteger(extraNew) && extraNew > 0 ? extraNew : 0;
  const due = LINES
    .filter((l) => state.lines[l.id] && state.lines[l.id].due <= day)
    .map((l) => l.id);
  if (nextLesson(state)) return due;
  const startedToday = Object.values(state.lines).filter((e) => e.first === day).length;
  const freshBudget = Math.max(0, NEW_PER_DAY + safeExtra - startedToday);
  const fresh = LINES
    .filter((l) => !state.lines[l.id])
    .slice(0, freshBudget)
    .map((l) => l.id);
  return [...due, ...fresh];
}

export function planSceneSpeakQueue(sceneId) {
  return LINES.filter((l) => l.sceneId === sceneId).map((l) => l.id);
}

export function gradeLine(state, lineId, good, day) {
  if (!getLineById(lineId)) return state;
  const prev = state.lines[lineId] ?? { box: 0, first: day, due: day };
  const box = good ? Math.min(MAX_BOX, prev.box + 1) : 0;
  const due = good ? day + GAPS[box - 1] : day;
  return {
    ...state,
    lines: {
      ...state.lines,
      [lineId]: { box, due, first: prev.first },
    },
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function planReplyRound(state, opts = {}) {
  const { sceneId, count } = opts;
  const pool = sceneId
    ? REPLIES.filter((r) => r.sceneId === sceneId)
    : [...REPLIES];
  const targetCount = count ?? (sceneId ? pool.length : 8);

  const ranked = pool.map((r, idx) => {
    const entry = state.replies[r.id];
    if (!entry || entry.seen === 0) {
      return { id: r.id, tier: 0, acc: 0, box: 0, lastSeen: -1, idx };
    }
    return {
      id: r.id,
      tier: 1,
      acc: entry.correct / entry.seen,
      box: entry.box,
      lastSeen: entry.lastSeen,
      idx,
    };
  });

  ranked.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.acc !== b.acc) return a.acc - b.acc;
    if (a.box !== b.box) return a.box - b.box;
    if (a.lastSeen !== b.lastSeen) return a.lastSeen - b.lastSeen;
    return a.idx - b.idx;
  });

  return ranked.slice(0, Math.min(targetCount, ranked.length)).map((r) => r.id);
}

export function pickReplyChoices(replyId, seed = 1) {
  const target = getReplyById(replyId);
  if (!target) return [];

  const banned = new Set([target.id, ...(target.tooAlike ?? [])]);
  const numericSeed =
    typeof seed === 'number' && Number.isFinite(seed)
      ? Math.floor(seed)
      : Array.from(String(seed)).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
  const rng = mulberry32(numericSeed);

  const sameScene = shuffleWithRng(
    REPLIES.filter((r) => r.sceneId === target.sceneId && !banned.has(r.id)),
    rng,
  );
  const otherScenes = shuffleWithRng(
    REPLIES.filter((r) => r.sceneId !== target.sceneId && !banned.has(r.id)),
    rng,
  );

  const distractors = [...sameScene, ...otherScenes].slice(0, 2);
  const choices = [
    { id: target.id, en: target.en, correct: true },
    ...distractors.map((r) => ({ id: r.id, en: r.en, correct: false })),
  ];
  return shuffleWithRng(choices, rng);
}

export function gradeReply(state, replyId, isCorrect, day) {
  if (!getReplyById(replyId)) return state;
  const prev = state.replies[replyId] ?? { box: 0, seen: 0, correct: 0, lastSeen: day };
  const box = isCorrect ? Math.min(MAX_BOX, prev.box + 1) : 0;
  return {
    ...state,
    replies: {
      ...state.replies,
      [replyId]: {
        box,
        seen: prev.seen + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        lastSeen: day,
      },
    },
  };
}

export function togglePin(state, itemId) {
  if (!isValidItemId(itemId)) return state;
  const has = state.pins.includes(itemId);
  return {
    ...state,
    pins: has
      ? state.pins.filter((id) => id !== itemId)
      : [...state.pins, itemId],
  };
}

// Preserves Hiragana, Katakana, Kanji, and prolonged mark ー while stripping Latin macrons.
export function normalizeForSearch(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\u30fc\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterPocketItems(state, opts = {}) {
  const {
    sceneId = 'all',
    speaker = 'all',
    pinnedOnly = false,
    query = '',
  } = opts;
  const pinSet = new Set(state.pins ?? []);
  const normQuery = normalizeForSearch(query);

  const allItems = [
    ...LINES.map((l) => ({
      id: l.id,
      kind: 'line',
      sceneId: l.sceneId,
      voice: l.voice,
      jp: l.jp,
      kana: l.kana,
      romaji: l.romaji,
      en: l.en,
      phonetic: l.phonetic,
      ttsText: l.ttsText,
      pinned: pinSet.has(l.id),
    })),
    ...REPLIES.map((r) => ({
      id: r.id,
      kind: 'reply',
      sceneId: r.sceneId,
      voice: r.voice,
      jp: r.jp,
      kana: r.kana,
      romaji: r.romaji,
      en: r.en,
      phonetic: r.phonetic,
      ttsText: r.ttsText,
      pinned: pinSet.has(r.id),
    })),
  ];

  return allItems.filter((item) => {
    if (sceneId && sceneId !== 'all' && item.sceneId !== sceneId) return false;
    if (speaker && speaker !== 'all' && item.voice !== speaker) return false;
    if (pinnedOnly && !item.pinned) return false;
    if (normQuery) {
      const haystack = normalizeForSearch(`${item.jp} ${item.kana} ${item.romaji} ${item.en} ${item.phonetic}`);
      if (!haystack.includes(normQuery)) return false;
    }
    return true;
  });
}

export function sceneStats(state, sceneId) {
  const sceneLines = LINES.filter((l) => l.sceneId === sceneId);
  const sceneReplies = REPLIES.filter((r) => r.sceneId === sceneId);
  let practised = 0;
  let sticking = 0;
  for (const l of sceneLines) {
    const entry = state.lines[l.id];
    if (!entry) continue;
    if (entry.box >= 1) practised += 1;
    if (entry.box >= 2) sticking += 1;
  }
  let caught = 0;
  for (const r of sceneReplies) {
    const entry = state.replies[r.id];
    if (entry && entry.correct >= 2) caught += 1;
  }
  return {
    totalLines: sceneLines.length,
    practised,
    sticking,
    totalReplies: sceneReplies.length,
    caught,
  };
}

export function overallStats(state) {
  const totals = {
    totalLines: 0,
    practised: 0,
    sticking: 0,
    totalReplies: 0,
    caught: 0,
    pinnedCount: (state.pins ?? []).length,
  };
  for (const s of SCENES) {
    const st = sceneStats(state, s.id);
    totals.totalLines += st.totalLines;
    totals.practised += st.practised;
    totals.sticking += st.sticking;
    totals.totalReplies += st.totalReplies;
    totals.caught += st.caught;
  }
  return totals;
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url characters');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(
    Math.ceil(str.length / 4) * 4,
    '=',
  );
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function encodeBackup(state) {
  const clean = readState(state);
  const bytes = new TextEncoder().encode(JSON.stringify(clean));
  return `${BACKUP_PREFIX}${bytesToBase64Url(bytes)}`;
}

export function decodeBackup(code) {
  if (typeof code !== 'string') {
    return { ok: false, error: 'Backup code must be text.' };
  }
  const trimmed = code.trim();
  if (!trimmed.startsWith(BACKUP_PREFIX)) {
    return { ok: false, error: 'Backup code must start with SSH1.' };
  }
  const payload = trimmed.slice(BACKUP_PREFIX.length);
  if (!payload) {
    return { ok: false, error: 'Backup code is empty.' };
  }

  let parsed;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(base64UrlToBytes(payload));
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Backup code is damaged or unreadable.' };
  }

  if (!isPlainObject(parsed) || parsed.v !== 1) {
    return { ok: false, error: 'Unsupported backup version.' };
  }
  if (!isPlainObject(parsed.lines) || !isPlainObject(parsed.replies) || !Array.isArray(parsed.pins)) {
    return { ok: false, error: 'Backup code is missing expected sections.' };
  }

  for (const [id, e] of Object.entries(parsed.lines)) {
    if (
      !isPlainObject(e) ||
      !Number.isInteger(e.box) ||
      e.box < 0 ||
      e.box > MAX_BOX ||
      !Number.isInteger(e.due) ||
      !Number.isInteger(e.first)
    ) {
      return { ok: false, error: `Invalid speaking entry for ${id}.` };
    }
  }

  for (const [id, e] of Object.entries(parsed.replies)) {
    if (
      !isPlainObject(e) ||
      !Number.isInteger(e.box) ||
      e.box < 0 ||
      e.box > MAX_BOX ||
      !Number.isInteger(e.seen) ||
      e.seen < 0 ||
      !Number.isInteger(e.correct) ||
      e.correct < 0 ||
      e.correct > e.seen ||
      !Number.isInteger(e.lastSeen)
    ) {
      return { ok: false, error: `Invalid reply entry for ${id}.` };
    }
  }

  for (const id of parsed.pins) {
    if (typeof id !== 'string') {
      return { ok: false, error: 'Invalid pin entry in backup.' };
    }
  }

  return { ok: true, state: readState(parsed) };
}
