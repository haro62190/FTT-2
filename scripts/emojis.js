/**
 * Génère le pack d'émojis Kensei (PNG 128×128, fond transparent) dans assets/emojis : npm run emojis
 * Installer sur le serveur : /emoji pack (staff) ou page 😀 Émojis du site.
 */
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');
const { resvgFont, BRAND } = require('../src/brand');

const C = BRAND.colors;
const GOLD = `<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.goldLight}"/><stop offset=".55" stop-color="${C.gold}"/><stop offset="1" stop-color="#b8780f"/></linearGradient>`;
const RED = `<linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.redLight}"/><stop offset="1" stop-color="#9e0400"/></linearGradient>`;
const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><defs>${GOLD}${RED}${defs}</defs>${body}</svg>`;

const EMOJIS = {
  // Deux katanas croisés dorés sur un disque rouge
  kensei_katana: svg(`<circle cx="64" cy="64" r="58" fill="url(#red)" stroke="#2a0303" stroke-width="4"/>
    <g stroke-linecap="round"><path d="M30 98 L98 30" stroke="#f4f1f1" stroke-width="7"/><path d="M98 98 L30 30" stroke="#f4f1f1" stroke-width="7"/>
    <path d="M30 98 L44 84 M98 98 L84 84" stroke="#1a1a1a" stroke-width="10"/><path d="M38 84 L48 94 M90 84 L80 94" stroke="url(#gold)" stroke-width="7"/></g>`),
  // Pièce de ryō (両) : pièce dorée à trou carré
  ryo: svg(`<circle cx="64" cy="64" r="56" fill="url(#gold)" stroke="#8a5a10" stroke-width="5"/><circle cx="64" cy="64" r="42" fill="none" stroke="#8a5a10" stroke-width="3" opacity=".6"/>
    <rect x="50" y="50" width="28" height="28" fill="#2a1a05" stroke="#8a5a10" stroke-width="3"/><path d="M30 40 Q40 30 52 28" stroke="#fff6d5" stroke-width="5" fill="none" stroke-linecap="round" opacity=".8"/>`),
  // Portail torii rouge
  torii: svg(`<path d="M10 30 Q64 14 118 30 L114 42 Q64 28 14 42 Z" fill="url(#red)" stroke="#2a0303" stroke-width="3"/>
    <rect x="22" y="50" width="84" height="10" fill="url(#red)" stroke="#2a0303" stroke-width="3"/><rect x="30" y="40" width="12" height="80" fill="url(#red)" stroke="#2a0303" stroke-width="3"/><rect x="86" y="40" width="12" height="80" fill="url(#red)" stroke="#2a0303" stroke-width="3"/>
    <rect x="58" y="42" width="12" height="18" fill="url(#gold)"/><path d="M8 26 L120 26" stroke="#1a1a1a" stroke-width="6" stroke-linecap="round"/>`),
  // Lanterne japonaise (chōchin)
  lantern: svg(`<rect x="48" y="8" width="32" height="12" rx="3" fill="#1a1a1a"/><rect x="48" y="108" width="32" height="12" rx="3" fill="#1a1a1a"/>
    <ellipse cx="64" cy="64" rx="42" ry="48" fill="url(#red)" stroke="#2a0303" stroke-width="3"/>
    <g stroke="#7a0000" stroke-width="3" fill="none" opacity=".8"><path d="M24 44 Q64 36 104 44"/><path d="M22 64 Q64 58 106 64"/><path d="M24 84 Q64 90 104 84"/></g>
    <ellipse cx="52" cy="50" rx="10" ry="16" fill="#fff" opacity=".18"/><circle cx="64" cy="64" r="14" fill="url(#gold)" opacity=".9"/>`),
  // « GG » au pinceau doré
  gg: svg(`<rect x="6" y="18" width="116" height="92" rx="20" fill="#120607" stroke="url(#red)" stroke-width="5"/>
    <text x="64" y="88" text-anchor="middle" font-family="Kaushan Script" font-size="66" fill="url(#gold)" stroke="#3a1a00" stroke-width="1.5">GG</text>`),
  // Chapeau de ronin (kasa)
  ronin: svg(`<path d="M6 86 L64 22 L122 86 Q64 104 6 86 Z" fill="url(#gold)" stroke="#5a3a08" stroke-width="4" stroke-linejoin="round"/>
    <g stroke="#8a5a10" stroke-width="2.5" opacity=".7"><path d="M64 22 L34 92"/><path d="M64 22 L50 96"/><path d="M64 22 L64 98"/><path d="M64 22 L78 96"/><path d="M64 22 L94 92"/></g>
    <path d="M14 88 Q64 104 114 88" stroke="url(#red)" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M40 98 Q52 116 64 120 Q76 116 88 98" stroke="#c00000" stroke-width="5" fill="none" stroke-linecap="round"/>`),
  // Fleur de cerisier
  sakura: svg(`<g transform="translate(64 64)">${[0, 72, 144, 216, 288]
    .map((a) => `<path transform="rotate(${a})" d="M0 -4 C-26 -16 -26 -52 -8 -56 L0 -46 L8 -56 C26 -52 26 -16 0 -4 Z" fill="#ff9cc0" stroke="#d94f86" stroke-width="3"/>`)
    .join('')}<circle r="12" fill="url(#gold)"/><circle r="5" fill="#d94f86"/></g>`),
  // Pastille LIVE rouge
  live: svg(`<rect x="6" y="36" width="116" height="56" rx="28" fill="url(#red)" stroke="#2a0303" stroke-width="4"/>
    <circle cx="28" cy="64" r="9" fill="#fff"/><text x="76" y="76" text-anchor="middle" font-family="Cinzel" font-weight="700" font-size="29" fill="#fff">LIVE</text>`),
  // Onigiri (boule de riz)
  onigiri: svg(`<path d="M64 10 C88 10 120 70 116 96 C112 118 16 118 12 96 C8 70 40 10 64 10 Z" fill="#fbfaf5" stroke="#2a2a2a" stroke-width="4"/>
    <rect x="34" y="78" width="60" height="38" rx="6" fill="#16241a" stroke="#0a0a0a" stroke-width="3"/>
    <circle cx="48" cy="62" r="5" fill="#2a2a2a"/><circle cx="80" cy="62" r="5" fill="#2a2a2a"/><path d="M56 70 Q64 76 72 70" stroke="#2a2a2a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <circle cx="40" cy="70" r="6" fill="#ff9cc0" opacity=".7"/><circle cx="88" cy="70" r="6" fill="#ff9cc0" opacity=".7"/>`),
  // Masque oni (démon) stylisé
  oni: svg(`<path d="M22 34 L14 6 L40 26 Z M106 34 L114 6 L88 26 Z" fill="url(#gold)" stroke="#5a3a08" stroke-width="3"/>
    <path d="M18 40 Q64 10 110 40 L104 96 Q64 126 24 96 Z" fill="url(#red)" stroke="#2a0303" stroke-width="4"/>
    <path d="M30 54 L54 62 L32 70 Z M98 54 L74 62 L96 70 Z" fill="url(#gold)"/>
    <path d="M38 88 Q64 104 90 88 L84 100 Q64 112 44 100 Z" fill="#fff" stroke="#2a0303" stroke-width="2"/><path d="M44 90 L48 100 M84 90 L80 100" stroke="#fff" stroke-width="6"/>`),
};

const out = path.join(__dirname, '..', 'assets', 'emojis');
fs.mkdirSync(out, { recursive: true });
for (const [name, src] of Object.entries(EMOJIS)) {
  const png = new Resvg(src, { fitTo: { mode: 'width', value: 128 }, font: resvgFont() }).render().asPng();
  fs.writeFileSync(path.join(out, `${name}.png`), png);
  console.log(`😀 ${name}.png (${Math.ceil(png.length / 1024)} Ko)`);
}
module.exports = { EMOJIS };
