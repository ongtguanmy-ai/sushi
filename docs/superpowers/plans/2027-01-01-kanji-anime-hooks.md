# Kanji & Anime Memory Hooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save the approved Option A design doc and plan, add 28 inline `LINES` and 6 `STARTERS` Chinese-character and anime-to-polite memory hooks, and expand `#/crib` from 4 to 6 tabs (`Kanji & signs` with audio + visual sign-spotter grid, and `Anime to polite` with audio) while keeping total audio clips strictly at 111.

**Architecture:** Extend `CRIB_GROUPS` in `js/scenes.js` with two new entries reusing existing `clipId`s and exact NFC-normalized `ttsText`, and attach a `signs` array to `kanji`. Update `js/app.js` to render the optional `signs` grid and update Crib/Explore copy, style the 3x2/2x3 tab grid and sign cards in `style.css`, and rebuild `sw.js`.

**Tech Stack:** Vanilla ES modules, CSS custom properties, Node built-in test runner (`npm test`), Python `unittest`, Playwright E2E (`tests/e2e_smoke.py`).

**Spec:** `docs/superpowers/specs/2027-01-01-kanji-anime-hooks-design.md`

## Global Constraints

- Total unique audio clips from `getAllAudioClips()` MUST remain **111** (`1,201` chars, `0/111` synced, `Stale: 0`). Every `examples` entry in the two new Crib tabs MUST reuse an existing `clipId` with exact matching `ttsText` (NFC-normalized) and `voice`.
- Zero em-dashes (`\u2014`) or spaced en-dashes (` \u2013 `) in `js/scenes.js`, `js/app.js`, `js/check.js`, `index.html`, `check.html` (enforced by `tests/assets.test.js`).
- Zero `transition: all` in `style.css`; use only existing WCAG AA Day/Night CSS variables; zero external CDNs; strictly relative paths (`./`).
- One-screen phone fit (`390x664` and `375x550`) MUST remain green in `tests/e2e_smoke.py`. Keep every `etiquette` / `tip` string to one short line (<= ~95 chars).
- Keep all `LINES` / `REPLIES` `jp` fields polite Japanese (never put rough anime words in `LINES`/`REPLIES` `jp`).

## Review Focus

1. **Clip reuse parity:** Every new Crib example's `clipId` exists in `getAllAudioClips()` and its `ttsText` (NFC) matches the canonical clip text, keeping `getAllAudioClips().length === 111`.
2. **Unique Crib example IDs:** Every `ex.id` across all 6 `CRIB_GROUPS` is unique so `findCribExample(exId)` never resolves the wrong row.
3. **Keyboard tab navigation across 6 tabs:** `ArrowRight`, `ArrowLeft`, `Home`, `End` cycle cleanly through all 6 tabs (`vowels`, `long`, `double`, `whisper`, `kanji`, `anime`).
4. **Mobile & desktop zero horizontal overflow on 6-tab Crib:** 2x3 grid on `< 640px` (`390px` / `375px`) and 3x2 grid on `>= 640px` (`1280px`), including the visual `signs` grid in `Kanji & signs`.
5. **Sign-spotter rendering isolation:** `Signs & traps to spot` renders ONLY on tabs with `group.signs?.length` (i.e. `kanji`) and not on the other 5 tabs.

---

### Task 1: Save approved design doc and implementation plan

**Files:**
- Create: `docs/superpowers/specs/2027-01-01-kanji-anime-hooks-design.md`
- Create: `docs/superpowers/plans/2027-01-01-kanji-anime-hooks.md`

- [x] **Step 1:** Write `docs/superpowers/specs/2027-01-01-kanji-anime-hooks-design.md`.
- [x] **Step 2:** Write `docs/superpowers/plans/2027-01-01-kanji-anime-hooks.md`.
- [ ] **Step 3:** Commit both docs on `feat/sushi-japan-app`.

---

### Task 2: Add inline memory hooks and 2 new Crib groups in `js/scenes.js` (TDD)

**Files:**
- Modify: `tests/scenes.test.js`
- Modify: `js/scenes.js`

**Interfaces:**
- Produces: `CRIB_GROUPS` (6 groups: `vowels`, `long`, `double`, `whisper`, `kanji` with 6 `examples` + 9 `signs`, `anime` with 6 `examples`). Total `examples` across `CRIB_GROUPS`: 32. Total unique clips via `getAllAudioClips()`: 111.

- [ ] **Step 1: Update `tests/scenes.test.js` with failing assertions**
  - Expect `CRIB_GROUPS.length === 6`, `cribExamples.length === 32`, `getAllAudioClips().length === 111`.
  - Add test asserting unique `ex.id` across `CRIB_GROUPS`, exact NFC `ttsText` match against `getAllAudioClips()` for every `ex.clipId`, 9 non-empty NFC-normalized `signs` entries (`{ kanji, reading, meaning, note }`) on `kanji`, and 6 examples on `anime`.
- [ ] **Step 2: Run `npm test` and confirm failure**
  - Expected: FAIL on `CRIB_GROUPS.length` (4 vs 6).
- [ ] **Step 3: Implement inline hooks and 2 new `CRIB_GROUPS` in `js/scenes.js`**
  - Update header comment to 6 crib groups.
  - Update `etiquette` on 28 `LINES` entries and `tip` on 6 `STARTERS` entries.
  - Append `kanji` (6 reused-audio rows + 9 `signs`) and `anime` (6 reused-audio rows) to `CRIB_GROUPS`.
- [ ] **Step 4: Run `npm test` and confirm pass**
  - Expected: 27/27 passed.
- [ ] **Step 5: Commit `js/scenes.js` and `tests/scenes.test.js`.**

---

### Task 3: Render sign-spotter grid, update Crib copy, and style 6-tab grid

**Files:**
- Modify: `js/app.js`
- Modify: `style.css`
- Regenerate: `sw.js` via `python3 tools/build.py`

**Interfaces:**
- Consumes: `CRIB_GROUPS` group optional `signs` array (`{ kanji, reading, meaning, note }[]`).

- [ ] **Step 1: Update `js/app.js`**
  - Update Explore card subtitle for Pronunciation crib and Crib intro/tablist `aria-label`.
  - Conditionally render `Signs & traps to spot` (`h3.crib-subhead` + `ul.crib-signs` of `li.crib-sign-row`) when `activeGroup.signs?.length` is truthy.
- [ ] **Step 2: Update `style.css`**
  - Change desktop `.crib-tabs` grid from `repeat(4, 1fr)` to `repeat(3, 1fr)`.
  - Add `.crib-anime-from`, `.crib-subhead`, `.crib-signs`, `.crib-sign-row`, `.crib-sign-kanji` using existing Day/Night CSS variables.
- [ ] **Step 3: Rebuild `sw.js` with `python3 tools/build.py`.**
- [ ] **Step 4: Run `npm test` and `python3 -m unittest tests.tools_test -v`.**
  - Expected: all pass.
- [ ] **Step 5: Commit `js/app.js`, `style.css`, and `sw.js`.**

---

### Task 4: Update E2E smoke test, inspect screenshots, and push to PR #1

**Files:**
- Modify: `tests/e2e_smoke.py`

- [ ] **Step 1: Update step 7 of `tests/e2e_smoke.py`**
  - Assert 6 `[role="tab"]` buttons, test `ArrowRight` (`#tab-vowels` -> `#tab-long`), `End` (`#tab-anime`, 6 `.crib-anime-from`, 0 `.crib-signs`), click `#tab-kanji` (9 `.crib-sign-row`, zero overflow), click `#tab-double` and `#tab-whisper`.
  - Save mobile and desktop screenshots of `#tab-kanji` and `#tab-anime` when `SUSHI_SCREENSHOT_DIR` is set.
- [ ] **Step 2: Run full verification suite**
  - `npm test`
  - `python3 -m unittest tests.tools_test -v`
  - `SUSHI_SCREENSHOT_DIR=... python3 tests/e2e_smoke.py`
  - `python3 tools/audio_sync.py --status` (`Synced: 0/111`, `Missing: 111 (1201 chars remaining)`, `Stale: 0`)
- [ ] **Step 3: Visually inspect captured screenshots with `view_file`.**
- [ ] **Step 4: Commit `tests/e2e_smoke.py` and push `feat/sushi-japan-app` to `origin`.**
