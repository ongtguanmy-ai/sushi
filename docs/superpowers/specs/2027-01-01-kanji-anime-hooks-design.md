# Kanji & Anime Memory Hooks for Sushi

**Date:** 2027-01-01
**Status:** Approved
**Size:** Small change

## Intent & why

The traveler can read Chinese characters and has strong listening familiarity with Japanese from shonen anime (*Bleach*, *Dragon Ball*), understands basic greetings and thanks, and cannot yet speak Japanese actively. Rather than skipping beginner lessons, Sushi keeps its full beginner speaking path and uses Chinese-character anchors, false-friend warnings, and anime-to-polite bridges so the 60 survival phrases stick faster on a 1-week family trip to Tokyo and Kyoto/Osaka.

## Goals, non-goals, anti-goals

- **Goals:**
  - Add concise kanji/anime recall cues directly onto ~28 existing `LINES` cards and 6 `STARTERS` cards so memory hooks appear right at the moment of speaking practice.
  - Add two new tabs inside `#/crib`: **Kanji & signs** (6 reused-audio rows + 9 visual street/station/menu signs) and **Anime to polite** (6 reused-audio rows).
- **Non-goals:**
  - Skipping beginner lessons, adding new routes or quiz modes, or adding new audio clips.
- **Anti-goals:**
  - Pushing phone practice cards past one screen (`390x664` / `375x550`).
  - Putting casual or rough anime phrasing into spoken `LINES` / `REPLIES` `jp` fields.
  - Breaking offline PWA isolation or test invariants.

## Constraints

- Total unique audio clips from `getAllAudioClips()` remains **111** (`1,201` chars, `0/111` synced, `Stale: 0`). Every audio-backed example in the two new Crib tabs reuses an existing `clipId` with matching NFC-normalized `ttsText` and `voice`.
- Existing repo hygiene: zero external CDNs, strictly relative paths (`./`), WCAG AA (`>= 4.5:1`) Day/Night contrast using existing tokens, zero `transition: all`, and zero em-dashes (`\u2014`) or spaced en-dashes (` \u2013 `) in HTML/JS copy.

## Approaches considered

- **Option A (Chosen):** Inline memory hooks on ~28 existing phrase cards + 6 starters, plus two new Crib tabs (`Kanji & signs`, `Anime to polite`). Surfaces cues right when the learner tries to speak, adds zero study load, and keeps the audio count at 111. Trade-off: card tips are tailored to a Chinese-character reader and anime viewer.
- **Option B:** Standalone guide page only, leaving all cards generic. Cleaner if non-Chinese-reading family members share the app, but loses in-the-moment recall cues during speaking practice.
- **Option C:** Add 2 to 3 new bridge lessons (+15 to 20 audio clips). Drills signs actively, but adds study load before a 1-week trip when active speaking of the core 60 phrases is the priority.

## What changes

1. **Inline card hooks (`js/scenes.js`):**
   - Update `etiquette` on 28 `LINES` entries and `tip` on 6 `STARTERS` entries with short (<= ~95 chars) Chinese-character reading/false-friend cues and anime-to-polite bridges.
2. **Two new Crib tabs (`js/scenes.js`, `js/app.js`, `style.css`):**
   - Tab 5 (`kanji`, **Kanji & signs**): 6 audio-backed rows reusing `ls_iie_daijoubu`, `cr_kippu`, `s2_okaikei`, `s1_mochi_kaeri`, `s3_norikae`, `s4_menzei`, plus a read-only **Signs & traps to spot** grid (9 everyday signs: `無料`, `手紙`, `営業中 / 準備中`, `満席`, `自由席 / 指定席`, `割引`, `大人 / 子供`, `禁煙`, `案内`).
   - Tab 6 (`anime`, **Anime to polite**): 6 audio-backed rows reusing `ls_arigatou`, `s2_oishii`, `s1_kore_kudasai`, `s6_wakarimasen`, `s2_kore_onegai`, `s3_toilet`, pairing casual anime phrasing with the polite travel line.
   - Layout: `.crib-tabs` uses a 3x2 grid on `>= 640px` and keeps a 2-column (2x3) grid on phones. Explore and Crib copy reflects all six guides.
3. **Tests & build (`tests/scenes.test.js`, `tests/e2e_smoke.py`, `sw.js`):**
   - Pin 6 Crib groups, 32 Crib examples, unique Crib example IDs, canonical `ttsText` reuse parity, 111 unique audio clips, 9 `kanji` signs, and 6 `anime` examples.
   - Verify 6 tabs via keyboard navigation, sign-spotter isolation, zero overflow, and one-screen phone fit.

## Left to the builder

- Exact 1-line copy polish on the memory hooks.
- Visual styling of the sign-spotter grid and struck-through casual anime cue using existing Day/Night tokens.
- Rebuilding `sw.js`, verifying screenshots on mobile and desktop, and pushing to PR #1 before running the 2-clip Gemini 3.8 Flash TTS audition.
