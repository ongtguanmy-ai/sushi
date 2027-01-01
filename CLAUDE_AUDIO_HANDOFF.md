# Claude ElevenLabs MCP Audio Handoff

Use this file with the **ElevenLabs MCP connector in Claude** to generate the native Japanese (`ja-JP`) recordings for **Sushi**.

## Summary
- **Total unique clips:** 111 (80 `traveler` lines, 31 `local` Japanese staff/local replies and contrasts)
- **Total characters:** 1308
- **Model:** `eleven_multilingual_v2`
- **Output format:** `mp3_44100_64`
- **Source list:** `audio/clips_todo.json`

## Voice Roles
Pick **two contrasting native Tokyo Japanese (`ja-JP`) voices** from ElevenLabs:
1. **`traveler`**: calm, polite, clear adult speaker voice (used for "Your Turn" and Pocket "You say").
2. **`local`**: warm, brisk, natural Japanese shop/station/host voice (used for "Catch the Reply" and Pocket "They say").

## Step-by-Step Instructions for Claude
1. Read `audio/clips_todo.json`.
2. Send each clip's `text` verbatim to ElevenLabs (it is already kana-normalized where kanji readings can be ambiguous, such as `ふたり`, `ろっかい`, `しちじからじゅうじ`, `ワイファイ`, and `いっしゅうかん`).
3. Generate only the normal-speed MP3s (`audio/<id>.mp3`) using `eleven_multilingual_v2` and `mp3_44100_64`. **Do not generate `_slow.mp3` via ElevenLabs** because `tools/audio_sync.py --sync` creates slow clips locally with `ffmpeg` at zero credit cost.
4. Save each file strictly to its `audioUrl` path (e.g. `audio/s1_ohayou.mp3`).
5. Optionally save metadata to `audio/voices.json` using this schema:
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
