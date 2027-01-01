# Sushi

Offline-first Japanese conversation practice for a **family of 4** (2 adults + 2 kids) on a one-week holiday in **Tokyo, Kyoto, and Osaka**, modeled on `french-bread` with an Aizome Indigo, Torii Vermilion & Washi design system.

Studio Japanese audio is generated via **`gemini-3.8-flash-tts`** (`tools/generate_audio_gemini.py`) and converted locally with `ffmpeg` into compact 64 kbps MP3s plus `0.75x` slow variants. Claude + ElevenLabs MCP remains supported as an optional fallback via [CLAUDE_AUDIO_HANDOFF.md](CLAUDE_AUDIO_HANDOFF.md). Until studio MP3s are synced, the app uses your browser's `ja-JP` Web Speech voice automatically.

## What is inside
- **19 beginner lessons in 3 parts:** start from zero Japanese. Every phrase is taught (listen, repeat) before it is tested (recognise, say).
- **6 Japan holiday scenes** (60 **Your Turn** lines + 24 **local replies**): Konbini & Café, Sushi, Ramen & Izakaya, Trains, Suica & Directions, Shops, Shrines & Temples, Hotel & Practicals (including Kyoto luggage forwarding), and Polite Chat & Rescue.
- **Family-of-4 tailoring:** Party of 4 (`四人です`), 2 adult + 2 child tickets (`大人二枚と子供二枚`), non-alcoholic drinks (`オレンジジュース`), no wasabi, kids' sharing plates & forks, Yamato luggage forwarding to Kyoto, and generic booking confirmation.
- **Your Turn (Speaking Practice):** See English + context + Japan etiquette note, say it aloud, check Japanese, Hepburn romaji, and even-beat phonetic cue, play normal/slow audio, optionally record a local memory-only echo, preview the likely staff reply, and self-grade on a gentle spaced-repetition schedule (`1, 2, 4, 7` days, `5` new lines/day with a *"Learn 5 more lines"* override).
- **Catch the Reply:** Audio-first everyday follow-up questions with hidden scene badge in mixed rounds until answered, `Show Japanese` toggle, comeback tips, and anti-confusable distractors.
- **Pocket Phrasebook:** All 84 lines and replies with live search across English, romaji (macrons optional), hiragana, katakana, and kanji, plus `You say` / `They say` filters, scene pills, and 1-tap pinning.
- **Pronunciation Crib:** 4 quick tabs covering five pure vowels, long vowels, double consonants (`っ`), and whispered endings (`desu`/`masu`).
- **Audio, Progress & Backup (`check.html`):** Clip QA list, offline MP3 download, local mic echo check, `SSH1.` backup/restore, and confirmed native `<dialog>` reset.
- **Day & Night Aizome & Washi theme:** Follows your device preference until toggled, with zero external CDN requests and zero multi-MB CJK font downloads.

## Running locally & testing
```bash
npm run serve                              # http://localhost:8125
npm test                                   # JS unit tests
python3 -m unittest tests.tools_test -v    # Build & audio sync/TTS tests
python3 tests/e2e_smoke.py                 # Playwright E2E at / and /sushi/
python3 tools/build.py                     # Validate hygiene and rebuild sw.js
```

## Generating native Japanese audio (Gemini 3.8 Flash TTS)
Set `GEMINI_API_KEY` in your environment (or `~/.env`), then audition 2 clips before running the full batch:
```bash
python3 tools/generate_audio_gemini.py --list-voices
python3 tools/generate_audio_gemini.py --audition --traveler-voice Iapetus --local-voice Sulafat
python3 tools/generate_audio_gemini.py --all --traveler-voice Iapetus --local-voice Sulafat
python3 tools/audio_sync.py --status
npm test
```

## Optional fallback: Claude ElevenLabs MCP
See [CLAUDE_AUDIO_HANDOFF.md](CLAUDE_AUDIO_HANDOFF.md) for the 2-clip audition gate, natural Kanji+Kana TTS guidance, and local `ffmpeg` sync steps.