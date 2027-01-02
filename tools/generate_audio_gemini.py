#!/usr/bin/env python3
"""Generate native Japanese MP3s for Sushi using Gemini 3.8 Flash TTS + ffmpeg.

Reads GEMINI_API_KEY from the environment or ~/.env / .env without ever printing it.
Writes normal-speed 64 kbps 44.1 kHz MP3s to audio/<id>.mp3 and updates audio/voices.json,
then calls tools/audio_sync.py --sync to build _slow.mp3 (atempo=0.75), manifest.json, and sw.js.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_sync  # type: ignore  # noqa: E402

API_BASE = "https://generativelanguage.googleapis.com/v1beta"
DEFAULT_MODEL = "gemini-3.8-flash-tts"
DEFAULT_TRAVELER_VOICE = "Iapetus"
DEFAULT_LOCAL_VOICE = "Sulafat"
AUDITION_CLIPS = ("s1_ohayou", "r1_atamemasu")

VOICE_STYLES = {
    "traveler": "calm, clear, natural polite Tokyo Japanese at a steady conversational pace",
    "local": "warm, brisk, natural Tokyo shop and hospitality staff Japanese",
}

CURATED_FALLBACK_VOICES = [
    ("Iapetus", "Clear, steady (good traveler default)"),
    ("Sulafat", "Warm, natural (good local staff default)"),
    ("Kore", "Firm, clear"),
    ("Aoede", "Breezy, friendly"),
    ("Charon", "Informative, calm"),
    ("Orus", "Firm, composed"),
    ("Leda", "Youthful, bright"),
    ("Achird", "Friendly, approachable"),
    ("Erinome", "Clear, articulate"),
]


def load_api_key(root: Path = ROOT) -> str:
    env_val = os.environ.get("GEMINI_API_KEY", "").strip()
    if env_val:
        return env_val
    for candidate in (root / ".env", Path.home() / ".env"):
        if not candidate.is_file():
            continue
        for raw_line in candidate.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if line.startswith("GEMINI_API_KEY="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val
    raise RuntimeError(
        "GEMINI_API_KEY not found in environment, .env, or ~/.env. "
        "Add it securely before running Gemini TTS generation."
    )


def build_tts_payload(text: str, voice: str, role: str, model: str = DEFAULT_MODEL) -> dict:
    style = VOICE_STYLES.get(role, VOICE_STYLES["traveler"])
    return {
        "model": model,
        "store": False,
        "input": [
            {
                "type": "user_input",
                "content": [
                    {
                        "type": "text",
                        "text": text,
                        "annotations": [
                            {
                                "type": "speech_metadata",
                                "style": style,
                            }
                        ],
                    }
                ],
            }
        ],
        "response_format": {
            "type": "audio",
            "mime_type": "audio/wav",
            "sample_rate": 24000,
        },
        "generation_config": {
            "speech_config": [{"voice": voice}],
        },
    }


def extract_audio_bytes(response_json: dict) -> tuple[bytes, str]:
    for step in reversed(response_json.get("steps") or []):
        if step.get("type") != "model_output":
            continue
        for item in reversed(step.get("content") or []):
            if item.get("type") == "audio" and item.get("data"):
                mime = str(item.get("mime_type") or "audio/wav")
                return base64.b64decode(item["data"]), mime
    raise ValueError("Gemini TTS response did not contain audio data.")


def http_json(url: str, api_key: str, *, payload: dict | None = None, timeout: int = 90) -> dict:
    headers = {"x-goog-api-key": api_key}
    data = None
    method = "GET"
    if payload is not None:
        method = "POST"
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)

    last_err: Exception | None = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            body = err.read().decode("utf-8", errors="ignore")
            if err.code in (429, 500, 502, 503, 504) and attempt < 3:
                wait = 2 ** (attempt + 1)
                print(f"HTTP {err.code}; retrying in {wait}s...", file=sys.stderr)
                time.sleep(wait)
                last_err = RuntimeError(f"HTTP {err.code}: {body[:240]}")
                continue
            raise RuntimeError(f"Gemini API HTTP {err.code}: {body[:320]}") from err
        except (urllib.error.URLError, TimeoutError) as err:
            if attempt < 3:
                wait = 2 ** (attempt + 1)
                print(f"Network error ({err}); retrying in {wait}s...", file=sys.stderr)
                time.sleep(wait)
                last_err = err
                continue
            raise RuntimeError(f"Gemini API request failed: {err}") from err
    raise RuntimeError(f"Gemini API request failed after retries: {last_err}")


def wav_to_mp3(ffmpeg_bin: str, wav_path: Path, mp3_path: Path) -> None:
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(wav_path),
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "64k",
            "-ar",
            "44100",
            "-ac",
            "1",
            str(mp3_path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )


def list_japanese_voices(api_key: str) -> list[dict]:
    params = urllib.parse.urlencode(
        [
            ("language_code", "ja-JP"),
            ("type", "prebuilt"),
            ("page_size", "50"),
        ]
    )
    url = f"{API_BASE}/voices?{params}"
    try:
        data = http_json(url, api_key)
        voices = data.get("voices") or []
        if voices:
            return voices
    except RuntimeError as err:
        print(f"Note: extended voice list unavailable ({err}); showing curated studio voices.", file=sys.stderr)
    return [{"id": vid, "display_name": vid, "description": desc, "language_code": "multi"} for vid, desc in CURATED_FALLBACK_VOICES]


def synthesize_clip_to_mp3(
    *,
    api_key: str,
    ffmpeg_bin: str,
    clip: dict,
    voice: str,
    out_mp3: Path,
    model: str = DEFAULT_MODEL,
) -> dict:
    payload = build_tts_payload(clip["text"], voice=voice, role=clip["voice"], model=model)
    resp = http_json(f"{API_BASE}/interactions", api_key, payload=payload)
    audio_bytes, mime = extract_audio_bytes(resp)

    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    suffix = ".wav" if "wav" in mime else ".pcm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(audio_bytes)
        tmp_path = Path(tmp.name)
    try:
        wav_to_mp3(ffmpeg_bin, tmp_path, out_mp3)
    finally:
        tmp_path.unlink(missing_ok=True)

    return {
        "requestId": resp.get("id"),
        "characterCost": clip["charCount"],
        "voice": voice,
        "bytes": out_mp3.stat().st_size,
    }


def load_sidecar(sidecar_path: Path) -> dict:
    if sidecar_path.is_file():
        return json.loads(sidecar_path.read_text(encoding="utf-8"))
    return {"provider": "gemini-tts", "modelId": DEFAULT_MODEL, "voices": {}, "clips": {}}


def save_sidecar(sidecar_path: Path, data: dict) -> None:
    sidecar_path.parent.mkdir(parents=True, exist_ok=True)
    sidecar_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def generate_batch(
    *,
    root: Path = ROOT,
    target_clips: list[dict],
    out_dir: Path,
    traveler_voice: str,
    local_voice: str,
    model: str = DEFAULT_MODEL,
    force: bool = False,
    update_sidecar: bool = True,
) -> dict:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg is required to encode Gemini WAV output into 64 kbps MP3.")
    api_key = load_api_key(root)

    manifest_path = root / "audio" / "manifest.json"
    existing_manifest = (
        json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest_path.is_file()
        else {}
    )
    prev_clips = existing_manifest.get("clips") or {}

    sidecar_path = root / "audio" / "voices.json"
    sidecar = load_sidecar(sidecar_path)
    sidecar["provider"] = "gemini-tts"
    sidecar["modelId"] = model
    sidecar["voices"] = {
        "traveler": {"voiceId": traveler_voice, "name": traveler_voice},
        "local": {"voiceId": local_voice, "name": local_voice},
    }
    sidecar_clips = sidecar.setdefault("clips", {})

    generated = 0
    skipped = 0
    for idx, clip in enumerate(target_clips, 1):
        cid = clip["id"]
        out_mp3 = out_dir / f"{cid}.mp3"
        prev = prev_clips.get(cid) or {}
        up_to_date = (
            out_dir == (root / "audio")
            and out_mp3.is_file()
            and prev.get("sourceHash") == clip["sourceHash"]
            and not prev.get("stale")
        )
        if up_to_date and not force:
            skipped += 1
            continue

        voice = traveler_voice if clip["voice"] == "traveler" else local_voice
        meta = synthesize_clip_to_mp3(
            api_key=api_key,
            ffmpeg_bin=ffmpeg_bin,
            clip=clip,
            voice=voice,
            out_mp3=out_mp3,
            model=model,
        )
        generated += 1
        print(f"[{idx}/{len(target_clips)}] {cid} ({clip['voice']}: {voice}) -> {out_mp3.relative_to(root)} ({meta['bytes']} bytes)")
        if update_sidecar:
            sidecar_clips[cid] = {
                "requestId": meta["requestId"],
                "characterCost": meta["characterCost"],
            }
            save_sidecar(sidecar_path, sidecar)

    return {"generated": generated, "skipped": skipped}


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Sushi Japanese audio with Gemini 3.8 Flash TTS")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--list-voices", action="store_true", help="List available ja-JP voices from Gemini API")
    group.add_argument("--audition", action="store_true", help="Generate 2 audition clips (s1_ohayou + r1_atamemasu)")
    group.add_argument("--all", action="store_true", help="Generate all missing/stale clips and run audio_sync --sync")
    group.add_argument("--clip", action="append", metavar="ID", help="Generate specific clip ID(s) and run sync")
    parser.add_argument("--traveler-voice", default=DEFAULT_TRAVELER_VOICE, help=f"Traveler voice (default: {DEFAULT_TRAVELER_VOICE})")
    parser.add_argument("--local-voice", default=DEFAULT_LOCAL_VOICE, help=f"Local voice (default: {DEFAULT_LOCAL_VOICE})")
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"Gemini TTS model (default: {DEFAULT_MODEL})")
    parser.add_argument("--write-main", action="store_true", help="Write --audition files into audio/ instead of audio/audition/")
    parser.add_argument("--force", action="store_true", help="Regenerate clips even if already synced and up to date")
    args = parser.parse_args()

    if args.list_voices:
        api_key = load_api_key(ROOT)
        voices = list_japanese_voices(api_key)
        for v in voices:
            vid = v.get("id") or ""
            name = v.get("display_name") or vid
            lang = v.get("language_code") or ""
            gender = v.get("gender") or ""
            desc = v.get("description") or ""
            print(f"{vid}\t{name}\t{lang}\t{gender}\t{desc}")
        return 0

    all_clips = audio_sync.extract_clips(ROOT)
    clip_map = {c["id"]: c for c in all_clips}

    if args.audition:
        selected = [clip_map[cid] for cid in AUDITION_CLIPS]
        out_dir = (ROOT / "audio") if args.write_main else (ROOT / "audio" / "audition")
        res = generate_batch(
            target_clips=selected,
            out_dir=out_dir,
            traveler_voice=args.traveler_voice,
            local_voice=args.local_voice,
            model=args.model,
            force=True,
            update_sidecar=args.write_main,
        )
        print(f"Audition complete: generated {res['generated']} clips in {out_dir.relative_to(ROOT)}")
        if args.write_main:
            sync_res = audio_sync.sync_audio(ROOT)
            print(f"Synced {sync_res['synced']} clips ({sync_res['missing']} missing, {sync_res['stale']} stale).")
        return 0

    if args.clip:
        missing = [cid for cid in args.clip if cid not in clip_map]
        if missing:
            raise SystemExit(f"Unknown clip ID(s): {', '.join(missing)}")
        selected = [clip_map[cid] for cid in args.clip]
        res = generate_batch(
            target_clips=selected,
            out_dir=ROOT / "audio",
            traveler_voice=args.traveler_voice,
            local_voice=args.local_voice,
            model=args.model,
            force=True,
            update_sidecar=True,
        )
    else:
        res = generate_batch(
            target_clips=all_clips,
            out_dir=ROOT / "audio",
            traveler_voice=args.traveler_voice,
            local_voice=args.local_voice,
            model=args.model,
            force=args.force,
            update_sidecar=True,
        )

    sync_res = audio_sync.sync_audio(ROOT)
    print(
        f"Done: generated {res['generated']}, skipped {res['skipped']} | "
        f"synced {sync_res['synced']}/{len(all_clips)} ({sync_res['missing']} missing, {sync_res['stale']} stale)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
