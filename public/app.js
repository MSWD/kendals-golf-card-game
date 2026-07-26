/* ================================================================
 * Golf, the Card Game Scoring
 * Vanilla JS PWA — no framework, no backend. State in localStorage.
 * The app never computes card scores; players type them in. It does
 * compute totals, standings, tiebreakers, dealer rotation and winners.
 * ================================================================ */
(function () {
  "use strict";

  var HOLES = 9;
  var MIN_PLAYERS = 2;
  var MAX_PLAYERS = 8;
  var MAX_TIEBREAKERS = 2;

  var KEYS = {
    roster: "golf:roster",
    active: "golf:activeRound",
    history: "golf:history"
  };

  /* ---------- storage helpers ---------- */
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      toast("Could not save — storage may be full.");
    }
  }
  function remove(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  function getRoster() { return load(KEYS.roster, []); }
  function getActive() { return load(KEYS.active, null); }
  function getHistory() { return load(KEYS.history, []); }

  function addToRoster(name) {
    var roster = getRoster();
    var exists = roster.some(function (n) {
      return n.toLowerCase() === name.toLowerCase();
    });
    if (!exists) {
      roster.push(name);
      save(KEYS.roster, roster);
    }
  }

  /* ---------- misc utils ---------- */
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  // FNV-1a 32-bit hash → 8-char hex string
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ("00000000" + h.toString(16)).slice(-8);
  }

  // Order-independent identity for a set of player names.
  function groupIdentity(players) {
    var sorted = players.slice().sort(function (a, b) {
      return a.toLowerCase().localeCompare(b.toLowerCase());
    });
    var label = sorted.map(function (n) { return '"' + n + '"'; }).join(",");
    return { groupKey: fnv1a(label), groupLabel: label };
  }

  function formatDate(iso) {
    try {
      var d = new Date(iso);
      return d.toLocaleDateString(undefined, {
        year: "numeric", month: "short", day: "numeric"
      }) + " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    } catch (e) { return iso; }
  }

  var app = document.getElementById("app");

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  /* ---------- name validation ---------- */
  // Reject quotes, commas, backslashes (break the quoting scheme); keep the
  // rest generous. Returns an error string, or "" when valid.
  function validateName(name) {
    var trimmed = name.trim();
    if (!trimmed) return "Please enter a name.";
    if (/["]/.test(trimmed)) return 'Names can’t contain double quotes (").';
    if (/[,]/.test(trimmed)) return "Names can’t contain commas (,).";
    if (/[\\]/.test(trimmed)) return "Names can’t contain backslashes (\\).";
    return "";
  }

  /* ================================================================
   * Scoring / standings logic
   * ================================================================ */

  // Cumulative total across all 9 holes for a player row (nulls = 0).
  function totalOf(scoreRow) {
    return scoreRow.reduce(function (sum, v) {
      return sum + (typeof v === "number" ? v : 0);
    }, 0);
  }

  function allHolesEntered(round) {
    return round.scores.every(function (row) {
      return row.every(function (v) { return typeof v === "number"; });
    });
  }

  // Given a set of "eligible" player indices and a score-getter, return the
  // indices tied for the lowest score. { winners:[idx...], low:number }
  function lowestAmong(indices, scoreFn) {
    var low = Infinity;
    indices.forEach(function (i) {
      var s = scoreFn(i);
      if (s < low) low = s;
    });
    var winners = indices.filter(function (i) { return scoreFn(i) === low; });
    return { winners: winners, low: low };
  }

  /* ================================================================
   * Active round lifecycle
   * ================================================================ */

  function newActiveRound(players, dealerIndex) {
    var scores = players.map(function () {
      return new Array(HOLES).fill(null);
    });
    return {
      players: players.slice(),
      scores: scores,
      currentHole: 1,          // 1..9 during regular play
      dealerIndex: dealerIndex || 0,
      startedAt: new Date().toISOString(),
      // extended (persistence for tiebreaker / resolution phases):
      phase: "scoring",        // scoring | endeval | tiebreaker | resolved
      tiebreakerHoles: [],     // [{ eligiblePlayers:[names], scores:{name:n} }]
      winners: null            // [names] once resolved
    };
  }

  function saveActive(round) { save(KEYS.active, round); }

  function rotateDealer(round, dir) {
    var n = round.players.length;
    round.dealerIndex = ((round.dealerIndex + dir) % n + n) % n;
  }

  /* ================================================================
   * Screen router
   * ================================================================ */
  var screen = { name: "home", data: {} };

  function go(name, data) {
    screen = { name: name, data: data || {} };
    render();
  }

  function render() {
    app.innerHTML = "";
    var fn = SCREENS[screen.name] || SCREENS.home;
    fn(screen.data);
    window.scrollTo(0, 0);
  }

  function el(tag, opts, children) {
    var node = document.createElement(tag);
    opts = opts || {};
    Object.keys(opts).forEach(function (k) {
      if (k === "class") node.className = opts[k];
      else if (k === "text") node.textContent = opts[k];
      else if (k === "onclick") node.addEventListener("click", opts[k]);
      else if (k === "oninput") node.addEventListener("input", opts[k]);
      else if (k === "onchange") node.addEventListener("change", opts[k]);
      else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), opts[k]);
      else if (opts[k] == null || opts[k] === false) { /* skip absent attrs */ }
      else node.setAttribute(k, opts[k] === true ? "" : opts[k]);
    });
    (children || []).forEach(function (c) {
      if (c == null) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function backLink(label, handler) {
    return el("button", { class: "back-link", type: "button", onclick: handler },
      ["← " + (label || "Back")]);
  }

  // Build an <svg> referencing the shared #cardsMark sprite (defined in index.html)
  // so the header and hero share one copy of the artwork. SVG needs createElementNS.
  function cardsMarkSvg(cls) {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", cls);
    svg.setAttribute("viewBox", "88 104 344 312");
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS(NS, "use");
    use.setAttribute("href", "#cardsMark");
    svg.appendChild(use);
    return svg;
  }

  var SCREENS = {};

  /* ---------------- HOME ---------------- */
  SCREENS.home = function () {
    var active = getActive();
    var wrap = el("div");

    wrap.appendChild(el("div", { class: "home-hero" }, [
      cardsMarkSvg("hero-cards"),
      el("h2", { text: "Golf, the Card Game Scoring" }),
      el("p", { class: "muted", text: "9 hands · lowest total wins" })
    ]));

    var card = el("div", { class: "card" });

    if (active) {
      var leaderText = resumeSubtitle(active);
      card.appendChild(el("button", {
        class: "btn btn-primary",
        type: "button",
        onclick: function () { go(resumeScreenFor(active)); }
      }, ["▶ Resume Round"]));
      card.appendChild(el("p", { class: "muted center resume-sub", text: leaderText }));
    } else {
      card.appendChild(el("button", {
        class: "btn btn-primary", type: "button",
        onclick: function () { go("setup", { players: [], fromGroup: false }); }
      }, ["➕ New Group"]));
      card.appendChild(el("button", {
        class: "btn btn-fairway", type: "button",
        onclick: function () { go("selectGroup"); }
      }, ["↻ Select Previous Group"]));
    }
    wrap.appendChild(card);

    wrap.appendChild(el("div", { class: "section-links" }, [
      el("button", { class: "btn btn-ghost btn-sm", type: "button",
        onclick: function () { go("history"); } }, ["📖 History"]),
      el("button", { class: "btn btn-ghost btn-sm", type: "button",
        onclick: function () { go("data"); } }, ["🗄 Backup / Restore"])
    ]));

    app.appendChild(wrap);
  };

  function resumeSubtitle(round) {
    if (round.phase === "resolved") return "Round complete — tap to see results";
    var hole = round.phase === "tiebreaker"
      ? "Tiebreaker Hole " + round.tiebreakerHoles.length
      : "Hole " + round.currentHole + " of " + HOLES;
    return round.players.join(", ") + " — " + hole;
  }

  function resumeScreenFor(round) {
    if (round.phase === "resolved") return "endRound";
    if (round.phase === "endeval") return "endRound";
    return "scoring";
  }

  /* ---------------- SELECT PREVIOUS GROUP ---------------- */
  SCREENS.selectGroup = function () {
    var wrap = el("div");
    wrap.appendChild(backLink("Home", function () { go("home"); }));
    wrap.appendChild(el("h2", { text: "Select Previous Group" }));

    var groups = derivePreviousGroups();

    if (!groups.length) {
      wrap.appendChild(el("div", { class: "card empty-state" }, [
        el("div", { class: "big", text: "⛳" }),
        el("p", { text: "No previous groups yet." }),
        el("p", { class: "muted", text: "Start a New Group and it will show up here." })
      ]));
      app.appendChild(wrap);
      return;
    }

    groups.forEach(function (g) {
      var card = el("button", {
        class: "history-summary group-card", type: "button",
        onclick: function () {
          go("setup", { players: g.players.slice(), fromGroup: true });
        }
      }, [
        el("span", { class: "h-players", text: g.players.join(", ") }),
        el("span", { class: "h-date", text: "Last played " + formatDate(g.date) })
      ]);
      wrap.appendChild(card);
    });

    app.appendChild(wrap);
  };

  // Group history by groupKey; for each, most-recent date + that round's
  // player order. Sorted by date desc.
  function derivePreviousGroups() {
    var history = getHistory();
    var byKey = {};
    history.forEach(function (r) {
      var key = r.groupKey || groupIdentity(r.players).groupKey;
      var existing = byKey[key];
      if (!existing || new Date(r.date) > new Date(existing.date)) {
        byKey[key] = { key: key, date: r.date, players: r.players };
      }
    });
    return Object.keys(byKey).map(function (k) { return byKey[k]; })
      .sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
  }

  /* ---------------- PLAYER SETUP ---------------- */
  // setupState lives across re-renders of the setup screen.
  var setupState = null;

  SCREENS.setup = function (data) {
    if (!setupState || !data._keep) {
      setupState = {
        players: (data.players || []).slice(0, MAX_PLAYERS),
        dealerIndex: 0,
        error: ""
      };
    }
    data._keep = false;

    var wrap = el("div");
    wrap.appendChild(backLink("Home", function () { setupState = null; go("home"); }));
    wrap.appendChild(el("h2", { text: "Player Setup" }));
    wrap.appendChild(el("p", { class: "muted",
      text: "2–8 players. Drag or use the arrows to set the order. Tap a name to make them the dealer." }));

    // Current players list
    var listCard = el("div", { class: "card" });
    var ul = el("ul", { class: "player-list" });

    setupState.players.forEach(function (name, idx) {
      var isDealer = idx === setupState.dealerIndex;
      var row = el("li", {
        class: "player-row", draggable: "true", "data-idx": String(idx)
      }, [
        el("span", { class: "drag-handle", text: "≡", title: "Drag to reorder" }),
        el("span", { class: "player-name", text: name }),
        isDealer
          ? el("span", { class: "dealer-badge", text: "Dealer" })
          : el("button", { class: "set-dealer", type: "button",
              onclick: function () { setupState.dealerIndex = idx; rerenderSetup(); } }, ["Set dealer"]),
        el("div", { class: "reorder-btns" }, [
          el("button", { type: "button", title: "Move up",
            onclick: function () { moveSetup(idx, -1); } }, ["▲"]),
          el("button", { type: "button", title: "Move down",
            onclick: function () { moveSetup(idx, 1); } }, ["▼"])
        ]),
        el("button", { class: "icon-btn remove", type: "button", title: "Remove",
          onclick: function () { removeSetupPlayer(idx); } }, ["✖"])
      ]);
      attachDragHandlers(row);
      ul.appendChild(row);
    });

    if (!setupState.players.length) {
      listCard.appendChild(el("p", { class: "muted center", text: "No players yet — add some below." }));
    }
    listCard.appendChild(ul);
    wrap.appendChild(listCard);

    // Add new player
    var addCard = el("div", { class: "card" });
    addCard.appendChild(el("label", { class: "form-label", text: "Add a player" }));
    var input = el("input", { type: "text", placeholder: "Type a name…",
      maxlength: "40", autocomplete: "off", "aria-label": "New player name" });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); tryAddPlayer(input.value); }
    });
    var addRow = el("div", { class: "inline-add" }, [
      input,
      el("button", { class: "btn btn-fairway", type: "button",
        onclick: function () { tryAddPlayer(input.value); } }, ["Add"])
    ]);
    addCard.appendChild(addRow);
    addCard.appendChild(el("div", { class: "error-msg", id: "setupError", text: setupState.error }));

    // Roster quick-pick
    var roster = getRoster();
    if (roster.length) {
      addCard.appendChild(el("p", { class: "muted quick-add-label", text: "Quick add:" }));
      var chips = el("div", { class: "roster-chips" });
      roster.forEach(function (name) {
        var already = setupState.players.some(function (p) { return p.toLowerCase() === name.toLowerCase(); });
        chips.appendChild(el("button", {
          class: "chip", type: "button", disabled: already ? "disabled" : null,
          onclick: function () { tryAddPlayer(name); }
        }, [name]));
      });
      addCard.appendChild(chips);
    }
    wrap.appendChild(addCard);

    // Start
    var canStart = setupState.players.length >= MIN_PLAYERS && setupState.players.length <= MAX_PLAYERS;
    var startBtn = el("button", {
      class: "btn btn-primary", type: "button",
      disabled: canStart ? null : "disabled",
      onclick: startRound
    }, ["Start Round →"]);
    wrap.appendChild(startBtn);
    if (!canStart) {
      wrap.appendChild(el("p", { class: "muted center",
        text: "Add at least " + MIN_PLAYERS + " players to start." }));
    }

    app.appendChild(wrap);

    function tryAddPlayer(raw) {
      var err = validateName(raw);
      if (err) { setupState.error = err; document.getElementById("setupError").textContent = err; return; }
      var name = raw.trim();
      if (setupState.players.length >= MAX_PLAYERS) {
        setupState.error = "Maximum " + MAX_PLAYERS + " players.";
        document.getElementById("setupError").textContent = setupState.error;
        return;
      }
      if (setupState.players.some(function (p) { return p.toLowerCase() === name.toLowerCase(); })) {
        setupState.error = name + " is already in the list.";
        document.getElementById("setupError").textContent = setupState.error;
        return;
      }
      setupState.players.push(name);
      addToRoster(name);
      setupState.error = "";
      rerenderSetup();
      // refocus input after re-render
      var box = app.querySelector('input[type="text"]');
      if (box) box.focus();
    }
  };

  function rerenderSetup() { go("setup", { _keep: true }); }

  function moveSetup(idx, dir) {
    var arr = setupState.players;
    var j = idx + dir;
    if (j < 0 || j >= arr.length) return;
    var tmp = arr[idx]; arr[idx] = arr[j]; arr[j] = tmp;
    // keep dealer pointing at the same person
    if (setupState.dealerIndex === idx) setupState.dealerIndex = j;
    else if (setupState.dealerIndex === j) setupState.dealerIndex = idx;
    rerenderSetup();
  }

  function removeSetupPlayer(idx) {
    setupState.players.splice(idx, 1);
    if (setupState.dealerIndex >= setupState.players.length) {
      setupState.dealerIndex = Math.max(0, setupState.players.length - 1);
    } else if (setupState.dealerIndex > idx) {
      setupState.dealerIndex--;
    }
    rerenderSetup();
  }

  // Drag-and-drop reordering
  var dragSrcIdx = null;
  function attachDragHandlers(row) {
    row.addEventListener("dragstart", function (e) {
      dragSrcIdx = parseInt(row.getAttribute("data-idx"), 10);
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", String(dragSrcIdx)); } catch (x) {}
    });
    row.addEventListener("dragend", function () {
      row.classList.remove("dragging");
      Array.prototype.forEach.call(app.querySelectorAll(".drag-over"),
        function (n) { n.classList.remove("drag-over"); });
    });
    row.addEventListener("dragover", function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      row.classList.add("drag-over");
    });
    row.addEventListener("dragleave", function () { row.classList.remove("drag-over"); });
    row.addEventListener("drop", function (e) {
      e.preventDefault();
      row.classList.remove("drag-over");
      var target = parseInt(row.getAttribute("data-idx"), 10);
      if (dragSrcIdx == null || dragSrcIdx === target) return;
      reorderSetup(dragSrcIdx, target);
      dragSrcIdx = null;
    });
  }

  function reorderSetup(from, to) {
    var arr = setupState.players;
    var moved = arr.splice(from, 1)[0];
    arr.splice(to, 0, moved);
    // track dealer through the move
    var d = setupState.dealerIndex;
    if (d === from) d = to;
    else {
      if (from < d) d--;
      if (to <= d) d++;
    }
    setupState.dealerIndex = d;
    rerenderSetup();
  }

  function startRound() {
    var players = setupState.players.slice();
    if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) return;
    var round = newActiveRound(players, setupState.dealerIndex);
    saveActive(round);
    setupState = null;
    go("scoring");
  }

  /* ---------------- EDIT LINEUP (hole 1, before any scores) ---------------- */
  // True only when the round hasn't really begun — hole 1, regular phase, and no
  // scores entered anywhere. That's when reorder/re-deal is safe (no data loss).
  function roundNotStarted(round) {
    return round.phase === "scoring" && round.currentHole === 1 &&
      round.scores.every(function (row) {
        return row.every(function (v) { return v === null; });
      });
  }

  var lineupState = null;

  SCREENS.lineup = function (data) {
    var round = getActive();
    if (!round || !roundNotStarted(round)) { lineupState = null; go(round ? "scoring" : "home"); return; }
    if (!lineupState || !data._keep) {
      lineupState = { players: round.players.slice(), dealerIndex: round.dealerIndex };
    }
    data._keep = false;

    var wrap = el("div");
    wrap.appendChild(backLink("Back", function () { lineupState = null; go("scoring"); }));
    wrap.appendChild(el("h2", { text: "Edit Lineup & Dealer" }));
    wrap.appendChild(el("p", { class: "muted",
      text: "Reorder the players and choose the starting dealer for this round. No scores are entered yet, so this is safe to change." }));

    var listCard = el("div", { class: "card" });
    var ul = el("ul", { class: "player-list" });
    lineupState.players.forEach(function (name, idx) {
      var isDealer = idx === lineupState.dealerIndex;
      ul.appendChild(el("li", { class: "player-row" }, [
        el("span", { class: "player-name", text: name }),
        isDealer
          ? el("span", { class: "dealer-badge", text: "Dealer" })
          : el("button", { class: "set-dealer", type: "button",
              onclick: function () { lineupState.dealerIndex = idx; rerenderLineup(); } }, ["Set dealer"]),
        el("div", { class: "reorder-btns" }, [
          el("button", { type: "button", title: "Move up",
            onclick: function () { moveLineup(idx, -1); } }, ["▲"]),
          el("button", { type: "button", title: "Move down",
            onclick: function () { moveLineup(idx, 1); } }, ["▼"])
        ])
      ]));
    });
    listCard.appendChild(ul);
    wrap.appendChild(listCard);

    wrap.appendChild(el("button", { class: "btn btn-primary", type: "button",
      onclick: applyLineup }, ["Done →"]));

    app.appendChild(wrap);
  };

  function rerenderLineup() { go("lineup", { _keep: true }); }

  function moveLineup(idx, dir) {
    var arr = lineupState.players;
    var j = idx + dir;
    if (j < 0 || j >= arr.length) return;
    var tmp = arr[idx]; arr[idx] = arr[j]; arr[j] = tmp;
    if (lineupState.dealerIndex === idx) lineupState.dealerIndex = j;
    else if (lineupState.dealerIndex === j) lineupState.dealerIndex = idx;
    rerenderLineup();
  }

  function applyLineup() {
    var round = getActive();
    if (!round || !roundNotStarted(round)) { lineupState = null; go(round ? "scoring" : "home"); return; }
    round.players = lineupState.players.slice();
    round.dealerIndex = lineupState.dealerIndex;
    // Scores were all empty; rebuild fresh null rows aligned to the new order.
    round.scores = round.players.map(function () { return new Array(HOLES).fill(null); });
    saveActive(round);
    lineupState = null;
    go("scoring");
  }

  /* ---------------- SCORING ---------------- */
  var scorecardOpen = false;

  SCREENS.scoring = function () {
    var round = getActive();
    if (!round) { go("home"); return; }
    if (round.phase === "resolved" || round.phase === "endeval") { go("endRound"); return; }

    if (round.phase === "tiebreaker") { renderTiebreakerScoring(round); return; }

    var wrap = el("div");

    // Header: hole number + dealer
    wrap.appendChild(el("div", { class: "hole-header" }, [
      el("span", { class: "hole-title", text: "Hole " + round.currentHole + " of " + HOLES }),
      el("span", { class: "dealer-line" }, [
        "Dealer: ",
        el("span", { class: "dealer-badge", text: round.players[round.dealerIndex] })
      ])
    ]));

    // Before the round starts, allow reordering players / changing the dealer.
    if (roundNotStarted(round)) {
      wrap.appendChild(el("div", { id: "lineupCta", class: "lineup-cta" }, [
        el("button", { class: "btn btn-ghost btn-sm", type: "button",
          onclick: function () { go("lineup"); } }, ["⚙ Edit lineup & dealer"])
      ]));
    }

    // Score inputs for this hole
    var holeIdx = round.currentHole - 1;
    var inputsCard = el("div", { class: "card" });
    round.players.forEach(function (name, pIdx) {
      var val = round.scores[pIdx][holeIdx];
      var input = el("input", {
        type: "number", inputmode: "numeric", step: "1",
        placeholder: "–", "aria-label": "Score for " + name,
        value: (val == null ? "" : String(val))
      });
      input.addEventListener("input", function () {
        setScore(round, pIdx, holeIdx, input.value);
      });
      input.addEventListener("blur", function () {
        setScore(round, pIdx, holeIdx, input.value);
        input.value = round.scores[pIdx][holeIdx] == null ? "" : String(round.scores[pIdx][holeIdx]);
      });
      inputsCard.appendChild(el("div", { class: "score-input-row" }, [
        el("span", { class: "who" }, [
          name,
          pIdx === round.dealerIndex ? el("span", { class: "dealer-badge", text: "D" }) : null
        ]),
        input
      ]));
    });
    wrap.appendChild(inputsCard);

    // Nav buttons
    var thisHoleComplete = round.players.every(function (_, pIdx) {
      return typeof round.scores[pIdx][holeIdx] === "number";
    });

    var nav = el("div", { class: "nav-btns" });
    nav.appendChild(el("button", {
      class: "btn btn-ghost", type: "button",
      disabled: round.currentHole === 1 ? "disabled" : null,
      onclick: function () { prevHole(round); }
    }, ["← Back"]));

    if (round.currentHole < HOLES) {
      nav.appendChild(el("button", {
        id: "navForward", class: "btn btn-fairway", type: "button",
        disabled: thisHoleComplete ? null : "disabled",
        onclick: function () { nextHole(round); }
      }, ["Next →"]));
    } else {
      nav.appendChild(el("button", {
        id: "navForward", class: "btn btn-primary", type: "button",
        disabled: allHolesEntered(round) ? null : "disabled",
        onclick: function () { finishRegulation(round); }
      }, ["Finish Round →"]));
    }
    wrap.appendChild(nav);
    wrap.appendChild(el("p", {
      id: "navHint", class: thisHoleComplete ? "muted center hidden" : "muted center",
      text: "Enter every player’s score to continue."
    }));

    // Collapsible scorecard
    wrap.appendChild(buildScorecard(round, round.currentHole));

    app.appendChild(wrap);
  };

  // Parse a score field to a whole number, or null. Strict on purpose: only an
  // optional leading minus followed by digits is accepted, so decimals ("2.7")
  // and exponent notation ("1e3", which <input type=number> otherwise reads as
  // 1000) are rejected outright rather than silently truncated to a surprising
  // value. Blank / lone-minus / en-dash all clear the cell.
  function parseScore(rawValue) {
    var v = String(rawValue).trim();
    return /^-?\d+$/.test(v) ? parseInt(v, 10) : null;
  }

  function setScore(round, pIdx, holeIdx, rawValue) {
    round.scores[pIdx][holeIdx] = parseScore(rawValue);
    saveActive(round);
    updateScorecardLive(round);
    updateScoringNav(round);
  }

  // Enable/disable the forward button live as scores are typed (no re-render,
  // so input focus is preserved).
  function updateScoringNav(round) {
    var btn = document.getElementById("navForward");
    if (!btn) return;
    var holeIdx = round.currentHole - 1;
    var thisHoleComplete = round.players.every(function (_, pIdx) {
      return typeof round.scores[pIdx][holeIdx] === "number";
    });
    var ready = round.currentHole < HOLES ? thisHoleComplete : allHolesEntered(round);
    btn.disabled = !ready;
    var hint = document.getElementById("navHint");
    if (hint) hint.classList.toggle("hidden", thisHoleComplete);
    // Once a score is typed, the round has "started" — hide the lineup editor.
    var cta = document.getElementById("lineupCta");
    if (cta) cta.classList.toggle("hidden", !roundNotStarted(round));
  }

  function nextHole(round) {
    round.currentHole++;
    rotateDealer(round, 1);
    saveActive(round);
    go("scoring");
  }
  function prevHole(round) {
    round.currentHole--;
    rotateDealer(round, -1);
    saveActive(round);
    go("scoring");
  }

  function finishRegulation(round) {
    round.phase = "endeval";
    saveActive(round);
    go("endRound");
  }

  /* ---------------- SCORECARD (shared) ---------------- */
  function buildScorecard(round, highlightHole) {
    var container = el("div");
    var toggle = el("button", {
      class: "scorecard-toggle", type: "button",
      onclick: function () {
        scorecardOpen = !scorecardOpen;
        var body = document.getElementById("scorecardBody");
        if (body) body.style.display = scorecardOpen ? "block" : "none";
        var chev = document.getElementById("scChevron");
        if (chev) chev.textContent = scorecardOpen ? "▲" : "▼";
      }
    }, [
      el("span", { text: "Running Scorecard" }),
      el("span", { id: "scChevron", text: scorecardOpen ? "▲" : "▼" })
    ]);
    container.appendChild(toggle);

    var body = el("div", { id: "scorecardBody" });
    body.style.display = scorecardOpen ? "block" : "none";
    body.appendChild(renderScorecardTable(round, highlightHole));
    container.appendChild(body);
    return container;
  }

  function renderScorecardTable(round, highlightHole) {
    var wrap = el("div", { class: "scorecard-wrap" });
    var table = el("table", { class: "scorecard" });

    // Standings order: lowest total first
    var order = round.players.map(function (_, i) { return i; }).sort(function (a, b) {
      return totalOf(round.scores[a]) - totalOf(round.scores[b]);
    });
    var lowTotal = order.length ? totalOf(round.scores[order[0]]) : 0;

    // header
    var thead = el("thead");
    var hr = el("tr");
    hr.appendChild(el("th", { class: "player-col", text: "Player" }));
    for (var h = 1; h <= HOLES; h++) {
      hr.appendChild(el("th", { text: String(h), class: (h === highlightHole ? "cur-hole" : "") }));
    }
    hr.appendChild(el("th", { class: "total-col", text: "Total" }));
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el("tbody");
    order.forEach(function (pIdx) {
      var total = totalOf(round.scores[pIdx]);
      var tr = el("tr", { class: total === lowTotal ? "leader" : "" });
      tr.appendChild(el("td", { class: "player-col" }, [
        (total === lowTotal ? el("span", { class: "leader-star", text: "★ " }) : null),
        round.players[pIdx]
      ]));
      for (var hh = 0; hh < HOLES; hh++) {
        var v = round.scores[pIdx][hh];
        tr.appendChild(el("td", {
          class: (hh + 1 === highlightHole ? "cur-hole" : ""),
          text: (v == null ? "·" : String(v))
        }));
      }
      tr.appendChild(el("td", { class: "total-col", text: String(total) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function updateScorecardLive(round) {
    var body = document.getElementById("scorecardBody");
    if (!body) return;
    var hl = round.phase === "tiebreaker" ? -1 : round.currentHole;
    body.innerHTML = "";
    body.appendChild(renderScorecardTable(round, hl));
  }

  /* ---------------- END OF ROUND / TIEBREAKERS ---------------- */
  SCREENS.endRound = function () {
    var round = getActive();
    if (!round) { go("home"); return; }

    // If already resolved, show results.
    if (round.phase === "resolved") { renderResults(round); return; }

    // Evaluate current standings (regulation OR after a tiebreaker).
    var evalResult = evaluateStandings(round);

    if (evalResult.resolved) {
      resolveRound(round, evalResult.winners);
      renderResults(round);
      return;
    }

    // Tie among evalResult.tied (array of player indices).
    renderTieDecision(round, evalResult);
  };

  // Determine standings. Returns either {resolved:true, winners:[names]} or
  // {resolved:false, tied:[idx...], eligibleNames:[...], canTiebreak:bool}
  function evaluateStandings(round) {
    var tbCount = round.tiebreakerHoles.length;

    if (tbCount === 0) {
      // Regulation: lowest cumulative total across all players.
      var allIdx = round.players.map(function (_, i) { return i; });
      var res = lowestAmong(allIdx, function (i) { return totalOf(round.scores[i]); });
      if (res.winners.length === 1) {
        return { resolved: true, winners: [round.players[res.winners[0]]] };
      }
      return tieResult(round, res.winners, tbCount);
    }

    // A tiebreaker was played: rank only among the last hole's eligible players
    // by that tiebreaker hole's score.
    var lastTb = round.tiebreakerHoles[tbCount - 1];
    var eligibleIdx = lastTb.eligiblePlayers.map(function (nm) {
      return round.players.indexOf(nm);
    });
    var tbRes = lowestAmong(eligibleIdx, function (i) {
      return lastTb.scores[round.players[i]];
    });
    if (tbRes.winners.length === 1) {
      return { resolved: true, winners: [round.players[tbRes.winners[0]]] };
    }
    // Still tied.
    if (tbCount >= MAX_TIEBREAKERS) {
      // Co-winners.
      return {
        resolved: true,
        winners: tbRes.winners.map(function (i) { return round.players[i]; })
      };
    }
    return tieResult(round, tbRes.winners, tbCount);
  }

  function tieResult(round, tiedIdx, tbCount) {
    return {
      resolved: false,
      tied: tiedIdx,
      eligibleNames: tiedIdx.map(function (i) { return round.players[i]; }),
      canTiebreak: tbCount < MAX_TIEBREAKERS
    };
  }

  function renderTieDecision(round, ev) {
    var wrap = el("div");
    wrap.appendChild(el("h2", { text: "It’s a tie!" }));

    var names = ev.eligibleNames.join(" & ");
    var card = el("div", { class: "card center" });
    card.appendChild(el("p", {}, [
      el("strong", { text: names }),
      " are tied for the lowest total."
    ]));

    var totals = ev.eligibleNames.map(function (nm) {
      var idx = round.players.indexOf(nm);
      return nm + ": " + totalOf(round.scores[idx]);
    }).join("  ·  ");
    card.appendChild(el("p", { class: "muted", text: totals }));
    wrap.appendChild(card);

    var actions = el("div", { class: "tie-actions" });
    if (ev.canTiebreak) {
      var which = round.tiebreakerHoles.length + 1;
      actions.appendChild(el("button", {
        class: "btn btn-primary", type: "button",
        onclick: function () { startTiebreaker(round, ev.tied); }
      }, ["⛳ Play Tiebreaker Hole " + which + " of " + MAX_TIEBREAKERS]));
    }
    actions.appendChild(el("button", {
      class: "btn btn-fairway", type: "button",
      onclick: function () {
        // Call it a tie → co-winners among currently tied players.
        resolveRound(round, ev.eligibleNames.slice());
        go("endRound");
      }
    }, ["Call It a Tie"]));
    wrap.appendChild(actions);

    wrap.appendChild(buildScorecard(round, -1));
    app.appendChild(wrap);
  }

  function startTiebreaker(round, tiedIdx) {
    var eligible = tiedIdx.map(function (i) { return round.players[i]; });
    var scores = {};
    eligible.forEach(function (nm) { scores[nm] = null; });
    round.tiebreakerHoles.push({ eligiblePlayers: eligible, scores: scores });
    round.phase = "tiebreaker";
    rotateDealer(round, 1); // dealer rotates into the tiebreaker hole
    saveActive(round);
    go("scoring");
  }

  function renderTiebreakerScoring(round) {
    var tb = round.tiebreakerHoles[round.tiebreakerHoles.length - 1];
    var which = round.tiebreakerHoles.length;
    var wrap = el("div");

    wrap.appendChild(el("div", { class: "hole-header" }, [
      el("span", { class: "hole-title", text: "Tiebreaker Hole " + which + " of " + MAX_TIEBREAKERS }),
      el("span", { class: "dealer-line" }, [
        "Dealer: ",
        el("span", { class: "dealer-badge", text: round.players[round.dealerIndex] })
      ])
    ]));
    wrap.appendChild(el("p", { class: "muted",
      text: "Only the tied players score this hole. Lowest wins." }));

    var card = el("div", { class: "card" });
    tb.eligiblePlayers.forEach(function (name) {
      var val = tb.scores[name];
      var input = el("input", {
        type: "number", inputmode: "numeric", step: "1", placeholder: "–",
        "aria-label": "Tiebreaker score for " + name,
        value: (val == null ? "" : String(val))
      });
      input.addEventListener("input", function () { setTbScore(round, tb, name, input.value); });
      input.addEventListener("blur", function () {
        setTbScore(round, tb, name, input.value);
        input.value = tb.scores[name] == null ? "" : String(tb.scores[name]);
      });
      card.appendChild(el("div", { class: "score-input-row" }, [
        el("span", { class: "who" }, [
          name,
          round.players[round.dealerIndex] === name ? el("span", { class: "dealer-badge", text: "D" }) : null
        ]),
        input
      ]));
    });
    wrap.appendChild(card);

    var complete = tb.eligiblePlayers.every(function (nm) {
      return typeof tb.scores[nm] === "number";
    });
    var nav = el("div", { class: "nav-btns" });
    nav.appendChild(el("button", {
      class: "btn btn-ghost", type: "button",
      onclick: function () { cancelTiebreaker(round); }
    }, ["← Back"]));
    nav.appendChild(el("button", {
      id: "navForward", class: "btn btn-primary", type: "button",
      disabled: complete ? null : "disabled",
      onclick: function () { finishTiebreaker(round); }
    }, ["Score It →"]));
    wrap.appendChild(nav);
    wrap.appendChild(el("p", {
      id: "navHint", class: complete ? "muted center hidden" : "muted center",
      text: "Enter every tied player’s score."
    }));

    wrap.appendChild(buildScorecard(round, -1));
    app.appendChild(wrap);
  }

  function setTbScore(round, tb, name, raw) {
    tb.scores[name] = parseScore(raw);
    saveActive(round);
    var btn = document.getElementById("navForward");
    if (btn) {
      var complete = tb.eligiblePlayers.every(function (nm) {
        return typeof tb.scores[nm] === "number";
      });
      btn.disabled = !complete;
      var hint = document.getElementById("navHint");
      if (hint) hint.classList.toggle("hidden", complete);
    }
  }

  function cancelTiebreaker(round) {
    // Back out of an in-progress tiebreaker hole → return to the tie decision.
    round.tiebreakerHoles.pop();
    rotateDealer(round, -1);
    round.phase = "endeval";
    saveActive(round);
    go("endRound");
  }

  function finishTiebreaker(round) {
    round.phase = "endeval";
    saveActive(round);
    go("endRound"); // re-evaluates standings including this tiebreaker
  }

  /* ---------------- RESOLVE + RESULTS ---------------- */
  function resolveRound(round, winnerNames) {
    round.winners = winnerNames.slice();
    round.phase = "resolved";

    // Save to history exactly once.
    if (!round.historyId) {
      round.historyId = uuid();
      var ident = groupIdentity(round.players);
      var entry = {
        id: round.historyId,
        date: new Date().toISOString(),
        players: round.players.slice(),
        scores: round.scores.map(function (r) { return r.slice(); }),
        totals: round.players.map(function (_, i) { return totalOf(round.scores[i]); }),
        winners: round.winners.slice(),
        groupKey: ident.groupKey,
        groupLabel: ident.groupLabel
      };
      if (round.tiebreakerHoles.length) {
        entry.tiebreakerHoles = round.tiebreakerHoles.map(function (tb) {
          return {
            eligiblePlayers: tb.eligiblePlayers.slice(),
            scores: JSON.parse(JSON.stringify(tb.scores))
          };
        });
      }
      var history = getHistory();
      history.unshift(entry);
      save(KEYS.history, history);
    }
    saveActive(round);
  }

  function renderResults(round) {
    var wrap = el("div");
    var winners = round.winners || [];
    var co = winners.length > 1;

    var banner = el("div", { class: "winner-banner" }, [
      el("div", { class: "trophy", text: "🏆" }),
      el("div", { text: co ? "Co-Winners" : "Winner" }),
      el("div", { class: "winner-names", text: winners.join(" & ") })
    ]);
    wrap.appendChild(banner);

    if (round.tiebreakerHoles.length) {
      wrap.appendChild(el("p", { class: "muted center",
        text: "Decided over " + round.tiebreakerHoles.length +
          " tiebreaker hole" + (round.tiebreakerHoles.length > 1 ? "s" : "") + "." }));
    }

    scorecardOpen = true;
    wrap.appendChild(buildScorecard(round, -1));

    if (round.tiebreakerHoles.length) {
      wrap.appendChild(renderTiebreakerSummary(round.tiebreakerHoles));
    }

    // Continue / Reset
    wrap.appendChild(el("button", {
      class: "btn btn-primary", type: "button", onclick: function () { continueRound(round); }
    }, ["▶ Continue — Same Players, New Round"]));
    wrap.appendChild(el("button", {
      class: "btn btn-ghost", type: "button", onclick: resetPlayerBoard
    }, ["Reset Player Board"]));

    app.appendChild(wrap);
  }

  function renderTiebreakerSummary(tbHoles) {
    var card = el("div", { class: "card" });
    card.appendChild(el("h3", { text: "Tiebreaker Holes" }));
    tbHoles.forEach(function (tb, i) {
      var parts = tb.eligiblePlayers.map(function (nm) { return nm + ": " + tb.scores[nm]; });
      card.appendChild(el("p", { text: "Hole " + (i + 1) + " — " + parts.join(", ") }));
    });
    return card;
  }

  function continueRound(round) {
    // Same players/order, clear scores + tiebreakers, dealer rotation continues.
    var next = newActiveRound(round.players, round.dealerIndex);
    rotateDealer(next, 1); // advancing from last hole into the new round's hole 1
    saveActive(next);
    scorecardOpen = false;
    go("scoring");
  }

  function resetPlayerBoard() {
    remove(KEYS.active);
    scorecardOpen = false;
    go("home");
  }

  /* ---------------- HISTORY ---------------- */
  var expandedHistory = {};

  SCREENS.history = function () {
    var wrap = el("div");
    wrap.appendChild(backLink("Home", function () { go("home"); }));
    wrap.appendChild(el("h2", { text: "History" }));

    var history = getHistory();

    if (!history.length) {
      wrap.appendChild(el("div", { class: "card empty-state" }, [
        el("div", { class: "big", text: "📋" }),
        el("p", { text: "No rounds recorded yet." }),
        el("p", { class: "muted", text: "Finish a round and it’ll be saved here." })
      ]));
      app.appendChild(wrap);
      return;
    }

    // Lifetime stats (stretch goal)
    wrap.appendChild(renderStats(history));

    history.forEach(function (entry) {
      wrap.appendChild(renderHistoryEntry(entry));
    });

    app.appendChild(wrap);
  };

  function renderHistoryEntry(entry) {
    var container = el("div", { class: "history-entry" });
    var open = !!expandedHistory[entry.id];

    var summary = el("button", { class: "history-summary", type: "button",
      onclick: function () { expandedHistory[entry.id] = !open; go("history"); } }, [
      el("span", { class: "h-players", text: entry.players.join(", ") }),
      el("span", { class: "h-winner",
        text: "🏆 " + entry.winners.join(" & ") +
          (entry.winners.length > 1 ? " (co-winners)" : "") }),
      el("span", { class: "h-date", text: formatDate(entry.date) })
    ]);
    container.appendChild(summary);

    if (open) {
      var detail = el("div", { class: "history-detail" });
      detail.appendChild(renderHistoryScorecard(entry));
      if (entry.tiebreakerHoles && entry.tiebreakerHoles.length) {
        detail.appendChild(renderTiebreakerSummary(entry.tiebreakerHoles));
      }
      detail.appendChild(el("button", {
        class: "btn btn-danger", type: "button",
        onclick: function () { confirmDelete(entry); }
      }, ["🗑 Delete This Round"]));
      container.appendChild(detail);
    }
    return container;
  }

  function renderHistoryScorecard(entry) {
    var wrap = el("div", { class: "scorecard-wrap" });
    var table = el("table", { class: "scorecard" });

    var order = entry.players.map(function (_, i) { return i; }).sort(function (a, b) {
      return entry.totals[a] - entry.totals[b];
    });
    var low = Math.min.apply(null, entry.totals);

    var thead = el("thead");
    var hr = el("tr");
    hr.appendChild(el("th", { class: "player-col", text: "Player" }));
    for (var h = 1; h <= HOLES; h++) hr.appendChild(el("th", { text: String(h) }));
    hr.appendChild(el("th", { class: "total-col", text: "Total" }));
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el("tbody");
    order.forEach(function (pIdx) {
      var isWin = entry.winners.indexOf(entry.players[pIdx]) !== -1;
      var tr = el("tr", { class: entry.totals[pIdx] === low ? "leader" : "" });
      tr.appendChild(el("td", { class: "player-col" }, [
        (isWin ? el("span", { class: "leader-star", text: "🏆 " }) : null),
        entry.players[pIdx]
      ]));
      for (var hh = 0; hh < HOLES; hh++) {
        var v = entry.scores[pIdx][hh];
        tr.appendChild(el("td", { text: (v == null ? "·" : String(v)) }));
      }
      tr.appendChild(el("td", { class: "total-col", text: String(entry.totals[pIdx]) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function confirmDelete(entry) {
    if (!window.confirm("Delete this round permanently? This can’t be undone.")) return;
    var history = getHistory().filter(function (e) { return e.id !== entry.id; });
    save(KEYS.history, history);
    delete expandedHistory[entry.id];
    toast("Round deleted.");
    go("history");
  }

  // Lifetime per-player stats (stretch goal)
  function renderStats(history) {
    var stats = {};
    history.forEach(function (entry) {
      entry.players.forEach(function (nm, i) {
        var s = stats[nm] || (stats[nm] = { name: nm, rounds: 0, wins: 0, best: Infinity });
        s.rounds++;
        if (entry.winners.indexOf(nm) !== -1) s.wins++;
        if (entry.totals[i] < s.best) s.best = entry.totals[i];
      });
    });
    var rows = Object.keys(stats).map(function (k) { return stats[k]; })
      .sort(function (a, b) { return b.wins - a.wins || a.name.localeCompare(b.name); });
    if (!rows.length) return el("div");

    var card = el("div", { class: "card" });
    card.appendChild(el("h3", { text: "Lifetime Stats" }));
    var wrap = el("div", { class: "scorecard-wrap" });
    var table = el("table", { class: "stats-table" });
    table.appendChild(el("thead", {}, [el("tr", {}, [
      el("th", { text: "Player" }), el("th", { text: "Rounds" }),
      el("th", { text: "Wins" }), el("th", { text: "Best" })
    ])]));
    var tbody = el("tbody");
    rows.forEach(function (s) {
      tbody.appendChild(el("tr", {}, [
        el("td", { text: s.name }),
        el("td", { text: String(s.rounds) }),
        el("td", { text: String(s.wins) }),
        el("td", { text: (s.best === Infinity ? "–" : String(s.best)) })
      ]));
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    card.appendChild(wrap);
    return card;
  }

  /* ================================================================
   * Backup / Restore — export & import all data as JSON.
   * The importer validates every field so hand-edited files can never
   * feed malformed data into the render paths (which trust the shapes).
   * ================================================================ */
  var BUNDLE_APP = "golf-scoring";
  var BUNDLE_SCHEMA = 1;

  function isInt(v) { return typeof v === "number" && Number.isInteger(v); }
  function isIntOrNull(v) { return v === null || isInt(v); }
  function isPlainObject(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  // Shared player-list check: array of 2–8 unique, allowed-character names.
  function validatePlayers(players) {
    var errors = [];
    if (!Array.isArray(players)) return { ok: false, errors: ["players is not an array"] };
    if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
      errors.push("player count " + players.length + " outside " + MIN_PLAYERS + "–" + MAX_PLAYERS);
    }
    var seen = {};
    players.forEach(function (n, i) {
      if (typeof n !== "string" || validateName(n) !== "") {
        errors.push("invalid name at position " + i);
      } else {
        var key = n.toLowerCase();
        if (seen[key]) errors.push('duplicate name "' + n + '"');
        seen[key] = true;
      }
    });
    return { ok: errors.length === 0, errors: errors };
  }

  // Returns "" when ok, else an error string.
  function validateScores(scores, nPlayers) {
    if (!Array.isArray(scores) || scores.length !== nPlayers) {
      return "scores must be an array of " + nPlayers + " rows";
    }
    for (var p = 0; p < nPlayers; p++) {
      var row = scores[p];
      if (!Array.isArray(row) || row.length !== HOLES) return "scores row " + p + " must have " + HOLES + " values";
      for (var h = 0; h < HOLES; h++) {
        if (!isIntOrNull(row[h])) return "scores[" + p + "][" + h + "] is not a whole number or null";
      }
    }
    return "";
  }

  function validateTiebreakers(tbs, players) {
    if (tbs === undefined) return "";
    if (!Array.isArray(tbs) || tbs.length > MAX_TIEBREAKERS) {
      return "tiebreakerHoles must be an array of at most " + MAX_TIEBREAKERS;
    }
    var pset = {};
    players.forEach(function (n) { pset[n] = true; });
    for (var i = 0; i < tbs.length; i++) {
      var tb = tbs[i];
      if (!isPlainObject(tb) || !Array.isArray(tb.eligiblePlayers) || !isPlainObject(tb.scores)) {
        return "tiebreaker " + (i + 1) + " is malformed";
      }
      for (var j = 0; j < tb.eligiblePlayers.length; j++) {
        var nm = tb.eligiblePlayers[j];
        if (!pset[nm]) return "tiebreaker " + (i + 1) + " lists unknown player";
        if (!isInt(tb.scores[nm])) return "tiebreaker " + (i + 1) + " has an invalid score for " + nm;
      }
    }
    return "";
  }

  function cloneTiebreakers(tbs) {
    return tbs.map(function (tb) {
      return { eligiblePlayers: tb.eligiblePlayers.slice(), scores: JSON.parse(JSON.stringify(tb.scores)) };
    });
  }

  // Validate one history entry; on success returns a CLEAN copy with derived
  // fields (totals, groupKey, groupLabel) recomputed rather than trusted.
  function validateHistoryEntry(e) {
    if (!isPlainObject(e)) return { ok: false, error: "not an object" };
    var pv = validatePlayers(e.players);
    if (!pv.ok) return { ok: false, error: "players: " + pv.errors.join("; ") };
    var sErr = validateScores(e.scores, e.players.length);
    if (sErr) return { ok: false, error: sErr };
    if (!Array.isArray(e.winners) || e.winners.length === 0) return { ok: false, error: "winners must be a non-empty array" };
    var pset = {};
    e.players.forEach(function (n) { pset[n] = true; });
    for (var w = 0; w < e.winners.length; w++) {
      if (!pset[e.winners[w]]) return { ok: false, error: 'winner "' + e.winners[w] + '" not among players' };
    }
    var tErr = validateTiebreakers(e.tiebreakerHoles, e.players);
    if (tErr) return { ok: false, error: tErr };
    if (e.date !== undefined && typeof e.date !== "string") return { ok: false, error: "date must be a string" };

    var ident = groupIdentity(e.players);
    var clean = {
      id: (typeof e.id === "string" && e.id) ? e.id : uuid(),
      date: typeof e.date === "string" ? e.date : new Date().toISOString(),
      players: e.players.slice(),
      scores: e.scores.map(function (r) { return r.slice(); }),
      totals: e.players.map(function (_, i) { return totalOf(e.scores[i]); }),
      winners: e.winners.slice(),
      groupKey: ident.groupKey,
      groupLabel: ident.groupLabel
    };
    if (Array.isArray(e.tiebreakerHoles) && e.tiebreakerHoles.length) {
      clean.tiebreakerHoles = cloneTiebreakers(e.tiebreakerHoles);
    }
    return { ok: true, value: clean };
  }

  function validateRosterData(arr) {
    if (!Array.isArray(arr)) return { ok: false, errors: ["roster is not an array"] };
    var valid = [], skipped = [], seen = {};
    arr.forEach(function (n, i) {
      if (typeof n !== "string" || validateName(n) !== "") { skipped.push({ index: i, reason: "invalid name" }); return; }
      var key = n.toLowerCase();
      if (seen[key]) return; // silent dedupe
      seen[key] = true;
      valid.push(n);
    });
    return { ok: true, value: valid, skipped: skipped };
  }

  function validateHistoryData(arr) {
    if (!Array.isArray(arr)) return { ok: false, errors: ["history is not an array"] };
    var valid = [], skipped = [];
    arr.forEach(function (e, i) {
      var r = validateHistoryEntry(e);
      if (r.ok) valid.push(r.value);
      else skipped.push({ index: i, reason: r.error });
    });
    return { ok: true, value: valid, skipped: skipped };
  }

  function validateActiveRoundData(o) {
    if (!isPlainObject(o)) return { ok: false, error: "not an object" };
    var pv = validatePlayers(o.players);
    if (!pv.ok) return { ok: false, error: "players: " + pv.errors.join("; ") };
    var n = o.players.length;
    var sErr = validateScores(o.scores, n);
    if (sErr) return { ok: false, error: sErr };
    if (!isInt(o.currentHole) || o.currentHole < 1 || o.currentHole > HOLES) return { ok: false, error: "currentHole out of range" };
    if (!isInt(o.dealerIndex) || o.dealerIndex < 0 || o.dealerIndex >= n) return { ok: false, error: "dealerIndex out of range" };
    if (typeof o.startedAt !== "string") return { ok: false, error: "startedAt must be a string" };
    if (!{ scoring: 1, endeval: 1, tiebreaker: 1, resolved: 1 }[o.phase]) return { ok: false, error: "unknown phase" };
    var tErr = validateTiebreakers(o.tiebreakerHoles, o.players);
    if (tErr) return { ok: false, error: tErr };
    if (o.winners !== null && o.winners !== undefined) {
      if (!Array.isArray(o.winners)) return { ok: false, error: "winners must be null or an array" };
      var pset = {};
      o.players.forEach(function (p) { pset[p] = true; });
      for (var w = 0; w < o.winners.length; w++) {
        if (!pset[o.winners[w]]) return { ok: false, error: "winner not among players" };
      }
    }
    if (o.historyId !== undefined && typeof o.historyId !== "string") return { ok: false, error: "historyId must be a string" };

    var clean = {
      players: o.players.slice(),
      scores: o.scores.map(function (r) { return r.slice(); }),
      currentHole: o.currentHole,
      dealerIndex: o.dealerIndex,
      startedAt: o.startedAt,
      phase: o.phase,
      tiebreakerHoles: Array.isArray(o.tiebreakerHoles) ? cloneTiebreakers(o.tiebreakerHoles) : [],
      winners: (o.winners == null) ? null : o.winners.slice()
    };
    if (typeof o.historyId === "string") clean.historyId = o.historyId;
    return { ok: true, value: clean };
  }

  function buildBundle(selected) {
    var datasets = {};
    if (selected.roster) datasets.roster = getRoster();
    if (selected.history) datasets.history = getHistory();
    if (selected.activeRound) { var a = getActive(); if (a) datasets.activeRound = a; }
    return { app: BUNDLE_APP, schemaVersion: BUNDLE_SCHEMA, exportedAt: new Date().toISOString(), datasets: datasets };
  }

  function backupFilename() {
    var d = new Date();
    function p(x) { return (x < 10 ? "0" : "") + x; }
    return "golf-scoring-backup-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      "-" + p(d.getHours()) + p(d.getMinutes()) + ".json";
  }

  function triggerDownload(filename, text) {
    var blob = new Blob([text], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  SCREENS.data = function () {
    var wrap = el("div");
    wrap.appendChild(backLink("Home", function () { go("home"); }));
    wrap.appendChild(el("h2", { text: "Backup / Restore" }));
    wrap.appendChild(el("p", { class: "muted",
      text: "Save your data to a file, or restore it from one. Everything stays on this device." }));

    /* ---- Export ---- */
    var roster = getRoster(), history = getHistory(), active = getActive();
    var exportCard = el("div", { class: "card" });
    exportCard.appendChild(el("h3", { text: "Export" }));

    var boxes = {};
    function cbRow(key, label, count, enabled) {
      var input = el("input", { type: "checkbox", id: "cb-" + key });
      if (enabled) input.checked = true; else input.disabled = true;
      boxes[key] = input;
      return el("label", { class: "checkbox-row" + (enabled ? "" : " disabled") }, [
        input,
        el("span", {}, [el("strong", { text: label }), " ", el("span", { class: "muted", text: count })])
      ]);
    }
    exportCard.appendChild(cbRow("roster", "Roster", roster.length + (roster.length === 1 ? " name" : " names"), roster.length > 0));
    exportCard.appendChild(cbRow("history", "History", history.length + (history.length === 1 ? " round" : " rounds"), history.length > 0));
    exportCard.appendChild(cbRow("activeRound", "Active round", active ? "in progress" : "none", !!active));

    exportCard.appendChild(el("button", { class: "btn btn-primary", type: "button", onclick: function () {
      var selected = { roster: boxes.roster.checked, history: boxes.history.checked, activeRound: boxes.activeRound.checked };
      if (!selected.roster && !selected.history && !selected.activeRound) { toast("Pick at least one dataset to export."); return; }
      triggerDownload(backupFilename(), JSON.stringify(buildBundle(selected), null, 2));
      toast("Backup file downloaded.");
    } }, ["⬇ Export Selected"]));
    wrap.appendChild(exportCard);

    /* ---- Import ---- */
    var pendingImport = null;
    var importCard = el("div", { class: "card" });
    importCard.appendChild(el("h3", { text: "Import" }));
    importCard.appendChild(el("p", { class: "muted",
      text: "Choose a backup file. Data is merged with what’s already here; invalid entries are skipped." }));

    var fileInput = el("input", { type: "file", accept: "application/json,.json", class: "file-input", "aria-label": "Choose backup file" });
    importCard.appendChild(fileInput);
    var summary = el("div", { class: "import-summary hidden", id: "importSummary" });
    importCard.appendChild(summary);
    var importBtn = el("button", { class: "btn btn-primary", type: "button", disabled: "disabled",
      onclick: function () { applyImport(); } }, ["⬆ Import (Merge)"]);
    importCard.appendChild(importBtn);
    wrap.appendChild(importCard);

    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      pendingImport = null;
      importBtn.disabled = true;
      if (!file) { summary.classList.add("hidden"); return; }
      var reader = new FileReader();
      reader.onload = function () { handleImportText(String(reader.result)); };
      reader.onerror = function () { showSummary([{ cls: "bad", text: "Could not read the file." }]); };
      reader.readAsText(file);
    });

    function handleImportText(text) {
      var parsed;
      try { parsed = JSON.parse(text); }
      catch (e) { showSummary([{ cls: "bad", text: "Not a valid JSON file." }]); return; }
      if (!isPlainObject(parsed) || parsed.app !== BUNDLE_APP) {
        showSummary([{ cls: "bad", text: "This isn’t a Golf Scoring backup file." }]); return;
      }
      if (parsed.schemaVersion !== BUNDLE_SCHEMA) {
        showSummary([{ cls: "bad", text: "Unsupported backup version (" + parsed.schemaVersion + ")." }]); return;
      }
      var ds = isPlainObject(parsed.datasets) ? parsed.datasets : {};
      var lines = [], toApply = {};

      if ("roster" in ds) {
        var r = validateRosterData(ds.roster);
        if (!r.ok) lines.push({ cls: "bad", text: "Roster: skipped — " + r.errors.join("; ") });
        else {
          toApply.roster = r.value;
          lines.push({ cls: r.value.length ? "ok" : "warn",
            text: "Roster: " + r.value.length + (r.value.length === 1 ? " name" : " names") + (r.skipped.length ? ", " + r.skipped.length + " skipped" : "") });
        }
      }
      if ("history" in ds) {
        var h = validateHistoryData(ds.history);
        if (!h.ok) lines.push({ cls: "bad", text: "History: skipped — " + h.errors.join("; ") });
        else {
          toApply.history = h.value;
          lines.push({ cls: h.value.length ? "ok" : "warn",
            text: "History: " + h.value.length + " valid" + (h.skipped.length ? ", " + h.skipped.length + " skipped" : ""),
            detail: h.skipped.map(function (s) { return "round #" + (s.index + 1) + ": " + s.reason; }) });
        }
      }
      if ("activeRound" in ds) {
        var a = validateActiveRoundData(ds.activeRound);
        if (a.ok) { toApply.activeRound = a.value; lines.push({ cls: "ok", text: "Active round: valid" }); }
        else lines.push({ cls: "bad", text: "Active round: skipped — " + a.error });
      }
      if (!lines.length) lines.push({ cls: "bad", text: "No known datasets found in this file." });

      var anything = (toApply.roster && toApply.roster.length) || (toApply.history && toApply.history.length) || !!toApply.activeRound;
      showSummary(lines);
      pendingImport = anything ? toApply : null;
      importBtn.disabled = !anything;
    }

    function showSummary(lines) {
      summary.innerHTML = "";
      lines.forEach(function (ln) {
        var icon = ln.cls === "ok" ? "✓ " : (ln.cls === "warn" ? "⚠ " : "✗ ");
        summary.appendChild(el("div", { class: "summary-line " + ln.cls }, [icon + ln.text]));
        if (ln.detail && ln.detail.length) {
          var ul = el("ul", { class: "summary-detail" });
          ln.detail.forEach(function (d) { ul.appendChild(el("li", { text: d })); });
          summary.appendChild(ul);
        }
      });
      summary.classList.remove("hidden");
    }

    function applyImport() {
      if (!pendingImport) return;
      var replacesActive = pendingImport.activeRound && getActive();
      var msg = replacesActive
        ? "Import this data? This will REPLACE your in-progress round and merge the rest."
        : "Import this data? It will be merged with what’s already saved.";
      if (!window.confirm(msg)) return;

      if (pendingImport.roster) {
        var merged = getRoster().slice(), seen = {};
        merged.forEach(function (n) { seen[n.toLowerCase()] = true; });
        pendingImport.roster.forEach(function (n) {
          if (!seen[n.toLowerCase()]) { merged.push(n); seen[n.toLowerCase()] = true; }
        });
        save(KEYS.roster, merged);
      }
      if (pendingImport.history) {
        var cur = getHistory().slice(), ids = {};
        cur.forEach(function (e) { ids[e.id] = true; });
        pendingImport.history.forEach(function (e) { if (!ids[e.id]) { cur.push(e); ids[e.id] = true; } });
        cur.sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
        save(KEYS.history, cur);
      }
      if (pendingImport.activeRound) save(KEYS.active, pendingImport.activeRound);

      toast("Import complete.");
      go("home");
    }

    app.appendChild(wrap);
  };

  /* ---------------- header home button ---------------- */
  document.getElementById("headerHome").addEventListener("click", function () {
    setupState = null;
    go("home");
  });

  /* ---------------- footer / release version ---------------- */
  // The version lives only in sw.js; the footer asks the active service worker
  // for it so there's a single source of truth (no duplicated number).
  function initFooter() {
    var footer = document.getElementById("appFooter");
    if (!footer) return;
    footer.textContent = "";
    footer.appendChild(el("div", { class: "footer-credit",
      text: "© 2026 MSWD — Montgomery’s Software & Web Development" }));
    var vspan = el("span", { id: "footerVersion" });
    footer.appendChild(el("div", { class: "footer-meta" }, [
      "Golf, the Card Game Scoring · Built with Claude (AI-assisted) · ",
      vspan
    ]));
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      var sw = reg.active;
      if (!sw) return;
      var ch = new MessageChannel();
      ch.port1.onmessage = function (e) {
        if (e.data && e.data.version) vspan.textContent = "v" + e.data.version;
      };
      sw.postMessage({ type: "getVersion" }, [ch.port2]);
    }).catch(function () {});
  }

  /* ---------------- boot ---------------- */
  function boot() {
    var active = getActive();
    if (active) {
      // Land where the round left off.
      go(resumeScreenFor(active));
    } else {
      go("home");
    }
    initFooter();
  }

  // Register service worker.
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  boot();
})();
