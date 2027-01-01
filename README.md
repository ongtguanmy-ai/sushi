# Sushi

Offline-first Japanese conversation practice for a one-week holiday in Japan, modeled on `french-bread` with an Aizome Indigo, Torii Vermilion & Washi design system.

No ElevenLabs API calls are made by this repository. Native Japanese MP3 generation is handed off to Claude via the ElevenLabs MCP connector using [CLAUDE_AUDIO_HANDOFF.md](CLAUDE_AUDIO_HANDOFF.md). Until those MP3s are placed in `audio/` and synced, the app uses your browser's `ja-JP` Web Speech voice automatically.

## What is inside
- **19 beginner lessons in 3 parts:** start from zero Japanese. Every phrase is taught (listen, repeat) before it is tested (recognise, say).
- **6 Japan holiday scenes** (60 **Your Turn** lines + 24 **local replies**): Konbini & Café, Sushi, Ramen & Izakaya, Trains, Suica & Directions, Shops, Shrines & Temples, Hotel, Ryokan & Practicals, and Polite Chat & Rescue.
- **Your Turn (Speaking Practice):** See English + context + Japan etiquette note, say it aloud, check Japanese, romaji, and even-beat phonetic cue, play normal/slow audio, optionally record a local memory-only echo, preview the likely staff reply, and self-grade on a gentle spaced-repetition schedule (`1, 2, 4, 7` days, `5` new lines/day with a *"Learn 5 more lines"* override).
- **Catch the Reply:** Audio-first everyday follow-up questions with hidden scene badge in mixed rounds until answered, `Show Japanese` toggle, comeback tips, and anti-confusable distractors.
- **Pocket Phrasebook:** All 84 lines and replies with live search across English, romaji (macrons optional), hiragana, katakana, and kanji, plus `You say` / `They say` filters, scene pills, and 1-tap pinning.
- **Pronunciation Crib:** 4 quick tabs covering five pure vowels, long vowels, double consonants (`っ`), and whispered endings (`desu`/`masu`).
- **Audio, Progress & Backup (`check.html`):** Clip QA list, offline MP3 download, local mic echo check, `SSH1.` backup/restore, and confirmed native `<dialog>` reset.
- **Day & Night Aizome & Washi theme:** Follows your device preference until toggled, with zero external CDN requests and zero multi-MB CJK font downloads.

## Running locally & testing
```bash
npm run serve                              # http://localhost:8125
npm test                                   # JS unit tests
python3 -m unittest tests.tools_test -v    # Build & audio sync tests
python3 tests/e2e_smoke.py                 # Playwright E2E at / and /sushi/
python3 tools/build.py                     # Validate hygiene and rebuild sw.js
```

## Generating native Japanese audio in Claude (ElevenLabs MCP)
See [CLAUDE_AUDIO_HANDOFF.md](CLAUDE_AUDIO_HANDOFF.md) for copy-paste instructions. Once MP3s are placed in `audio/`:
```bash
python3 tools/audio_sync.py --sync
python3 tools/audio_sync.py --status
npm test
```

If `ffmpeg` is installed, `--sync` generates `audio/<id>_slow.mp3` (`atempo=0.75`, `libmp3lame`, `64k`, `44100 Hz`) locally at zero credit cost. Otherwise `--sync` emits `slowUrl: null` and the browser plays pitch-preserved `0.75x`.

## Optional native-speaker spot-check list
- `s1_fukuro_iranai` (*袋はいりません。*): confirm natural casual-polite tone at konbini registers (or *大丈夫です* alternative).
- `s2_gochisousama` (*ごちそうさまでした。*): verify relaxed ending pace on *shita*.
- `s5_namae` (*名前はオンです。*): placeholder surname (`Ong`) can be swapped for any traveller surname.
- `cr_obasan` (*おばさん、おばあさん*): confirm clear vowel-length distinction between short `ba` and double-beat `baa` in the chosen ElevenLabs voice.
- `r2_chuumon` / `r2_nomimono`: verify brisk, warm izakaya server delivery.