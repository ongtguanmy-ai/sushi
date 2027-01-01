# Audio Generation Handoff (Gemini TTS Primary, ElevenLabs MCP Optional)

Sushi uses **`gemini-3.8-flash-tts`** via `tools/generate_audio_gemini.py` as its primary generator for native Japanese (`ja-JP`) recordings. If you prefer generating audio through **Claude + ElevenLabs MCP** instead, follow the optional section below.

## Summary
- **Total unique clips:** 111 (80 `traveler` lines, 31 `local` Japanese staff/local replies and contrasts)
- **Total characters:** 1201
- **Primary model:** `gemini-3.8-flash-tts` (`tools/generate_audio_gemini.py`)
- **Optional fallback model:** `eleven_multilingual_v2` (ElevenLabs MCP)
- **Output format:** `mp3_44100_64`
- **Source list:** `audio/clips_todo.json`

## Voice Roles
Pick **two contrasting native Tokyo Japanese (`ja-JP`) voices**:
1. **`traveler`**: calm, polite, clear adult speaker voice (used for "Your Turn" and Pocket "You say").
2. **`local`**: warm, brisk, natural Japanese shop/station/host voice (used for "Catch the Reply" and Pocket "They say").

## Primary Path: Gemini 3.8 Flash TTS
1. List available `ja-JP` voices:
```bash
python3 tools/generate_audio_gemini.py --list-voices
```
2. **Audition 2 clips first** (`s1_ohayou` as `traveler`, `r1_atamemasu` as `local`) and wait for approval before running the full batch:
```bash
python3 tools/generate_audio_gemini.py --audition --traveler-voice Iapetus --local-voice Sulafat
```
3. Once approved, generate all 111 normal MP3s, `_slow.mp3` (`atempo=0.75`), `audio/manifest.json`, and `sw.js`:
```bash
python3 tools/generate_audio_gemini.py --all --traveler-voice Iapetus --local-voice Sulafat
python3 tools/audio_sync.py --status
npm test
```

## Optional Fallback: Claude ElevenLabs MCP
1. Read `audio/clips_todo.json`.
2. Send each clip's `text` verbatim to ElevenLabs (natural Kanji+Kana for Tokyo pitch accent, kana only where readings are ambiguous such as `よにん`, `にまい`, `ろっかい`, `しちじからじゅうじ`, `さんばんせん`, `ごふん`, `ごじ`, `あいています`, `いっしゅうかん`, `ワイファイ`, `ひとつ`, `ふたつ`, and `なんじ`).
3. **Audition 2 clips first** (`s1_ohayou` + `r1_atamemasu`) with the two clearest contrasting Tokyo `ja-JP` voices and confirm before generating the remaining 109 normal-speed MP3s.
4. Generate only the normal-speed MP3s (`audio/<id>.mp3`) using `eleven_multilingual_v2` and `mp3_44100_64`. **Do not generate `_slow.mp3` via ElevenLabs** because `tools/audio_sync.py --sync` creates slow clips locally with `ffmpeg` at zero credit cost.
5. Save each file strictly to its `audioUrl` path and optionally record metadata in `audio/voices.json`:
```json
{
  "modelId": "eleven_multilingual_v2",
  "voices": {
    "traveler": { "voiceId": "<ELEVENLABS_VOICE_ID>", "name": "<VOICE_NAME>" },
    "local": { "voiceId": "<ELEVENLABS_VOICE_ID>", "name": "<VOICE_NAME>" }
  },
  "clips": {
    "s1_ohayou": { "requestId": "<REQUEST_ID>", "characterCost": 20 }
  }
}
```
6. After placing the MP3s in `audio/`, run locally:
```bash
python3 tools/audio_sync.py --sync
python3 tools/audio_sync.py --status
npm test
```

## Notes
- If `ffmpeg` is installed, `--sync` creates `audio/<id>_slow.mp3` (`atempo=0.75`, `libmp3lame`, `64k`, `44100 Hz`). If `ffmpeg` is absent, `--sync` still succeeds with `slowUrl: null` and the browser applies pitch-preserved `0.75x` playback automatically.
- If a Japanese line in `js/scenes.js` is edited after recording, `--sync` flags that clip `stale: true` rather than overwriting its original `text` silently. Re-record that clip or pass `--accept-existing`.
