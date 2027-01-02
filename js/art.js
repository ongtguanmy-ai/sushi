// Bespoke geometric Aizome Indigo, Vermilion & Matcha inline SVG illustrations for Sushi.
// Zero external asset URLs, crisp vector shapes at any DPI.

function escAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const ART_BODY = Object.freeze({
  logo_sushi: `
    <rect x="6" y="6" width="108" height="108" rx="28" fill="#1B458C"/>
    <rect x="20" y="84" width="80" height="11" rx="4" fill="#C9312B"/>
    <rect x="20" y="79" width="80" height="6" fill="#F9F8F4"/>
    <rect x="28" y="54" width="64" height="22" rx="10" fill="#F9F8F4"/>
    <path d="M24 57c3-15 17-26 36-26s33 11 36 26c-8 6-21 9-36 9s-28-3-36-9z" fill="#F26B4E" stroke="#F9F8F4" stroke-width="4" stroke-linejoin="round"/>
    <path d="M38 45c6-4 13-7 20-8M56 40c7 1 14 4 20 8" stroke="#FFD6CC" stroke-width="3" stroke-linecap="round" fill="none"/>
    <rect x="52" y="31" width="16" height="45" rx="2" fill="#141B2D"/>
    <circle cx="29" cy="29" r="4.5" fill="#FDE5A2"/>
    <circle cx="91" cy="30" r="4" fill="#45D48A"/>
  `,

  scene_s1: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#E2EBFA"/>
    <rect x="16" y="20" width="88" height="18" rx="6" fill="#1B458C"/>
    <rect x="16" y="30" width="88" height="5" fill="#1D7A4C"/>
    <rect x="16" y="35" width="88" height="5" fill="#C9312B"/>
    <path d="M24 90l18-32c2-4 7-4 9 0l18 32c2 3-1 7-4 7H28c-3 0-6-4-4-7z" fill="#FFFFFF" stroke="#141B2D" stroke-width="4" stroke-linejoin="round"/>
    <path d="M35 76h23l11 21H24l11-21z" fill="#141B2D"/>
    <rect x="70" y="57" width="26" height="38" rx="5" fill="#FFFFFF" stroke="#141B2D" stroke-width="4"/>
    <rect x="67" y="52" width="32" height="8" rx="3" fill="#1B458C"/>
    <rect x="74" y="68" width="18" height="12" rx="2" fill="#D9F2E4"/>
  `,

  scene_s2: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#FDE4E3"/>
    <path d="M22 60h76c0 24-15 38-38 38S22 84 22 60z" fill="#C9312B" stroke="#141B2D" stroke-width="4" stroke-linejoin="round"/>
    <rect x="26" y="56" width="68" height="8" rx="3" fill="#FFFFFF"/>
    <path d="M34 56c3-11 14-18 26-18s23 7 26 18z" fill="#F59E0B" stroke="#141B2D" stroke-width="3.5"/>
    <circle cx="52" cy="49" r="5" fill="#FFFFFF"/>
    <circle cx="52" cy="49" r="2.2" fill="#C9312B"/>
    <path d="M36 28l48 16M40 20l48 16" stroke="#141B2D" stroke-width="4" stroke-linecap="round"/>
    <rect x="44" y="96" width="32" height="7" rx="3" fill="#141B2D"/>
  `,

  scene_s3: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#D9F2E4"/>
    <circle cx="60" cy="60" r="38" fill="#1D7A4C" stroke="#141B2D" stroke-width="4"/>
    <circle cx="60" cy="60" r="28" fill="#FFFFFF"/>
    <path d="M28 65c14-2 26-12 38-18h19c5 0 8 3 8 8v12H28z" fill="#FFFFFF" stroke="#141B2D" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M36 62h54" stroke="#1B458C" stroke-width="4" stroke-linecap="round"/>
    <path d="M62 52h18" stroke="#141B2D" stroke-width="4" stroke-linecap="round"/>
    <path d="M22 76h76" stroke="#1D7A4C" stroke-width="4" stroke-linecap="round"/>
  `,

  scene_s4: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#FDF3D7"/>
    <path d="M18 32c14 4 70 4 84 0l-2 10c-14 3-66 3-80 0z" fill="#C9312B" stroke="#141B2D" stroke-width="3.5" stroke-linejoin="round"/>
    <rect x="26" y="51" width="68" height="9" rx="2" fill="#C9312B" stroke="#141B2D" stroke-width="3.5"/>
    <rect x="33" y="42" width="10" height="54" rx="2" fill="#C9312B" stroke="#141B2D" stroke-width="3.5"/>
    <rect x="77" y="42" width="10" height="54" rx="2" fill="#C9312B" stroke="#141B2D" stroke-width="3.5"/>
    <rect x="55" y="40" width="10" height="14" rx="1" fill="#141B2D"/>
    <path d="M22 96h76" stroke="#141B2D" stroke-width="4.5" stroke-linecap="round"/>
  `,

  scene_s5: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#EDE9FE"/>
    <line x1="60" y1="16" x2="60" y2="28" stroke="#141B2D" stroke-width="4" stroke-linecap="round"/>
    <rect x="44" y="26" width="32" height="8" rx="3" fill="#141B2D"/>
    <ellipse cx="60" cy="60" rx="28" ry="26" fill="#C9312B" stroke="#141B2D" stroke-width="4"/>
    <path d="M34 49h52M32 60h56M34 71h52" stroke="#FDE5A2" stroke-width="2.5" opacity="0.85"/>
    <rect x="46" y="84" width="28" height="8" rx="3" fill="#141B2D"/>
    <path d="M60 92v11" stroke="#F59E0B" stroke-width="4" stroke-linecap="round"/>
  `,

  scene_s6: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#FFEDD5"/>
    <path d="M20 26h48a14 14 0 0 1 14 14v15a14 14 0 0 1-14 14H42L26 82V69h-6A12 12 0 0 1 8 57V40a14 14 0 0 1 12-14z" transform="translate(8 0)" fill="#1B458C" stroke="#141B2D" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M46 51h44a12 12 0 0 1 12 12v14a12 12 0 0 1-12 12h-5v12L67 89H46a12 12 0 0 1-12-12V63a12 12 0 0 1 12-12z" fill="#C9312B" stroke="#141B2D" stroke-width="3.5" stroke-linejoin="round"/>
    <circle cx="55" cy="70" r="4" fill="#FFFFFF"/>
    <circle cx="68" cy="70" r="4" fill="#FFFFFF"/>
    <circle cx="81" cy="70" r="4" fill="#FFFFFF"/>
  `,

  crib_badge: `
    <rect x="6" y="6" width="108" height="108" rx="24" fill="#1B458C"/>
    <path d="M26 76c14-28 54-28 68 0" fill="none" stroke="#FDE5A2" stroke-width="8" stroke-linecap="round"/>
    <circle cx="38" cy="46" r="9" fill="#FFFFFF"/>
    <circle cx="60" cy="36" r="9" fill="#F26B4E"/>
    <circle cx="82" cy="46" r="9" fill="#45D48A"/>
    <path d="M36 86h48" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>
  `,

  queue_card: `
    <rect x="6" y="6" width="108" height="108" rx="26" fill="#C9312B"/>
    <circle cx="60" cy="60" r="36" fill="#FFFFFF" stroke="#141B2D" stroke-width="4.5"/>
    <path d="M60 36v26l18 10" fill="none" stroke="#1B458C" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="60" cy="60" r="5" fill="#C9312B"/>
  `,

  empty_pins: `
    <rect x="6" y="6" width="108" height="108" rx="26" fill="#E2EBFA"/>
    <path d="M60 22l11 23 25 3-18 18 4 25-22-12-22 12 4-25-18-18 25-3z" fill="#C9312B" stroke="#1B458C" stroke-width="4" stroke-linejoin="round"/>
  `,
});

export function listKnownArtIds() {
  return Object.keys(ART_BODY).sort();
}

export function renderArt(artId, opts = {}) {
  const body = ART_BODY[artId] ?? ART_BODY.logo_sushi;
  const size = Number.isFinite(opts.size) ? opts.size : 64;
  const className = opts.className ? ` class="${escAttr(opts.className)}"` : '';
  if (opts.label) {
    return `<svg${className} viewBox="0 0 120 120" width="${size}" height="${size}" role="img" xmlns="http://www.w3.org/2000/svg"><title>${escAttr(opts.label)}</title>${body}</svg>`;
  }
  return `<svg${className} viewBox="0 0 120 120" width="${size}" height="${size}" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}
