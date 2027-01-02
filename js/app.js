// Sushi hash-routed single-page app for a one-week holiday in Japan.
// Zero external CDNs; strictly relative paths so it works at / and /sushi/.

import {
  SCENES, LINES, REPLIES, CRIB_GROUPS, LESSONS, LESSON_PARTS,
  getSceneById, getLineById, getReplyById, getLessonById, getPhraseById,
} from './scenes.js';
import {
  NEW_PER_DAY, today, loadState, saveState, loadPrefs,
  planTodayQueue, planSceneSpeakQueue, gradeLine,
  planReplyRound, pickReplyChoices, gradeReply,
  togglePin, filterPocketItems, sceneStats, overallStats,
  nextLesson, completeLesson, planLesson, pickMeaningChoices,
} from './session.js';
import { initAudio, unlockAudio, stopAudio, playClip, playSfx, getAudioStatus } from './audio.js';
import { isMicSupported, startRecording, playLastEcho, hasLastEcho, clearEcho, stopAll } from './record.js';
import { renderArt } from './art.js';
import { icon } from './icons.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function lessonNumber(lesson) {
  return LESSONS.indexOf(lesson) + 1;
}

const plaque = (s, attrs = '') => `<span class="plaque" lang="ja" style="border-bottom-color:${esc(s.plaqueColor)}"${attrs}>${esc(s.plaqueJa)}</span>`;
const HOME_LINK = `<a class="back-link" href="#/">${icon('back')}Home</a>`;
const SCENES_LINK = `<a class="back-link" href="#/explore">${icon('back')}Scenes</a>`;

function choiceButton(choice, attr, pickedId) {
  const cls = pickedId !== null
    ? (choice.correct ? ' is-correct' : (choice.id === pickedId ? ' is-wrong' : ''))
    : '';
  const mark = cls === ' is-correct' ? icon('check') : (cls === ' is-wrong' ? icon('cross') : '');
  return `<button type="button" class="btn choice-btn${cls}" ${attr}="${esc(choice.id)}"${pickedId !== null ? ' disabled' : ''}>${mark}<span>${esc(choice.en)}</span></button>`;
}

export function parseRoute(hash) {
  const raw = String(hash ?? '').replace(/^#/, '');
  const clean = raw.startsWith('/') ? raw : `/${raw}`;
  const parts = clean.split('/').filter(Boolean);

  if (parts.length === 0) return { view: 'home' };
  if (parts[0] === 'explore' && parts.length === 1) return { view: 'explore' };
  if (parts[0] === 'lesson' && parts.length === 2) {
    return getLessonById(parts[1]) ? { view: 'lesson', lessonId: parts[1] } : { view: 'home' };
  }
  if (parts[0] === 'speak' && parts[1] === 'today') return { view: 'speak-today' };
  if (parts[0] === 'replies' && parts[1] === 'mix') return { view: 'replies-mix' };
  if (parts[0] === 'pocket' && parts.length === 1) return { view: 'pocket', sceneId: 'all' };
  if (parts[0] === 'crib' && parts.length === 1) return { view: 'crib' };

  if (parts[0] === 'scene' && parts.length === 3) {
    const [, sceneId, mode] = parts;
    if (!getSceneById(sceneId)) return { view: 'home' };
    if (mode === 'speak') return { view: 'speak-scene', sceneId };
    if (mode === 'replies') return { view: 'replies-scene', sceneId };
    if (mode === 'pocket') return { view: 'pocket', sceneId };
  }

  return { view: 'home' };
}

export function pageTitleForRoute(route) {
  const suffix = ' | Sushi';
  switch (route?.view) {
    case 'speak-today':
      return `Today’s practice${suffix}`;
    case 'speak-scene': {
      const s = getSceneById(route.sceneId);
      return `${s ? s.titleEn : 'Scene'} speaking${suffix}`;
    }
    case 'replies-mix':
      return `Catch replies mix${suffix}`;
    case 'replies-scene': {
      const s = getSceneById(route.sceneId);
      return `${s ? s.titleEn : 'Scene'} replies${suffix}`;
    }
    case 'pocket': {
      const s = route.sceneId && route.sceneId !== 'all' ? getSceneById(route.sceneId) : null;
      return `${s ? `${s.titleEn} pocket` : 'Pocket phrasebook'}${suffix}`;
    }
    case 'crib':
      return `Pronunciation crib${suffix}`;
    case 'explore':
      return `Six Japan scenes${suffix}`;
    case 'lesson': {
      const l = getLessonById(route.lessonId);
      return `${l ? `Lesson ${lessonNumber(l)}: ${l.title}` : 'Lesson'}${suffix}`;
    }
    default:
      return `Learn Japanese for Japan${suffix}`;
  }
}

export function computeNextExtraNew(state, day, currentExtra = 0) {
  const startedToday = Object.values(state.lines ?? {}).filter((e) => e.first === day).length;
  const baseline = Math.max(NEW_PER_DAY + (Number.isInteger(currentExtra) ? currentExtra : 0), startedToday);
  return baseline + NEW_PER_DAY - NEW_PER_DAY;
}

function bootstrap() {
  const root = document.getElementById('app');
  const live = document.getElementById('live-region');
  if (!root) return;

  let state = loadState();
  let prefs = loadPrefs();
  let extraNew = 0;
  let lessonSession = null;
  let openPart = null;
  let speakSession = null;
  let replySession = null;
  let pocketState = { sceneId: 'all', speaker: 'all', pinnedOnly: false, query: '' };
  let cribTab = CRIB_GROUPS[0].id;
  let activeMic = null;
  let openSceneId = null;
  const phone = window.matchMedia('(max-width: 639px)');

  function announce(msg) {
    if (!live) return;
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, 20);
  }

  function persistState(next) {
    state = next;
    saveState(state);
  }

  function syncNav(route) {
    document.querySelectorAll('[data-nav]').forEach((el) => {
      const target = el.dataset.nav;
      const active =
        (target === 'pocket' && route.view === 'pocket') ||
        (target === 'crib' && route.view === 'crib');
      if (active) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
  }

  function triggerPlay(clipId, text, slow = false) {
    unlockAudio();
    playSfx('tick', prefs.sfx);
    playClip(clipId, { text, slow });
  }

  function renderHome() {
    const lesson = nextLesson(state);
    const due = planTodayQueue(state, today(), extraNew).length;
    const totals = overallStats(state);
    const audio = getAudioStatus();
    const doneCount = Object.keys(state.lessons).length;
    const part = openPart ?? lesson?.part ?? LESSON_PARTS[0];
    const intro = doneCount === 0
      ? 'New to Japanese? Lesson 1 teaches you every phrase before it asks you to say it.'
      : lesson
        ? `${doneCount} of ${LESSONS.length} lessons done.`
        : `All ${LESSONS.length} lessons done. ${totals.sticking} of ${totals.totalLines} lines sticking.`;
    const actions = lesson
      ? `<a class="btn btn-primary" href="#/lesson/${lesson.id}">Start lesson ${lessonNumber(lesson)}</a>
         ${due > 0 ? `<a class="btn btn-secondary" href="#/speak/today">Revise ${due} ${due === 1 ? 'line' : 'lines'}</a>` : ''}`
      : `<a class="btn btn-primary" href="#/speak/today">${due > 0 ? `Practise today’s ${due}` : 'Open today’s practice'}</a>
         <a class="btn btn-secondary" href="#/replies/mix">Catch replies mix</a>`;

    root.innerHTML = `
      <section class="home-top" aria-labelledby="main-title">
        <div>
          <h1 id="main-title" tabindex="-1">Learn Japanese for Japan</h1>
          <p class="muted">${intro}</p>
        </div>
        <div class="home-actions">${actions}</div>
      </section>

      <section class="page-section" aria-labelledby="lessons-heading">
        <h2 id="lessons-heading">${LESSONS.length} short lessons</h2>
        <div class="segmented lesson-parts" role="group" aria-label="Lesson part">
          ${LESSON_PARTS.map((p) => `<button type="button" data-lesson-part="${esc(p)}" aria-pressed="${p === part}">${esc(p)}</button>`).join('')}
        </div>
        <ol class="lesson-path">
          ${LESSONS.filter((l) => l.part === part).map((l) => {
            const done = l.id in state.lessons;
            return `
              <li><a class="lesson-stop${done ? ' is-done' : ''}" href="#/lesson/${l.id}"${l === lesson ? ' aria-current="step"' : ''}>
                <span class="lesson-num">${done ? `${icon('check')}<span class="visually-hidden">Done: </span>` : lessonNumber(l)}</span>
                <span>${esc(l.title)}</span>
              </a></li>
            `;
          }).join('')}
        </ol>
      </section>

      <div class="page-section home-more">
        <a class="btn btn-quiet btn-wide" href="#/explore">Explore all six Japan scenes</a>
        ${audio.mp3Count > 0
          ? `<p class="offline-note">${audio.mp3Count} studio clips loaded.${audio.staleCount ? ` ${audio.staleCount} flagged stale.` : ''} <a href="check.html">Save for offline Japan use</a></p>`
          : '<p class="offline-note">Browser ja-JP voice active. <a href="check.html">Audio &amp; backup</a></p>'}
      </div>
    `;
  }

  function renderExplore() {
    const totals = overallStats(state);
    root.innerHTML = `
      <div class="view-top">
        ${HOME_LINK}
        <a class="btn btn-secondary" href="#/replies/mix">Catch replies mix</a>
      </div>
      <section aria-labelledby="main-title">
        <h1 id="main-title" tabindex="-1">Six Japan scenes</h1>
        <div class="scene-grid">
          ${SCENES.map((s) => {
            const st = sceneStats(state, s.id);
            return `
              <article class="scene-card${s.id === openSceneId ? ' is-open' : ''}">
                ${phone.matches ? `
                  <h3><button type="button" class="scene-toggle" data-scene-toggle="${s.id}" aria-expanded="${s.id === openSceneId}" aria-controls="scene-actions-${s.id}">
                    ${plaque(s)}<span>${esc(s.titleEn)}</span>${icon('open')}
                  </button></h3>
                ` : `
                  <div class="scene-head">
                    <div class="scene-meta">
                      ${plaque(s)}
                      <h3>${esc(s.titleEn)}</h3>
                      <p class="small muted">${esc(s.subtitle)}</p>
                      <p class="small muted tabular">${st.sticking}/${st.totalLines} sticking, ${st.caught}/${st.totalReplies} caught</p>
                    </div>
                    <div class="scene-art">${renderArt(s.artId, { size: 56 })}</div>
                  </div>
                `}
                <div class="scene-actions" id="scene-actions-${s.id}">
                  ${phone.matches ? `<p class="small muted tabular">${st.sticking}/${st.totalLines} sticking, ${st.caught}/${st.totalReplies} caught</p>` : ''}
                  <a class="btn btn-secondary" href="#/scene/${s.id}/speak" aria-label="Speak: ${esc(s.titleEn)}">Speak</a>
                  <a class="btn btn-quiet" href="#/scene/${s.id}/replies" aria-label="Replies: ${esc(s.titleEn)}">Replies</a>
                  <a class="btn btn-quiet" href="#/scene/${s.id}/pocket" aria-label="Pocket: ${esc(s.titleEn)}">Pocket</a>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>

      <nav class="page-section quick-links" aria-label="Reference">
        <a class="quick-link" href="#/pocket">
          ${renderArt('empty_pins', { size: 48 })}
          <span>
            <strong>Pocket phrasebook</strong>
            <span class="small muted tabular">${totals.totalLines + totals.totalReplies} lines and replies, ${totals.pinnedCount} pinned.</span>
          </span>
        </a>
        <a class="quick-link" href="#/crib">
          ${renderArt('crib_badge', { size: 48 })}
          <span>
            <strong>Pronunciation crib</strong>
            <span class="small muted">Pure vowels, long beats, kanji traps, and anime-to-polite shortcuts.</span>
          </span>
        </a>
      </nav>
    `;
  }

  function startLesson(lessonId) {
    lessonSession = {
      lessonId, steps: planLesson(lessonId), idx: 0, revealed: false, choices: [], pickedId: null,
    };
    enterLessonStep();
  }

  function enterLessonStep() {
    const ls = lessonSession;
    const step = ls.steps[ls.idx];
    ls.revealed = false;
    ls.pickedId = null;
    if (!step) {
      persistState(completeLesson(state, ls.lessonId, today()));
      renderLesson();
      playSfx('complete', prefs.sfx);
      return;
    }
    if (step.kind === 'recognise') ls.choices = pickMeaningChoices(step.id, ls.lessonId, ls.idx + 1);
    renderLesson();
    if (step.kind !== 'say') {
      playClip(step.id, { text: getPhraseById(step.id).ttsText, slow: step.kind === 'repeat' });
    }
  }

  function renderLessonDone(lesson) {
    const next = nextLesson(state);
    root.innerHTML = `
      <div class="view-top">${HOME_LINK}</div>
      <section class="practice-card done-card">
        <h1 id="main-title" tabindex="-1">Lesson ${lessonNumber(lesson)} complete</h1>
        <p class="muted">You now know:</p>
        <ul class="learned-list">
          ${lesson.phrases.map(getPhraseById).map((p) => `<li><strong lang="ja">${esc(p.jp)}</strong> <span class="small muted">${esc(p.en)}</span></li>`).join('')}
        </ul>
        <div class="btn-row">
          ${next
            ? `<a class="btn btn-primary" href="#/lesson/${next.id}">Start lesson ${lessonNumber(next)}</a><a class="btn btn-secondary" href="#/">Home</a>`
            : '<a class="btn btn-primary" href="#/">Home</a>'}
        </div>
      </section>
    `;
  }

  function renderLesson() {
    const ls = lessonSession;
    const lesson = getLessonById(ls.lessonId);
    const step = ls.steps[ls.idx];
    if (!step) {
      renderLessonDone(lesson);
      return;
    }
    const phrase = getPhraseById(step.id);
    const reply = getReplyById(step.id);
    const teaching = step.kind === 'listen' || step.kind === 'repeat';
    const answered = ls.revealed || ls.pickedId !== null;
    const play = (slow, cls) => `<button type="button" class="btn ${cls}" data-lesson="${slow ? 'slow' : 'play'}">${slow ? 'Slow' : `${icon('listen')}Listen`}</button>`;
    const japanese = (tag) => `
      <${tag} class="jp-main" lang="ja">${esc(phrase.jp)}</${tag}>
      <p class="romaji">${esc(phrase.romaji)}</p>
      <p class="phonetic">${esc(phrase.phonetic)}</p>
    `;
    const next = (label) => `<div class="next-bar"><button type="button" class="btn btn-primary btn-wide" data-lesson="next">${label}</button></div>`;

    let body;
    if (teaching) {
      body = `
        <h1 id="main-title" tabindex="-1" class="step-title">${step.kind === 'listen' ? 'Listen' : 'Say it with the voice'}</h1>
        <p class="muted">${step.kind === 'listen'
          ? (reply ? 'A local says this to you. You only need to understand it.' : 'Nothing to answer yet. Play it as often as you like.')
          : 'Say it aloud with the slow voice, then at normal speed.'}</p>
        <div class="jp-reveal">
          ${japanese('div')}
          <p><strong>${esc(phrase.en)}</strong></p>
          <div class="btn-row">${step.kind === 'listen'
            ? play(false, 'btn-secondary') + play(true, 'btn-quiet')
            : play(true, 'btn-secondary') + play(false, 'btn-quiet')}</div>
        </div>
        ${phrase.tip ? `<p class="etiquette-note">${esc(phrase.tip)}</p>` : ''}
        ${lessonNumber(lesson) === 1 && ls.idx < 2 ? '<p class="etiquette-note">Each Japanese beat has even weight. A bar like ō holds the vowel for two beats; the final u in desu and masu is whispered.</p>' : ''}
        ${step.kind === 'listen' && phrase.etiquette ? `<p class="etiquette-note">${esc(phrase.etiquette)}</p>` : ''}
        ${next(step.kind === 'listen' ? 'Next' : 'I said it')}
      `;
    } else if (step.kind === 'recognise') {
      const ok = ls.pickedId === phrase.id;
      body = `
        <h1 id="main-title" tabindex="-1" class="step-title">What does this mean?</h1>
        ${answered ? `<div class="jp-reveal">${japanese('div')}</div>` : ''}
        <div class="btn-row">${play(false, 'btn-secondary')}${play(true, 'btn-quiet')}</div>
        <div class="choices-grid" role="group" aria-label="Choose the meaning">
          ${ls.choices.map((c) => choiceButton(c, 'data-lesson-choice', ls.pickedId)).join('')}
        </div>
        ${answered && reply ? `
          <div class="reply-strip">
            <div>
              <p class="small muted">You could answer</p>
              <p><strong lang="ja">${esc(reply.comebackJp)}</strong></p>
              <p class="small muted">${esc(reply.comebackEn)}</p>
            </div>
          </div>
        ` : ''}
        ${answered && !ok ? '<p class="muted retry-note">You will hear this one again soon.</p>' : ''}
        ${answered ? next('Next') : ''}
      `;
    } else {
      body = `
        <p class="muted">How do you say this in Japanese?</p>
        <h1 id="main-title" tabindex="-1" class="prompt-en${answered ? ' is-answered' : ''}">“${esc(phrase.en)}”</h1>
        ${answered ? `
          <div class="jp-reveal">
            ${japanese('div')}
            <div class="btn-row">${play(false, 'btn-secondary')}${play(true, 'btn-quiet')}</div>
          </div>
          <div class="next-bar grade-row">
            <button type="button" class="btn btn-secondary" data-lesson="shaky">Still shaky</button>
            <button type="button" class="btn btn-primary" data-lesson="got-it">${icon('check')}Got it</button>
          </div>
        ` : `
          <div class="stack-tight">
            <p>Say it aloud first, then check.</p>
            <button type="button" class="btn btn-primary btn-wide" data-lesson="reveal">Check Japanese</button>
          </div>
        `}
      `;
    }

    root.innerHTML = `
      <div class="view-top">
        ${HOME_LINK}
        <span class="progress-line">${esc(lesson.title)}, ${ls.idx + 1} of ${ls.steps.length}</span>
      </div>
      <article class="practice-card${answered ? ' is-answered' : ''}" data-step="${step.kind}">
        <div class="practice-body">${body}</div>
      </article>
    `;
  }

  function advanceLesson(repeatStep = null) {
    const ls = lessonSession;
    if (repeatStep) ls.steps.splice(Math.min(ls.idx + 3, ls.steps.length), 0, repeatStep);
    stopAudio();
    ls.idx += 1;
    enterLessonStep();
  }

  function onLessonClick(btn) {
    const ls = lessonSession;
    const step = ls.steps[ls.idx];
    if (!step) return;
    const phrase = getPhraseById(step.id);
    const action = btn.dataset.lesson;
    if (btn.dataset.lessonChoice) {
      if (ls.pickedId !== null) return;
      ls.pickedId = btn.dataset.lessonChoice;
      const ok = ls.pickedId === step.id;
      if (getReplyById(step.id)) persistState(gradeReply(state, step.id, ok, today()));
      playSfx(ok ? 'chime' : 'soft', prefs.sfx);
      announce(ok ? 'Correct.' : `That means ${phrase.en}`);
      renderLesson();
    } else if (action === 'play' || action === 'slow') {
      triggerPlay(step.id, phrase.ttsText, action === 'slow');
    } else if (action === 'reveal') {
      ls.revealed = true;
      renderLesson();
      triggerPlay(step.id, phrase.ttsText, false);
    } else if (action === 'next') {
      advanceLesson(step.kind === 'recognise' && ls.pickedId !== step.id ? { kind: 'recognise', id: step.id } : null);
    } else if (action === 'shaky' || action === 'got-it') {
      const ok = action === 'got-it';
      if (getLineById(step.id)) persistState(gradeLine(state, step.id, ok, today()));
      playSfx(ok ? 'chime' : 'soft', prefs.sfx);
      advanceLesson(ok ? null : { kind: 'say', id: step.id });
    }
  }

  function startSpeak(mode, sceneId = null) {
    const queue = mode === 'today'
      ? planTodayQueue(state, today(), extraNew)
      : planSceneSpeakQueue(sceneId);
    speakSession = {
      mode,
      sceneId,
      queue,
      idx: 0,
      revealed: false,
      micState: 'idle',
      micMsg: '',
    };
    renderSpeak();
  }

  function renderSpeak() {
    if (!speakSession) return;
    const isToday = speakSession.mode === 'today';
    const scene = speakSession.sceneId ? getSceneById(speakSession.sceneId) : null;
    const heading = isToday ? 'Today’s practice' : `${scene.titleEn}`;
    const backLink = isToday ? HOME_LINK : SCENES_LINK;

    if (speakSession.idx >= speakSession.queue.length) {
      const lesson = isToday ? nextLesson(state) : null;
      const hasUnseen = isToday && !lesson && LINES.some((l) => !state.lines[l.id]);
      const emptyStart = isToday && speakSession.queue.length === 0;
      root.innerHTML = `
        <div class="view-top">
          ${backLink}
        </div>
        <section class="practice-card done-card">
          <h1 id="main-title" tabindex="-1">${lesson ? 'Nothing to revise yet' : (emptyStart ? 'All caught up for today' : (isToday ? 'Today’s set done' : `${esc(scene.titleEn)} complete`))}</h1>
          <p class="muted">${isToday
            ? (lesson
              ? 'New lines come in once you finish the short lessons.'
              : (hasUnseen
                ? 'Your scheduled lines are done for today. Come back tomorrow, or learn 5 extra lines now.'
                : 'Every line in the app has been started. Come back tomorrow for due revisions.'))
            : 'You rehearsed every line in this scene and saved your progress.'}</p>
          <div class="btn-row">
            ${hasUnseen
              ? '<button type="button" class="btn btn-primary" data-speak="more">Learn 5 more lines</button>'
              : ''}
            ${lesson ? `<a class="btn btn-primary" href="#/lesson/${lesson.id}">Start lesson ${lessonNumber(lesson)}</a>` : ''}
            <a class="btn ${hasUnseen || lesson ? 'btn-secondary' : 'btn-primary'}" href="${isToday ? '#/' : '#/explore'}">${isToday ? 'Home' : 'Back to scenes'}</a>
            ${!isToday ? `<button type="button" class="btn btn-quiet" data-speak="restart">Rehearse scene again</button>` : ''}
          </div>
        </section>
      `;
      playSfx('complete', prefs.sfx);
      return;
    }

    const lineId = speakSession.queue[speakSession.idx];
    const line = getLineById(lineId);
    const isNew = isToday && !state.lines[lineId];
    if (isNew) speakSession.revealed = true;
    const lineScene = getSceneById(line.sceneId);
    const reply = getReplyById(line.replyId);
    const micOk = isMicSupported();
    const canPlayEcho = hasLastEcho();

    root.innerHTML = `
      <div class="view-top">
        ${backLink}
        <span class="progress-line">${isToday ? `${esc(heading)}, ` : ''}${speakSession.idx + 1} of ${speakSession.queue.length}</span>
      </div>
      <article class="practice-card${speakSession.revealed ? ' is-answered' : ''}">
        <div class="practice-body">
          <div class="scene-label">${plaque(lineScene)}<span class="small muted">${esc(lineScene.titleEn)}</span></div>
          <div class="stack-tight">
            <h1 id="main-title" tabindex="-1" class="prompt-en${speakSession.revealed ? ' is-answered' : ''}">“${esc(line.en)}”</h1>
            <p class="muted small prompt-context">${esc(line.context)}</p>
          </div>
          ${isNew ? '<p><strong>New phrase.</strong> Listen, then say it aloud.</p>' : ''}
          ${line.etiquette ? `<p class="etiquette-note">${esc(line.etiquette)}</p>` : ''}

          ${speakSession.revealed ? `
            <div class="jp-reveal">
              <div class="jp-main" lang="ja">${esc(line.jp)}</div>
              <div class="romaji">${esc(line.romaji)}</div>
              <div class="phonetic">${esc(line.phonetic)}</div>
              <div class="btn-row">
                <button type="button" class="btn btn-secondary" data-speak="play">${icon('listen')}Listen</button>
                <button type="button" class="btn btn-quiet" data-speak="slow">Slow</button>
                ${micOk ? `<button type="button" class="btn btn-quiet" data-speak="mic" aria-label="${speakSession.micState === 'recording' ? 'Stop echo' : 'Record echo'}">${speakSession.micState === 'recording' ? `${icon('stop')}Stop echo` : `${icon('mic')}<span${canPlayEcho ? ' class="wide-only"' : ''}>Record echo</span>`}</button>` : ''}
                ${micOk && canPlayEcho ? '<button type="button" class="btn btn-quiet" data-speak="echo-play">Play echo</button>' : ''}
              </div>
              ${speakSession.micMsg ? `<p class="small muted">${esc(speakSession.micMsg)}</p>` : ''}
            </div>
            ${reply ? `
              <div class="reply-strip">
                <div>
                  <p class="small muted">What they might reply</p>
                  <p><strong lang="ja">${esc(reply.jp)}</strong></p>
                  <p class="small muted">${esc(reply.en)}</p>
                </div>
                <button type="button" class="btn btn-quiet" data-speak="reply-play" aria-label="Hear reply">${icon('listen')}<span class="wide-only">Hear reply</span></button>
              </div>
            ` : ''}
            <div class="next-bar grade-row">
              <button type="button" class="btn btn-secondary" data-speak="shaky">Still shaky</button>
              <button type="button" class="btn btn-primary" data-speak="got-it">${icon('check')}Got it</button>
            </div>
          ` : `
            <div class="stack-tight">
              <p>Say it aloud first, then check your Japanese.</p>
              <button type="button" class="btn btn-primary btn-wide" data-speak="reveal">Check Japanese</button>
            </div>
          `}
        </div>
      </article>
    `;
  }

  function markReplyPlayed() {
    const label = root.querySelector('[data-reply="play"] [data-label]');
    if (label) label.textContent = 'Replay';
  }

  function autoPlayCurrentReply() {
    if (!replySession || replySession.idx >= replySession.queue.length) return;
    const reply = getReplyById(replySession.queue[replySession.idx]);
    if (!reply) return;
    const sessionRef = replySession;
    const idxRef = replySession.idx;
    playClip(reply.id, {
      text: reply.ttsText,
      slow: false,
      onStart: () => {
        if (replySession === sessionRef && replySession.idx === idxRef && !replySession.playedOnce) {
          replySession.playedOnce = true;
          markReplyPlayed();
        }
      },
    });
  }

  function startReplies(mode, sceneId = null) {
    const queue = mode === 'mix'
      ? planReplyRound(state, { count: 8 })
      : planReplyRound(state, { sceneId });
    const seed = Math.floor(Date.now() % 100000) + 1;
    replySession = {
      mode,
      sceneId,
      queue,
      idx: 0,
      seed,
      choices: queue.length ? pickReplyChoices(queue[0], seed) : [],
      showJapanese: false,
      pickedId: null,
      playedOnce: false,
    };
    renderReplies();
    autoPlayCurrentReply();
  }

  function renderReplies() {
    if (!replySession) return;
    const isMix = replySession.mode === 'mix';
    const scene = replySession.sceneId ? getSceneById(replySession.sceneId) : null;

    if (replySession.idx >= replySession.queue.length) {
      root.innerHTML = `
        <div class="view-top">
          ${SCENES_LINK}
        </div>
        <section class="practice-card done-card">
          <h1 id="main-title" tabindex="-1">${isMix ? 'Reply round finished' : `${esc(scene.titleEn)} replies finished`}</h1>
          <p class="muted">Keep listening at full speed until everyday Japanese questions click without translating.</p>
          <div class="btn-row">
            ${isMix
              ? '<button type="button" class="btn btn-primary" data-reply="more">Play 8 more</button>'
              : '<button type="button" class="btn btn-primary" data-reply="restart">Replay scene</button>'}
            <a class="btn btn-secondary" href="#/explore">Back to scenes</a>
          </div>
        </section>
      `;
      playSfx('complete', prefs.sfx);
      return;
    }

    const replyId = replySession.queue[replySession.idx];
    const reply = getReplyById(replyId);
    const replyScene = getSceneById(reply.sceneId);
    const answered = replySession.pickedId !== null;
    const pickedCorrect = answered && replySession.pickedId === reply.id;
    const showBadge = !isMix || answered;

    root.innerHTML = `
      <div class="view-top">
        ${SCENES_LINK}
        <span class="progress-line">${replySession.idx + 1} of ${replySession.queue.length}</span>
      </div>
      <article class="practice-card${answered ? ' is-answered' : ''}">
        <div class="practice-body">
          ${showBadge ? `<div class="scene-label">${plaque(replyScene, ` data-scene-badge="${esc(replyScene.id)}"`)}<span class="small muted">${esc(replyScene.titleEn)}</span></div>` : ''}
          <h1 id="main-title" tabindex="-1" class="prompt-en${answered ? ' is-answered' : ''}">What did they just say?</h1>
          ${(replySession.showJapanese || answered) ? `
            <div class="jp-reveal">
              <div class="jp-main" lang="ja">${esc(reply.jp)}</div>
              <div class="romaji">${esc(reply.romaji)}</div>
              <div class="phonetic">${esc(reply.phonetic)}</div>
            </div>
          ` : ''}
          <div class="btn-row">
            <button type="button" class="btn ${answered ? 'btn-secondary' : 'btn-primary'}" data-reply="play">${icon('listen')}<span data-label>${replySession.playedOnce ? 'Replay' : 'Play reply'}</span></button>
            <button type="button" class="btn btn-quiet" data-reply="slow">Slower</button>
            ${answered ? '' : `<button type="button" class="btn btn-quiet" data-reply="toggle-jp" aria-pressed="${replySession.showJapanese ? 'true' : 'false'}">${replySession.showJapanese ? 'Hide Japanese' : 'Show Japanese'}</button>`}
          </div>
          <div class="choices-grid" role="group" aria-label="Choose the meaning">
            ${replySession.choices.map((c) => choiceButton(c, 'data-reply-choice', replySession.pickedId)).join('')}
          </div>
          ${answered ? `
            <p class="feedback-msg ${pickedCorrect ? 'is-ok' : 'is-err'}">${pickedCorrect ? 'Spot on!' : `That means: ${esc(reply.en)}`}</p>
            <div class="reply-strip">
              <div>
                <p class="small muted">Good comeback</p>
                <p><strong lang="ja">${esc(reply.comebackJp)}</strong></p>
                <p class="small muted">${esc(reply.comebackEn)}</p>
              </div>
            </div>
            <div class="next-bar"><button type="button" class="btn btn-primary btn-wide" data-reply="next">Next reply</button></div>
          ` : ''}
        </div>
      </article>
    `;
  }

  function renderPocketResults() {
    const container = document.getElementById('pocket-results');
    const countEl = document.getElementById('pocket-count');
    if (!container) return;
    const items = filterPocketItems(state, pocketState);
    if (countEl) countEl.textContent = `${items.length} phrase${items.length === 1 ? '' : 's'}`;
    if (items.length === 0) {
      container.innerHTML = `
        <li class="pocket-row">
          <p class="muted">No phrases match your filter yet.</p>
        </li>
      `;
      return;
    }
    container.innerHTML = items.map((item) => {
      const scene = getSceneById(item.sceneId);
      const isLocal = item.voice === 'local';
      return `
        <li class="pocket-row" data-pocket-item="${esc(item.id)}">
          <div>
            <p class="pocket-jp" lang="ja">${esc(item.jp)}</p>
            <p>${esc(item.en)}</p>
            <p class="romaji">${esc(item.romaji)}</p>
            <p class="phonetic">${esc(item.phonetic)}</p>
          </div>
          <div class="pocket-foot">
            <button type="button" class="btn btn-secondary" data-pocket-play="${esc(item.id)}">${icon('listen')}Listen</button>
            <button type="button" class="btn btn-quiet" data-pocket-slow="${esc(item.id)}">Slow</button>
            <button type="button" class="btn btn-quiet pin-btn" data-pocket-pin="${esc(item.id)}" aria-pressed="${item.pinned ? 'true' : 'false'}">${icon('pin')}${item.pinned ? 'Pinned' : 'Pin'}</button>
            <span class="pocket-speaker small muted">${isLocal ? 'They say' : 'You say'} (${esc(scene.titleEn)})</span>
          </div>
        </li>
      `;
    }).join('');
  }

  function renderPocket(initialScene = 'all') {
    pocketState = {
      ...pocketState,
      sceneId: initialScene || 'all',
      pinnedOnly: false,
    };
    const pills = [
      { key: 'all', label: 'All' },
      { key: 'pinned', label: 'Pinned' },
      ...SCENES.map((s) => ({ key: s.id, label: s.titleEn })),
    ];

    root.innerHTML = `
      <div class="view-top">
        ${HOME_LINK}
      </div>
      <h1 id="main-title" tabindex="-1">Pocket phrasebook</h1>
      <div class="pocket-controls">
        <div>
          <label class="field-label" for="pocket-search">Search English, romaji, kana, or kanji</label>
          <input id="pocket-search" type="search" class="text-input" placeholder="Try sumimasen, suica, bill, or お水" value="${esc(pocketState.query)}" />
        </div>
        <div class="segmented" role="group" aria-label="Filter by speaker">
          <button type="button" data-speaker="all" aria-pressed="${pocketState.speaker === 'all' ? 'true' : 'false'}">All</button>
          <button type="button" data-speaker="traveler" aria-pressed="${pocketState.speaker === 'traveler' ? 'true' : 'false'}">You say</button>
          <button type="button" data-speaker="local" aria-pressed="${pocketState.speaker === 'local' ? 'true' : 'false'}">They say</button>
        </div>
        <div class="chip-strip" role="group" aria-label="Filter by scene">
          ${pills.map((p) => {
            const active = p.key === 'pinned'
              ? pocketState.pinnedOnly
              : !pocketState.pinnedOnly && pocketState.sceneId === p.key;
            return `<button type="button" class="filter-pill" data-scene-filter="${esc(p.key)}" aria-pressed="${active ? 'true' : 'false'}">${esc(p.label)}</button>`;
          }).join('')}
        </div>
        <p id="pocket-count" class="small muted tabular"></p>
      </div>
      <ul id="pocket-results" class="pocket-list"></ul>
    `;

    const input = document.getElementById('pocket-search');
    input.addEventListener('input', (ev) => {
      pocketState.query = ev.target.value;
      renderPocketResults();
    });
    renderPocketResults();
  }

  function renderCrib() {
    const activeGroup = CRIB_GROUPS.find((g) => g.id === cribTab) ?? CRIB_GROUPS[0];
    root.innerHTML = `
      <div class="view-top">
        ${HOME_LINK}
      </div>
      <h1 id="main-title" tabindex="-1">Pronunciation crib</h1>
      <p class="muted">Six quick guides: four sound rules, Chinese-character kanji traps, and anime-to-polite upgrades.</p>
      <div class="segmented crib-tabs" role="tablist" aria-label="Crib guides">
        ${CRIB_GROUPS.map((g) => {
          const selected = g.id === activeGroup.id;
          return `<button type="button" role="tab" id="tab-${esc(g.id)}" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}" data-crib-tab="${esc(g.id)}">${esc(g.title)}</button>`;
        }).join('')}
      </div>
      <section role="tabpanel" id="panel-${esc(activeGroup.id)}" aria-labelledby="tab-${esc(activeGroup.id)}" tabindex="0">
        <h2>${esc(activeGroup.title)}</h2>
        <p class="muted">${esc(activeGroup.summary)}</p>
        <ul class="crib-list">
          ${activeGroup.examples.map((ex) => `
            <li class="crib-row">
              <div>
                <p class="crib-word" lang="ja">${ex.displayHtml}</p>
                <p class="romaji">${esc(ex.romaji)}</p>
                <p class="phonetic">${esc(ex.phonetic)}</p>
                <p class="small muted">${esc(ex.gloss)}</p>
              </div>
              <div class="btn-row">
                <button type="button" class="btn btn-secondary" data-crib-play="${esc(ex.id)}">${icon('listen')}Listen</button>
                <button type="button" class="btn btn-quiet" data-crib-slow="${esc(ex.id)}">Slow</button>
              </div>
            </li>
          `).join('')}
        </ul>
        ${activeGroup.signs?.length ? `
          <h3 class="crib-subhead">Signs &amp; traps to spot</h3>
          <ul class="crib-signs">
            ${activeGroup.signs.map((s) => `
              <li class="crib-sign-row">
                <p class="crib-sign-kanji" lang="ja">${esc(s.kanji)} <span class="romaji">${esc(s.reading)}</span></p>
                <p><strong>${esc(s.meaning)}</strong></p>
                <p class="small muted">${esc(s.note)}</p>
              </li>
            `).join('')}
          </ul>
        ` : ''}
      </section>
    `;
  }

  function renderCurrentRoute() {
    stopAudio();
    stopAll();
    activeMic = null;
    lessonSession = null;
    openPart = null;
    speakSession = null;
    replySession = null;
    state = loadState();
    prefs = loadPrefs();
    const route = parseRoute(window.location.hash);
    document.title = pageTitleForRoute(route);
    syncNav(route);
    document.body.classList.toggle('is-practice', /^(lesson$|speak-|replies-)/.test(route.view));
    window.scrollTo(0, 0);

    if (route.view === 'home') renderHome();
    else if (route.view === 'explore') renderExplore();
    else if (route.view === 'lesson') startLesson(route.lessonId);
    else if (route.view === 'speak-today') startSpeak('today');
    else if (route.view === 'speak-scene') startSpeak('scene', route.sceneId);
    else if (route.view === 'replies-mix') startReplies('mix');
    else if (route.view === 'replies-scene') startReplies('scene', route.sceneId);
    else if (route.view === 'pocket') renderPocket(route.sceneId || 'all');
    else if (route.view === 'crib') renderCrib();
  }

  function findCribExample(exId) {
    for (const g of CRIB_GROUPS) {
      const hit = g.examples.find((ex) => ex.id === exId);
      if (hit) return hit;
    }
    return null;
  }

  root.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;

    if (btn.dataset.lessonPart) {
      openPart = btn.dataset.lessonPart;
      renderHome();
      root.querySelector('[data-lesson-part][aria-pressed="true"]')?.focus();
      return;
    }

    if (btn.dataset.sceneToggle) {
      openSceneId = btn.dataset.sceneToggle === openSceneId ? null : btn.dataset.sceneToggle;
      root.querySelectorAll('[data-scene-toggle]').forEach((b) => {
        const open = b.dataset.sceneToggle === openSceneId;
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
        b.closest('.scene-card').classList.toggle('is-open', open);
      });
      return;
    }

    if (lessonSession && (btn.dataset.lesson || btn.dataset.lessonChoice)) {
      onLessonClick(btn);
      return;
    }

    const speakAction = btn.dataset.speak;
    if (speakAction && speakSession) {
      const lineId = speakSession.queue[speakSession.idx];
      const line = lineId ? getLineById(lineId) : null;
      const reply = line ? getReplyById(line.replyId) : null;

      if (speakAction === 'reveal') {
        speakSession.revealed = true;
        renderSpeak();
        if (line) triggerPlay(line.id, line.ttsText, false);
      } else if (speakAction === 'play' && line) {
        triggerPlay(line.id, line.ttsText, false);
      } else if (speakAction === 'slow' && line) {
        triggerPlay(line.id, line.ttsText, true);
      } else if (speakAction === 'reply-play' && reply) {
        triggerPlay(reply.id, reply.ttsText, false);
      } else if (speakAction === 'mic') {
        if (speakSession.micState === 'recording' && activeMic) {
          activeMic.stop();
        } else {
          unlockAudio();
          const sessionRef = speakSession;
          const lineRef = line?.id;
          activeMic = await startRecording((s, msg) => {
            if (speakSession !== sessionRef || !speakSession) return;
            if (lineRef && speakSession.queue[speakSession.idx] !== lineRef) return;
            speakSession.micState = s;
            speakSession.micMsg = msg || (s === 'recording' ? 'Listening locally (up to 8 seconds)…' : 'Saved in memory. Tap Play echo to compare.');
            renderSpeak();
          });
        }
      } else if (speakAction === 'echo-play') {
        playLastEcho();
      } else if (speakAction === 'got-it' && line) {
        stopAudio();
        stopAll();
        clearEcho();
        persistState(gradeLine(state, line.id, true, today()));
        playSfx('chime', prefs.sfx);
        speakSession.idx += 1;
        speakSession.revealed = false;
        speakSession.micState = 'idle';
        speakSession.micMsg = '';
        announce('Marked as got it.');
        renderSpeak();
      } else if (speakAction === 'shaky' && line) {
        stopAudio();
        stopAll();
        clearEcho();
        persistState(gradeLine(state, line.id, false, today()));
        playSfx('soft', prefs.sfx);
        speakSession.queue.push(line.id);
        speakSession.idx += 1;
        speakSession.revealed = false;
        speakSession.micState = 'idle';
        speakSession.micMsg = '';
        announce('Queued again later in this session.');
        renderSpeak();
      } else if (speakAction === 'more') {
        extraNew = computeNextExtraNew(state, today(), extraNew);
        startSpeak('today');
      } else if (speakAction === 'restart') {
        startSpeak('scene', speakSession.sceneId);
      }
      return;
    }

    const replyChoice = btn.dataset.replyChoice;
    if (replyChoice && replySession && replySession.pickedId === null) {
      const targetId = replySession.queue[replySession.idx];
      const ok = replyChoice === targetId;
      replySession.pickedId = replyChoice;
      persistState(gradeReply(state, targetId, ok, today()));
      playSfx(ok ? 'chime' : 'soft', prefs.sfx);
      announce(ok ? 'Correct reply.' : `That means ${getReplyById(targetId).en}`);
      renderReplies();
      return;
    }

    const replyAction = btn.dataset.reply;
    if (replyAction && replySession) {
      const targetId = replySession.queue[replySession.idx];
      const reply = targetId ? getReplyById(targetId) : null;
      if (replyAction === 'play' && reply) {
        replySession.playedOnce = true;
        markReplyPlayed();
        triggerPlay(reply.id, reply.ttsText, false);
      } else if (replyAction === 'slow' && reply) {
        replySession.playedOnce = true;
        markReplyPlayed();
        triggerPlay(reply.id, reply.ttsText, true);
      } else if (replyAction === 'toggle-jp') {
        replySession.showJapanese = !replySession.showJapanese;
        renderReplies();
      } else if (replyAction === 'next') {
        stopAudio();
        replySession.idx += 1;
        replySession.showJapanese = false;
        replySession.pickedId = null;
        replySession.playedOnce = false;
        if (replySession.idx < replySession.queue.length) {
          replySession.choices = pickReplyChoices(
            replySession.queue[replySession.idx],
            replySession.seed + replySession.idx,
          );
        }
        renderReplies();
        autoPlayCurrentReply();
      } else if (replyAction === 'more') {
        startReplies('mix');
      } else if (replyAction === 'restart') {
        startReplies('scene', replySession.sceneId);
      }
      return;
    }

    if (btn.dataset.speaker) {
      pocketState.speaker = btn.dataset.speaker;
      root.querySelectorAll('[data-speaker]').forEach((b) => {
        b.setAttribute('aria-pressed', b.dataset.speaker === pocketState.speaker ? 'true' : 'false');
      });
      renderPocketResults();
      return;
    }
    if (btn.dataset.sceneFilter) {
      const key = btn.dataset.sceneFilter;
      if (key === 'pinned') {
        pocketState.pinnedOnly = true;
        pocketState.sceneId = 'all';
      } else {
        pocketState.pinnedOnly = false;
        pocketState.sceneId = key;
      }
      root.querySelectorAll('[data-scene-filter]').forEach((b) => {
        const bk = b.dataset.sceneFilter;
        const active = bk === 'pinned'
          ? pocketState.pinnedOnly
          : !pocketState.pinnedOnly && pocketState.sceneId === bk;
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderPocketResults();
      return;
    }
    if (btn.dataset.pocketPin) {
      const id = btn.dataset.pocketPin;
      persistState(togglePin(state, id));
      playSfx('pop', prefs.sfx);
      const isPinned = state.pins.includes(id);
      announce(isPinned ? 'Pinned to favourites.' : 'Removed pin.');
      renderPocketResults();
      return;
    }
    if (btn.dataset.pocketPlay || btn.dataset.pocketSlow) {
      const id = btn.dataset.pocketPlay || btn.dataset.pocketSlow;
      const slow = Boolean(btn.dataset.pocketSlow);
      const item = getLineById(id) || getReplyById(id);
      if (item) triggerPlay(item.id, item.ttsText, slow);
      return;
    }

    if (btn.dataset.cribTab) {
      cribTab = btn.dataset.cribTab;
      renderCrib();
      document.getElementById(`tab-${cribTab}`)?.focus();
      return;
    }
    if (btn.dataset.cribPlay || btn.dataset.cribSlow) {
      const exId = btn.dataset.cribPlay || btn.dataset.cribSlow;
      const ex = findCribExample(exId);
      if (ex) triggerPlay(ex.clipId, ex.ttsText, Boolean(btn.dataset.cribSlow));
    }
  });

  // Keyboard navigation for Crib ARIA tablist
  root.addEventListener('keydown', (ev) => {
    const tab = ev.target.closest('[role="tab"][data-crib-tab]');
    if (!tab) return;
    const ids = CRIB_GROUPS.map((g) => g.id);
    const idx = ids.indexOf(tab.dataset.cribTab);
    if (idx === -1) return;
    let nextIdx = idx;
    if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % ids.length;
    else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + ids.length) % ids.length;
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = ids.length - 1;
    else return;
    ev.preventDefault();
    cribTab = ids[nextIdx];
    renderCrib();
    document.getElementById(`tab-${cribTab}`)?.focus();
  });

  window.addEventListener('hashchange', renderCurrentRoute);
  phone.addEventListener?.('change', () => {
    if (parseRoute(window.location.hash).view === 'explore') renderExplore();
  });

  initAudio().then(() => {
    if (parseRoute(window.location.hash).view === 'home') {
      renderHome();
    }
  });

  renderCurrentRoute();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
}
