from __future__ import annotations

import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import audio_sync  # type: ignore  # noqa: E402
import build  # type: ignore  # noqa: E402


class AudioSyncAndBuildTests(unittest.TestCase):
    def make_fixture_repo(self, tmp: str) -> Path:
        root = Path(tmp)
        (root / "js").mkdir()
        (root / "audio").mkdir()
        (root / "fonts").mkdir()
        (root / "icons").mkdir()

        shutil.copy(ROOT / "package.json", root / "package.json")
        shutil.copy(ROOT / "js" / "scenes.js", root / "js" / "scenes.js")
        (root / "audio" / "manifest.json").write_text(json.dumps({"version": 1, "clips": {}}), encoding="utf-8")
        (root / "index.html").write_text(
            '<!doctype html><html lang="en-GB"><head><link rel="stylesheet" href="style.css"></head><body></body></html>',
            encoding="utf-8",
        )
        (root / "check.html").write_text(
            '<!doctype html><html lang="en-GB"><head><link rel="stylesheet" href="style.css"></head><body></body></html>',
            encoding="utf-8",
        )
        (root / "style.css").write_text("body { color: #141B2D; }\n", encoding="utf-8")
        (root / "manifest.webmanifest").write_text(
            json.dumps({"start_url": "./", "scope": "./", "icons": []}),
            encoding="utf-8",
        )
        (root / "js" / "app.js").write_text("export const ok = true;\n", encoding="utf-8")
        (root / "fonts" / "dummy.woff2").write_bytes(b"wOF2test")
        (root / "icons" / "icon-192.png").write_bytes(b"\x89PNGtest")
        return root

    def test_export_handoff_writes_clips_todo_and_instructions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_fixture_repo(tmp)
            clips = audio_sync.extract_clips(root)
            self.assertEqual(len(clips), 111)
            res = audio_sync.export_handoff(root)
            self.assertEqual(res["count"], 111)

            todo = json.loads((root / "audio" / "clips_todo.json").read_text(encoding="utf-8"))
            self.assertEqual(len(todo["clips"]), 111)
            first = todo["clips"][0]
            self.assertEqual(
                first["sourceHash"],
                audio_sync.source_hash("ja-JP", first["voice"], first["text"]),
            )
            self.assertFalse(first["audioUrl"].startswith("/"))

            handoff = (root / "CLAUDE_AUDIO_HANDOFF.md").read_text(encoding="utf-8")
            for term in ("ja-JP", "traveler", "local", "eleven_multilingual_v2", "mp3_44100_64", "audio/voices.json"):
                self.assertIn(term, handoff)

    def test_sync_without_ffmpeg_or_sidecar_sets_slow_url_none_and_require_ffmpeg_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_fixture_repo(tmp)
            clips = audio_sync.extract_clips(root)
            target = clips[0]
            mp3_path = root / "audio" / f"{target['id']}.mp3"
            mp3_path.write_bytes(b"ID3fake-mp3-bytes-1")

            with mock.patch.object(audio_sync.shutil, "which", return_value=None):
                res = audio_sync.sync_audio(root, skip_build=True)
                self.assertEqual(res["synced"], 1)
                self.assertEqual(res["stale"], 0)

                manifest = json.loads((root / "audio" / "manifest.json").read_text(encoding="utf-8"))
                entry = manifest["clips"][target["id"]]
                self.assertIsNone(entry["slowUrl"])
                self.assertIsNone(entry["requestId"])
                self.assertEqual(entry["characterCost"], len(target["text"]))
                self.assertEqual(entry["audioUrl"], f"audio/{target['id']}.mp3")

                with self.assertRaises(RuntimeError):
                    audio_sync.sync_audio(root, require_ffmpeg=True, skip_build=True)

    def test_sync_with_mocked_ffmpeg_and_voices_sidecar(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_fixture_repo(tmp)
            clips = audio_sync.extract_clips(root)
            target = clips[0]
            (root / "audio" / f"{target['id']}.mp3").write_bytes(b"ID3fake-mp3-bytes-2")
            sidecar = {
                "modelId": "eleven_multilingual_v2",
                "voices": {
                    "traveler": {"voiceId": "v_trav", "name": "Hana"},
                    "local": {"voiceId": "v_loc", "name": "Kenji"},
                },
                "clips": {
                    target["id"]: {"requestId": "req_123", "characterCost": 22}
                },
            }
            (root / "audio" / "voices.json").write_text(json.dumps(sidecar), encoding="utf-8")

            real_run = audio_sync.subprocess.run
            ffmpeg_calls = []

            def fake_run(cmd, check, capture_output, text):
                if cmd[0] == "node":
                    return real_run(cmd, check=check, capture_output=capture_output, text=text)
                ffmpeg_calls.append(cmd)
                Path(cmd[-1]).write_bytes(b"ID3slow-mp3")
                return mock.Mock(returncode=0)

            with (
                mock.patch.object(audio_sync.shutil, "which", return_value="/usr/bin/ffmpeg"),
                mock.patch.object(audio_sync.subprocess, "run", side_effect=fake_run),
            ):
                res = audio_sync.sync_audio(root, skip_build=True)
                self.assertEqual(res["synced"], 1)
                self.assertEqual(len(ffmpeg_calls), 1)
                self.assertIn("atempo=0.75", " ".join(ffmpeg_calls[0]))

            manifest = json.loads((root / "audio" / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["voices"]["traveler"]["name"], "Hana")
            entry = manifest["clips"][target["id"]]
            self.assertEqual(entry["requestId"], "req_123")
            self.assertEqual(entry["characterCost"], 22)
            self.assertEqual(entry["slowUrl"], f"audio/{target['id']}_slow.mp3")

    def test_stale_mp3_detection_and_accept_existing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_fixture_repo(tmp)
            clips = audio_sync.extract_clips(root)
            target = clips[0]
            mp3_bytes = b"ID3fake-mp3-stale-test"
            (root / "audio" / f"{target['id']}.mp3").write_bytes(mp3_bytes)
            old_manifest = {
                "version": 1,
                "locale": "ja-JP",
                "clips": {
                    target["id"]: {
                        "sourceHash": "different-old-hash",
                        "mp3Sha256": audio_sync.file_sha256(root / "audio" / f"{target['id']}.mp3"),
                        "text": "古いテキスト",
                        "voice": target["voice"],
                        "audioUrl": f"audio/{target['id']}.mp3",
                        "slowUrl": None,
                    }
                },
            }
            (root / "audio" / "manifest.json").write_text(json.dumps(old_manifest), encoding="utf-8")

            with mock.patch.object(audio_sync.shutil, "which", return_value=None):
                res = audio_sync.sync_audio(root, skip_build=True)
                self.assertEqual(res["stale"], 1)
                manifest = json.loads((root / "audio" / "manifest.json").read_text(encoding="utf-8"))
                self.assertTrue(manifest["clips"][target["id"]]["stale"])
                self.assertEqual(manifest["clips"][target["id"]]["text"], "古いテキスト")

                res2 = audio_sync.sync_audio(root, accept_existing=True, skip_build=True)
                self.assertEqual(res2["stale"], 0)
                manifest2 = json.loads((root / "audio" / "manifest.json").read_text(encoding="utf-8"))
                self.assertNotIn("stale", manifest2["clips"][target["id"]])

    def test_build_validate_rejects_secrets_and_absolute_paths(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_fixture_repo(tmp)
            build.validate_repo(root)

            bad_html = root / "index.html"
            bad_html.write_text('<link rel="stylesheet" href="/style.css">', encoding="utf-8")
            with self.assertRaises(ValueError):
                build.validate_repo(root)
            bad_html.write_text('<link rel="stylesheet" href="style.css">', encoding="utf-8")

            bad_js = root / "js" / "app.js"
            bad_js.write_text('const p = "/sushi/audio/x.mp3";\n', encoding="utf-8")
            with self.assertRaises(ValueError):
                build.validate_repo(root)
            fake_key = "sk_" + "1234567890abcdefghijklmnop"
            bad_js.write_text(f'const k = "{fake_key}";\n', encoding="utf-8")
            with self.assertRaises(ValueError):
                build.validate_repo(root)

    def test_gemini_tts_payload_extraction_and_resume_skip(self) -> None:
        import base64
        import generate_audio_gemini  # type: ignore  # noqa: E402

        payload = generate_audio_gemini.build_tts_payload(
            "すみません、よにんです。",
            voice="Iapetus",
            role="traveler",
        )
        self.assertEqual(payload["model"], "gemini-3.8-flash-tts")
        self.assertEqual(payload["store"], False)
        self.assertEqual(payload["response_format"]["mime_type"], "audio/wav")
        self.assertEqual(payload["generation_config"]["speech_config"], [{"voice": "Iapetus"}])
        self.assertIn("speech_metadata", payload["input"][0]["content"][0]["annotations"][0]["type"])

        wav_bytes = b"RIFFfakewavbytes"
        fake_resp = {
            "id": "int_test_1",
            "steps": [
                {
                    "type": "model_output",
                    "content": [
                        {
                            "type": "audio",
                            "mime_type": "audio/wav",
                            "data": base64.b64encode(wav_bytes).decode("ascii"),
                        }
                    ],
                }
            ],
        }
        got_bytes, got_mime = generate_audio_gemini.extract_audio_bytes(fake_resp)
        self.assertEqual(got_bytes, wav_bytes)
        self.assertEqual(got_mime, "audio/wav")

        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_fixture_repo(tmp)
            clips = audio_sync.extract_clips(root)[:2]
            c0, c1 = clips[0], clips[1]
            # Mark c0 as already synced and up to date
            (root / "audio" / f"{c0['id']}.mp3").write_bytes(b"existing")
            (root / "audio" / "manifest.json").write_text(
                json.dumps({"clips": {c0["id"]: {"sourceHash": c0["sourceHash"], "stale": False}}}),
                encoding="utf-8",
            )
            calls = []

            def fake_http(url, api_key, *, payload=None, timeout=90):
                calls.append(url)
                return fake_resp

            def fake_ff(ffmpeg_bin, wav_path, mp3_path):
                mp3_path.write_bytes(b"ID3newmp3")

            with (
                mock.patch.dict(generate_audio_gemini.os.environ, {"GEMINI_API_KEY": "test-key-xyz"}),
                mock.patch.object(generate_audio_gemini.shutil, "which", return_value="/usr/bin/ffmpeg"),
                mock.patch.object(generate_audio_gemini, "http_json", side_effect=fake_http),
                mock.patch.object(generate_audio_gemini, "wav_to_mp3", side_effect=fake_ff),
            ):
                res = generate_audio_gemini.generate_batch(
                    root=root,
                    target_clips=clips,
                    out_dir=root / "audio",
                    traveler_voice="Iapetus",
                    local_voice="Sulafat",
                )
            self.assertEqual(res, {"generated": 1, "skipped": 1})
            self.assertEqual(len(calls), 1)
            self.assertTrue((root / "audio" / f"{c1['id']}.mp3").is_file())
            sidecar = json.loads((root / "audio" / "voices.json").read_text(encoding="utf-8"))
            self.assertEqual(sidecar["provider"], "gemini-tts")
            self.assertEqual(sidecar["clips"][c1["id"]]["requestId"], "int_test_1")


if __name__ == "__main__":
    unittest.main()
