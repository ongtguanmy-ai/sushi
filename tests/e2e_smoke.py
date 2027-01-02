#!/usr/bin/env python3
"""Playwright E2E smoke test for Sushi at / and /sushi/ on mobile and desktop."""

from __future__ import annotations

import functools
import http.server
import os
from pathlib import Path
import socketserver
import sys
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ALL_LESSONS_DONE = """() => {
  const cur = JSON.parse(localStorage.getItem('ssh1-state') || '{"v":1,"lines":{},"replies":{},"pins":[],"lessons":{}}');
  cur.lessons = Object.fromEntries(Array.from({ length: 19 }, (_, i) => ['l' + (i + 1), 20800]));
  localStorage.setItem('ssh1-state', JSON.stringify(cur));
}"""


class PrefixHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean.startswith("/sushi/"):
            clean = clean[len("/sushi"):]
        elif clean == "/sushi":
            clean = "/"
        return super().translate_path(clean)

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return


def start_server():
    handler = functools.partial(PrefixHandler, directory=str(ROOT))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def assert_no_overflow(page, label: str) -> None:
    metrics = page.evaluate(
        "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })"
    )
    assert metrics["sw"] <= metrics["iw"] + 1, f"Horizontal overflow on {label}: {metrics}"


def assert_fits_one_screen(page, label: str) -> None:
    metrics = page.evaluate(
        "() => ({ sh: document.documentElement.scrollHeight, ih: window.innerHeight })"
    )
    assert metrics["sh"] <= metrics["ih"] + 1, f"Vertical scroll on {label}: {metrics}"


def run_lesson(page, label: str) -> list[str]:
    # l1 pairs reversed for recognise: [cr_konnichiwa, ls_sumimasen, cr_iie, cr_hai, ls_arigatou, cr_arigatou]
    queue = ["cr_konnichiwa", "ls_sumimasen", "cr_iie", "cr_hai", "ls_arigatou", "cr_arigatou"]
    kinds = []
    missed = False
    while page.locator("[data-step]").count() == 1:
        kind = page.get_attribute("[data-step]", "data-step")
        kinds.append(kind)
        assert_fits_one_screen(page, f"{label}/{kind}-before")
        if kind in ("listen", "repeat"):
            page.click('[data-lesson="next"]')
        elif kind == "recognise":
            target_id = queue.pop(0)
            if not missed:
                missed = True
                page.click(f'[data-lesson-choice]:not([data-lesson-choice="{target_id}"])')
                queue.insert(1, target_id)
            else:
                page.click(f'[data-lesson-choice="{target_id}"]')
            assert_fits_one_screen(page, f"{label}/{kind}-after")
            page.click('[data-lesson="next"]')
        else:
            page.click('[data-lesson="reveal"]')
            assert_fits_one_screen(page, f"{label}/{kind}-after")
            page.click('[data-lesson="got-it"]')
    assert_fits_one_screen(page, f"{label}/done")
    return kinds


def maybe_shot(page, shot_dir: Path | None, name: str) -> None:
    if shot_dir:
        shot_dir.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(shot_dir / f"{name}.png"), full_page=False)


def run_prefix_suite(browser, base_url: str, prefix_label: str, shot_dir: Path | None = None) -> int:
    checks = 0
    for vp_name, vp in (
        ("mobile", {"width": 390, "height": 844}),
        ("desktop", {"width": 1280, "height": 900}),
    ):
        context = browser.new_context(viewport=vp, color_scheme="light")
        page = context.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        bad_responses: list[str] = []

        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on("response", lambda res: bad_responses.append(f"{res.status} {res.url}") if res.status >= 400 else None)

        # 1. Home Day load
        page.goto(f"{base_url}index.html#/", wait_until="networkidle")
        assert page.text_content("#main-title") == "Learn Japanese for Japan"
        assert_no_overflow(page, f"{prefix_label}/{vp_name}/home-day")
        if prefix_label == "root":
            maybe_shot(page, shot_dir, f"{vp_name}-home-day")
        checks += 1

        # 2. Theme toggle: light -> dark (persists reload) -> light (reverts system default)
        page.click(".theme-toggle")
        assert page.get_attribute("html", "data-theme") == "dark"
        assert page.get_attribute('meta[name="color-scheme"]', "content") == "dark"
        assert page.evaluate("() => localStorage.getItem('ssh1-theme')") == "dark"
        assert_no_overflow(page, f"{prefix_label}/{vp_name}/home-night")
        if prefix_label == "root" and vp_name == "desktop":
            maybe_shot(page, shot_dir, "desktop-home-night")
        page.reload(wait_until="networkidle")
        assert page.get_attribute("html", "data-theme") == "dark"
        page.click(".theme-toggle")
        assert page.get_attribute("html", "data-theme") == "light"
        assert page.evaluate("() => localStorage.getItem('ssh1-theme')") is None
        assert page.get_attribute('meta[name="color-scheme"]', "content") == "light dark"
        checks += 1

        if vp_name == "mobile":
            # 3a. Beginner path: Home offers lesson 1, teaches first, then offers lesson 2
            page.set_viewport_size({"width": 390, "height": 664})
            page.goto(f"{base_url}index.html#/", wait_until="networkidle")
            assert_fits_one_screen(page, f"{prefix_label}/home-new")
            assert page.text_content(".home-actions .btn-primary") == "Start lesson 1"
            page.click(".home-actions .btn-primary")
            page.wait_for_selector("[data-step]")
            if prefix_label == "root":
                maybe_shot(page, shot_dir, "mobile-lesson-1")
            kinds = run_lesson(page, f"{prefix_label}/lesson-1")
            assert kinds[0] == "listen" and len(kinds) == 25, f"misses must come back: {kinds}"
            page.goto(f"{base_url}index.html#/", wait_until="networkidle")
            assert page.text_content(".home-actions .btn-primary") == "Start lesson 2"
            assert_fits_one_screen(page, f"{prefix_label}/home-after-l1")

            # 3b. Lesson 9 (replies): listens and recognises twice, shows comeback
            page.goto(f"{base_url}index.html#/lesson/l9", wait_until="networkidle")
            page.wait_for_selector("[data-step]")
            assert_fits_one_screen(page, f"{prefix_label}/lesson-9-reply")

            # 3c. Smallest phone height (375x550) still fits
            page.set_viewport_size({"width": 375, "height": 550})
            page.goto(f"{base_url}index.html#/", wait_until="networkidle")
            assert_fits_one_screen(page, f"{prefix_label}/home-se")
            page.click('[data-lesson-part="Out & about"]')
            assert_fits_one_screen(page, f"{prefix_label}/home-se-part-2")
            page.goto(f"{base_url}index.html#/explore", wait_until="networkidle")
            assert_fits_one_screen(page, f"{prefix_label}/explore-se")
            page.click('[data-scene-toggle="s1"]')
            assert_fits_one_screen(page, f"{prefix_label}/explore-se-open")
            page.set_viewport_size({"width": 390, "height": 664})

            # 4. Explore + Scene Speak flow
            page.goto(f"{base_url}index.html#/explore", wait_until="networkidle")
            assert_fits_one_screen(page, f"{prefix_label}/explore")
            if prefix_label == "root":
                maybe_shot(page, shot_dir, "mobile-explore")
            if page.get_attribute('[data-scene-toggle="s1"]', "aria-expanded") != "true":
                page.click('[data-scene-toggle="s1"]')
            page.click('a[href="#/scene/s1/speak"]')
            page.wait_for_selector('[data-speak="reveal"]')
            assert_fits_one_screen(page, f"{prefix_label}/speak-prompt")
            page.click('[data-speak="reveal"]')
            page.wait_for_selector('[data-speak="got-it"]')
            assert_fits_one_screen(page, f"{prefix_label}/speak-revealed")
            page.click('[data-speak="got-it"]')
            assert page.evaluate("() => JSON.parse(localStorage.getItem('ssh1-state')).lines.s1_ohayou.box") == 1
            checks += 1

            # 5. Catch the Reply mixed round hides scene badge until answered
            page.goto(f"{base_url}index.html#/replies/mix", wait_until="networkidle")
            page.wait_for_selector("[data-reply-choice]")
            assert page.locator("[data-scene-badge]").count() == 0
            assert_fits_one_screen(page, f"{prefix_label}/reply-before")
            page.click('[data-reply="toggle-jp"]')
            assert page.locator(".jp-main").count() == 1
            page.click("[data-reply-choice]")
            assert page.locator("[data-scene-badge]").count() == 1
            assert_fits_one_screen(page, f"{prefix_label}/reply-after")
            page.set_viewport_size(vp)
            checks += 1

            # 6. Pocket phrasebook: English, romaji (macron-free), kana, kanji search + pin persistence
            page.goto(f"{base_url}index.html#/pocket", wait_until="networkidle")
            page.fill("#pocket-search", "kohi")
            assert page.locator('[data-pocket-item="s1_ohayou"]').count() == 1
            page.fill("#pocket-search", "新宿")
            assert page.locator('[data-pocket-item="s3_kippu"]').count() == 1
            page.fill("#pocket-search", "おみず")
            assert page.locator('[data-pocket-item="s2_omizu"]').count() == 1
            page.fill("#pocket-search", "")
            page.click('[data-pocket-pin="s1_ohayou"]')
            page.reload(wait_until="networkidle")
            page.click('[data-scene-filter="pinned"]')
            assert page.locator('[data-pocket-item="s1_ohayou"]').count() == 1
            assert_no_overflow(page, f"{prefix_label}/pocket")
            checks += 1

            # 7. Pronunciation Crib: 6 tabs via click, ArrowRight, and End
            page.goto(f"{base_url}index.html#/crib", wait_until="networkidle")
            assert page.locator('[role="tab"]').count() == 6
            assert page.get_attribute("#tab-vowels", "aria-selected") == "true"
            assert page.locator(".crib-signs").count() == 0
            page.focus("#tab-vowels")
            page.keyboard.press("ArrowRight")
            assert page.get_attribute("#tab-long", "aria-selected") == "true"
            page.keyboard.press("End")
            assert page.get_attribute("#tab-anime", "aria-selected") == "true"
            assert page.locator(".crib-anime-from").count() == 6
            assert page.locator(".crib-signs").count() == 0
            assert_no_overflow(page, f"{prefix_label}/crib-anime")
            if prefix_label == "root":
                maybe_shot(page, shot_dir, "mobile-crib-anime")
            page.click("#tab-kanji")
            assert page.get_attribute("#tab-kanji", "aria-selected") == "true"
            assert page.locator(".crib-sign-row").count() == 9
            assert_no_overflow(page, f"{prefix_label}/crib-kanji")
            if prefix_label == "root":
                maybe_shot(page, shot_dir, "mobile-crib")
            page.click("#tab-double")
            assert page.get_attribute("#tab-double", "aria-selected") == "true"
            assert page.locator(".crib-signs").count() == 0
            page.click("#tab-whisper")
            assert page.get_attribute("#tab-whisper", "aria-selected") == "true"
            assert page.locator(".crib-signs").count() == 0
            assert_no_overflow(page, f"{prefix_label}/crib")
            checks += 1

            # 8. check.html: invalid backup safe, valid SSH1. round-trip, native dialog Cancel & Reset
            page.goto(f"{base_url}check.html", wait_until="networkidle")
            assert_no_overflow(page, f"{prefix_label}/check")
            assert not page.locator("#mic-play-btn").is_visible()
            valid_code = page.input_value("#backup-export")
            assert valid_code.startswith("SSH1.")
            page.fill("#backup-import", "SSH1.invalid!!!")
            page.click("#restore-backup-btn")
            assert "kept safe" in (page.text_content("#backup-feedback") or "")
            assert page.input_value("#backup-export") == valid_code

            page.click("#open-reset-btn")
            cancel_focused = page.evaluate("() => document.activeElement?.value")
            assert cancel_focused == "cancel", f"expected Cancel autofocus, got {cancel_focused}"
            page.keyboard.press("Escape")
            assert page.input_value("#backup-export") == valid_code

            page.click("#open-reset-btn")
            page.click('#reset-dialog button[value="reset"]')
            page.wait_for_function(
                "() => (document.querySelector('#backup-feedback')?.textContent || '').includes('has been reset')"
            )
            assert page.evaluate("() => JSON.parse(localStorage.getItem('ssh1-state')).pins.length") == 0

            page.fill("#backup-import", valid_code)
            page.click("#restore-backup-btn")
            assert "restored" in (page.text_content("#backup-feedback") or "")
            assert page.evaluate("() => JSON.parse(localStorage.getItem('ssh1-state')).pins.includes('s1_ohayou')")
            checks += 1

            # 9. Service Worker cache isolation + live 206 Range slicing
            sw_ctx = browser.new_context(viewport=vp, color_scheme="light")
            sw_page = sw_ctx.new_page()
            sw_page.goto(f"{base_url}manifest.webmanifest", wait_until="networkidle")
            sw_result = sw_page.evaluate(
                """async () => {
                  if (!('serviceWorker' in navigator) || !('caches' in window)) return { skipped: true };
                  await caches.open('french-bread-keep-me');
                  await caches.open('spanish-latte-keep-me');
                  await caches.open('sushi-shell-stale');
                  await navigator.serviceWorker.register('./sw.js');
                  const reg = await navigator.serviceWorker.ready;
                  for (let i = 0; i < 30; i++) {
                    const keys = await caches.keys();
                    if (!keys.includes('sushi-shell-stale') && keys.some(k => k.startsWith('sushi-shell-'))) {
                      break;
                    }
                    await new Promise(r => setTimeout(r, 100));
                  }
                  const keys = await caches.keys();
                  const audioCacheName = keys.find(k => k.startsWith('sushi-audio-')) || await new Promise((resolve) => {
                    const ch = new MessageChannel();
                    ch.port1.onmessage = (ev) => resolve(ev.data?.audioCache);
                    (navigator.serviceWorker.controller || reg.active).postMessage({ type: 'GET_CACHE_NAMES' }, [ch.port2]);
                  });
                  const cache = await caches.open(audioCacheName);
                  const sampleUrl = new URL('./audio/range_test.mp3', location.href).href;
                  await cache.put(new Request(sampleUrl), new Response(new Uint8Array([10, 20, 30, 40, 50, 60]), {
                    status: 200,
                    headers: { 'Content-Type': 'audio/mpeg' }
                  }));
                  return { keys, sampleUrl };
                }"""
            )
            if not sw_result.get("skipped"):
                keys = sw_result["keys"]
                assert "french-bread-keep-me" in keys, f"french-bread cache wiped: {keys}"
                assert "spanish-latte-keep-me" in keys, f"spanish-latte cache wiped: {keys}"
                assert "sushi-shell-stale" not in keys, f"stale cache remained: {keys}"
                assert any(k.startswith("sushi-shell-") for k in keys), f"missing active shell cache: {keys}"
                sw_page.goto(f"{base_url}index.html#/", wait_until="networkidle")
                range_res = sw_page.evaluate(
                    """async (url) => {
                      const r = await fetch(url, { headers: { Range: 'bytes=0-3' } });
                      const buf = new Uint8Array(await r.arrayBuffer());
                      return { status: r.status, contentRange: r.headers.get('content-range'), len: buf.length, bytes: [...buf] };
                    }""",
                    sw_result["sampleUrl"],
                )
                assert range_res["status"] == 206, f"expected 206 Range slice, got {range_res}"
                assert range_res["contentRange"] == "bytes 0-3/6", f"bad Content-Range: {range_res}"
                assert range_res["bytes"] == [10, 20, 30, 40]
            sw_ctx.close()
            checks += 1

            # 10. Cramming override after finishing Scene Speak (10 lines) first
            cram_ctx = browser.new_context(viewport=vp, color_scheme="light")
            cram_page = cram_ctx.new_page()
            cram_page.goto(f"{base_url}index.html#/scene/s1/speak", wait_until="networkidle")
            for _ in range(10):
                cram_page.click('[data-speak="reveal"]')
                cram_page.click('[data-speak="got-it"]')
            cram_page.evaluate(ALL_LESSONS_DONE)
            cram_page.goto(f"{base_url}index.html#/speak/today", wait_until="networkidle")
            cram_page.wait_for_selector('[data-speak="more"]')
            cram_page.click('[data-speak="more"]')
            cram_page.wait_for_selector('[data-speak="got-it"]')
            assert "1 of 5" in (cram_page.text_content(".progress-line") or "")
            cram_ctx.close()
            checks += 1
        elif prefix_label == "root":
            page.goto(f"{base_url}index.html#/explore", wait_until="networkidle")
            assert_no_overflow(page, "desktop/explore")
            maybe_shot(page, shot_dir, "desktop-explore")
            page.goto(f"{base_url}index.html#/lesson/l1", wait_until="networkidle")
            page.wait_for_selector("[data-step]")
            maybe_shot(page, shot_dir, "desktop-lesson-1")
            page.goto(f"{base_url}index.html#/crib", wait_until="networkidle")
            page.click("#tab-kanji")
            assert_no_overflow(page, "desktop/crib-kanji")
            maybe_shot(page, shot_dir, "desktop-crib")
            page.click("#tab-anime")
            assert_no_overflow(page, "desktop/crib-anime")
            maybe_shot(page, shot_dir, "desktop-crib-anime")

        assert not console_errors, f"Console errors on {prefix_label}/{vp_name}: {console_errors}"
        assert not page_errors, f"Page errors on {prefix_label}/{vp_name}: {page_errors}"
        assert not bad_responses, f"Bad HTTP responses on {prefix_label}/{vp_name}: {bad_responses}"
        context.close()
    return checks


def main() -> int:
    shot_env = os.environ.get("SUSHI_SCREENSHOT_DIR", "").strip()
    shot_dir = Path(shot_env) if shot_env else None
    server, port = start_server()
    try:
        total = 0
        with sync_playwright() as p:
            browser = p.chromium.launch()
            total += run_prefix_suite(browser, f"http://127.0.0.1:{port}/", "root", shot_dir)
            total += run_prefix_suite(browser, f"http://127.0.0.1:{port}/sushi/", "subpath", None)
            browser.close()
        print(f"E2E PASS: {total}/{total} check groups passed across / and /sushi/ (mobile & desktop)")
        return 0
    finally:
        server.shutdown()


if __name__ == "__main__":
    sys.exit(main())
