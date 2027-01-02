import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCALE, SCENES, LINES, REPLIES, CRIB_GROUPS, STARTERS,
  getAllAudioClips, getSceneById, getLineById, getReplyById,
} from '../js/scenes.js';

test('curriculum counts match spec (6 scenes, 60 lines, 24 replies, 6 crib groups, 111 clips)', () => {
  assert.equal(LOCALE, 'ja-JP');
  assert.equal(SCENES.length, 6);
  assert.equal(LINES.length, 60);
  assert.equal(REPLIES.length, 24);
  assert.equal(CRIB_GROUPS.length, 6);
  for (const s of SCENES) {
    assert.equal(LINES.filter((l) => l.sceneId === s.id).length, 10);
    assert.equal(REPLIES.filter((r) => r.sceneId === s.id).length, 4);
    assert.equal(getSceneById(s.id)?.id, s.id);
  }
  const cribExamples = CRIB_GROUPS.flatMap((g) => g.examples);
  assert.equal(cribExamples.length, 32);
  assert.equal(STARTERS.length, 27);
  assert.equal(getAllAudioClips().length, 111);
});

test('crib examples have unique ids, match canonical clip ttsText, and include kanji signs and anime tab', () => {
  const cribExamples = CRIB_GROUPS.flatMap((g) => g.examples);
  assert.equal(new Set(cribExamples.map((e) => e.id)).size, cribExamples.length);
  const clipsById = new Map(getAllAudioClips().map((c) => [c.id, c]));
  for (const ex of cribExamples) {
    const clip = clipsById.get(ex.clipId);
    assert.ok(clip, `missing canonical clip ${ex.clipId} for crib example ${ex.id}`);
    assert.equal(ex.ttsText.normalize('NFC'), clip.text, `ttsText mismatch on ${ex.id} -> ${ex.clipId}`);
  }

  const kanjiGroup = CRIB_GROUPS.find((g) => g.id === 'kanji');
  assert.ok(kanjiGroup, 'missing kanji crib group');
  assert.equal(kanjiGroup.examples.length, 6);
  assert.ok(Array.isArray(kanjiGroup.signs) && kanjiGroup.signs.length === 9, 'expected 9 kanji signs');
  for (const sign of kanjiGroup.signs) {
    for (const key of ['kanji', 'reading', 'meaning', 'note']) {
      assert.ok(typeof sign[key] === 'string' && sign[key].trim().length > 0, `missing sign.${key}`);
      assert.equal(sign[key], sign[key].normalize('NFC'), `non-NFC sign.${key}`);
    }
  }

  const animeGroup = CRIB_GROUPS.find((g) => g.id === 'anime');
  assert.ok(animeGroup, 'missing anime crib group');
  assert.equal(animeGroup.examples.length, 6);
  for (const g of CRIB_GROUPS) {
    if (g.id !== 'kanji') assert.equal(g.signs, undefined, `unexpected signs array on ${g.id}`);
  }
});

test('all IDs are unique safe snake_case and all Japanese fields are NFC-normalized', () => {
  const safeId = /^[a-z0-9_]+$/;
  const clips = getAllAudioClips();
  const ids = new Set();
  for (const c of clips) {
    assert.match(c.id, safeId);
    assert.equal(ids.has(c.id), false, `duplicate clip id: ${c.id}`);
    ids.add(c.id);
    assert.equal(c.text, c.text.normalize('NFC'));
    assert.ok(c.voice === 'traveler' || c.voice === 'local');
  }
  for (const item of [...LINES, ...REPLIES, ...STARTERS]) {
    assert.equal(item.jp, item.jp.normalize('NFC'));
    assert.equal(item.kana, item.kana.normalize('NFC'));
    assert.equal(item.ttsText, item.ttsText.normalize('NFC'));
    assert.ok(item.romaji.trim().length > 1, `missing romaji on ${item.id}`);
    assert.ok(item.phonetic.trim().length > 1, `missing phonetic on ${item.id}`);
    assert.ok(item.en.trim().length > 1, `missing en on ${item.id}`);
  }
  for (const l of LINES) {
    assert.equal(getLineById(l.id)?.id, l.id);
    const reply = getReplyById(l.replyId);
    assert.ok(reply && reply.sceneId === l.sceneId, `broken replyId ${l.replyId} on ${l.id}`);
  }
});

test('s2 pairs r2_chuumon and r2_nomimono symmetrically in tooAlike', () => {
  const food = REPLIES.find((r) => r.id === 'r2_chuumon');
  const drink = REPLIES.find((r) => r.id === 'r2_nomimono');
  assert.ok(food && drink);
  assert.ok(food.tooAlike.includes(drink.id));
  assert.ok(drink.tooAlike.includes(food.id));
  for (const r of REPLIES) {
    for (const otherId of r.tooAlike) {
      const other = getReplyById(otherId);
      assert.ok(other && other.id !== r.id);
      assert.ok(other.tooAlike.includes(r.id), `${r.id} <-> ${otherId} not symmetric`);
    }
  }
});

test('openers follow polite sumimasen rule and use Japanese script', () => {
  const hasKana = /[\u3040-\u309F\u30A0-\u30FF]/;
  for (const s of ['s1', 's2', 's3', 's4', 's5', 's6']) {
    const first = LINES.find((l) => l.sceneId === s);
    assert.match(first.jp, /^すみません/, `${s} first line should open with すみません`);
  }
  for (const item of [...LINES, ...REPLIES]) {
    assert.ok(hasKana.test(item.jp), `expected kana in ${item.id}: ${item.jp}`);
    assert.doesNotMatch(item.jp, /(だよ|だぜ|お前|あんた|ばか)/, `unexpected rude/casual phrase in ${item.id}`);
  }
});
