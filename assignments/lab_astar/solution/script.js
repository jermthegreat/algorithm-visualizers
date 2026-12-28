// A* Visualiser -- Part B
//
// The search here is written from scratch in JavaScript. It does not read
// anything from Part A; the point of writing it twice is to find out whether
// the algorithm was understood or merely typed.
//
// The one browser-specific thing: the page only repaints when this code stops
// running, so every step awaits sleep() to let a frame through.

// ----------------------------------------------------------------- state

var N = 20;
var wall = [];                  // N*N, 1 = wall
var sr = 0, sc = 0, gr = 19, gc = 19;

var heuristicName = "manhattan";
var moves = 4;
var tieLargerG = false;
var tieRandom = true;            // the default: equal f comes off in random order

var tool = "wall";
var speed = 1;                  // 1x = 140 ms a beat
var cellShow = "all", showViol = false, showForced = false;
var forcedCell = [];   // cells A* had no choice but to expand
var lastAdmBad = 0, lastConBad = 0;        // from the most recent check, so the popups can be honest
var rowScope = "viol";     // which rows the two check tables list
var ROWS_MAX = 250;        // a 40x40 grid has 1600 cells and ~6000 edges

var paused = false, stepBudget = 0, runToken = 0, isRunning = false;
var turbo = false, turboTick = 0;   // Finish: run out the search with no delays

// per-cell search state, kept for drawing
var gScore = [], cameFrom = [], closedSet = [], seen = [], routeMark = [], violCell = [];
var expandedCount = 0, curIdx = -1, stepNo = 0;
var openLive = 0, closedLive = 0;   // kept up to date, rather than recounted per step

var cells = [];                 // DOM nodes, indexed the same way

function idx(r, c) { return r * N + c; }
function rowOf(i) { return (i / N) | 0; }
function colOf(i) { return i % N; }
function inside(r, c) { return r >= 0 && r < N && c >= 0 && c < N; }

// ------------------------------------------------------------ heuristics
//
// One interface: each takes the two absolute offsets to the goal. None of them
// looks at the map, so none of them takes one. The search calls hAt() and never
// knows which is installed.

var HEUR = {
  zero:      function (dr, dc) { return 0; },
  manhattan: function (dr, dc) { return dr + dc; },
  euclidean: function (dr, dc) { return Math.sqrt(dr * dr + dc * dc); },
  chebyshev: function (dr, dc) { return Math.max(dr, dc); }
};

function hAt(r, c) {
  return HEUR[heuristicName](Math.abs(r - gr), Math.abs(c - gc));
}

var D4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
var D8 = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
function dirs() { return moves === 8 ? D8 : D4; }

var MOVE_NAME = { "-1,0": "N", "1,0": "S", "0,-1": "W", "0,1": "E",
                  "-1,-1": "NW", "-1,1": "NE", "1,-1": "SW", "1,1": "SE" };

// ------------------------------------------------------- the open list
//
// A real binary heap, not a sorted array. That matters: with no tie-break rule
// the node that comes back among equal f is decided by the heap's internal
// layout, which is exactly the situation the handout's tie-breaking section is
// about. A sorted array would hide it behind a stable sort. The random rule
// gives every entry a random key when it is pushed and breaks f ties on it.

function Heap() { this.a = []; }

Heap.prototype.less = function (x, y) {
  if (Math.abs(x.f - y.f) > 1e-9) return x.f < y.f;
  if (tieLargerG) return x.g > y.g;    // larger g comes off first
  if (tieRandom) return x.r < y.r;     // random key drawn at push
  return false;                        // no second key: layout decides
};

Heap.prototype.push = function (v) {
  v.r = Math.random();
  var a = this.a; a.push(v);
  var i = a.length - 1;
  while (i > 0) {
    var p = (i - 1) >> 1;
    if (!this.less(a[i], a[p])) break;
    var t = a[i]; a[i] = a[p]; a[p] = t; i = p;
  }
};

Heap.prototype.pop = function () {
  var a = this.a, top = a[0], last = a.pop();
  if (a.length) {
    a[0] = last;
    var i = 0;
    for (;;) {
      var l = 2 * i + 1, r = l + 1, m = i;
      if (l < a.length && this.less(a[l], a[m])) m = l;
      if (r < a.length && this.less(a[r], a[m])) m = r;
      if (m === i) break;
      var t = a[i]; a[i] = a[m]; a[m] = t; i = m;
    }
  }
  return top;
};

Heap.prototype.size = function () { return this.a.length; };

var heap = new Heap();

// ------------------------------------------------------------- helpers

function sleep(ms) {
  return new Promise(function (res) { setTimeout(res, ms); });
}

function fmt(x) {
  if (x === Infinity) return "∞";
  if (x === null || x === undefined) return "";
  return Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(1);
}

function cellName(i) { return gmode ? gLabel(i) : "(" + rowOf(i) + "," + colOf(i) + ")"; }

function $(id) { return document.getElementById(id); }

// --------------------------------------------------------- true distance
//
// Reverse BFS from the goal over the current movement rule. Every step costs 1,
// so this is h*(n): the real remaining cost from every cell. It is the yardstick
// both the admissibility check and the route verdict are measured against.
// The move sets are symmetric, so searching backwards from the goal is the same
// as searching forwards to it.

function trueDistances() {
  var d = new Array(N * N).fill(-1);
  var gi = idx(gr, gc);
  if (wall[gi]) return d;
  d[gi] = 0;
  var q = [gi], D = dirs();
  for (var qi = 0; qi < q.length; qi++) {
    var cur = q[qi], r = rowOf(cur), c = colOf(cur);
    for (var k = 0; k < D.length; k++) {
      var nr = r + D[k][0], nc = c + D[k][1];
      if (!inside(nr, nc)) continue;
      var ni = idx(nr, nc);
      if (wall[ni] || d[ni] !== -1) continue;
      d[ni] = d[cur] + 1;
      q.push(ni);
    }
  }
  return d;
}

// True distance from the START to every cell, over the current movement rule.
// Together with h this gives f*(n), which is what decides whether A* had any
// choice about expanding a cell.
function distancesFromStart() {
  var d = new Array(N * N).fill(-1);
  var si = idx(sr, sc);
  if (wall[si]) return d;
  d[si] = 0;
  var q = [si], D = dirs();
  for (var qi = 0; qi < q.length; qi++) {
    var cur = q[qi], r = rowOf(cur), c = colOf(cur);
    for (var k = 0; k < D.length; k++) {
      var nr = r + D[k][0], nc = c + D[k][1];
      if (!inside(nr, nc)) continue;
      var ni = idx(nr, nc);
      if (wall[ni] || d[ni] !== -1) continue;
      d[ni] = d[cur] + 1;
      q.push(ni);
    }
  }
  return d;
}

// How much of the search was forced. For a consistent h, A* must expand every
// cell with f*(n) < C* and may never expand one above C* -- so the count it
// actually did is pinned inside a range the map alone decides. This is the
// answer to "why did it explore so much": usually, because it had to.
function forcedRange(C) {
  var ds = distancesFromStart(), lo = 0, hi = 0, reach = 0;
  forcedCell = new Array(N * N).fill(0);
  for (var i = 0; i < N * N; i++) {
    if (ds[i] < 0) continue;
    reach++;
    var f = ds[i] + hAt(rowOf(i), colOf(i));
    if (f < C - 1e-9) { lo++; forcedCell[i] = 1; }
    if (f <= C + 1e-9) hi++;
  }
  return { lo: lo, hi: hi, reach: reach };
}

// ------------------------------------------------- admissibility/consistency
//
// Admissible :  h(n) <= h*(n)               for every cell that can reach the goal
// Consistent :  h(n) <= cost(n,n') + h(n')  for every edge, and h(goal) = 0
//
// Consistency is the stronger one: it implies admissibility, and it is what
// makes it safe to skip a neighbour that is already in the closed set.

function runChecks() {
  if (gmode) { gRunChecks(); return { admBad: lastAdmBad, conBad: 0, d: [] }; }
  var d = trueDistances();
  violCell = new Array(N * N).fill(0);

  var admBad = 0, admWorst = 0, admWhere = null;
  var conBad = 0, conWorst = 0, conWhere = null;
  var admRows = [], conRows = [];
  var D = dirs();

  for (var r = 0; r < N; r++) {
    for (var c = 0; c < N; c++) {
      var i = idx(r, c);
      if (wall[i]) continue;
      var hv = hAt(r, c);

      // a cell that cannot reach the goal has infinite true cost, so any
      // finite guess is admissible for it
      if (d[i] >= 0) {
        var okA = hv <= d[i] + 1e-9;
        admRows.push({ n: i, h: hv, t: d[i], ok: okA });
        if (!okA) {
          admBad++;
          violCell[i] = 1;
          if (hv - d[i] > admWorst) { admWorst = hv - d[i]; admWhere = i; }
        }
      }

      for (var k = 0; k < D.length; k++) {
        var nr = r + D[k][0], nc = c + D[k][1];
        if (!inside(nr, nc)) continue;
        var ni = idx(nr, nc);
        if (wall[ni]) continue;
        var hn = hAt(nr, nc);
        var slack = hv - (1 + hn);
        conRows.push({ n: i, h: hv, nb: ni, rhs: 1 + hn, ok: slack <= 1e-9 });
        if (slack > 1e-9) {
          conBad++;
          if (slack > conWorst) { conWorst = slack; conWhere = [i, ni]; }
        }
      }
    }
  }

  var goalZero = Math.abs(hAt(gr, gc)) < 1e-9;
  lastAdmBad = admBad; lastConBad = conBad;
  drawChecks(admBad, admWorst, admWhere, conBad, conWorst, conWhere, goalZero, d);
  drawCheckTables(admRows, conRows);
  return { admBad: admBad, conBad: conBad, d: d };
}

// Lays the admissibility and consistency checks out per node, the way the
// course's own A* write-up does: the guess, the thing it must not exceed, and
// the verdict, one row at a time. A grid has far too many nodes to list them
// all, so the rows are ordered with any failures first and then capped.
function pickRows(rows, isRouteCell) {
  var out;
  if (rowScope === "route")      out = rows.filter(function (r) { return isRouteCell(r.n); });
  else if (rowScope === "all")   out = rows.slice();
  else out = rows.slice().sort(function (a, b) { return (a.ok ? 1 : 0) - (b.ok ? 1 : 0); });
  return out;
}

function drawCheckTables(admRows, conRows) {
  var onRoute = function (i) { return !!routeMark[i]; };

  var a = pickRows(admRows, onRoute), ab = $("admTable").tBodies[0];
  var html = "";
  for (var i = 0; i < Math.min(a.length, ROWS_MAX); i++) {
    var r = a[i];
    html += '<tr class="' + (r.ok ? "" : "bad") + '"><td>' + cellName(r.n) + "</td>" +
            "<td>" + fmt(r.h) + "</td><td>" + (r.ok ? "\u2264" : "<b>&gt;</b>") + "</td>" +
            "<td>" + fmt(r.t) + "</td>" +
            "<td>" + (r.ok ? "yes" : "<b>NO</b>") + "</td></tr>";
  }
  ab.innerHTML = html || '<tr class="empty"><td colspan="5">no cells in this view</td></tr>';
  $("admSub").textContent = a.length ? (Math.min(a.length, ROWS_MAX) + " of " + a.length + " nodes") : "";

  var c = pickRows(conRows, onRoute), cb = $("conTable").tBodies[0];
  html = "";
  for (var j = 0; j < Math.min(c.length, ROWS_MAX); j++) {
    var e = c[j];
    html += '<tr class="' + (e.ok ? "" : "bad") + '"><td>' + cellName(e.n) + "</td>" +
            "<td>" + fmt(e.h) + "</td><td>" + (e.ok ? "\u2264" : "<b>&gt;</b>") + "</td>" +
            "<td>" + cellName(e.nb) + "</td>" +
            "<td>1 + " + fmt(e.rhs - 1) + " = " + fmt(e.rhs) + "</td>" +
            "<td>" + (e.ok ? "yes" : "<b>NO</b>") + "</td></tr>";
  }
  cb.innerHTML = html || '<tr class="empty"><td colspan="6">no edges in this view</td></tr>';
  $("conSub").textContent = c.length ? (Math.min(c.length, ROWS_MAX) + " of " + c.length + " edges") : "";
}

function badge(ok, text) {
  return '<span class="badge ' + (ok ? "pass" : "fail") + '">' + text + "</span>";
}

function drawChecks(admBad, admWorst, admWhere, conBad, conWorst, conWhere, goalZero, d) {
  var rows = "";

  rows += '<div class="chkRow">' +
    '<span class="chkName">h(goal) = 0</span>' + badge(goalZero, goalZero ? "yes" : "no") +
    '<span class="chkDetail">' + (goalZero ? "" : "the guess at the goal is not zero") + "</span></div>";

  rows += '<div class="chkRow">' +
    '<span class="chkName">Admissible</span>' +
    badge(admBad === 0, admBad === 0 ? "never overestimates" : "OVERESTIMATES") +
    '<span class="chkDetail">' +
      (admBad === 0
        ? "h &le; h* on every cell that can reach the goal"
        : admBad + " cell" + (admBad === 1 ? "" : "s") + ", worst +" + fmt(admWorst) +
          (admWhere !== null ? " at " + cellName(admWhere) : "")) +
    "</span></div>";

  rows += '<div class="chkRow">' +
    '<span class="chkName">Consistent</span>' +
    badge(conBad === 0, conBad === 0 ? "h drops by ≤ 1 per step" : "BREAKS") +
    '<span class="chkDetail">' +
      (conBad === 0
        ? "h(n) &le; 1 + h(n′) on every edge"
        : conBad + " edge" + (conBad === 1 ? "" : "s") + ", worst +" + fmt(conWorst) +
          (conWhere ? " on " + cellName(conWhere[0]) + "→" + cellName(conWhere[1]) : "")) +
    "</span></div>";

  $("checks").innerHTML = rows;

  var note;
  if (admBad === 0 && conBad === 0) {
    note = "Safe. A* will return a shortest route, and skipping neighbours " +
           "already in the closed set is justified — consistency guarantees a " +
           "node's g is already optimal the first time it is expanded.";
  } else if (admBad === 0) {
    note = "Admissible but not consistent. The route will still be optimal, but " +
           "skipping closed neighbours is no longer justified — a better route " +
           "to an already-expanded node can turn up later.";
  } else {
    note = "Not admissible. h overestimates on " + admBad + " cell" +
           (admBad === 1 ? "" : "s") + ", so A* can close out the goal on an " +
           "expensive route while a cheaper one is still on the open list " +
           "looking worse than it is. Expect a route that is not the shortest.";
  }
  $("checkNote").innerHTML = note;
}

// ------------------------------------------------------------- the grid

function buildGrid(keepWalls) {
  var old = wall, oldN = Math.round(Math.sqrt(old.length || 0));
  wall = new Array(N * N).fill(0);
  if (keepWalls && oldN) {
    for (var r = 0; r < Math.min(N, oldN); r++)
      for (var c = 0; c < Math.min(N, oldN); c++)
        wall[idx(r, c)] = old[r * oldN + c];
  }
  if (sr >= N || sc >= N) { sr = 0; sc = 0; }
  if (gr >= N || gc >= N) { gr = N - 1; gc = N - 1; }
  wall[idx(sr, sc)] = 0;
  wall[idx(gr, gc)] = 0;
  renderBoard();
  resetSearch();
}

function renderBoard() {
  var board = $("board");
  board.innerHTML = "";
  board.style.gridTemplateColumns = "repeat(" + N + ", var(--cell))";
  cells = new Array(N * N);
  var frag = document.createDocumentFragment();
  for (var i = 0; i < N * N; i++) {
    var el = document.createElement("div");
    el.className = "cell";
    el.dataset.i = i;
    el.innerHTML = '<span class="g"></span><span class="h"></span><span class="f"></span>';
    cells[i] = el;
    frag.appendChild(el);
  }
  board.appendChild(frag);
  sizeCells();
  paintAll();
}

// Cell size drives everything about the numbers: how big they can be, whether
// the corner values fit at all, and whether a decimal still reads. Euclidean
// puts four characters in a cell that may only be 19px wide, so on a large grid
// the values are rounded rather than allowed to spill into the neighbour.
var cellDigits = 1;

function sizeCells() {
  // the 1px gap between cells counts toward the width, so take it off first
  var px = Math.max(12, Math.min(46, Math.floor((762 - N) / N)));
  var root = document.documentElement;
  root.style.setProperty("--cell", px + "px");

  var fF  = px >= 34 ? 13 : px >= 26 ? 11 : px >= 20 ? 10 : 9;
  var ghF = px >= 40 ? 9  : px >= 34 ? 8  : 7;
  root.style.setProperty("--fF", fF + "px");
  root.style.setProperty("--ghF", ghF + "px");

  cellDigits = px >= 34 ? 1 : 0;          // no room for a decimal below that

  document.body.classList.toggle("tiny", px < 30);      // corner g/h no longer fit
  document.body.classList.toggle("micro", px < 17);     // nothing fits
  document.body.classList.toggle("nonums", cellShow === "none");
  document.body.classList.toggle("oneval", cellShow === "h" || cellShow === "g");
}

// fmt() for grid cells: drops the decimal when the cell is too narrow for it
function fmtCell(x) {
  if (x === Infinity) return "\u221e";
  if (x === null || x === undefined) return "";
  if (cellDigits === 0) return String(Math.round(x));
  return Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(1);
}

function paintCell(i) {
  if (turbo || gmode) return;      // Finish draws once at the end instead
  paintCellNow(i);
}

function paintCellNow(i) {
  var el = cells[i];
  if (!el) return;
  var cl = "cell";
  if (wall[i]) cl += " wall";
  if (closedSet[i]) cl += " closed";
  else if (seen[i]) cl += " open";
  if (routeMark[i]) cl += " route";
  if (i === curIdx) cl += " cur";
  if (i === lookIdx) cl += " look";
  if (i === idx(sr, sc)) cl += " start";
  if (i === idx(gr, gc)) cl += " goal";
  if (showViol && violCell[i]) cl += " viol";
  // after a run: which expansions were compulsory, and which were a choice
  if (showForced && closedSet[i]) cl += forcedCell[i] ? " forced" : " chosen";
  el.className = cl;

  var kids = el.children;
  if (seen[i] && !wall[i] && cellShow !== "none") {
    var g = gScore[i], h = hAt(rowOf(i), colOf(i));
    // "h only" exists because f is constant across a tied region while h is
    // not -- showing only f there makes every cell look identical
    kids[0].textContent = (cellShow === "all") ? fmtCell(g) : "";
    kids[1].textContent = (cellShow === "all") ? fmtCell(h) : "";
    kids[2].textContent = cellShow === "all" ? fmtCell(g + h)
                        : cellShow === "h"   ? fmtCell(h)
                        : cellShow === "g"   ? fmtCell(g)
                        : fmtCell(g + h);
  } else {
    kids[0].textContent = "";
    kids[1].textContent = "";
    kids[2].textContent = "";
  }
}

function paintAll() {
  if (gmode) { gDraw(); return; }
  for (var i = 0; i < N * N; i++) paintCellNow(i);
}

// -------------------------------------------------------------- the trace

function clearTrace() {
  pathRows = [];
  if ($("pathTable")) {
    $("pathTable").tBodies[0].innerHTML = '<tr class="empty"><td colspan="5">nothing yet</td></tr>';
    $("pathSub").textContent = "";
  }
  $("traceTable").tBodies[0].innerHTML =
    '<tr class="empty"><td colspan="10">nothing yet &mdash; press Run or Step</td></tr>';
  $("traceCount").textContent = "0 steps";
  $("routeTable").tBodies[0].innerHTML =
    '<tr class="empty"><td colspan="6">no route yet</td></tr>';
  $("routeVerdict").textContent = "Not run yet.";
  $("routeVerdict").className = "verdictLine";
  stepNo = 0;
  traceBuf = [];
}

var TRACE_MAX = 400;
var traceBuf = [];      // while Finish is running, rows are collected here

// ---- the hand-trace form -------------------------------------------------
// The course traces A* by PATH: every candidate route from the start gets a
// row, g is written as the running sum of step costs, and the row is marked
// when that path is the one chosen for expansion. Same search, coarser grain --
// the coded frontier holds nodes with a parent pointer, the written one holds
// whole paths.
var pathRows = [];
var PATH_MAX = 300;

// Walks the parent chain back to the start, giving the node labels and the
// individual step costs that make up g.
function pathTo(i) {
  var names = [], costs = [], at = i, guard = 0;
  var from = gmode ? gFrom : cameFrom;
  var gs   = gmode ? gG    : gScore;
  while (at !== -1 && at !== undefined && guard++ < 4000) {
    names.push(cellName(at));
    var prev = from[at];
    if (prev === -1 || prev === undefined) break;
    costs.push(gs[at] - gs[prev]);
    at = prev;
  }
  names.reverse(); costs.reverse();
  return { names: names, costs: costs };
}

function pathLabel(names) {
  if (names.length <= 5) return names.join("-");
  return names[0] + "\u22ef" + names.slice(-3).join("-");   // keep the ends readable
}

function gExpr(costs, total) {
  if (!costs.length) return "0";
  if (costs.length > 6) return String(fmt(total));           // a sum of 30 ones helps nobody
  return costs.map(function (c) { return fmt(c); }).join(" + ");
}

function recordPath(i, g, h) {
  var p = pathTo(i);
  pathRows.push({ node: i, g: g, h: h, f: g + h,
                  label: pathLabel(p.names), expr: gExpr(p.costs, g), taken: false });
  if (pathRows.length > PATH_MAX) pathRows.shift();
}

// mark the most recent candidate for this node with this g as the one expanded
function markPathTaken(i, g) {
  for (var k = pathRows.length - 1; k >= 0; k--)
    if (pathRows[k].node === i && Math.abs(pathRows[k].g - g) < 1e-9) { pathRows[k].taken = true; return; }
}

function drawPathTable() {
  if (turbo) return;
  var body = $("pathTable").tBodies[0];
  if (!pathRows.length) {
    body.innerHTML = '<tr class="empty"><td colspan="5">nothing yet</td></tr>';
    $("pathSub").textContent = "";
    return;
  }
  var html = "";
  for (var i = 0; i < pathRows.length; i++) {
    var r = pathRows[i];
    html += '<tr class="' + (r.taken ? "taken" : "") + '"><td>' + r.label + "</td><td>" +
            r.expr + "</td><td>" + fmt(r.h) + "</td><td><b>" + fmt(r.f) + "</b></td><td>" +
            (r.taken ? fmt(r.f) : "") + "</td></tr>";
  }
  body.innerHTML = html;
  $("pathSub").textContent = pathRows.length + " candidate" + (pathRows.length === 1 ? "" : "s") +
    (pathRows.length >= PATH_MAX ? " \u00b7 last " + PATH_MAX : "");
}   // rows kept in the DOM; the step counter still totals them all

// One row of the trace. openN and closedN are passed in rather than read from
// the live globals, because Finish renders its rows after the search is over --
// reading the globals there stamped every row with the final counts.
function traceRowHtml(n, action, i, g, h, from, note, kind, openN, closedN) {
  var f = (g === null || h === null) ? null : g + h;
  return '<tr class="k-' + kind + '">' +
    "<td>" + n + "</td>" +
    '<td class="act">' + action + "</td>" +
    "<td>" + (i === null ? "" : cellName(i)) + "</td>" +
    "<td>" + fmt(g) + "</td>" +
    "<td>" + fmt(h) + "</td>" +
    "<td><b>" + fmt(f) + "</b></td>" +
    "<td>" + (from === null || from === undefined ? "" : cellName(from)) + "</td>" +
    "<td>" + openN + "</td>" +
    "<td>" + closedN + "</td>" +
    '<td class="note">' + note + "</td></tr>";
}

function traceCountLabel() {
  return stepNo + " step" + (stepNo === 1 ? "" : "s") +
    (stepNo > TRACE_MAX ? " \u00b7 showing the last " + TRACE_MAX : "");
}

function trace(action, i, g, h, from, note, kind) {
  stepNo++;
  if (turbo) {
    traceBuf.push([stepNo, action, i, g, h, from, note, kind, heap.size(), expandedCount]);
    if (traceBuf.length > TRACE_MAX) traceBuf.shift();
    return;
  }
  var body = $("traceTable").tBodies[0];
  var last = body.lastElementChild;
  if (last && last.className === "empty") { body.removeChild(last); last = null; }
  // lastElementChild rather than querySelector("tr.latest"): only the row just
  // added can hold the class, and scanning the tbody for it was O(rows) a step
  if (last) last.classList.remove("latest");

  body.insertAdjacentHTML("beforeend",
    traceRowHtml(stepNo, action, i, g, h, from, note, kind, heap.size(), expandedCount));
  body.lastElementChild.classList.add("latest");
  while (body.children.length > TRACE_MAX) body.removeChild(body.firstChild);

  $("traceCount").textContent = traceCountLabel();
  var wrapEl = body.parentNode.parentNode;
  wrapEl.scrollTop = wrapEl.scrollHeight;
}

// -------------------------------------------------------------- the popup

// Renders whatever Finish collected, once, when the search is over.
//
// Built as a single string and assigned once. Appending the rows one at a time
// through trace() also set scrollTop per row, and each of those forced a
// synchronous layout of a page holding a 1600-cell grid and two 250-row check
// tables -- 400 of them cost 4-10 seconds while the search itself took 30ms.
function flushTrace() {
  if (!traceBuf.length) return;
  var rows = traceBuf;
  traceBuf = [];
  var html = "";
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    html += traceRowHtml(r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9]);
  }
  var body = $("traceTable").tBodies[0];
  // Finish can be pressed part-way through a run: keep the rows already shown
  var last = body.lastElementChild;
  if (last && last.className === "empty") body.removeChild(last);
  else if (last) last.classList.remove("latest");
  body.insertAdjacentHTML("beforeend", html);
  while (body.children.length > TRACE_MAX) body.removeChild(body.firstChild);
  if (body.lastElementChild) body.lastElementChild.classList.add("latest");
  $("traceCount").textContent = traceCountLabel();
  var wrapEl = body.parentNode.parentNode;
  wrapEl.scrollTop = wrapEl.scrollHeight;
}

function popup(main, verdict, kind) {
  if (turbo) return;
  var el = $("popup");
  el.innerHTML = "";
  el.appendChild(document.createTextNode(main));
  if (verdict) {
    var v = document.createElement("span");
    v.className = "verdict";
    v.innerHTML = verdict;
    el.appendChild(v);
  }
  el.className = "popup show k-" + (kind || "info");
}

function hidePopup() { $("popup").className = "popup"; }

// ----------------------------------------------------------- open-list table

function drawOpenTable() {
  if (turbo || gmode) return;
  var body = $("openTable").tBodies[0];
  var best = {};
  for (var k = 0; k < heap.a.length; k++) {
    var e = heap.a[k];
    if (closedSet[e.idx]) continue;                    // stale copy
    if (!best[e.idx] || e.f < best[e.idx].f) best[e.idx] = e;
  }
  var list = [];
  for (var key in best) list.push(best[key]);
  list.sort(function (a, b) {
    if (Math.abs(a.f - b.f) > 1e-9) return a.f - b.f;
    return tieLargerG ? b.g - a.g : tieRandom ? a.r - b.r : 0;
  });

  if (!list.length) {
    body.innerHTML = '<tr class="empty"><td colspan="4">empty</td></tr>';
    return;
  }
  var html = "";
  for (var n = 0; n < Math.min(list.length, 14); n++) {
    var e = list[n];
    html += "<tr" + (n === 0 ? ' class="next"' : "") + ">" +
      "<td>" + cellName(e.idx) + "</td>" +
      "<td>" + fmt(e.g) + "</td>" +
      "<td>" + fmt(e.f - e.g) + "</td>" +
      "<td><b>" + fmt(e.f) + "</b></td></tr>";
  }
  if (list.length > 14) {
    html += '<tr class="more"><td colspan="4">' + (list.length - 14) + " more</td></tr>";
  }
  body.innerHTML = html;
}

// ------------------------------------------------------------- counters

function drawCounts() {
  if (turbo) return;
  $("cExpanded").textContent = expandedCount;
  $("cOpen").textContent = openLive;
  $("cClosed").textContent = closedLive;
}

// --------------------------------------------------------------- the search

function resetSearch() {
  runToken++;
  isRunning = false;
  paused = false;
  stepBudget = 0;
  turbo = false;
  gScore = new Array(N * N).fill(Infinity);
  cameFrom = new Array(N * N).fill(-1);
  closedSet = new Array(N * N).fill(0);
  seen = new Array(N * N).fill(0);
  routeMark = new Array(N * N).fill(0);
  forcedCell = new Array(N * N).fill(0);
  expandedCount = 0;
  openLive = 0; closedLive = 0;
  curIdx = -1; lookIdx = -1;
  heap = new Heap();
  clearTrace();
  hidePopup();
  runChecks();
  paintAll();
  drawCounts();
  drawOpenTable();
  $("runBtn").textContent = "Run";
  $("pauseBtn").disabled = true;
  $("pauseBtn").textContent = "Pause";
  setStatus("Ready. Drag on the grid to draw walls.");
}

function setStatus(m) { $("status").textContent = m; }

function beat() { return Math.max(12, 140 / speed); }

// Lets a repaint through, and honours pause/step. Returns false if the run has
// been superseded (settings changed, or Reset pressed) and should abandon.
async function gate(myToken, mult) {
  for (;;) {
    if (myToken !== runToken) return false;
    if (!paused) break;
    if (stepBudget > 0) { stepBudget--; return true; }   // one action, no delay
    await sleep(40);
  }
  // Finish: no delay at all, but hand a frame back now and then so the page
  // stays responsive and the user can still press Reset
  if (turbo) {
    if ((++turboTick % 400) === 0) await sleep(0);
    return myToken === runToken;
  }
  await sleep(beat() * (mult || 1));
  return myToken === runToken;
}

async function search() {
  var myToken = ++runToken;
  isRunning = true;
  turboTick = 0;

  gScore = new Array(N * N).fill(Infinity);
  cameFrom = new Array(N * N).fill(-1);
  closedSet = new Array(N * N).fill(0);
  seen = new Array(N * N).fill(0);
  routeMark = new Array(N * N).fill(0);
  expandedCount = 0;
  openLive = 0; closedLive = 0;
  curIdx = -1;
  heap = new Heap();
  clearTrace();

  var si = idx(sr, sc), gi = idx(gr, gc);
  gScore[si] = 0;
  seen[si] = 1;
  openLive = 1; closedLive = 0;
  heap.push({ idx: si, g: 0, f: hAt(sr, sc) });

  trace("START", si, 0, hAt(sr, sc), null, "pushed onto the open list", "push");
  recordPath(si, 0, hAt(sr, sc));
  paintAll(); drawCounts(); drawOpenTable(); drawPathTable();

  var D = dirs();

  while (heap.size()) {
    if (myToken !== runToken) return;

    var cur = heap.pop();

    // A node can sit in the open list more than once: improving its g pushes a
    // new entry rather than moving the old one. The older entries are stale.
    if (closedSet[cur.idx]) {
      trace("STALE", cur.idx, cur.g, cur.f - cur.g, null,
            "already expanded — an old copy, discarded", "stale");
      popup("stale copy of " + cellName(cur.idx),
            "already in the closed set &mdash; discard, do not count it", "stale");
      drawOpenTable();
      if (!(await gate(myToken))) return;
      continue;
    }

    closedSet[cur.idx] = 1;
    openLive--; closedLive++;
    expandedCount++;
    var prevCur = curIdx;
    curIdx = cur.idx;
    // only the cell losing the "expanding" outline and the one gaining it have
    // changed; repainting the whole board here is what made big grids crawl
    if (prevCur >= 0) paintCell(prevCur);
    paintCell(cur.idx);
    drawCounts(); drawOpenTable();

    markPathTaken(cur.idx, cur.g); drawPathTable();
    trace("EXPAND", cur.idx, cur.g, cur.f - cur.g, cameFrom[cur.idx] < 0 ? null : cameFrom[cur.idx],
          "lowest f on the open list", "expand");
    popup("expand " + cellName(cur.idx) + "   f = " + fmt(cur.g) + " + " +
          fmt(cur.f - cur.g) + " = " + fmt(cur.f),
          "lowest f on the open list &mdash; no other node promises less", "expand");
    if (!(await gate(myToken))) return;

    // The goal test is here, on expansion. Testing it where the goal is first
    // *discovered* returns a route too, and the route is usually even right --
    // but it is not the same algorithm, and the expansion count gives it away.
    if (cur.idx === gi) {
      trace("GOAL", gi, cur.g, 0, cameFrom[gi] < 0 ? null : cameFrom[gi],
            "goal came off the open list — stop", "goal");
      popup("goal " + cellName(gi) + " expanded",
            lastAdmBad === 0
              ? "stop &mdash; h never overestimates, so this route is shortest"
              : "stop &mdash; but h overestimates here, so this route may NOT be shortest",
            "goal");
      finish(myToken, cur.g);
      return;
    }

    var r = rowOf(cur.idx), c = colOf(cur.idx);
    for (var k = 0; k < D.length; k++) {
      var nr = r + D[k][0], nc = c + D[k][1];
      if (!inside(nr, nc)) continue;
      var ni = idx(nr, nc);
      var mv = MOVE_NAME[D[k][0] + "," + D[k][1]];
      var prevLook = lookIdx;
      lookIdx = ni;
      if (prevLook >= 0) paintCell(prevLook);
      paintCell(ni);

      if (wall[ni]) {
        trace("WALL", ni, null, null, cur.idx, "neighbour " + mv + " is a wall", "skip");
        popup(cellName(ni) + " is a wall", "skip it", "skip");
        if (!(await gate(myToken, 0.34))) { lookIdx = -1; return; }
        continue;
      }
      if (closedSet[ni]) {
        trace("CLOSED", ni, gScore[ni], hAt(nr, nc), cur.idx,
              "neighbour " + mv + " already expanded — skip", "skip");
        popup(cellName(ni) + " is already in the closed set",
              "skip it &mdash; sound only while h is consistent", "skip");
        if (!(await gate(myToken, 0.34))) { lookIdx = -1; return; }
        continue;
      }

      var ng = gScore[cur.idx] + 1;          // every step costs 1, diagonal too
      var nh = hAt(nr, nc);

      if (ng < gScore[ni]) {
        var was = gScore[ni];
        gScore[ni] = ng;
        cameFrom[ni] = cur.idx;
        if (!seen[ni]) { seen[ni] = 1; openLive++; }
        heap.push({ idx: ni, g: ng, f: ng + nh });
        recordPath(ni, ng, nh); drawPathTable(); drawOpenTable();
        trace(was === Infinity ? "DISCOVER" : "IMPROVE", ni, ng, nh, cur.idx,
              was === Infinity
                ? "first route here — push, f = " + fmt(ng + nh)
                : "cheaper than g = " + fmt(was) + " — re-push",
              "push");
        popup((was === Infinity ? "discover " : "improve ") + cellName(ni) +
              "   f = " + fmt(ng) + " + " + fmt(nh) + " = " + fmt(ng + nh),
              was === Infinity
                ? "not seen before &mdash; record g and push"
                : "beats the old g of " + fmt(was) + " &mdash; record and push again",
              "push");
      } else {
        trace("KEEP", ni, gScore[ni], nh, cur.idx,
              "route through here costs " + fmt(ng) + ", not better than " +
              fmt(gScore[ni]), "keep");
        popup(cellName(ni) + ": " + fmt(ng) + " is not better than " + fmt(gScore[ni]),
              "leave its g alone", "keep");
      }
      // the open-list table is redrawn above, on each push: only a push changes
      // it here. Redrawing it only on expansion left it a whole step behind.
      paintCell(ni); drawCounts();
      if (!(await gate(myToken, 0.34))) { lookIdx = -1; return; }
    }
    var lastLook = lookIdx; lookIdx = -1;
    if (lastLook >= 0) paintCell(lastLook);
  }

  // open list drained
  turbo = false;
  flushTrace(); drawPathTable();
  curIdx = -1;
  paintAll(); drawCounts(); drawOpenTable();
  trace("FAIL", null, null, null, null, "open list is empty — no route exists", "goal");
  popup("no route", "the open list drained without reaching the goal", "goal");
  $("routeVerdict").textContent = "No route. The goal is walled off from the start.";
  $("routeVerdict").className = "verdictLine bad";
  setStatus("No route — " + expandedCount + " nodes expanded before the open list drained.");
  isRunning = false;
  $("runBtn").textContent = "Run";
  $("pauseBtn").disabled = true;
}

function finish(myToken, cost) {
  if (myToken !== runToken) return;
  isRunning = false;
  turbo = false;          // draw the finished state
  flushTrace(); drawPathTable();
  curIdx = -1;

  var path = [];
  for (var at = idx(gr, gc); at !== -1; at = cameFrom[at]) path.push(at);
  path.reverse();
  for (var p = 0; p < path.length; p++) routeMark[path[p]] = 1;
  paintAll(); drawCounts(); drawOpenTable();

  // BFS over the same movement rule is the truth, because every step costs 1.
  var d = trueDistances();
  var truth = d[idx(sr, sc)];

  var body = $("routeTable").tBodies[0];
  var html = "";
  for (var n = 0; n < path.length; n++) {
    var i = path[n], mv = "";
    if (n > 0) {
      var pr = rowOf(path[n - 1]), pc = colOf(path[n - 1]);
      mv = MOVE_NAME[(rowOf(i) - pr) + "," + (colOf(i) - pc)] || "";
    }
    var h = hAt(rowOf(i), colOf(i));
    html += "<tr><td>" + n + "</td><td>" + cellName(i) + "</td><td>" + mv +
            "</td><td>" + fmt(gScore[i]) + "</td><td>" + fmt(h) +
            "</td><td><b>" + fmt(gScore[i] + h) + "</b></td></tr>";
  }
  body.innerHTML = html;

  runChecks();
  var v = $("routeVerdict");
  if (truth >= 0 && cost > truth) {
    v.innerHTML = "Route costs <b>" + cost + "</b>. BFS says the shortest is <b>" +
      truth + "</b>. <b>This route is not the shortest</b> — short by " +
      (cost - truth) + ". The heuristic overestimates, so it is not admissible " +
      "under this movement rule.";
    v.className = "verdictLine bad";
  } else {
    var msg = "Route costs <b>" + cost + "</b>, and BFS agrees that is the " +
      "shortest. Expanded <b>" + expandedCount + "</b> nodes.";
    forcedCell = new Array(N * N).fill(0);
    if (lastAdmBad === 0 && lastConBad === 0) {
      var fr = forcedRange(cost);
      var slack = expandedCount - fr.lo;
      msg += " Of " + fr.reach + " reachable cells, A* had to expand at least <b>" +
             fr.lo + "</b> and could never expand more than <b>" + fr.hi + "</b>.";
      if (fr.lo === 0) {
        msg += " <b>Nothing was forced</b> \u2014 every cell ties at f = " + cost +
               ", so the count is decided entirely by tie-breaking. The <b>Ties</b> " +
               "control changes it; which setting wins depends on the map.";
      } else if (slack <= Math.max(5, fr.hi * 0.05)) {
        msg += " That is only " + slack + " above the floor, so the exploration is the " +
               "heuristic's doing, not waste. A tighter heuristic is the only way to cut " +
               "it \u2014 Manhattan is the exact distance for 4-way movement.";
      } else {
        msg += " " + slack + " were not forced; those are cells tied at f = " + cost +
               ", and the <b>Ties</b> control decides which get picked.";
      }
    }
    v.innerHTML = msg;
    v.className = "verdictLine good";
  }

  // "mark forced" reads forcedCell, which only exists once the verdict above has
  // run forcedRange(). The paintAll() near the top of this function drew the
  // board before that, so with the box already ticked every expansion came out
  // hatched as a tie-break choice while the verdict said the opposite.
  if (showForced) paintAll();

  setStatus("Done — route cost " + cost + ", " + expandedCount +
            " nodes expanded, " + path.length + " cells on the route.");
  $("runBtn").textContent = "Run";
  $("pauseBtn").disabled = true;
  $("pauseBtn").textContent = "Pause";
  paused = false;
}

// ------------------------------------------------------------ map presets

function clearMap() {
  wall = new Array(N * N).fill(0);
  sr = 0; sc = 0; gr = N - 1; gc = N - 1;
  paintAll(); resetSearch();
}

function randomMap() {
  wall = new Array(N * N).fill(0);
  for (var i = 0; i < N * N; i++) if (Math.random() < 0.28) wall[i] = 1;
  wall[idx(sr, sc)] = 0;
  wall[idx(gr, gc)] = 0;
  resetSearch();
}

// Recursive backtracker on the odd cells.
function mazeMap() {
  wall = new Array(N * N).fill(1);
  var stack = [[1, 1]];
  wall[idx(1, 1)] = 0;
  var DD = [[-2, 0], [2, 0], [0, -2], [0, 2]];
  while (stack.length) {
    var top = stack[stack.length - 1], r = top[0], c = top[1];
    var opts = [];
    for (var k = 0; k < 4; k++) {
      var nr = r + DD[k][0], nc = c + DD[k][1];
      if (nr > 0 && nr < N - 1 && nc > 0 && nc < N - 1 && wall[idx(nr, nc)]) opts.push([nr, nc]);
    }
    if (!opts.length) { stack.pop(); continue; }
    var pick = opts[(Math.random() * opts.length) | 0];
    wall[idx((r + pick[0]) / 2, (c + pick[1]) / 2)] = 0;
    wall[idx(pick[0], pick[1])] = 0;
    stack.push(pick);
  }
  sr = 1; sc = 1;
  gr = N % 2 === 0 ? N - 3 : N - 2;
  gc = N % 2 === 0 ? N - 3 : N - 2;
  wall[idx(sr, sc)] = 0;
  wall[idx(gr, gc)] = 0;
  resetSearch();
}

// ------------------------------------------------------------- interaction

var painting = false;

function applyTool(i) {
  if (tool === "start") {
    if (wall[i] || i === idx(gr, gc)) return;
    sr = rowOf(i); sc = colOf(i);
  } else if (tool === "goal") {
    if (wall[i] || i === idx(sr, sc)) return;
    gr = rowOf(i); gc = colOf(i);
  } else if (tool === "wall") {
    if (i === idx(sr, sc) || i === idx(gr, gc)) return;
    wall[i] = 1;
  } else {
    wall[i] = 0;
  }
  resetSearch();
}

function segment(id, attr, onPick) {
  var box = $(id);
  box.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (!b) return;
    var kids = box.querySelectorAll("button");
    for (var k = 0; k < kids.length; k++) kids[k].classList.remove("on");
    b.classList.add("on");
    onPick(b.dataset[attr]);
  });
}

function wire() {
  var board = $("board");

  board.addEventListener("mousedown", function (ev) {
    var t = ev.target.closest(".cell");
    if (!t) return;
    ev.preventDefault();
    painting = true;
    applyTool(+t.dataset.i);
  });
  board.addEventListener("mouseover", function (ev) {
    if (!painting) return;
    if (tool === "start" || tool === "goal") return;   // drag only paints walls
    var t = ev.target.closest(".cell");
    if (t) applyTool(+t.dataset.i);
  });
  document.addEventListener("mouseup", function () { painting = false; });

  segment("segH", "h", function (v) { heuristicName = v; resetSearch(); });
  segment("segMoves", "moves", function (v) { moves = +v; resetSearch(); });
  segment("segTie", "tie", function (v) {
    tieLargerG = (v === "largerg"); tieRandom = (v === "random"); resetSearch();
  });
  segment("segTool", "tool", function (v) { tool = v; });

  $("runBtn").addEventListener("click", function () {
    if (isRunning) { paused = false; $("pauseBtn").textContent = "Pause"; return; }
    setStatus("Searching…");
    $("pauseBtn").disabled = false;
    $("runBtn").textContent = "Running";
    paused = false;
    (gmode ? gSearch : search)();
  });

  $("stepBtn").addEventListener("click", function () {
    if (!isRunning) {
      paused = true;
      stepBudget = 1;
      $("pauseBtn").disabled = false;
      $("pauseBtn").textContent = "Resume";
      $("runBtn").textContent = "Running";
      setStatus("Stepping — one action per press.");
      (gmode ? gSearch : search)();
    } else {
      paused = true;
      $("pauseBtn").textContent = "Resume";
      stepBudget++;
    }
  });

  $("pauseBtn").addEventListener("click", function () {
    paused = !paused;
    this.textContent = paused ? "Resume" : "Pause";
    setStatus(paused ? "Paused." : "Searching…");
  });

  $("finishBtn").addEventListener("click", function () {
    turbo = true;
    paused = false;
    $("pauseBtn").textContent = "Pause";
    setStatus("Finishing without the animation\u2026");
    if (!isRunning) { $("pauseBtn").disabled = false; $("runBtn").textContent = "Running"; (gmode ? gSearch : search)(); }
  });

  $("resetBtn").addEventListener("click", function () { (gmode ? gResetSearch : resetSearch)(); });
  $("clearBtn").addEventListener("click", clearMap);
  $("randomBtn").addEventListener("click", randomMap);
  $("mazeBtn").addEventListener("click", mazeMap);

  segment("segSpeed", "speed", function (v) { speed = +v; });   // no reset: takes effect mid-run

  $("size").addEventListener("input", function () {
    N = +this.value;
    $("sizeLabel").innerHTML = N + " &times; " + N;
    buildGrid(true);
  });

  segment("segCell", "cell", function (v) { cellShow = v; sizeCells(); paintAll(); });
  segment("segScope", "scope", function (v) { rowScope = v; (gmode ? gRunChecks : runChecks)(); });
  segment("segMode", "mode", function (v) { setMode(v); });
  segment("segGTool", "gtool", function (v) { gTool = v; gEdgeFrom = -1; gDraw(); });
  $("gRandBtn").addEventListener("click", function () { gRandom(); });
  $("gExampleBtn").addEventListener("click", function () { gExample(); });
  $("gAdm").addEventListener("change", function () { gAssignH(this.checked); gResetSearch(); });
  gWireCanvas();

  $("showViol").addEventListener("change", function () {
    showViol = this.checked;
    paintAll();
  });

  $("showForced").addEventListener("change", function () {
    showForced = this.checked;
    paintAll();
  });

  window.addEventListener("keydown", function (ev) {
    if (ev.target.tagName === "INPUT") return;
    if (ev.key === " ") { ev.preventDefault(); $("pauseBtn").click(); }
    if (ev.key === "s" || ev.key === "S") $("stepBtn").click();
    if (ev.key === "r" || ev.key === "R") $("runBtn").click();
    if (ev.key === "f" || ev.key === "F") $("finishBtn").click();
  });
}


// =====================================================================
// GRAPH MODE
//
// The grid is one kind of search problem; a weighted graph with a
// hand-written h(n) is the other, and it is the one where admissibility and
// consistency have to be checked by hand rather than derived from geometry.
// Nothing here reuses the grid's coordinates: h comes from a table the user
// edits, exactly as it does in a textbook problem.
// =====================================================================

var gmode = false;

// The graph canvas, in its own coordinates. These MUST match the viewBox on
// <svg id="gcanvas"> in index.html: .gcanvas is width:100%/height:auto, so the
// element keeps the viewBox's aspect ratio and gPoint()'s linear screen-to-
// viewBox mapping stays correct. 460 rather than 560 so the whole graph and the
// controls above it fit one screen without scrolling.
var GW = 760, GH = 460;

var gNodes = [];              // {label, x, y, h}
var gEdges = [];              // {a, b, w}
var gStart = 0, gGoal = 0;
var gTool = "move";
var gEdgeFrom = -1;
var gDrag = -1;
var gPendingNote = null;   // a message gResetSearch should show instead of the default
var gLookFrom = -1, gLookTo = -1;   // the edge currently being examined
var lookIdx = -1;                   // grid cell currently being examined

// search state over the graph
var gG = [], gFrom = [], gClosed = [], gSeen = [];

function gLabel(i) { return gNodes[i] ? gNodes[i].label : "?"; }

function escapeXml(t) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function nextLabel() {
  var used = {}, i;
  for (i = 0; i < gNodes.length; i++) used[gNodes[i].label] = 1;
  var pool = "ABCDEFHIJKLMNOPQRTUVWXYZ";        // S and G belong to the endpoints
  for (i = 0; i < pool.length; i++) if (!used[pool[i]]) return pool[i];
  return "N" + gNodes.length;
}

function gNeighbours(i) {
  var out = [];
  for (var k = 0; k < gEdges.length; k++) {
    if (gEdges[k].a === i) out.push({ n: gEdges[k].b, w: gEdges[k].w });
    else if (gEdges[k].b === i) out.push({ n: gEdges[k].a, w: gEdges[k].w });
  }
  return out;
}

// true cost from every node to the goal -- Dijkstra backwards over the same
// undirected edges. This is t(n) in the admissibility table.
function gTrueCost() {
  var n = gNodes.length, d = new Array(n).fill(Infinity), done = new Array(n).fill(0);
  if (!n) return d;
  d[gGoal] = 0;
  for (;;) {
    var best = -1;
    for (var i = 0; i < n; i++) if (!done[i] && d[i] < Infinity && (best < 0 || d[i] < d[best])) best = i;
    if (best < 0) break;
    done[best] = 1;
    var nb = gNeighbours(best);
    for (var k = 0; k < nb.length; k++)
      if (d[best] + nb[k].w < d[nb[k].n]) d[nb[k].n] = d[best] + nb[k].w;
  }
  return d;
}

// ---------------------------------------------------------------- drawing

// An edge's cost sits at its midpoint, which on a long edge can land on an
// unrelated node or on another edge's label -- on the worked example the 20 on
// C-G came down squarely on E and read as a stray 0. Slide along the edge until
// the box is clear. The midpoint is tried first, so short edges never move.
var LABEL_TS = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8];

function labelSpot(A, B, skipA, skipB, placed) {
  for (var t = 0; t < LABEL_TS.length; t++) {
    var x = A.x + (B.x - A.x) * LABEL_TS[t];
    var y = A.y + (B.y - A.y) * LABEL_TS[t];
    var clear = true;
    for (var i = 0; i < gNodes.length && clear; i++) {
      if (i === skipA || i === skipB) continue;
      if (Math.abs(gNodes[i].x - x) < 32 && Math.abs(gNodes[i].y - y) < 30) clear = false;
    }
    for (var p = 0; p < placed.length && clear; p++)
      if (Math.abs(placed[p][0] - x) < 24 && Math.abs(placed[p][1] - y) < 20) clear = false;
    if (clear) return [x, y];
  }
  return [(A.x + B.x) / 2, (A.y + B.y) / 2];   // nowhere clear: fall back
}

function gDraw() {
  var svg = $("gcanvas");
  if (!svg) return;
  var parts = [], placedLabels = [];

  for (var k = 0; k < gEdges.length; k++) {
    var e = gEdges[k], A = gNodes[e.a], B = gNodes[e.b];
    if (!A || !B) continue;
    var onRoute = routeMark[e.a] && routeMark[e.b] &&
                  Math.abs((gG[e.a] || 0) - (gG[e.b] || 0)) === e.w;
    var looking = (e.a === gLookFrom && e.b === gLookTo) || (e.b === gLookFrom && e.a === gLookTo);
    parts.push('<line class="ge' + (onRoute ? " on" : "") + (looking ? " looking" : "") +
               '" x1="' + A.x + '" y1="' + A.y + '" x2="' + B.x + '" y2="' + B.y + '"/>');
    var spot = labelSpot(A, B, e.a, e.b, placedLabels);
    placedLabels.push(spot);
    var mx = spot[0], my = spot[1];
    parts.push('<rect class="gwbox" x="' + (mx - 11) + '" y="' + (my - 9) + '" width="22" height="18" rx="3"/>');
    parts.push('<text class="gw" x="' + mx + '" y="' + (my + 4) + '">' + e.w + "</text>");
  }

  for (var i = 0; i < gNodes.length; i++) {
    var N1 = gNodes[i];
    var cls = "gn";
    if (gClosed[i]) cls += " closed"; else if (gSeen[i]) cls += " open";
    if (routeMark[i]) cls += " route";
    if (i === gStart) cls += " start";
    if (i === gGoal) cls += " goal";
    if (i === curIdx) cls += " cur";
    if (i === gLookTo) cls += " look";
    if (i === gEdgeFrom) cls += " picked";
    parts.push('<g class="' + cls + '" data-i="' + i + '">');
    parts.push('<circle cx="' + N1.x + '" cy="' + N1.y + '" r="21"/>');
    var fs = N1.label.length <= 2 ? 14 : N1.label.length <= 4 ? 11 : 9;
    parts.push('<text class="glab" x="' + N1.x + '" y="' + (N1.y + fs / 3) +
               '" style="font-size:' + fs + 'px">' + escapeXml(N1.label) + "</text>");
    parts.push('<text class="gh" x="' + N1.x + '" y="' + (N1.y - 26) + '">h=' + fmt(N1.h) + "</text>");
    if (gSeen[i] && gG[i] !== undefined && gG[i] < Infinity)
      parts.push('<text class="gf" x="' + N1.x + '" y="' + (N1.y + 36) + '">g' + fmt(gG[i]) +
                 " f" + fmt(gG[i] + N1.h) + "</text>");
    parts.push("</g>");
  }
  svg.innerHTML = parts.join("");
}

function gDrawHTable() {
  var body = $("hTable").tBodies[0];
  if (!gNodes.length) { body.innerHTML = '<tr class="empty"><td colspan="2">no nodes</td></tr>'; return; }
  var html = "";
  for (var i = 0; i < gNodes.length; i++) {
    var tag = i === gStart ? '<span class="role st">start</span>'
            : i === gGoal  ? '<span class="role gl">goal</span>' : "";
    html += '<tr><td><input class="nameIn" id="nameIn' + i + '" data-i="' + i +
            '" maxlength="6" value="' + gNodes[i].label.replace(/"/g, "&quot;") + '">' + tag +
            '</td><td><input class="hIn" data-i="' + i + '" type="number" min="0" step="1" value="' +
            gNodes[i].h + '"></td></tr>';
  }
  body.innerHTML = html;
}

// The start is called S and the goal G. Taking the role takes the name too, so
// whoever held it is bumped to the next free letter. A name the user types by
// hand is left alone -- only assigning a role renames anything.
function gRoleLabel(i, want) {
  for (var k = 0; k < gNodes.length; k++)
    if (k !== i && gNodes[k].label === want) {
      gNodes[k].label = "";                 // clear first so nextLabel can reuse it
      gNodes[k].label = nextLabel();
    }
  gNodes[i].label = want;
}

// Keeps a name usable as a label: trimmed, short, and not already taken.
function gSetLabel(i, raw) {
  var want = String(raw).trim().slice(0, 6);
  if (!want) want = nextLabel();
  for (var k = 0; k < gNodes.length; k++)
    if (k !== i && gNodes[k].label === want) {
      var n = 2;
      while (gNodes.some(function (nd, j) { return j !== i && nd.label === want + n; })) n++;
      want = want + n;
      break;
    }
  gNodes[i].label = want;
}

// ------------------------------------------------------------ the checks
//
// On a graph these are the real thing: h is whatever the table says, so
// admissibility and consistency have to be tested, not assumed.

function gRunChecks() {
  var t = gTrueCost();
  var admRows = [], conRows = [], admBad = 0, conBad = 0;
  var admWorst = 0, admWhere = null, conWorst = 0, conWhere = null;

  for (var i = 0; i < gNodes.length; i++) {
    var hv = gNodes[i].h;
    if (t[i] < Infinity) {
      var okA = hv <= t[i] + 1e-9;
      admRows.push({ n: i, h: hv, t: t[i], ok: okA });
      if (!okA) { admBad++; if (hv - t[i] > admWorst) { admWorst = hv - t[i]; admWhere = i; } }
    }
    var nb = gNeighbours(i);
    for (var k = 0; k < nb.length; k++) {
      var rhs = nb[k].w + gNodes[nb[k].n].h;
      var okC = hv <= rhs + 1e-9;
      conRows.push({ n: i, h: hv, nb: nb[k].n, rhs: rhs, w: nb[k].w, ok: okC });
      if (!okC) { conBad++; if (hv - rhs > conWorst) { conWorst = hv - rhs; conWhere = [i, nb[k].n]; } }
    }
  }
  lastAdmBad = admBad; lastConBad = conBad;
  gDrawChecks(admBad, admWorst, admWhere, conBad, conWorst, conWhere);
  gDrawCheckTables(admRows, conRows);
}

function gDrawChecks(admBad, admWorst, admWhere, conBad, conWorst, conWhere) {
  // With no nodes left there is nothing to check. This used to fall through to
  // the detail line below, read gNodes[gGoal].h off undefined and throw --
  // which happened on deleting the last node, half-way through gResetSearch,
  // leaving the page unrecoverable without a reload.
  if (!gNodes.length) {
    $("checks").innerHTML = '<div class="chkRow"><span class="chkName">no graph</span>' +
      '<span class="chkDetail">add a node, or press Random graph</span></div>';
    $("checkNote").innerHTML = "";
    return;
  }
  var goalZero = Math.abs(gNodes[gGoal].h) < 1e-9;
  var rows = "";
  rows += '<div class="chkRow"><span class="chkName">h(goal) = 0</span>' +
          badge(goalZero, goalZero ? "yes" : "no") +
          '<span class="chkDetail">' +
          (goalZero ? "" : "h at " + gLabel(gGoal) + " is " + fmt(gNodes[gGoal].h) + ", not 0") +
          "</span></div>";
  rows += '<div class="chkRow"><span class="chkName">Admissible</span>' +
          badge(admBad === 0, admBad === 0 ? "never overestimates" : "OVERESTIMATES") +
          '<span class="chkDetail">' +
          (admBad === 0 ? "h(n) &le; t(n) at every node"
                        : admBad + " node" + (admBad === 1 ? "" : "s") + ", worst +" + fmt(admWorst) +
                          (admWhere !== null ? " at " + gLabel(admWhere) : "")) +
          "</span></div>";
  rows += '<div class="chkRow"><span class="chkName">Consistent</span>' +
          badge(conBad === 0, conBad === 0 ? "holds on every edge" : "BREAKS") +
          '<span class="chkDetail">' +
          (conBad === 0 ? "h(n) &le; c(n,n′) + h(n′) on every edge"
                        : conBad + " edge" + (conBad === 1 ? "" : "s") + ", worst +" + fmt(conWorst) +
                          (conWhere ? " on " + gLabel(conWhere[0]) + "→" + gLabel(conWhere[1]) : "")) +
          "</span></div>";
  $("checks").innerHTML = rows;
  $("checkNote").innerHTML = admBad === 0 && conBad === 0
    ? "Safe. A* returns a cheapest route, and a node already in the closed set never needs revisiting."
    : admBad === 0
      ? "Admissible but not consistent: the route is still cheapest, but a node can be reached more cheaply after it has been expanded. When that happens it goes back on the open list (REOPEN in the trace)."
      : "Not admissible — h overestimates at " + admBad + " node" + (admBad === 1 ? "" : "s") +
        ". A* can settle on a route that is not the cheapest.";
}

function gDrawCheckTables(admRows, conRows) {
  var a = rowScope === "route" ? admRows.filter(function (r) { return routeMark[r.n]; })
        : rowScope === "all"   ? admRows.slice()
        : admRows.slice().sort(function (x, y) { return (x.ok ? 1 : 0) - (y.ok ? 1 : 0); });
  var html = "";
  for (var i = 0; i < a.length; i++) {
    var r = a[i];
    html += '<tr class="' + (r.ok ? "" : "bad") + '"><td>' + gLabel(r.n) + "</td><td>" + fmt(r.h) +
            "</td><td>" + (r.ok ? "≤" : "<b>&gt;</b>") + "</td><td>" + fmt(r.t) + "</td><td>" +
            (r.ok ? "yes" : "<b>NO</b>") + "</td></tr>";
  }
  $("admTable").tBodies[0].innerHTML = html || '<tr class="empty"><td colspan="5">no nodes</td></tr>';
  $("admSub").textContent = a.length ? a.length + " nodes" : "";

  var c = rowScope === "route" ? conRows.filter(function (r) { return routeMark[r.n]; })
        : rowScope === "all"   ? conRows.slice()
        : conRows.slice().sort(function (x, y) { return (x.ok ? 1 : 0) - (y.ok ? 1 : 0); });
  html = "";
  for (var j = 0; j < c.length; j++) {
    var e = c[j];
    html += '<tr class="' + (e.ok ? "" : "bad") + '"><td>' + gLabel(e.n) + "</td><td>" + fmt(e.h) +
            "</td><td>" + (e.ok ? "≤" : "<b>&gt;</b>") + "</td><td>" + gLabel(e.nb) +
            "</td><td>" + fmt(e.w) + " + " + fmt(gNodes[e.nb].h) + " = " + fmt(e.rhs) +
            "</td><td>" + (e.ok ? "yes" : "<b>NO</b>") + "</td></tr>";
  }
  $("conTable").tBodies[0].innerHTML = html || '<tr class="empty"><td colspan="6">no edges</td></tr>';
  $("conSub").textContent = c.length ? c.length + " edges" : "";
}

// ------------------------------------------------------------- the search
//
// The same algorithm as the grid: f-ordered open list, closed set, goal tested
// on expansion. Only the neighbour relation and the step cost differ.

function gResetSearch() {
  runToken++;
  isRunning = false; paused = false; stepBudget = 0; turbo = false;
  var n = gNodes.length;
  gG = new Array(n).fill(Infinity);
  gFrom = new Array(n).fill(-1);
  gClosed = new Array(n).fill(0);
  gSeen = new Array(n).fill(0);
  routeMark = new Array(n).fill(0);
  expandedCount = 0; openLive = 0; closedLive = 0; curIdx = -1;
  gLookFrom = gLookTo = -1;
  heap = new Heap();
  clearTrace(); hidePopup();
  gRunChecks(); gDraw(); gDrawHTable();
  drawCounts(); gDrawOpenTable();
  $("runBtn").textContent = "Run";
  $("pauseBtn").disabled = true; $("pauseBtn").textContent = "Pause";
  setStatus(gPendingNote ? gPendingNote
          : gNodes.length ? "Ready. Add nodes and edges, or press Run."
          : "No graph yet — press Random graph, or use Add node.");
  gPendingNote = null;
}

function gDrawOpenTable() {
  var body = $("openTable").tBodies[0], best = {};
  for (var k = 0; k < heap.a.length; k++) {
    var e = heap.a[k];
    if (gClosed[e.idx]) continue;
    if (!best[e.idx] || e.f < best[e.idx].f) best[e.idx] = e;
  }
  var list = [];
  for (var key in best) list.push(best[key]);
  list.sort(function (x, y) {
    if (Math.abs(x.f - y.f) > 1e-9) return x.f - y.f;
    return tieLargerG ? y.g - x.g : tieRandom ? x.r - y.r : 0;
  });
  if (!list.length) { body.innerHTML = '<tr class="empty"><td colspan="4">empty</td></tr>'; return; }
  var html = "";
  for (var i = 0; i < list.length; i++)
    html += "<tr" + (i === 0 ? ' class="next"' : "") + "><td>" + gLabel(list[i].idx) + "</td><td>" +
            fmt(list[i].g) + "</td><td>" + fmt(list[i].f - list[i].g) + "</td><td><b>" +
            fmt(list[i].f) + "</b></td></tr>";
  body.innerHTML = html;
}

async function gSearch() {
  var myToken = ++runToken;
  var n = gNodes.length;
  if (!n) {                     // Run pressed with no graph: say so, stay usable
    isRunning = false; turbo = false;
    $("runBtn").textContent = "Run";
    $("pauseBtn").disabled = true;
    setStatus("No graph yet — press Random graph, or use Add node.");
    return;
  }
  isRunning = true; turboTick = 0;
  gG = new Array(n).fill(Infinity);
  gFrom = new Array(n).fill(-1);
  gClosed = new Array(n).fill(0);
  gSeen = new Array(n).fill(0);
  routeMark = new Array(n).fill(0);
  expandedCount = 0; openLive = 1; closedLive = 0; curIdx = -1;
  heap = new Heap();
  clearTrace();

  gG[gStart] = 0; gSeen[gStart] = 1;
  heap.push({ idx: gStart, g: 0, f: gNodes[gStart].h });
  trace("START", gStart, 0, gNodes[gStart].h, null, "pushed onto the open list", "push");
  recordPath(gStart, 0, gNodes[gStart].h);
  gDraw(); drawCounts(); gDrawOpenTable(); drawPathTable();

  while (heap.size()) {
    if (myToken !== runToken) return;
    var cur = heap.pop();
    if (gClosed[cur.idx]) {
      trace("STALE", cur.idx, cur.g, cur.f - cur.g, null, "already expanded — an old copy, discarded", "stale");
      popup("stale copy of " + gLabel(cur.idx), "already in the closed set &mdash; discard", "stale");
      gDrawOpenTable();
      if (!(await gate(myToken))) return;
      continue;
    }
    gClosed[cur.idx] = 1; openLive--; closedLive++; expandedCount++;
    var prevCur = curIdx; curIdx = cur.idx;
    gDraw(); drawCounts(); gDrawOpenTable();
    markPathTaken(cur.idx, cur.g); drawPathTable();
    trace("EXPAND", cur.idx, cur.g, cur.f - cur.g, gFrom[cur.idx] < 0 ? null : gFrom[cur.idx],
          "lowest f on the open list", "expand");
    popup("expand " + gLabel(cur.idx) + "   f = " + fmt(cur.g) + " + " + fmt(cur.f - cur.g) +
          " = " + fmt(cur.f), "lowest f on the open list &mdash; no other node promises less", "expand");
    if (!(await gate(myToken))) return;

    if (cur.idx === gGoal) {
      trace("GOAL", gGoal, cur.g, gNodes[gGoal].h, gFrom[gGoal] < 0 ? null : gFrom[gGoal],
            lastAdmBad === 0 ? "goal expanded — stop, route is cheapest"
                             : "goal expanded — stop, but h overestimates so this may not be cheapest", "goal");
      popup("goal " + gLabel(gGoal) + " expanded",
            lastAdmBad === 0 ? "stop &mdash; h never overestimates, so this route is cheapest"
                             : "stop &mdash; but h overestimates here, so this route may NOT be cheapest", "goal");
      gFinish(myToken, cur.g);
      return;
    }

    var nb = gNeighbours(cur.idx);
    for (var k = 0; k < nb.length; k++) {
      var ni = nb[k].n, w = nb[k].w;
      // mark which neighbour this step is about, so the ring and the caption
      // always describe the same node when the animation pauses
      gLookFrom = cur.idx; gLookTo = ni;
      // h here is typed in or random, so it need not be consistent, and a node
      // can be reached more cheaply after it was expanded. Then it goes back on
      // the open list; skipping it can return a route that is not the cheapest
      // even when h is admissible.
      var reopen = gClosed[ni] && gG[cur.idx] + w < gG[ni] - 1e-9;
      if (reopen) { gClosed[ni] = 0; closedLive--; openLive++; }
      if (gClosed[ni]) {
        trace("CLOSED", ni, gG[ni], gNodes[ni].h, cur.idx, "already expanded — skip", "skip");
        popup(gLabel(ni) + " is already in the closed set", "skip it", "skip");
        gDraw();
        if (!(await gate(myToken, 0.34))) { gLookFrom = gLookTo = -1; return; }
        continue;
      }
      var ng = gG[cur.idx] + w, nh = gNodes[ni].h;
      if (ng < gG[ni]) {
        var was = gG[ni];
        gG[ni] = ng; gFrom[ni] = cur.idx;
        if (!gSeen[ni]) { gSeen[ni] = 1; openLive++; }
        heap.push({ idx: ni, g: ng, f: ng + nh });
        recordPath(ni, ng, nh); drawPathTable();
        trace(reopen ? "REOPEN" : was === Infinity ? "DISCOVER" : "IMPROVE", ni, ng, nh, cur.idx,
              (reopen ? "already expanded, but cheaper than g = " + fmt(was) :
               was === Infinity ? "first route here" : "cheaper than g = " + fmt(was)) +
              " — cost " + fmt(gG[cur.idx]) + " + " + fmt(w) + " = " + fmt(ng), "push");
        popup((reopen ? "reopen " : was === Infinity ? "discover " : "improve ") + gLabel(ni) + "   g = " +
              fmt(gG[cur.idx]) + " + " + fmt(w) + " = " + fmt(ng) + ",  f = " + fmt(ng + nh),
              was === Infinity ? "not seen before &mdash; record and push"
                               : "beats the old g of " + fmt(was) + " &mdash; push again", "push");
      } else {
        trace("KEEP", ni, gG[ni], nh, cur.idx,
              "route through here costs " + fmt(ng) + ", not better than " + fmt(gG[ni]), "keep");
        popup(gLabel(ni) + ": " + fmt(ng) + " is not better than " + fmt(gG[ni]), "leave its g alone", "keep");
      }
      gDraw(); drawCounts(); gDrawOpenTable();
      if (!(await gate(myToken, 0.34))) { gLookFrom = gLookTo = -1; return; }
    }
    gLookFrom = gLookTo = -1;
  }

  turbo = false; flushTrace(); drawPathTable(); curIdx = -1;
  gDraw(); drawCounts(); gDrawOpenTable();
  trace("FAIL", null, null, null, null, "open list is empty — no route exists", "goal");
  $("routeVerdict").textContent = "No route from " + gLabel(gStart) + " to " + gLabel(gGoal) + ".";
  $("routeVerdict").className = "verdictLine bad";
  setStatus("No route — " + expandedCount + " nodes expanded.");
  isRunning = false; $("runBtn").textContent = "Run"; $("pauseBtn").disabled = true;
}

function gFinish(myToken, cost) {
  if (myToken !== runToken) return;
  isRunning = false; turbo = false; flushTrace(); drawPathTable(); curIdx = -1;

  var path = [];
  for (var at = gGoal; at !== -1; at = gFrom[at]) path.push(at);
  path.reverse();
  for (var p = 0; p < path.length; p++) routeMark[path[p]] = 1;
  gDraw(); drawCounts(); gDrawOpenTable(); gRunChecks();

  var truth = gTrueCost()[gStart];
  var html = "";
  for (var i = 0; i < path.length; i++) {
    var node = path[i], step = "";
    if (i > 0) step = gLabel(path[i - 1]) + "→" + gLabel(node);
    html += "<tr><td>" + i + "</td><td>" + gLabel(node) + "</td><td>" + step + "</td><td>" +
            fmt(gG[node]) + "</td><td>" + fmt(gNodes[node].h) + "</td><td><b>" +
            fmt(gG[node] + gNodes[node].h) + "</b></td></tr>";
  }
  $("routeTable").tBodies[0].innerHTML = html;

  var v = $("routeVerdict");
  var names = path.map(gLabel).join("-");
  if (truth < Infinity && cost > truth + 1e-9) {
    v.innerHTML = "Route <b>" + names + "</b> costs <b>" + fmt(cost) +
      "</b>. Dijkstra says the cheapest is <b>" + fmt(truth) + "</b>. <b>Not the cheapest</b> — " +
      "h overestimates, so it is not admissible on this graph.";
    v.className = "verdictLine bad";
  } else {
    v.innerHTML = "Route <b>" + names + "</b> costs <b>" + fmt(cost) +
      "</b>, and Dijkstra agrees that is the cheapest. Expanded <b>" + expandedCount + "</b> nodes.";
    v.className = "verdictLine good";
  }
  setStatus("Done — " + names + ", cost " + fmt(cost) + ", " + expandedCount + " expanded.");
  $("runBtn").textContent = "Run"; $("pauseBtn").disabled = true;
  $("pauseBtn").textContent = "Pause"; paused = false;
}

// The worked example: a small graph with a hand-written h(n), the shape these
// problems take on paper.
//
// A* returns the cheapest route here, S-A-D-F-G at 11, and the verdict panel
// confirms it against Dijkstra. h is still not admissible -- it overestimates
// at C, 15 against a true remaining cost of 12 -- but C never comes off the
// open list, so the overestimate costs nothing. That is the point worth making:
// the admissibility table reads NO while the answer is right.
//
// Everything here -- the nine edge weights, the eight h values, the expansion
// order S-A-D-F-G and the cost of 11 -- is the handout's own worked answer, so
// it can be checked against it line by line. Do not "improve" the numbers.
//
// To show an overestimate that DOES cost the answer, raise h(A) from 7 to 12 in
// the Nodes panel: A* then takes S-B-E-G at 14 and the route panel turns red.
//
// The layout is checked: no edge line passes within 30px of an unrelated node,
// no cost label collides, and nothing clips the canvas.
function gExample() {
  gNodes = [];
  gEdges = [];
  // Positions traced from the figure in the handout: S-B-E-G straight across the
  // middle, A-D-F arcing over the top, C below S. Edge weights and h(n) are the
  // handout's, unchanged -- the point of this example is that he recognises it.
  var spec = [["S",  70, 210, 10], ["A", 215,  95,  7], ["B", 230, 210, 10],
              ["C", 215, 355, 15], ["D", 390,  80,  1], ["E", 400, 210,  8],
              ["F", 545,  95,  1], ["G", 700, 210,  0]];
  for (var i = 0; i < spec.length; i++)
    gNodes.push({ label: spec[i][0], x: spec[i][1], y: spec[i][2], h: spec[i][3] });
  var ed = [[0,1,3],[0,2,2],[0,3,1],[1,4,6],[4,6,1],[6,7,1],[2,5,4],[5,7,8],[3,7,20]];
  for (var k = 0; k < ed.length; k++)
    gEdges.push({ a: ed[k][0], b: ed[k][1], w: ed[k][2] });
  gStart = 0; gGoal = 7;
  gPendingNote = "Worked example loaded \u2014 S to G. h is written by hand and " +
                 "overestimates at C, yet the route still comes back cheapest, " +
                 "because C never leaves the open list. Raise h(A) to 12 to see an " +
                 "overestimate that does cost the answer.";
  gResetSearch();
}

// ------------------------------------------------- random graph generation

function gRandom() {
  var count = 8 + ((Math.random() * 3) | 0);
  gNodes = []; gEdges = [];
  var cols = Math.ceil(Math.sqrt(count)), i;
  for (i = 0; i < count; i++) {
    var r = (i / cols) | 0, c = i % cols;
    gNodes.push({
      label: "",
      x: 70 + c * ((GW - 140) / Math.max(1, cols - 1)) + (Math.random() * 30 - 15),
      y: 70 + r * ((GH - 140) / Math.max(1, Math.ceil(count / cols) - 1)) + (Math.random() * 30 - 15),
      h: 0
    });
  }
  gStart = 0; gGoal = count - 1;
  for (i = 0; i < count; i++)
    gNodes[i].label = i === gStart ? "S" : i === gGoal ? "G" : "";
  var pool = "ABCDEFHIJKLMNOPQRTUVWXYZ", pi = 0;
  for (i = 0; i < count; i++) if (!gNodes[i].label) gNodes[i].label = pool[pi++];

  // a spanning path first, so the goal is always reachable
  var order = [];
  for (i = 0; i < count; i++) order.push(i);
  for (i = order.length - 1; i > 0; i--) {
    var j = (Math.random() * (i + 1)) | 0, t = order[i]; order[i] = order[j]; order[j] = t;
  }
  function addEdge(a, b) {
    if (a === b) return;
    for (var k = 0; k < gEdges.length; k++)
      if ((gEdges[k].a === a && gEdges[k].b === b) || (gEdges[k].a === b && gEdges[k].b === a)) return;
    gEdges.push({ a: a, b: b, w: 1 + ((Math.random() * 9) | 0) });
  }
  for (i = 1; i < order.length; i++) addEdge(order[i - 1], order[i]);
  var extra = Math.max(2, (count * 0.7) | 0);
  for (i = 0; i < extra; i++)
    addEdge((Math.random() * count) | 0, (Math.random() * count) | 0);

  gAssignH($("gAdm").checked);
  rowScope = rowScope || "viol";
  gResetSearch();
}

// h is a TABLE, not a formula. Admissible mode scales the true cost down by a
// random factor so h <= t(n) everywhere; the other mode inflates a couple of
// nodes past the truth, which is what makes the admissibility table interesting.
function gAssignH(admissible) {
  if (!gNodes.length) return;        // the h checkbox can be toggled with no graph
  var t = gTrueCost(), i;
  for (i = 0; i < gNodes.length; i++) {
    var truth = t[i] < Infinity ? t[i] : 0;
    gNodes[i].h = Math.max(0, Math.round(truth * (0.45 + Math.random() * 0.5)));
  }
  gNodes[gGoal].h = 0;
  if (!admissible) {
    var picks = 1 + ((Math.random() * 2) | 0);
    for (i = 0; i < picks; i++) {
      var n = (Math.random() * gNodes.length) | 0;
      if (n === gGoal) continue;
      var truth2 = t[n] < Infinity ? t[n] : 5;
      gNodes[n].h = Math.round(truth2 + 2 + Math.random() * 6);
    }
  }
}

// ------------------------------------------------------------ interaction

function gPoint(ev) {
  var svg = $("gcanvas"), r = svg.getBoundingClientRect();
  var vb = svg.viewBox.baseVal;
  return { x: (ev.clientX - r.left) / r.width * vb.width,
           y: (ev.clientY - r.top) / r.height * vb.height };
}

function gHit(p) {
  for (var i = gNodes.length - 1; i >= 0; i--) {
    var dx = gNodes[i].x - p.x, dy = gNodes[i].y - p.y;
    if (dx * dx + dy * dy <= 23 * 23) return i;
  }
  return -1;
}

function gRemoveNode(i) {
  var killedStart = (gStart === i), killedGoal = (gGoal === i);
  var lostStart = killedStart ? gNodes[i].label : null;
  var lostGoal  = killedGoal  ? gNodes[i].label : null;

  gEdges = gEdges.filter(function (e) { return e.a !== i && e.b !== i; })
                 .map(function (e) {
                   return { a: e.a > i ? e.a - 1 : e.a, b: e.b > i ? e.b - 1 : e.b, w: e.w };
                 });
  gNodes.splice(i, 1);

  // Shift indices that sat after the removed one. This used to clamp FIRST and
  // then shift, which double-counted and silently moved the goal to the wrong
  // node whenever anything before it was deleted.
  if (gStart > i) gStart--;
  if (gGoal  > i) gGoal--;

  if (!gNodes.length) { gStart = gGoal = 0; return; }
  if (killedStart) gStart = 0;
  if (killedGoal)  gGoal  = gNodes.length - 1;
  gStart = Math.min(Math.max(gStart, 0), gNodes.length - 1);
  gGoal  = Math.min(Math.max(gGoal, 0),  gNodes.length - 1);
  if (gStart === gGoal && gNodes.length > 1) gGoal = (gStart + 1) % gNodes.length;

  if (lostStart) {
    var was = gNodes[gStart].label;
    gRoleLabel(gStart, "S");
    gPendingNote = "Deleted the start \u2014 " + was + " takes over and is now S. " +
                   "Use the Start tool to move it.";
  } else if (lostGoal) {
    var wasG = gNodes[gGoal].label;
    gRoleLabel(gGoal, "G");
    gPendingNote = "Deleted the goal \u2014 " + wasG + " takes over and is now G. " +
                   "Use the Goal tool to move it.";
  }
}

function gWireCanvas() {
  var svg = $("gcanvas");

  svg.addEventListener("mousedown", function (ev) {
    if (!gmode) return;
    ev.preventDefault();
    var p = gPoint(ev), hit = gHit(p);

    if (gTool === "node" && hit < 0) {
      gNodes.push({ label: nextLabel(), x: p.x, y: p.y, h: 0 });
      gResetSearch(); return;
    }
    if (hit < 0) { gEdgeFrom = -1; gDraw(); return; }

    if (gTool === "del")   { gRemoveNode(hit); gResetSearch(); return; }
    if (gTool === "start") {
      if (hit === gGoal) {
        setStatus(gLabel(hit) + " is already the goal. Move the goal first, or pick another node.");
        return;
      }
      gStart = hit; gRoleLabel(hit, "S");
      gPendingNote = "S is the start.";
      gResetSearch(); return;
    }
    if (gTool === "goal") {
      if (hit === gStart) {
        setStatus(gLabel(hit) + " is already the start. Move the start first, or pick another node.");
        return;
      }
      gGoal = hit; gRoleLabel(hit, "G");
      gPendingNote = "G is the goal.";
      gResetSearch(); return;
    }
    if (gTool === "edge") {
      if (gEdgeFrom < 0) { gEdgeFrom = hit; gDraw(); return; }
      if (gEdgeFrom !== hit) {
        var w = Math.max(1, +$("edgeW").value || 1), dup = false;
        for (var k = 0; k < gEdges.length; k++)
          if ((gEdges[k].a === gEdgeFrom && gEdges[k].b === hit) ||
              (gEdges[k].a === hit && gEdges[k].b === gEdgeFrom)) { gEdges[k].w = w; dup = true; }
        if (!dup) gEdges.push({ a: gEdgeFrom, b: hit, w: w });
      }
      gEdgeFrom = -1; gResetSearch(); return;
    }
    gDrag = hit;
  });

  svg.addEventListener("mousemove", function (ev) {
    if (!gmode || gDrag < 0) return;
    var p = gPoint(ev);
    gNodes[gDrag].x = Math.max(30, Math.min(GW - 30, p.x));
    gNodes[gDrag].y = Math.max(40, Math.min(GH - 40, p.y));
    gDraw();
  });
  document.addEventListener("mouseup", function () { gDrag = -1; });

  $("hTable").addEventListener("change", function (ev) {
    var el = ev.target;
    if (el.classList.contains("hIn")) {
      gNodes[+el.dataset.i].h = Math.max(0, +el.value || 0);
      gResetSearch();
    } else if (el.classList.contains("nameIn")) {
      var i = +el.dataset.i;
      gSetLabel(i, el.value);
      gResetSearch();
      var again = $("nameIn" + i);
      if (again) { again.focus(); again.select(); }
    }
  });

  // double-click a node on the canvas to rename it
  $("gcanvas").addEventListener("dblclick", function (ev) {
    if (!gmode) return;
    var hit = gHit(gPoint(ev));
    if (hit < 0) return;
    var box = $("nameIn" + hit);
    if (box) { box.scrollIntoView({ block: "nearest" }); box.focus(); box.select(); }
  });
}

// `hidden` is an HTMLElement property; <svg> is an SVGElement and does not
// reflect it, so set the attribute directly and it works for both.
function show(id, on) {
  var el = $(id);
  if (!el) return;
  if (on) el.removeAttribute("hidden"); else el.setAttribute("hidden", "");
}

function setMode(m) {
  gmode = (m === "graph");
  show("board", !gmode);
  show("gcanvas", gmode);
  show("graphRow", gmode);
  show("hPanel", gmode);
  // a graph has no walls, no movement rule and no coordinate heuristic, so
  // those controls are hidden outright rather than left sitting there greyed
  show("gridSearchBits", !gmode);
  show("gridMapRow", !gmode);
  setStatus(gmode ? "Graph mode \u2014 press Random graph, or add nodes and edges yourself."
                  : "Grid mode \u2014 drag on the grid to draw walls.");
  if (gmode) { if (!gNodes.length) gRandom(); else gResetSearch(); }
  else { resetSearch(); }
}

// ---------------------------------------------------------------- start up

wire();
buildGrid(false);
clearMap();

// open index.html#graph to land straight in graph mode.
// Guarded: this file is also loaded outside a browser by tools/jsrun.js,
// where `location` does not exist.
if (typeof location !== "undefined" && location.hash === "#graph") {
  var b = document.querySelector('#segMode button[data-mode="graph"]');
  if (b) {
    document.querySelectorAll("#segMode button").forEach(function (x) { x.classList.remove("on"); });
    b.classList.add("on");
  }
  setMode("graph");
}
