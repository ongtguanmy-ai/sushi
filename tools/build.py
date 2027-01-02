#!/usr/bin/env python3
"""Validate repo hygiene and generate content-hashed sw.js for Sushi."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent

SECRET_PATTERNS = [
    ("elevenlabs-key", re.compile(r"\bsk_[A-Za-z0-9]{16,}\b")),
    ("openai-key", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b")),
    ("google-key", re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b")),
    ("env-secret-assignment", re.compile(r"(?:ELEVENLABS_API_KEY|GEMINI_API_KEY)\s*[:=]\s*['\"]?[A-Za-z0-9_-]{12,}")),
    ("xi-api-key-literal", re.compile(r"['\"]xi-api-key['\"]\s*:\s*['\"][A-Za-z0-9_-]{12,}['\"]")),
]

HTML_ABS_ASSET_RE = re.compile(r"""\b(?:href|src)\s*=\s*["']/(?!/)[^"']*["']""", re.IGNORECASE)
CSS_ABS_URL_RE = re.compile(r"""url\(\s*["']?/(?!/)[^)'"]*["']?\s*\)""", re.IGNORECASE)
JS_ABS_LOCAL_RE = re.compile(
    r"""["']/(?:sushi|audio|icons|fonts|js)(?:/[^"']*)?["']|["']/(?:style\.css|sw\.js|index\.html|check\.html|manifest\.webmanifest)["']"""
)


def is_safe_relative_path(value: object) -> bool:
    if not isinstance(value, str):
        return False
    s = value.strip()
    if not s or s.startswith("/") or s.startswith("\\") or "://" in s or "\\" in s:
        return False
    return all(part not in ("..", "") for part in s.split("/"))


def collect_shell_assets(root: Path) -> list[str]:
    assets: set[str] = set()
    for rel in ("index.html", "check.html", "style.css", "manifest.webmanifest", "audio/manifest.json"):
        if (root / rel).is_file():
            assets.add(rel)
    for folder, exts in (
        ("js", {".js"}),
        ("fonts", {".woff2"}),
        ("icons", {".png"}),
    ):
        d = root / folder
        if d.is_dir():
            for p in sorted(d.iterdir()):
                if p.is_file() and p.suffix.lower() in exts:
                    assets.add(f"{folder}/{p.name}")
    return sorted(assets)


def collect_normal_audio_files(root: Path) -> list[str]:
    audio_dir = root / "audio"
    if not audio_dir.is_dir():
        return []
    return sorted(
        f"audio/{p.name}"
        for p in audio_dir.iterdir()
        if p.is_file() and p.suffix.lower() == ".mp3" and not p.stem.endswith("_slow")
    )


def validate_repo(root: Path) -> None:
    skip_dirs = {".git", ".superpowers", "node_modules", "__pycache__", "tests", "docs"}
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(root).parts
        if any(part in skip_dirs for part in rel_parts):
            continue
        if path.suffix.lower() not in {".html", ".css", ".js", ".py", ".json", ".webmanifest", ".md"}:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        rel = path.relative_to(root).as_posix()

        if rel != "tools/build.py" and rel != "tests/tools_test.py":
            for label, pat in SECRET_PATTERNS:
                if pat.search(text):
                    raise ValueError(f"Secret pattern ({label}) detected in {rel}")

        if path.suffix.lower() == ".html" and HTML_ABS_ASSET_RE.search(text):
            raise ValueError(f"Absolute root asset path found in {rel}")
        if path.suffix.lower() == ".css" and CSS_ABS_URL_RE.search(text):
            raise ValueError(f"Absolute root url() found in {rel}")
        if path.suffix.lower() == ".js" and rel != "sw.js" and JS_ABS_LOCAL_RE.search(text):
            raise ValueError(f"Absolute local path found in {rel}")

    manifest_path = root / "audio" / "manifest.json"
    if manifest_path.is_file():
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        for cid, entry in (data.get("clips") or {}).items():
            if not is_safe_relative_path(entry.get("audioUrl")):
                raise ValueError(f"Unsafe audioUrl in manifest for {cid}")
            if entry.get("slowUrl") is not None and not is_safe_relative_path(entry.get("slowUrl")):
                raise ValueError(f"Unsafe slowUrl in manifest for {cid}")

    pwa_path = root / "manifest.webmanifest"
    if pwa_path.is_file():
        pwa = json.loads(pwa_path.read_text(encoding="utf-8"))
        if pwa.get("start_url") != "./" or pwa.get("scope") != "./":
            raise ValueError("manifest.webmanifest start_url and scope must be './'")
        for icon in pwa.get("icons") or []:
            if not is_safe_relative_path(icon.get("src")):
                raise ValueError(f"Unsafe icon src in manifest.webmanifest: {icon.get('src')}")


def hash_files(root: Path, rel_paths: list[str]) -> str:
    h = hashlib.sha256()
    for rel in rel_paths:
        h.update(rel.encode("utf-8"))
        h.update(b"\0")
        p = root / rel
        if p.is_file():
            h.update(p.read_bytes())
        h.update(b"\0")
    return h.hexdigest()[:12]


def build_sw(root: Path = ROOT) -> dict[str, object]:
    validate_repo(root)
    shell_assets = collect_shell_assets(root)
    audio_files = collect_normal_audio_files(root)

    shell_hash = hash_files(root, shell_assets)
    audio_seed_files = (["audio/manifest.json"] if (root / "audio" / "manifest.json").is_file() else []) + audio_files
    audio_hash = hash_files(root, audio_seed_files)

    shell_cache = f"sushi-shell-{shell_hash}"
    audio_cache = f"sushi-audio-{audio_hash}"
    shell_list = ["./", *[f"./{a}" for a in shell_assets]]
    shell_json = json.dumps(shell_list, indent=2)

    sw_code = f"""// Generated by tools/build.py. Do not edit manually.
const CACHE_PREFIX = 'sushi-';
const SHELL_CACHE = {json.dumps(shell_cache)};
const AUDIO_CACHE = {json.dumps(audio_cache)};
const SHELL_ASSETS = {shell_json};

async function buildRangeResponse(cachedRes, rangeHeader) {{
  const buf = await cachedRes.arrayBuffer();
  const total = buf.byteLength;
  const match = /^bytes=(\\d*)-(\\d*)$/.exec(String(rangeHeader || '').trim());
  if (!match || total === 0) {{
    return new Response(null, {{
      status: 416,
      headers: {{ 'Content-Range': `bytes */${{total}}` }},
    }});
  }}
  let start;
  let end;
  if (match[1] === '' && match[2] !== '') {{
    const suffix = parseInt(match[2], 10);
    start = Math.max(0, total - suffix);
    end = total - 1;
  }} else {{
    start = match[1] ? parseInt(match[1], 10) : 0;
    end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
  }}
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {{
    return new Response(null, {{
      status: 416,
      headers: {{ 'Content-Range': `bytes */${{total}}` }},
    }});
  }}
  const slice = buf.slice(start, end + 1);
  return new Response(slice, {{
    status: 206,
    statusText: 'Partial Content',
    headers: {{
      'Content-Type': cachedRes.headers.get('Content-Type') || 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${{start}}-${{end}}/${{total}}`,
      'Content-Length': String(slice.byteLength),
    }},
  }});
}}

self.addEventListener('install', (event) => {{
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
}});

self.addEventListener('activate', (event) => {{
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== SHELL_CACHE && k !== AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
}});

self.addEventListener('message', (event) => {{
  if (event.data && event.data.type === 'GET_CACHE_NAMES' && event.ports && event.ports[0]) {{
    event.ports[0].postMessage({{ shellCache: SHELL_CACHE, audioCache: AUDIO_CACHE }});
  }}
}});

self.addEventListener('fetch', (event) => {{
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.endsWith('.mp3')) {{
    const canonicalReq = new Request(url.href);
    const rangeHeader = req.headers.get('range');
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {{
        const cached = await cache.match(canonicalReq);
        if (cached) {{
          return rangeHeader ? buildRangeResponse(cached, rangeHeader) : cached;
        }}
        if (rangeHeader) {{
          event.waitUntil(
            fetch(canonicalReq)
              .then((fullRes) => (fullRes && fullRes.status === 200 ? cache.put(canonicalReq, fullRes) : null))
              .catch(() => null)
          );
          return fetch(req);
        }}
        const res = await fetch(req);
        if (res && res.status === 200) {{
          event.waitUntil(cache.put(canonicalReq, res.clone()).catch(() => null));
        }}
        return res;
      }})
    );
    return;
  }}

  if (url.pathname.endsWith('/audio/manifest.json')) {{
    event.respondWith(
      fetch(req).then((res) => {{
        if (res && res.status === 200) {{
          event.waitUntil(
            caches.open(SHELL_CACHE).then((c) => c.put(req, res.clone())).catch(() => null)
          );
        }}
        return res;
      }}).catch(() => caches.match(req))
    );
    return;
  }}

  if (req.mode === 'navigate') {{
    event.respondWith(
      fetch(req).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }}

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req))
  );
}});
"""
    (root / "sw.js").write_text(sw_code, encoding="utf-8")
    return {
        "shellCache": shell_cache,
        "audioCache": audio_cache,
        "shellCount": len(shell_list),
        "audioCount": len(audio_files),
    }


def main() -> int:
    info = build_sw(ROOT)
    print(
        f"Built sw.js | shell={info['shellCache']} ({info['shellCount']} files) "
        f"| audio={info['audioCache']} ({info['audioCount']} normal MP3s)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
