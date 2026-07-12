# Test Scenarios — Golf, the Card Game Scoring

**Purpose.** This is a system-prompt-style catalog of every behavior that has been
manually verified (in headless Chromium) while building the app. There is **no
committed test framework yet** — the project is intentionally zero-dependency. Use
this document as the specification for building a real automated suite later.

## How to use this (prompt for a future session)

> Given the static app in `public/` (`index.html`, `app.js`, `styles.css`, `sw.js`,
> `manifest.json`), implement automated tests covering the scenarios below.
> Constraints & preferences:
> - Keep the runtime **dependency-free**. For pure logic, prefer Node's built-in
>   `node:test` (`node --test`) — no packages to install.
> - The pure, testable logic (scoring/standings, tiebreaker resolution, group hash,
>   score parsing, and especially the **import validators**) currently lives inside
>   the IIFE in `app.js`. To unit-test it, extract that logic into a small
>   `public/data.js` that both the app and Node can load (attach to a global for the
>   browser, `module.exports` for Node), then import it from the tests.
> - For UI/flow coverage, drive a real browser with Playwright (already available in
>   this environment at `/opt/pw-browsers`), serving `public/` over `http://localhost`.
>   Assert **zero `pageerror`** and **zero CSP violations** in every flow.
> Each scenario below should become one or more assertions.

## Data model (what the validators must protect)

- `golf:roster` → `string[]` of names.
- `golf:activeRound` → `{ players[], scores[][9] (int|null), currentHole 1–9, dealerIndex,
  startedAt, phase (scoring|endeval|tiebreaker|resolved), tiebreakerHoles[], winners (null|[]),
  historyId? }`.
- `golf:history` → `[{ id, date, players[], scores[][9], totals[], winners[], groupKey,
  groupLabel, tiebreakerHoles? }]`.
- Names must never contain `"` `,` `\` (they'd break the quoted-CSV group hash) — enforced by
  `validateName`.

## Scenarios verified to date

### Core game flow
- [ ] Home offers **New Group** and **Select Previous Group**; **History** empty-state when no rounds.
- [ ] Player Setup: add/reorder (drag + arrows) 2–8 players; roster quick-pick chips; manual dealer assignment.
- [ ] Name field rejects `"`, `,`, `\` with a clear inline message; accepts normal names.
- [ ] 9-hole scoring: one hole at a time; **negative** whole numbers accepted and totaled correctly.
- [ ] Next/Finish button stays disabled until every player's score for the hole is entered (live).
- [ ] Dealer badge rotates by one every hole, and continuously across a **Continue** into the next round.
- [ ] Running scorecard is sorted by current leader (lowest total).
- [ ] Autosave after each keystroke: a mid-round **refresh restores** entered scores and screen.

### Tiebreakers & end of round
- [ ] Outright lowest total → that player declared winner; saved to history with `winners:[name]`.
- [ ] Tie for lowest → offer up to **2 tiebreaker holes** scored among only the tied players.
- [ ] Unique low in a tiebreaker → winner; still tied after 2 → **co-winners** (`winners.length ≥ 2`).
- [ ] **Call It a Tie** resolves immediately to co-winners, no tiebreaker holes recorded.
- [ ] History entry records `tiebreakerHoles`, `winners`, and computed `groupKey`/`groupLabel`.
- [ ] **Continue** keeps players/order, clears scores only; **Reset Player Board** clears everything to Home.

### History
- [ ] Rounds listed newest-first; expandable full scorecard incl. tiebreaker holes.
- [ ] Delete a round with a confirm step.
- [ ] Lifetime per-player stats (rounds, wins, best).

### Group identity
- [ ] `groupKey` is order-independent (FNV-1a over the quoted-CSV of alphabetically sorted names).
- [ ] Reordering players keeps the same group; adding/removing a player creates a new one.
- [ ] "Select Previous Group" lists groups most-recently-played first; pre-fills Player Setup editably.

### Security / hardening
- [ ] Strict CSP present (`script-src`/`style-src 'self'`, no `unsafe-inline`); **zero CSP violations** in every flow.
- [ ] A player name containing an XSS payload (e.g. `<img src=x onerror=…>`) renders as **inert text** (roster list, dealer badge) and never executes.
- [ ] Score parsing is strict integer (`^-?\d+$`): `2.7` and `1e3` are rejected, not silently truncated.
- [ ] Service worker registers under the CSP; offline reload serves the app-shell from cache.

### Backup / Restore (export & import)
- [ ] **Export round-trip**: select datasets → download a bundle
  (`{ app:"golf-scoring", schemaVersion:1, exportedAt, datasets:{roster?,history?,activeRound?} }`)
  → clear storage → import that file → all selected datasets restored.
- [ ] Export checkboxes reflect data presence; empty datasets are disabled/unchecked; "Export Selected"
  disabled with none checked; the **blob download works under the strict CSP** (no violation).
- [ ] **Merge** semantics: roster = case-insensitive union; history = append, **deduped by `id`**;
  active round replaces (with an extra confirm when a round is in progress).
- [ ] **Self-heal**: on import, `totals` are recomputed from `scores` and `groupKey`/`groupLabel`
  from `players` — wrong values in the file are corrected, not trusted.
- [ ] **Malformed input never crashes** (0 `pageerror`) and is reported:
  - non-JSON text → "Not a valid JSON file."
  - wrong `app` / unknown `schemaVersion` → whole file rejected with a message.
  - history entry with <2 players, bad `scores` shape, or a winner not among players → that entry
    skipped with a reason; **valid siblings still import**.
  - roster names with disallowed chars or non-strings → skipped; valid names still import.
  - Import button stays disabled when nothing valid is importable; existing data untouched on rejection.

## Keeping this current
Add a checklist item here whenever a new behavior is verified, so the future test suite
stays a faithful mirror of what the app is expected to do.
