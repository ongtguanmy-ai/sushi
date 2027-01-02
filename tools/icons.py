#!/usr/bin/env python3
"""Render Aizome Indigo & Vermilion Sushi PWA icons via Playwright Chromium."""

from __future__ import annotations

from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "icons"


def emblem_html(size: int, maskable: bool = False) -> str:
    pad = int(size * (0.14 if maskable else 0.0))
    radius = "0" if maskable else f"{int(size * 0.22)}px"
    inner = size - pad * 2
    return f"""<!DOCTYPE html>
<html>
<head>
<style>
  html, body {{
    margin: 0; padding: 0; width: {size}px; height: {size}px;
    background: {"#1B458C" if maskable else "transparent"};
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
  }}
  .frame {{
    width: {inner}px; height: {inner}px;
    border-radius: {radius};
    background: #1B458C;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
  }}
</style>
</head>
<body>
  <div class="frame">
    <svg viewBox="0 0 120 120" width="{inner}" height="{inner}" xmlns="http://www.w3.org/2000/svg">
      <rect width="120" height="120" fill="#1B458C"/>
      <rect x="18" y="84" width="84" height="12" rx="4" fill="#C9312B"/>
      <rect x="18" y="79" width="84" height="6" fill="#F9F8F4"/>
      <rect x="26" y="54" width="68" height="23" rx="11" fill="#F9F8F4"/>
      <path d="M22 57c3-16 18-27 38-27s35 11 38 27c-8 6-22 9-38 9s-30-3-38-9z" fill="#F26B4E" stroke="#F9F8F4" stroke-width="4" stroke-linejoin="round"/>
      <path d="M36 45c6-5 14-8 22-9M54 39c8 1 16 4 22 9M43 55c8-3 18-4 28-2" stroke="#FFD6CC" stroke-width="3" stroke-linecap="round" fill="none"/>
      <rect x="52" y="31" width="16" height="46" rx="2" fill="#141B2D"/>
      <circle cx="26" cy="27" r="5" fill="#FDE5A2"/>
      <circle cx="94" cy="28" r="4.5" fill="#45D48A"/>
    </svg>
  </div>
</body>
</html>"""


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    targets = [
        ("icon-180.png", 180, False),
        ("icon-192.png", 192, False),
        ("icon-512.png", 512, False),
        ("icon-maskable-512.png", 512, True),
    ]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for filename, size, maskable in targets:
            page = browser.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            page.set_content(emblem_html(size, maskable=maskable))
            out = ICONS_DIR / filename
            page.screenshot(path=str(out), omit_background=not maskable)
            page.close()
            print(f"Wrote {out.relative_to(ROOT)} ({size}x{size})")
        browser.close()


if __name__ == "__main__":
    main()
