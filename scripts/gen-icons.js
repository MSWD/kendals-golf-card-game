/* Generates the app's PWA icons: two playing cards (King of Hearts + Ace of
 * Clubs) whose centers show a golf flag on a putting green, on a fairway-green
 * field — matching the golf-course palette.
 *
 * The same card artwork is embedded inline in the header of public/index.html
 * (without the background); this script is the source of truth for the PNGs.
 *
 * Requires Playwright's Chromium to rasterize the SVG (dev-only tooling — not an
 * app runtime dependency):
 *     npm i -D playwright && npx playwright install chromium
 *     node scripts/gen-icons.js
 * If Chromium lives elsewhere, point at it with PW_CHROMIUM=/path/to/chrome.
 *
 * Produces public/icons/{icon-192,icon-512,icon-maskable-512,apple-touch-icon}.png
 */
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");

const OUT = path.join(__dirname, "..", "public", "icons");
fs.mkdirSync(OUT, { recursive: true });

const RED = "#cf2e2e", BLACK = "#1c2b1f", CARD = "#faf7f0", EDGE = "#c9b997";

// Shared symbol defs (heart, club, golf green+flag) and the two fanned cards.
// Also imported conceptually by the inline header SVG in index.html.
const DEFS = `
  <symbol id="heart" viewBox="0 0 24 24"><path d="M12 21.35 C12 21.35 3 14.6 3 8.8 A4.7 4.7 0 0 1 12 6.3 A4.7 4.7 0 0 1 21 8.8 C21 14.6 12 21.35 12 21.35 Z"/></symbol>
  <symbol id="club" viewBox="0 0 24 24"><circle cx="12" cy="7" r="3.7"/><circle cx="7.7" cy="13.4" r="3.7"/><circle cx="16.3" cy="13.4" r="3.7"/><path d="M12 11.5 C12 15.5 11.2 18.8 9.2 21.2 H14.8 C12.8 18.8 12 15.5 12 11.5 Z"/></symbol>
  <symbol id="green" viewBox="0 0 100 100">
    <ellipse cx="50" cy="74" rx="42" ry="15" fill="#5f8f56"/>
    <ellipse cx="57" cy="72" rx="5.4" ry="2.5" fill="#16241a"/>
    <rect x="55" y="24" width="3" height="49" rx="1.5" fill="#22322b"/>
    <path d="M58 25 L86 33 L58 41 Z" fill="#cf2e2e"/>
    <circle cx="36" cy="77" r="4" fill="#ffffff" stroke="#cbbf9f" stroke-width="0.8"/>
  </symbol>
  <filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#1c2b1f" flood-opacity="0.28"/></filter>`;

function cardMarkup(cx, cy, rot, rank, color) {
  const suit = color === RED ? "heart" : "club";
  return `
  <g transform="translate(${cx} ${cy}) rotate(${rot})" filter="url(#sh)">
    <rect x="-95" y="-135" width="190" height="270" rx="18" fill="${CARD}" stroke="${EDGE}" stroke-width="3"/>
    <text x="-72" y="-92" font-family="Georgia,serif" font-size="50" font-weight="700" fill="${color}" text-anchor="middle">${rank}</text>
    <use href="#${suit}" x="-86" y="-80" width="28" height="28" fill="${color}"/>
    <use href="#green" x="-58" y="-58" width="116" height="116"/>
    <g transform="rotate(180)"><text x="-72" y="-92" font-family="Georgia,serif" font-size="50" font-weight="700" fill="${color}" text-anchor="middle">${rank}</text><use href="#${suit}" x="-86" y="-80" width="28" height="28" fill="${color}"/></g>
  </g>`;
}

const CARDS = `${cardMarkup(196, 268, -11, "K", RED)}${cardMarkup(320, 250, 11, "A", BLACK)}`;
// Tight crop around the two cards within the 512 art space.
const CARDS_VIEWBOX = "92 106 332 306";

function iconSVG(size, padRatio) {
  const pad = Math.round(size * padRatio);
  const inner = size - pad * 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1B4332"/><stop offset="1" stop-color="#2b5a44"/>
      </linearGradient>
      ${DEFS}
    </defs>
    <rect width="${size}" height="${size}" fill="url(#bg)"/>
    <svg x="${pad}" y="${pad}" width="${inner}" height="${inner}" viewBox="${CARDS_VIEWBOX}" preserveAspectRatio="xMidYMid meet">${CARDS}</svg>
  </svg>`;
}

const TARGETS = [
  { file: "icon-192.png", size: 192, pad: 0.10 },
  { file: "icon-512.png", size: 512, pad: 0.10 },
  { file: "icon-maskable-512.png", size: 512, pad: 0.18 }, // safe-zone padding
  { file: "apple-touch-icon.png", size: 180, pad: 0.10 }
];

(async () => {
  const browser = await chromium.launch(
    process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}
  );
  const ctx = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const t of TARGETS) {
    await page.setViewportSize({ width: t.size, height: t.size });
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><body style="margin:0">${iconSVG(t.size, t.pad)}</body>`,
      { waitUntil: "networkidle" }
    );
    await page.locator("svg").first().screenshot({ path: path.join(OUT, t.file) });
    console.log("wrote", t.file, t.size + "x" + t.size);
  }
  await browser.close();
  console.log("done");
})();
