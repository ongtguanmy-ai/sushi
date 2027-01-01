import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LINES } from '../js/scenes.js';
import { createEmptyState, completeLesson, gradeLine, planTodayQueue } from '../js/session.js';
import { parseRoute, pageTitleForRoute, computeNextExtraNew } from '../js/app.js';

test('parseRoute resolves every Sushi route and rejects invalid routes cleanly', () => {
  assert.deepEqual(parseRoute(''), { view: 'home' });
  assert.deepEqual(parseRoute('#/'), { view: 'home' });
  assert.deepEqual(parseRoute('#/explore'), { view: 'explore' });
  assert.deepEqual(parseRoute('#/lesson/l1'), { view: 'lesson', lessonId: 'l1' });
  assert.deepEqual(parseRoute('#/lesson/l19'), { view: 'lesson', lessonId: 'l19' });
  assert.deepEqual(parseRoute('#/lesson/l99'), { view: 'home' });
  assert.deepEqual(parseRoute('#/speak/today'), { view: 'speak-today' });
  assert.deepEqual(parseRoute('#/replies/mix'), { view: 'replies-mix' });
  assert.deepEqual(parseRoute('#/pocket'), { view: 'pocket', sceneId: 'all' });
  assert.deepEqual(parseRoute('#/crib'), { view: 'crib' });
  assert.deepEqual(parseRoute('#/scene/s1/speak'), { view: 'speak-scene', sceneId: 's1' });
  assert.deepEqual(parseRoute('#/scene/s2/replies'), { view: 'replies-scene', sceneId: 's2' });
  assert.deepEqual(parseRoute('#/scene/s3/pocket'), { view: 'pocket', sceneId: 's3' });
  assert.deepEqual(parseRoute('#/scene/s99/speak'), { view: 'home' });
  assert.deepEqual(parseRoute('#/nope'), { view: 'home' });
});

test('pageTitleForRoute produces unique front-loaded titles ending in | Sushi', () => {
  const routes = [
    { view: 'home' },
    { view: 'speak-today' },
    { view: 'speak-scene', sceneId: 's1' },
    { view: 'replies-mix' },
    { view: 'replies-scene', sceneId: 's3' },
    { view: 'pocket' },
    { view: 'pocket', sceneId: 's4' },
    { view: 'crib' },
    { view: 'explore' },
    { view: 'lesson', lessonId: 'l1' },
    { view: 'lesson', lessonId: 'l2' },
  ];
  const titles = routes.map(pageTitleForRoute);
  assert.equal(new Set(titles).size, titles.length);
  for (const t of titles) {
    assert.ok(t.endsWith('| Sushi'), `expected "| Sushi" suffix in ${t}`);
  }
});

test('computeNextExtraNew unlocks 5 unseen lines even after 10 lines done in Scene Speak first', () => {
  const day = 20800;
  let state = LESSONS.reduce((s, l) => completeLesson(s, l.id, day), createEmptyState());
  const s1Ids = LINES.filter((l) => l.sceneId === 's1').map((l) => l.id);
  for (const id of s1Ids) {
    state = gradeLine(state, id, true, day);
  }
  assert.equal(planTodayQueue(state, day, 0).length, 0);
  const nextExtra = computeNextExtraNew(state, day, 0);
  const bonusQueue = planTodayQueue(state, day, nextExtra);
  assert.equal(bonusQueue.length, 5);
  assert.ok(bonusQueue.every((id) => !s1Ids.includes(id)));
});
