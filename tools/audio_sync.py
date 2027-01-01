#!/usr/bin/env python3
"""Claude ElevenLabs MCP audio handoff and local MP3/ffmpeg sync tool for Sushi."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import unicodedata

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LOCALE = "ja-JP"
DEFAULT_MODEL = "gemini-3.8-flash-tts"
DEFAULT_FORMAT = "mp3_44100_64"


def source_hash(locale: str, voice: str, text: str) -> str:
    norm = unicodedata.normalize("NFC", text)
    payload = f"{locale}|{voice}|{norm}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def extract_clips(root: Path = ROOT) -> list[dict]:
    scenes_url = (root / "js" / "scenes.js").resolve().as_uri()
    js_expr = f"import({json.dumps(scenes_url)}).then(m => console.log(JSON.stringify(m.getAllAudioClips())))"
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_expr],
        check=True,
        capture_output=True,
        text=True,
    )
    raw = json.loads(proc.stdout)
    clips: list[dict] = []
    for item in raw:
        text = unicodedata.normalize("NFC", item["text"])
        voice = item["voice"]
        cid = item["id"]
        clips.append(
            {
                "id": cid,
                "text": text,
                "voice": voice,
                "sceneId": item["sceneId"],
                "kind": item["kind"],
                "audioUrl": f"audio/{cid}.mp3",
                "slowUrl": f"audio/{cid}_slow.mp3",
                "sourceHash": source_hash(DEFAULT_LOCALE, voice, text),
                "charCount": len(text),
            }
        )
    return clips


def export_handoff(root: Path = ROOT) -> dict:
    clips = extract_clips(root)
    audio_dir = root / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    todo_payload = {
        "version": 1,
        "locale": DEFAULT_LOCALE,
        "modelId": DEFAULT_MODEL,
        "outputFormat": DEFAULT_FORMAT,
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "totalClips": len(clips),
        "totalCharacters": sum(c["charCount"] for c in clips),
        "clips": clips,
    }
    (audio_dir / "clips_todo.json").write_text(
        json.dumps(todo_payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    traveler_count = sum(1 for c in clips if c["voice"] == "traveler")
    local_count = sum(1 for c in clips if c["voice"] == "local")
    handoff_md = f"""# Audio Generation Handoff (Gemini TTS Primary, ElevenLabs MCP Optional)

Sushi uses **`{DEFAULT_MODEL}`** via `tools/generate_audio_gemini.py` as its primary generator for native Japanese (`{DEFAULT_LOCALE}`) recordings. If you prefer generating audio through **Claude + ElevenLabs MCP** instead, follow the optional section below.

## Summary
- **Total unique clips:** {len(clips)} ({traveler_count} `traveler` lines, {local_count} `local` Japanese staff/local replies and contrasts)
- **Total characters:** {todo_payload['totalCharacters']}
- **Primary model:** `{DEFAULT_MODEL}` (`tools/generate_audio_gemini.py`)
- **Optional fallback model:** `eleven_multilingual_v2` (ElevenLabs MCP)
- **Output format:** `{DEFAULT_FORMAT}`
- **Source list:** `audio/clips_todo.json`

## Voice Roles
Pick **two contrasting native Tokyo Japanese (`{DEFAULT_LOCALE}`) voices**:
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
3. Once approved, generate all {len(clips)} normal MP3s, `_slow.mp3` (`atempo=0.75`), `audio/manifest.json`, and `sw.js`:
```bash
python3 tools/generate_audio_gemini.py --all --traveler-voice Iapetus --local-voice Sulafat
python3 tools/audio_sync.py --status
npm test
```

## Optional Fallback: Claude ElevenLabs MCP
1. Read `audio/clips_todo.json`.
2. Send each clip's `text` verbatim to ElevenLabs (natural Kanji+Kana for Tokyo pitch accent, kana only where readings are ambiguous such as `よにん`, `にまい`, `ろっかい`, `しちじからじゅうじ`, `さんばんせん`, `ごふん`, `ごじ`, `あいています`, `いっしゅうかん`, `ワイファイ`, `ひとつ`, `ふたつ`, and `なんじ`).
3. **Audition 2 clips first** (`s1_ohayou` + `r1_atamemasu`) with the two clearest contrasting Tokyo `ja-JP` voices and confirm before generating the remaining {len(clips) - 2} normal-speed MP3s.
4. Generate only the normal-speed MP3s (`audio/<id>.mp3`) using `eleven_multilingual_v2` and `{DEFAULT_FORMAT}`. **Do not generate `_slow.mp3` via ElevenLabs** because `tools/audio_sync.py --sync` creates slow clips locally with `ffmpeg` at zero credit cost.
5. Save each file strictly to its `audioUrl` path and optionally record metadata in `audio/voices.json`:
```json
{{
  "modelId": "eleven_multilingual_v2",
  "voices": {{
    "traveler": {{ "voiceId": "<ELEVENLABS_VOICE_ID>", "name": "<VOICE_NAME>" }},
    "local": {{ "voiceId": "<ELEVENLABS_VOICE_ID>", "name": "<VOICE_NAME>" }}
  }},
  "clips": {{
    "s1_ohayou": {{ "requestId": "<REQUEST_ID>", "characterCost": 20 }}
  }}
}}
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
"""
    (root / "CLAUDE_AUDIO_HANDOFF.md").write_text(handoff_md, encoding="utf-8")
    return {"count": len(clips), "characters": todo_payload["totalCharacters"]}


def make_slow_mp3(ffmpeg_bin: str, src: Path, dst: Path) -> None:
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(src),
            "-filter:a",
            "atempo=0.75",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "64k",
            "-ar",
            "44100",
            str(dst),
        ],
        check=True,
        capture_output=True,
        text=True,
    )


def sync_audio(
    root: Path = ROOT,
    *,
    accept_existing: bool = False,
    require_ffmpeg: bool = False,
    skip_build: bool = False,
) -> dict:
    clips = extract_clips(root)
    audio_dir = root / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = audio_dir / "manifest.json"
    existing_manifest = (
        json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest_path.is_file()
        else {}
    )
    prev_clips = existing_manifest.get("clips") or {}

    sidecar_path = audio_dir / "voices.json"
    sidecar = json.loads(sidecar_path.read_text(encoding="utf-8")) if sidecar_path.is_file() else {}
    sidecar_clips = sidecar.get("clips") or {}

    voices = existing_manifest.get("voices") or {}
    if isinstance(sidecar.get("voices"), dict):
        voices = {**voices, **sidecar["voices"]}

    ffmpeg_bin = shutil.which("ffmpeg")
    present_mp3s = {
        p.stem: p
        for p in sorted(audio_dir.glob("*.mp3"))
        if not p.stem.endswith("_slow")
    }

    if present_mp3s and not ffmpeg_bin:
        msg = "ffmpeg not found: emitting audio/manifest.json with slowUrl=null (browser will use pitch-preserved 0.75x)."
        if require_ffmpeg:
            raise RuntimeError("ffmpeg is required when --require-ffmpeg is passed.")
        print(f"WARNING: {msg}", file=sys.stderr)

    new_clips: dict[str, dict] = {}
    stale_count = 0
    total_char_cost = 0

    for clip in clips:
        cid = clip["id"]
        src_path = present_mp3s.get(cid)
        if not src_path:
            continue

        raw_hash = file_sha256(src_path)
        prev = prev_clips.get(cid) or {}
        is_stale = False
        recorded_text = clip["text"]
        recorded_hash = clip["sourceHash"]

        if (
            prev
            and prev.get("sourceHash")
            and prev.get("sourceHash") != clip["sourceHash"]
            and prev.get("mp3Sha256") == raw_hash
            and not accept_existing
        ):
            is_stale = True
            stale_count += 1
            recorded_text = prev.get("text", clip["text"])
            recorded_hash = prev["sourceHash"]
            print(f"WARNING: clip '{cid}' is STALE (ttsText changed, MP3 unchanged).", file=sys.stderr)

        slow_url: str | None = None
        if ffmpeg_bin:
            slow_path = audio_dir / f"{cid}_slow.mp3"
            if not slow_path.is_file() or prev.get("mp3Sha256") != raw_hash:
                make_slow_mp3(ffmpeg_bin, src_path, slow_path)
            slow_url = f"audio/{cid}_slow.mp3"

        sc = sidecar_clips.get(cid) or {}
        char_cost = sc.get("characterCost") if isinstance(sc.get("characterCost"), (int, float)) else len(recorded_text)
        request_id = sc.get("requestId") if isinstance(sc.get("requestId"), str) else prev.get("requestId")
        total_char_cost += char_cost

        entry: dict[str, object] = {
            "sourceHash": recorded_hash,
            "mp3Sha256": raw_hash,
            "text": recorded_text,
            "voice": clip["voice"],
            "audioUrl": f"audio/{cid}.mp3",
            "slowUrl": slow_url,
            "bytes": src_path.stat().st_size,
            "characterCost": char_cost,
            "requestId": request_id,
        }
        if is_stale:
            entry["stale"] = True
        new_clips[cid] = entry

    manifest_out = {
        "version": 1,
        "locale": DEFAULT_LOCALE,
        "modelId": sidecar.get("modelId") or existing_manifest.get("modelId") or DEFAULT_MODEL,
        "outputFormat": DEFAULT_FORMAT,
        "voices": voices,
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z") if new_clips else None,
        "totalCharacterCost": total_char_cost,
        "clips": new_clips,
    }
    manifest_path.write_text(json.dumps(manifest_out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if not skip_build:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import build as build_mod  # type: ignore
        build_mod.build_sw(root)

    return {"synced": len(new_clips), "missing": len(clips) - len(new_clips), "stale": stale_count}


def status_report(root: Path = ROOT) -> int:
    clips = extract_clips(root)
    manifest_path = root / "audio" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {}
    synced = manifest.get("clips") or {}

    missing = [c for c in clips if c["id"] not in synced]
    stale = [c for c in clips if c["id"] in synced and synced[c["id"]].get("stale")]
    rem_chars = sum(c["charCount"] for c in missing)

    print(f"Sushi Audio Status ({DEFAULT_LOCALE})")
    print(f"  Synced:  {len(synced)}/{len(clips)}")
    print(f"  Missing: {len(missing)} ({rem_chars} chars remaining)")
    print(f"  Stale:   {len(stale)}")
    for voice in ("traveler", "local"):
        v_total = sum(1 for c in clips if c["voice"] == voice)
        v_done = sum(1 for c in clips if c["voice"] == voice and c["id"] in synced)
        print(f"  Voice [{voice}]: {v_done}/{v_total}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Claude ElevenLabs MCP audio sync tool for Sushi")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--export", action="store_true", help="Export audio/clips_todo.json and CLAUDE_AUDIO_HANDOFF.md")
    group.add_argument("--sync", action="store_true", help="Scan audio/*.mp3, build slow clips & manifest, refresh sw.js")
    group.add_argument("--status", action="store_true", help="Print clip sync counts and remaining character budget")
    parser.add_argument("--accept-existing", action="store_true", help="Clear stale flags without replacing MP3 bytes")
    parser.add_argument("--require-ffmpeg", action="store_true", help="Fail instead of warning when ffmpeg is missing")
    parser.add_argument("--skip-build", action="store_true", help="Skip regenerating sw.js after --sync")
    args = parser.parse_args()

    if args.export:
        info = export_handoff(ROOT)
        print(f"Exported {info['count']} clips ({info['characters']} chars) to audio/clips_todo.json and CLAUDE_AUDIO_HANDOFF.md")
        return 0
    if args.sync:
        info = sync_audio(
            ROOT,
            accept_existing=args.accept_existing,
            require_ffmpeg=args.require_ffmpeg,
            skip_build=args.skip_build,
        )
        print(f"Synced {info['synced']} clips ({info['missing']} missing, {info['stale']} stale).")
        return 0
    return status_report(ROOT)


if __name__ == "__main__":
    sys.exit(main())
