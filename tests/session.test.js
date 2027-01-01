import test from 'node:test';
import assert from 'node:assert/strict';
import { LINES, REPLIES } from '../js/scenes.js';
import {
  STATE_KEY, PREFS_KEY, BACKUP_PREFIX, GAPS,
  createEmptyState, readState, loadState, saveState, loadPrefs, savePrefs,
  planSceneSpeakQueue, gradeLine, planReplyRound, pickReplyChoices, gradeReply,
  togglePin, normalizeForSearch, filterPocketItems, sceneStats, overallStats,
  encodeBackup, decodeBackup,
} from '../js/session.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('storage keys use ssh1 namespace and round-trip cleanly', () => {
  assert.equal(STATE_KEY, 'ssh1-state');
  assert.equal(PREFS_KEY, 'ssh1-prefs');
  assert.equal(BACKUP_PREFIX, 'SSH1.');
  const storage = makeMemoryStorage();
  let state = createEmptyState();
  state = gradeLine(state, LINES[0].id, true, 20800);
  state = togglePin(state, REPLIES[0].id);
  assert.equal(saveState(state, storage), true);
  const loaded = loadState(storage);
  assert.equal(loaded.lines[LINES[0].id].box, 1);
  assert.deepEqual(loaded.pins, [REPLIES[0].id]);

  assert.equal(savePrefs({ sfx: false }, storage), true);
  assert.deepEqual(loadPrefs(storage), { sfx: false });
});

test('SRS intervals follow [1, 2, 4, 7] and reset to box 0 when shaky', () => {
  assert.deepEqual([...GAPS], [1, 2, 4, 7]);
  const lineId = LINES[0].id;
  let s = createEmptyState();
  s = gradeLine(s, lineId, true, 100);
  assert.deepEqual(s.lines[lineId], { box: 1, due: 101, first: 100 });
  s = gradeLine(s, lineId, true, 101);
  assert.deepEqual(s.lines[lineId], { box: 2, due: 103, first: 100 });
  s = gradeLine(s, lineId, true, 103);
  assert.deepEqual(s.lines[lineId], { box: 3, due: 107, first: 100 });
  s = gradeLine(s, lineId, true, 107);
  assert.deepEqual(s.lines[lineId], { box: 4, due: 114, first: 100 });
  s = gradeLine(s, lineId, false, 114);
  assert.deepEqual(s.lines[lineId], { box: 0, due: 114, first: 100 });
});

test('planSceneSpeakQueue, planReplyRound, pickReplyChoices, and stats behave properly', () => {
  assert.equal(planSceneSpeakQueue('s1').length, 10);
  let s = createEmptyState();
  const round = planReplyRound(s, { count: 8 });
  assert.equal(round.length, 8);

  const choices = pickReplyChoices('r2_chuumon', 42);
  assert.equal(choices.length, 3);
  assert.equal(choices.some((c) => c.id === 'r2_nomimono'), false);
  assert.equal(choices.filter((c) => c.correct).length, 1);

  s = gradeReply(s, 'r2_chuumon', true, 100);
  s = gradeReply(s, 'r2_chuumon', true, 101);
  assert.equal(sceneStats(s, 's2').caught, 1);
  assert.equal(overallStats(s).totalLines, 60);
  assert.equal(overallStats(s).totalReplies, 24);
});

test('normalizeForSearch and filterPocketItems match English, romaji with or without macrons, kana, and kanji', () => {
  assert.equal(normalizeForSearch('Kōhī'), 'kohi');
  assert.equal(normalizeForSearch('Arigatō!'), 'arigato');
  assert.equal(normalizeForSearch('お水'), 'お水');
  assert.equal(normalizeForSearch('ラーメン'), 'ラーメン');
  assert.equal(normalizeForSearch('Wi-Fi'), 'wi fi');

  let s = togglePin(createEmptyState(), 's1_kaado');
  assert.equal(filterPocketItems(s, { query: 'kohi' }).some((i) => i.id === 's1_ohayou'), true);
  assert.equal(filterPocketItems(s, { query: 'kōhī' }).some((i) => i.id === 's1_ohayou'), true);
  assert.equal(filterPocketItems(s, { query: 'コーヒー' }).some((i) => i.id === 's1_ohayou'), true);
  assert.equal(filterPocketItems(s, { query: '新宿' }).some((i) => i.id === 's3_kippu'), true);
  assert.equal(filterPocketItems(s, { query: 'おみず' }).some((i) => i.id === 's2_omizu'), true);
  assert.equal(filterPocketItems(s, { query: 'bill' }).some((i) => i.id === 's2_okaikei'), true);
  assert.deepEqual(filterPocketItems(s, { pinnedOnly: true }).map((i) => i.id), ['s1_kaado']);
  assert.equal(filterPocketItems(s, { speaker: 'local' }).length, 24);
  assert.equal(filterPocketItems(s, { speaker: 'traveler', sceneId: 's3' }).length, 10);
});

test('decodeBackup rejects wrong prefix, corrupt payload, and preserves valid SSH1 state', () => {
  assert.equal(decodeBackup('FRB1.abc').ok, false);
  assert.equal(decodeBackup('SSH1.').ok, false);
  assert.equal(decodeBackup('SSH1.not-valid-base64!!!').ok, false);

  const raw = readState({
    v: 1,
    lines: { s1_ohayou: { box: 2, due: 20805, first: 20800 } },
    replies: { r1_fukuro: { box: 1, seen: 2, correct: 1, lastSeen: 20801 } },
    pins: ['s1_ohayou', 'invalid_id'],
    lessons: { l1: 20800 },
  });
  const code = encodeBackup(raw);
  assert.ok(code.startsWith('SSH1.'));
  const decoded = decodeBackup(code);
  assert.equal(decoded.ok, true);
  assert.deepEqual(decoded.state.pins, ['s1_ohayou']);
  assert.deepEqual(decoded.state.lessons, { l1: 20800 });
});
