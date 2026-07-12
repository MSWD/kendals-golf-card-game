# Kendal's Golf, the Card Game Scoring

A tiny, installable **Progressive Web App** for keeping score at the card game
**Golf** (the 9‑hand variant). Built for a table where one shared tablet or phone
gets passed around: 2–8 players, nine hands, lowest cumulative total wins.

No backend, no accounts, no build step. Plain HTML/CSS/JavaScript with all data
stored client‑side in `localStorage`, and it works fully offline once loaded.

> The app **does not** compute your card scores. After each hand every player works
> out their own number (which can be negative — a `2` scores `-2`) and types it in.
> The app handles totals, standings, dealer rotation, tiebreakers, winners, and
> history.

## Features

- **New Group / Select Previous Group** — start fresh or reload a recurring crew.
  Groups are recognised across sessions regardless of seating order.
- **Player setup** — 2–8 players, drag‑to‑reorder or up/down arrows, tap‑to‑assign
  the dealer. Names come from a growing roster or free typing.
- **Hole‑by‑hole scoring** — one hand at a time, negative whole numbers allowed,
  a collapsible running scorecard sorted by the current leader, and autosave after
  every keystroke so a refresh never loses progress.
- **Dealer badge** rotates by one every hole — including tiebreaker holes and across
  a "Continue" into the next round, so the deal moves continuously all sitting.
- **Tiebreakers** — a tie for the lowest total offers up to two tiebreaker holes
  scored among only the tied players; still tied after two → declared co‑winners.
- **History** — every completed round saved (scores, tiebreakers, winners), newest
  first, expandable scorecards, delete with confirmation, plus lifetime per‑player
  stats.
- **Backup / Restore** — export your roster, history, and/or in‑progress round to a
  single JSON file, and import it back (e.g. to move to a new device or recover after
  clearing site data). Imports **merge** with what's already stored and every field is
  validated, so a hand‑edited file can't corrupt the app — see below.
- **Installable & offline** — manifest + service worker + icons; add to your home
  screen and it launches standalone.

## Backup / Restore

Reach it from **Home → Backup / Restore**.

- **Export** — tick the datasets you want (roster / history / active round; empty ones
  are disabled) and download one combined bundle:
  `{ "app": "golf-scoring", "schemaVersion": 1, "exportedAt": …, "datasets": { … } }`.
- **Import** — choose a bundle file. Each dataset is validated **independently**; the
  screen shows what's valid and lists anything skipped with a reason. Importing then
  **merges**: the roster is unioned (case‑insensitive), history is appended and
  de‑duped by round `id`, and an in‑progress round is replaced (with a confirm).
- **Safety** — the importer checks every field (player counts, score shapes, winners,
  tiebreaker bounds, name characters) and **recomputes derived fields** (`totals`,
  `groupKey`, `groupLabel`) instead of trusting the file, so malformed or edited data
  is skipped rather than crashing the app. Everything stays on your device — no upload.

## Colour theme

A cohesive golf‑course palette — fairway green `#1B4332`, turf `#52796F`, sand
`#E8DCC4`, sky `#8FBCBB`, cream `#FAF7F0`, warm gold `#C9A227`, near‑black‑green
ink `#1C2B1F` — applied across the UI, the manifest theme/splash colours, and the
app icons.

## Repo layout

```
public/                 ← everything that gets published (deployed as‑is)
  index.html
  styles.css
  app.js
  sw.js                 ← service worker (offline app shell)
  manifest.json
  icons/                ← generated PWA icons (192, 512, maskable, apple‑touch)
  CNAME                 ← (add once, holds the custom domain — see below)
scripts/gen-icons.js    ← regenerates the PWA icons from an SVG (needs Playwright)
prompts/                ← test-scenarios.md: catalog of verified behaviors (see Testing)
.github/workflows/deploy.yml
```

The app mark is two playing cards — **King of Hearts + Ace of Clubs**, each with a
golf flag on a putting green — shown inline in the header and rendered to the PWA
icon PNGs. Regenerate the icons from the SVG source in `scripts/gen-icons.js` with
Playwright's Chromium (dev‑only tooling, not an app dependency):

```sh
npm i -D playwright && npx playwright install chromium
node scripts/gen-icons.js
# or, if Chromium is elsewhere: PW_CHROMIUM=/path/to/chrome node scripts/gen-icons.js
```

## Running locally

It's a static site — serve the `public/` folder over HTTP (service workers need a
real origin, not `file://`):

```sh
cd public
python3 -m http.server 8000
# then open http://localhost:8000
```

## Testing

There is no committed test framework yet (the app is intentionally dependency‑free).
Behaviors are verified by hand in a headless browser during development, and every
scenario that's been checked is catalogued in
[`prompts/test-scenarios.md`](prompts/test-scenarios.md) — game flow, tiebreakers,
history, persistence, the security/CSP hardening, and the Backup/Restore round‑trip,
merge, and malformed‑input handling. That file doubles as a ready‑made spec/prompt for
building an automated suite later (it suggests `node:test` for the pure logic and
Playwright for UI flows). Keep it updated as new behavior is added.

## Release / CI‑CD flow

Deployment is a **deliberate, versioned action**: the site publishes only when you
publish a **GitHub Release**, not on every push to `main`.

1. **One‑time setup:** in the repo, go to **Settings → Pages → Source** and choose
   **"GitHub Actions"** (not "Deploy from a branch").
2. **Bump the service‑worker version:** edit `VERSION` at the top of
   `public/sw.js` to match the release tag (e.g. `v1.1.0` → `"1.1.0"`). This
   forces the browser to install the new service worker and evict the previous
   offline cache, so returning users aren't served a stale bundle. (If you'd
   rather not do this by hand, inject the tag into that line from the workflow.)
3. **To ship a version:** from the repo's **Releases** page, tag and publish a
   release (e.g. `v1.0.0`, then `v1.1.0`, …). Publishing fires
   `.github/workflows/deploy.yml`, which uploads `public/` to GitHub Pages.
4. **Manual re‑deploy:** the workflow also supports **"Run workflow"**
   (`workflow_dispatch`) if you need to redeploy without cutting a new release.

Pushes to `main` on their own do **not** deploy.

## Custom domain (Cloudflare DNS)

1. Add a `CNAME` file inside **`public/`** containing just the domain (no protocol,
   no trailing slash), e.g.:

   ```
   golf.yourdomain.com
   ```

   Because deploys go through Actions rather than a branch, this file must live in
   the published folder so it survives every deploy — otherwise GitHub forgets the
   domain.
2. Set the same domain once under **Settings → Pages → Custom domain**, and tick
   **Enforce HTTPS** once the certificate shows as issued.
3. Cloudflare DNS records:
   - **Subdomain** (`golf.yourdomain.com`): a `CNAME` record → `<your-username>.github.io`.
   - **Apex/root** (`yourdomain.com`): `A` records → `185.199.108.153`,
     `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; plus `AAAA` records →
     `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`,
     `2606:50c0:8003::153`.
   - **Gotcha:** set the record to **"DNS only"** (grey cloud) at first so GitHub can
     verify the domain and issue its Let's Encrypt certificate — Cloudflare's proxy
     (orange cloud) can block verification. Once HTTPS is active on GitHub, you can
     re‑enable proxying. Either way, set Cloudflare's **SSL/TLS mode to "Full"** (not
     "Flexible") to avoid redirect loops against GitHub's HTTPS enforcement.

## Add to Home Screen

**iPad / iPhone — Safari**

1. Open the site in **Safari** (Add to Home Screen isn't offered in Chrome on iOS).
2. Tap the **Share** button (the square with an up‑arrow).
3. Scroll down and tap **"Add to Home Screen."**
4. Confirm the name (**Golf Scoring**) and tap **Add**. Launch it from the new icon
   and it opens full‑screen, no browser chrome.

**Android — Chrome**

1. Open the site in **Chrome**.
2. Tap the **⋮** menu (top‑right).
3. Tap **"Add to Home screen"** (or **"Install app"** if offered).
4. Confirm, and launch it from the home‑screen icon.

After the first load the app is cached and works offline — handy for a course with
no signal.

## Data & privacy

Everything lives in your browser's `localStorage` on the one device:

- `golf:roster` — previously used player names for quick‑select.
- `golf:activeRound` — the in‑progress round (survives refresh until finished or reset).
- `golf:history` — completed rounds (kept until you delete them).

No data ever leaves the device. Clearing the browser's site data erases it.
