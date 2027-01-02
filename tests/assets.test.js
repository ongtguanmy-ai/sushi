import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCENES } from '../js/scenes.js';
import { listKnownArtIds, renderArt } from '../js/art.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} not PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('js/art.js covers brand, scenes, crib, queue, and empty state SVGs with proper accessibility attrs', () => {
  const known = listKnownArtIds();
  const required = [
    'logo_sushi',
    'crib_badge',
    'empty_pins',
    'queue_card',
    ...SCENES.map((s) => s.artId),
  ];
  for (const id of required) {
    assert.ok(known.includes(id), `missing art id: ${id}`);
    const decorative = renderArt(id);
    assert.match(decorative, /^<svg\b/);
    assert.match(decorative, /aria-hidden="true"/);
    const labelled = renderArt(id, { label: 'Onigiri', size: 48 });
    assert.match(labelled, /role="img"/);
    assert.match(labelled, /<title>Onigiri<\/title>/);
  }
});

test('icons, OFL fonts, and licenses exist with exact PNG dimensions', () => {
  const expectedIcons = [
    ['icons/icon-180.png', 180, 180],
    ['icons/icon-192.png', 192, 192],
    ['icons/icon-512.png', 512, 512],
    ['icons/icon-maskable-512.png', 512, 512],
  ];
  for (const [rel, w, h] of expectedIcons) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `missing ${rel}`);
    assert.deepEqual(readPngSize(full), { width: w, height: h }, `bad size for ${rel}`);
  }

  const expectedFonts = [
    'fonts/newsreader-latin-600-normal.woff2',
    'fonts/newsreader-latin-700-normal.woff2',
    'fonts/newsreader-latin-ext-600-normal.woff2',
    'fonts/newsreader-latin-ext-700-normal.woff2',
    'fonts/dm-sans-latin-400-normal.woff2',
    'fonts/dm-sans-latin-600-normal.woff2',
    'fonts/dm-sans-latin-700-normal.woff2',
    'fonts/dm-sans-latin-ext-400-normal.woff2',
    'fonts/dm-sans-latin-ext-600-normal.woff2',
    'fonts/dm-sans-latin-ext-700-normal.woff2',
    'fonts/LICENSE-newsreader.txt',
    'fonts/LICENSE-dm-sans.txt',
  ];
  for (const rel of expectedFonts) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full) && fs.statSync(full).size > 0, `missing or empty ${rel}`);
  }
});

test('manifest.webmanifest and audio/manifest.json use strictly relative paths', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.lang, 'en-GB');
  assert.equal(manifest.theme_color, '#1B458C');
  assert.equal(manifest.background_color, '#F9F8F4');
  for (const icon of manifest.icons) {
    assert.ok(!icon.src.startsWith('/') && !icon.src.includes('://'), `unsafe icon src: ${icon.src}`);
    assert.ok(fs.existsSync(path.join(ROOT, icon.src)), `missing icon ${icon.src}`);
  }

  const audioManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'audio/manifest.json'), 'utf8'));
  assert.equal(audioManifest.version, 1);
  assert.equal(audioManifest.locale, 'ja-JP');
  for (const [id, entry] of Object.entries(audioManifest.clips ?? {})) {
    assert.ok(!entry.audioUrl.startsWith('/'), `leading slash on ${id}`);
    if (entry.slowUrl) assert.ok(!entry.slowUrl.startsWith('/'), `leading slash on slowUrl ${id}`);
  }
});

test('repository contains no hardcoded API keys or secrets', () => {
  const patterns = [
    /\bsk_[A-Za-z0-9]{16,}\b/,
    /\bsk-[A-Za-z0-9_-]{16,}\b/,
    /\bAIza[0-9A-Za-z_-]{20,}\b/,
    /(?:ELEVENLABS_API_KEY|GEMINI_API_KEY)\s*[:=]\s*['"]?[A-Za-z0-9_-]{12,}/,
  ];
  const skip = new Set(['.git', '.superpowers', 'node_modules', 'fonts', 'icons', 'audio']);
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(js|html|css|py|json|md|webmanifest)$/i.test(ent.name)) {
        const text = fs.readFileSync(full, 'utf8');
        for (const re of patterns) {
          assert.equal(re.test(text), false, `secret pattern matched in ${path.relative(ROOT, full)}`);
        }
      }
    }
  };
  walk(ROOT);
});

test('HTML and CSS use strictly relative paths, color-scheme meta, and native dialog semantics', () => {
  const absHtmlRe = /\b(?:href|src)\s*=\s*["']\/(?!\/)[^"']*["']/gi;
  const absCssRe = /url\(\s*["']?\/(?!\/)[^)'"]*["']?\s*\)/gi;

  for (const name of ['index.html', 'check.html']) {
    const html = fs.readFileSync(path.join(ROOT, name), 'utf8');
    assert.equal(absHtmlRe.test(html), false, `leading slash path found in ${name}`);
    absHtmlRe.lastIndex = 0;
    assert.match(html, /<meta\s+name="color-scheme"\s+content="light dark"/i, `${name} missing color-scheme meta`);
    assert.doesNotMatch(html, /\u2014| \u2013 /, `${name} contains em-dash or spaced en-dash`);
  }

  for (const jsName of ['js/app.js', 'js/check.js', 'js/scenes.js']) {
    const js = fs.readFileSync(path.join(ROOT, jsName), 'utf8');
    assert.doesNotMatch(js, /\u2014| \u2013 /, `${jsName} contains em-dash or spaced en-dash`);
  }

  const checkHtml = fs.readFileSync(path.join(ROOT, 'check.html'), 'utf8');
  assert.match(checkHtml, /<dialog\s+id="reset-dialog"/i);
  assert.doesNotMatch(checkHtml, /role="dialog"|aria-modal=/i);

  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.equal(absCssRe.test(css), false, 'leading slash url() found in style.css');
  assert.doesNotMatch(css, /\btransition\s*:\s*all\b/i, 'style.css must not use transition: all');
});

function relLum(hex) {
  const v = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(a, b) {
  const l1 = relLum(a);
  const l2 = relLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('Day and Night colour tokens meet WCAG AA (>= 4.5:1) for every text pairing', () => {
  for (const s of SCENES) {
    assert.ok(s.plaqueColor, `${s.id} missing high-contrast plaqueColor`);
    const ratio = contrast(s.plaqueColor, '#FFFFFF');
    assert.ok(ratio >= 4.5, `${s.id} plaqueColor ${s.plaqueColor} on #FFFFFF is ${ratio.toFixed(2)}:1`);
  }

  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const tokensOf = (re) => {
    const block = css.match(re);
    assert.ok(block, `missing token block ${re}`);
    return Object.fromEntries([...block[1].matchAll(/--([a-z-]+):\s*(#[0-9A-F]{6});/gi)].map((m) => [m[1], m[2]]));
  };
  const day = tokensOf(/^:root \{([\s\S]*?)^\}/m);
  const night = tokensOf(/^:root\[data-theme="dark"\],[^{]*\{([\s\S]*?)^\}/m);
  const nightAuto = tokensOf(/^@media \(prefers-color-scheme: dark\) \{\s*:root[^{]*\{([\s\S]*?)^ {2}\}/m);
  assert.deepEqual(nightAuto, night, 'system Night and toggled Night tokens must match');

  const pairs = [
    ...['text-primary', 'text-secondary'].flatMap((fg) => ['bg', 'surface', 'surface-tint'].map((bg) => [fg, bg])),
    ['accent', 'bg'], ['accent', 'surface'],
    ['on-accent', 'accent'], ['on-accent', 'accent-hover'], ['on-accent-soft', 'accent-soft'],
    ['on-note', 'note'], ['on-success-soft', 'success-soft'],
    ['on-error', 'error'], ['on-error-soft', 'error-soft'], ['on-error-soft', 'bg'],
    ['plaque-ink', 'plaque'],
  ];
  for (const [name, theme] of [['Day', day], ['Night', { ...day, ...night }]]) {
    for (const [fg, bg] of pairs) {
      assert.ok(theme[fg] && theme[bg], `${name} missing --${fg} or --${bg}`);
      const ratio = contrast(theme[fg], theme[bg]);
      assert.ok(ratio >= 4.5, `${name} --${fg} on --${bg} is ${ratio.toFixed(2)}:1`);
    }
  }
});
