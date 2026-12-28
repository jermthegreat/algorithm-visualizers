/* A* and D* Lite on the same robot problem, as recorders.

   A robot crosses a grid it does not fully know. It plans a shortest route on
   the map it believes, walks it, and every time it sees that the map was wrong
   it plans again. The two planners differ only in how they plan again:

     'fwd'   A*: a new search from the robot to the goal, from scratch, every
             time the route is blocked or a wall turns out not to be there.
     'dstar' D* Lite (Koenig & Likhachev, AAAI 2002), the basic version of
             their Figure 3: it searches from the goal to the robot, keeps its
             g and rhs values between searches, and repairs them starting from
             the cells next to what changed.

   The page never runs a search itself. It asks for a complete run, which
   comes back as a list of events (sense, search, expand, rekey, path, move),
   each carrying the cell values it changed as [cell, field, old, new], so
   stepping backwards is undoing those writes. Counters are recorded at every
   event, so every chart is an index into arrays.

   The model, shared by both:
     - 4-connected grid, every step costs 1, h = Manhattan distance;
     - the robot sees every cell within `sense` steps (diagonals included) after
       every move; what it has not seen it takes from its prior map: nothing
       (the freespace assumption), the true map, or an out-of-date one;
     - scheduled world events (a door closing) change the true map at a given
       move, and the robot is told at once;
     - open-list ties: f first, then the smaller g, then first in. D* Lite's
       key [f; min(g, rhs)] fixes the second rule, so A* uses it too by
       default (opts.ties = 'largeg' gives A* the usual larger-g rule);
     - a search's target counts as expanded when it is popped, as in the A*
       lab's C++ solution. D* Lite's first search is then exactly an A*
       search from the goal to the robot, cell for cell (tools/check.js
       holds it to one). */

(function (root) {
'use strict';

var INF = Infinity;
var DR = [0, 1, 0, -1], DC = [1, 0, -1, 0];          // right, down, left, up

// per-cell fields the recorder tracks, and the values of ST
var G = 0, RHS = 1, ST = 2, BEL = 3, SEEN = 4, HEAT = 5, TRUTH = 6;
var NONE = 0, OPEN = 1, CLOSED = 2;

var ALGOS = {
  fwd:   { name: 'A*',          short: 'A*',      color: '#1F6FB2', dir: 'robot → goal, from scratch' },
  dstar: { name: 'D* Lite',     short: 'D* Lite', color: '#9D2235', dir: 'goal → robot, repaired' }
};
var ORDER = ['fwd', 'dstar'];

/* ------------------------------------------------------------- grids */

// mulberry32: small, seedable, the same on every machine
function rng(seed) {
  var a = seed >>> 0;
  return function () {
    a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function neighbourTable(rows, cols) {
  var n = rows * cols, nb = new Int32Array(n * 4).fill(-1);
  for (var s = 0; s < n; s++) {
    var r = (s / cols) | 0, c = s % cols;
    for (var d = 0; d < 4; d++) {
      var nr = r + DR[d], nc = c + DC[d];
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) nb[s * 4 + d] = nr * cols + nc;
    }
  }
  return nb;
}

// distances from src over open cells; walls and unreachable cells get INF
function bfs(rows, cols, wall, src, nb) {
  nb = nb || neighbourTable(rows, cols);
  var n = rows * cols, dist = new Float64Array(n).fill(INF);
  if (wall[src]) return dist;
  var q = new Int32Array(n), head = 0, tail = 0;
  dist[src] = 0; q[tail++] = src;
  while (head < tail) {
    var s = q[head++];
    for (var d = 0; d < 4; d++) {
      var t = nb[s * 4 + d];
      if (t >= 0 && !wall[t] && dist[t] === INF) { dist[t] = dist[s] + 1; q[tail++] = t; }
    }
  }
  return dist;
}

function manhattan(cols, a, b) {
  return Math.abs(((a / cols) | 0) - ((b / cols) | 0)) + Math.abs(a % cols - b % cols);
}

function rc(cols, s) { return [(s / cols) | 0, s % cols]; }

/* ------------------------------------------------------------- maps */

function clearAround(wall, rows, cols, s) {
  var r = (s / cols) | 0, c = s % cols;
  wall[s] = 0;
  for (var d = 0; d < 4; d++) {
    var nr = r + DR[d], nc = c + DC[d];
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) wall[nr * cols + nc] = 0;
  }
}

function reachable(rows, cols, wall, a, b) { return bfs(rows, cols, wall, a)[b] < INF; }

// depth-first maze on the odd cells, then a few walls knocked out so that
// there is more than one way through (a perfect maze has no detours to find)
function maze(n, seed) {
  var R = rng(seed), wall = new Uint8Array(n * n).fill(1);
  var stack = [[1, 1]];
  wall[n + 1] = 0;
  while (stack.length) {
    var top = stack[stack.length - 1], r = top[0], c = top[1], opts = [];
    for (var d = 0; d < 4; d++) {
      var nr = r + 2 * DR[d], nc = c + 2 * DC[d];
      if (nr > 0 && nr < n - 1 && nc > 0 && nc < n - 1 && wall[nr * n + nc]) opts.push(d);
    }
    if (!opts.length) { stack.pop(); continue; }
    var dd = opts[(R() * opts.length) | 0];
    wall[(r + DR[dd]) * n + c + DC[dd]] = 0;
    wall[(r + 2 * DR[dd]) * n + c + 2 * DC[dd]] = 0;
    stack.push([r + 2 * DR[dd], c + 2 * DC[dd]]);
  }
  for (var r2 = 1; r2 < n - 1; r2++) for (var c2 = 1; c2 < n - 1; c2++) {
    var s = r2 * n + c2;
    if (!wall[s] || (r2 % 2) === (c2 % 2)) continue;       // only walls between two cells
    if (R() < 0.1) wall[s] = 0;
  }
  return { wall: wall, start: n + 1, goal: (n - 2) * n + n - 2 };
}

function scattered(n, seed, p) {
  for (var k = 0; k < 200; k++) {
    var R = rng(seed * 7919 + k), wall = new Uint8Array(n * n);
    for (var s = 0; s < n * n; s++) wall[s] = R() < p ? 1 : 0;
    var start = 0, goal = n * n - 1;
    clearAround(wall, n, n, start); clearAround(wall, n, n, goal);
    if (reachable(n, n, wall, start, goal)) return { wall: wall, start: start, goal: goal };
  }
  throw new Error('no reachable map');
}

// rooms of side 4 between walls on every fifth line, one door per wall
// segment, some of the doors shut
function rooms(n, seed) {
  for (var k = 0; k < 200; k++) {
    var R = rng(seed * 104729 + k), wall = new Uint8Array(n * n);
    var lines = [];
    for (var w = 5; w < n - 1; w += 5) lines.push(w);
    lines.forEach(function (w) { for (var i = 0; i < n; i++) { wall[w * n + i] = 1; wall[i * n + w] = 1; } });
    var bounds = [-1].concat(lines, [n]);
    lines.forEach(function (w) {
      for (var b = 0; b + 1 < bounds.length; b++) {
        var lo = bounds[b] + 1, hi = bounds[b + 1] - 1;
        if (hi < lo) continue;
        if (R() < 0.25) continue;                                   // a shut door
        var at = lo + ((R() * (hi - lo + 1)) | 0);
        wall[w * n + at] = 0;                                       // door in a horizontal wall
        var at2 = lo + ((R() * (hi - lo + 1)) | 0);
        wall[at2 * n + w] = 0;                                      // door in a vertical wall
      }
    });
    var start = n + 1, goal = (n - 2) * n + n - 2;
    wall[start] = 0; wall[goal] = 0;
    if (reachable(n, n, wall, start, goal)) return { wall: wall, start: start, goal: goal };
  }
  throw new Error('no reachable map');
}

/* The robot starts in a small room in the top-left corner and the goal is in
   one in the bottom-right; the rest is open floor. Each room has a door
   facing the other room (the short way) and one on its far side (a detour).
   Start and goal are diagonal, so every cell between them ties on f, and the
   first search fills in values for the whole middle of the map: there is
   something to reuse when a door shuts. Shutting either short-way door
   costs a similar detour; what differs is how much of the map's
   goal distances it changes. */
function doors(n) {
  n = Math.max(n, 15);
  var wall = new Uint8Array(n * n), a = 3, b = n - 4;
  function room(cr, cc) {
    for (var i = -2; i <= 2; i++) {
      wall[(cr - 2) * n + cc + i] = 1; wall[(cr + 2) * n + cc + i] = 1;
      wall[(cr + i) * n + cc - 2] = 1; wall[(cr + i) * n + cc + 2] = 1;
    }
  }
  room(a, a); room(b, b);
  var nearDoor = (a + 2) * n + a, nearAlt = (a - 2) * n + a;      // bottom (short way), top
  var farDoor = (b - 2) * n + b, farAlt = (b + 2) * n + b;        // top (short way), bottom
  [nearDoor, nearAlt, farDoor, farAlt].forEach(function (s) { wall[s] = 0; });
  return { wall: wall, start: a * n + a, goal: b * n + b, nearDoor: nearDoor, farDoor: farDoor, n: n };
}

/* The small demo: 11 x 11, open, the robot on the left edge and the goal on
   the right, and five wall cells across the straight route that the robot
   cannot see until it is next to them. Both planners first plan the straight
   line, walk into the wall, and plan again. */
function demo() {
  var n = 11, wall = new Uint8Array(n * n);
  for (var r = 3; r <= 7; r++) wall[r * n + 5] = 1;
  return { wall: wall, start: 5 * n, goal: 5 * n + n - 1, n: n };
}

/* Every preset: the true map, what the robot believes at the start, and any
   world events. `sense` is how far the robot sees. */
var PRESETS = {
  demo:     { label: 'A wall in the way (small, start here)', short: 'the small demo', prior: 'none' },
  maze:     { label: 'Maze, unknown',                     short: 'the maze',            prior: 'none' },
  scatter:  { label: 'Scattered walls, unknown',          short: 'scattered walls',     prior: 'none' },
  rooms:    { label: 'Rooms and doors, unknown',          short: 'rooms and doors',     prior: 'none' },
  oldmap:   { label: 'Out-of-date map',                   short: 'the out-of-date map', prior: 'old' },
  known:    { label: 'Known map, nothing changes',        short: 'the known map',       prior: 'truth' },
  doorNear: { label: 'Known map, a door near the robot shuts', short: 'the door near the robot', prior: 'truth' },
  doorFar:  { label: 'Known map, a door near the goal shuts',  short: 'the door near the goal',  prior: 'truth' }
};
var PRESET_ORDER = ['demo', 'maze', 'scatter', 'rooms', 'oldmap', 'known', 'doorNear', 'doorFar'];

function makeWorld(preset, n, seed, sense) {
  var base, events = [];
  if (preset === 'demo') { base = demo(); n = base.n; }
  else if (preset === 'maze') base = maze(n, seed);
  else if (preset === 'rooms') base = rooms(n, seed);
  else if (preset === 'doorNear' || preset === 'doorFar') {
    base = doors(n); n = base.n;
    events.push({ move: 1, cell: preset === 'doorNear' ? base.nearDoor : base.farDoor, wall: 1 });
  } else base = scattered(n, seed, 0.26);

  var truth = base.wall, prior;
  var kind = PRESETS[preset] ? PRESETS[preset].prior : 'none';
  if (kind === 'truth') prior = truth.slice();
  else if (kind === 'old') prior = oldMap(n, truth, base.start, base.goal, seed);
  else prior = new Uint8Array(n * n);
  return { preset: preset, rows: n, cols: n, truth: truth, prior: prior,
           start: base.start, goal: base.goal, events: events,
           sense: sense === undefined ? 1 : sense, seed: seed };
}

// the true map with a third of its walls missing and as many walls that are
// no longer there; the robot finds out both ways
function oldMap(n, truth, start, goal, seed) {
  for (var k = 0; k < 200; k++) {
    var R = rng(seed * 31337 + k), prior = truth.slice(), moved = 0;
    for (var s = 0; s < n * n; s++) if (truth[s] && R() < 0.33) { prior[s] = 0; moved++; }
    var tries = 0;
    while (moved > 0 && tries++ < n * n * 4) {
      var c = (R() * n * n) | 0;
      if (truth[c] || prior[c] || manhattan(n, c, start) < 2 || manhattan(n, c, goal) < 2) continue;
      prior[c] = 1; moved--;
    }
    if (reachable(n, n, prior, start, goal)) return prior;
  }
  return truth.slice();
}

/* ------------------------------------------------------------- the heap

   Keys are compared on (k1, k2, k3); k3 is an insertion counter, so the order
   is total and both engines agree on it. Entries are never edited in place:
   a changed key is pushed again and the old entry is skipped when it
   surfaces (its version no longer matches). That is an implementation
   detail; the counters on the page count the logical operations (insert,
   update, remove, pop), not the pushes. */

function Heap() { this.a = []; this.b = []; this.c = []; this.s = []; this.v = []; }
Heap.prototype.size = function () { return this.s.length; };
Heap.prototype.less = function (i, j) {
  if (this.a[i] !== this.a[j]) return this.a[i] < this.a[j];
  if (this.b[i] !== this.b[j]) return this.b[i] < this.b[j];
  return this.c[i] < this.c[j];
};
Heap.prototype.swap = function (i, j) {
  var t;
  t = this.a[i]; this.a[i] = this.a[j]; this.a[j] = t;
  t = this.b[i]; this.b[i] = this.b[j]; this.b[j] = t;
  t = this.c[i]; this.c[i] = this.c[j]; this.c[j] = t;
  t = this.s[i]; this.s[i] = this.s[j]; this.s[j] = t;
  t = this.v[i]; this.v[i] = this.v[j]; this.v[j] = t;
};
Heap.prototype.push = function (k1, k2, k3, s, v) {
  var i = this.s.length;
  this.a.push(k1); this.b.push(k2); this.c.push(k3); this.s.push(s); this.v.push(v);
  while (i > 0) { var p = (i - 1) >> 1; if (!this.less(i, p)) break; this.swap(i, p); i = p; }
};
Heap.prototype.pop = function () {
  var n = this.s.length - 1;
  this.swap(0, n);
  var top = { k1: this.a[n], k2: this.b[n], k3: this.c[n], s: this.s[n], v: this.v[n] };
  this.a.pop(); this.b.pop(); this.c.pop(); this.s.pop(); this.v.pop();
  var i = 0;
  for (;;) {
    var l = 2 * i + 1, r = l + 1, m = i;
    if (l < n && this.less(l, m)) m = l;
    if (r < n && this.less(r, m)) m = r;
    if (m === i) break;
    this.swap(i, m); i = m;
  }
  return top;
};

/* ------------------------------------------------------------- recorder */

// the per-event series every chart reads
var SERIES = ['EXP', 'EM', 'MOV', 'QOP', 'OPEN', 'MEM', 'FIRST', 'REP', 'SAME', 'RET',
              'KM', 'OVER', 'UNDER', 'SRCH', 'ROB', 'PATH', 'REKEY'];

function Recorder(world, opts) {
  var n = world.rows * world.cols;
  this.world = world; this.n = n; this.cols = world.cols;
  this.rec = opts.record !== false;
  this.measure = opts.measure !== false;
  this.nb = neighbourTable(world.rows, world.cols);
  var g = new Float64Array(n).fill(INF), rhs = new Float64Array(n).fill(INF);
  this.S = [g, rhs, new Uint8Array(n), world.prior.slice(), new Uint8Array(n), new Int32Array(n), world.truth.slice()];
  this.init = this.S.map(function (a) { return a.slice(); });
  this.lastFin = new Float64Array(n).fill(NaN);    // g given by the last expansion that set one
  this.d = []; this.ev = [];
  this.A = {}; var A = this.A;
  SERIES.forEach(function (k) { A[k] = []; });
  this.c = { exp: 0, first: 0, rep: 0, same: 0, ret: 0, rekey: 0, moves: 0, mem: 0, open: 0,
             over: 0, under: 0, km: 0, search: -1, robot: world.start, path: -1,
             ins: 0, upd: 0, rem: 0, pop: 0, memMax: 0, openMax: 0 };
  this.searches = []; this.moves = []; this.paths = []; this.pending = [];
  this.prevDist = null;
  this.truthDist = bfs(world.rows, world.cols, world.truth, world.goal, this.nb);
  this.opt0 = this.truthDist[world.start];
}

Recorder.prototype.set = function (cell, f, v) {
  var a = this.S[f], o = a[cell];
  if (o === v) return;
  if (f <= RHS) {
    var had = this.S[G][cell] < INF || this.S[RHS][cell] < INF;
    a[cell] = v;
    var has = this.S[G][cell] < INF || this.S[RHS][cell] < INF;
    this.c.mem += (has ? 1 : 0) - (had ? 1 : 0);
  } else a[cell] = v;
  if (this.rec) this.d.push(cell, f, o, v);
};

Recorder.prototype.qop = function (kind) { this.c[kind]++; };

Recorder.prototype.emit = function (k, data) {
  if (this.c.mem > this.c.memMax) this.c.memMax = this.c.mem;
  if (this.c.open > this.c.openMax) this.c.openMax = this.c.open;
  if (!this.rec) { this.d.length = 0; return; }
  data = data || {};
  data.k = k; data.d = this.d; this.d = [];
  this.ev.push(data);
  var c = this.c, A = this.A;
  A.EXP.push(c.exp); A.EM.push(c.exp + c.moves); A.MOV.push(c.moves);
  A.QOP.push(c.ins + c.upd + c.rem + c.pop); A.OPEN.push(c.open); A.MEM.push(c.mem);
  A.FIRST.push(c.first); A.REP.push(c.rep); A.SAME.push(c.same); A.RET.push(c.ret);
  A.KM.push(c.km); A.OVER.push(c.over); A.UNDER.push(c.under); A.SRCH.push(c.search);
  A.ROB.push(c.robot); A.PATH.push(c.path); A.REKEY.push(c.rekey);
};

// sort an expansion into first time / repeat, and for a repeat: same value as
// last time, a new value, or (D* Lite) a retraction to ∞
Recorder.prototype.expanded = function (u, gNew, under) {
  var c = this.c, cat;
  c.exp++;
  if (this.S[HEAT][u] === 0) { cat = 'first'; c.first++; }
  else {
    c.rep++;
    if (under) { cat = 'retract'; c.ret++; }
    else if (gNew === this.lastFin[u]) { cat = 'same'; c.same++; }
    else cat = 'changed';
  }
  this.set(u, HEAT, this.S[HEAT][u] + 1);
  if (!under) this.lastFin[u] = gNew;
  return cat;
};

Recorder.prototype.newSearch = function (reason, info) {
  var c = this.c, w = this.world;
  if (this.searches.length) this.closeSearch();
  c.search++;
  var s = { i: c.search, ev: this.ev.length, reason: reason, robot: c.robot, moves: c.moves,
            changed: this.pending.length, cells: this.pending.slice(),
            exp0: c.exp, first0: c.first, rep0: c.rep, same0: c.same, ret0: c.ret,
            qop0: c.ins + c.upd + c.rem + c.pop, affected: null };
  if (this.pending.length) {
    var dr = INF, dg = INF, self = this;
    this.pending.forEach(function (x) {
      dr = Math.min(dr, manhattan(w.cols, x, c.robot));
      dg = Math.min(dg, manhattan(w.cols, x, w.goal));
    });
    s.distRobot = dr; s.distGoal = dg;
  }
  if (this.measure) {
    var dist = bfs(w.rows, w.cols, this.S[BEL], w.goal, this.nb);
    if (this.prevDist) {
      var a = 0;
      for (var i = 0; i < this.n; i++) if (dist[i] !== this.prevDist[i]) a++;
      s.affected = a;
    }
    this.prevDist = dist;
  }
  this.pending = [];
  if (info) for (var k in info) s[k] = info[k];
  this.searches.push(s);
  var e = { n: c.search, reason: reason };
  if (info) for (var k2 in info) e[k2] = info[k2];
  this.emit('search', e);
};

Recorder.prototype.closeSearch = function () {
  var s = this.searches[this.searches.length - 1], c = this.c;
  if (!s || s.exp !== undefined) return;
  s.exp = c.exp - s.exp0; s.first = c.first - s.first0; s.rep = c.rep - s.rep0;
  s.same = c.same - s.same0; s.ret = c.ret - s.ret0;
  s.qop = c.ins + c.upd + c.rem + c.pop - s.qop0;
  s.evEnd = this.ev.length - 1;
};

Recorder.prototype.path = function (cells, cost) {
  this.paths.push({ cells: cells, cost: cost, ev: this.ev.length, moves: this.c.moves, robot: this.c.robot });
  this.c.path = this.paths.length - 1;
  var s = this.searches[this.searches.length - 1];
  if (s && s.cost === undefined) { s.cost = cost; s.pathLen = cells ? cells.length : 0; }
  this.emit('path', { cells: cells, cost: cost });
};

/* ------------------------------------------------------------- A* */

function AStarPlanner(R, w, opts) {
  var S = R.S, nb = R.nb, cols = w.cols;
  var parent = new Int32Array(R.n).fill(-1), ver = new Int32Array(R.n);
  var touched = [], path = null, at = 0, seq = 0;
  var largeG = opts.ties === 'largeg';

  function search(reason, info) {
    // forget the last search: A* keeps nothing between searches
    for (var k = 0; k < touched.length; k++) {
      R.set(touched[k], G, INF); R.set(touched[k], ST, NONE);
    }
    touched = []; R.c.open = 0;
    R.newSearch(reason, info);

    var robot = R.c.robot, from = robot, to = w.goal;
    var heap = new Heap(), found = false;
    function h(s) { return manhattan(cols, s, to); }
    R.set(from, G, 0); R.set(from, ST, OPEN); touched.push(from); parent[from] = -1;
    ver[from]++; heap.push(h(from), 0, seq++, from, ver[from]); R.qop('ins'); R.c.open++;

    while (heap.size()) {
      var top = heap.pop(), s = top.s;
      if (S[ST][s] !== OPEN || top.v !== ver[s]) continue;          // superseded entry
      R.qop('pop'); R.c.open--;
      R.set(s, ST, CLOSED);
      var gs = S[G][s], cat = R.expanded(s, gs, false), nbs = [];
      if (s !== to) {
        for (var d = 0; d < 4; d++) {
          var t = nb[s * 4 + d];
          if (t < 0 || S[BEL][t] || S[ST][t] === CLOSED) continue;
          var ng = gs + 1;
          if (ng < S[G][t]) {
            var was = S[ST][t] === OPEN;
            R.set(t, G, ng); parent[t] = s;
            if (was) R.qop('upd'); else { R.set(t, ST, OPEN); touched.push(t); R.qop('ins'); R.c.open++; }
            ver[t]++; heap.push(ng + h(t), largeG ? -ng : ng, seq++, t, ver[t]);
            nbs.push([t, was ? 1 : 0, ng]);
          }
        }
      }
      R.emit('expand', { u: s, g: gs, h: h(s), cat: cat, nb: nbs, target: to });
      if (s === to) { found = true; break; }
    }
    if (!found) { path = null; R.path(null, INF); return; }
    var cells = [];
    for (var x = to; x !== -1; x = parent[x]) cells.push(x);
    cells.reverse();                                // parents lead back to the robot
    path = cells; at = 0;
    R.path(cells.slice(), cells.length - 1);
  }

  return {
    first: function () { search('first'); },
    next: function () { return path && at + 1 < path.length ? path[at + 1] : -1; },
    moved: function () { at++; },
    changed: function (changes) {
      var blocked = -1, opened = 0;
      if (path) for (var i = at; i < path.length; i++) if (S[BEL][path[i]]) { blocked = path[i]; break; }
      changes.forEach(function (ch) { if (!ch.to) opened++; });
      if (blocked >= 0) search('blocked', { at: blocked });
      else if (opened || !path) search('opened', { opened: opened });
      // only new walls, none on the route: costs only went up, and not on
      // this route, so it is still a shortest one; nothing to search
      else R.emit('keep', { n: changes.length });
    }
  };
}

/* ------------------------------------------------------------- D* Lite */

function DStarPlanner(R, w) {
  var S = R.S, nb = R.nb, cols = w.cols, goal = w.goal, n = R.n;
  var Gv = S[G], Rv = S[RHS], St = S[ST], Bel = S[BEL];
  var heap = new Heap(), ver = new Int32Array(n), seq = 0;
  var qcls = new Int8Array(n);              // 1 overconsistent in U, 2 underconsistent in U
  var qk1 = new Float64Array(n), qk2 = new Float64Array(n);   // the key each queued cell is filed under
  var lastClosed = [], sStart = w.start, sLast = w.start;

  function h(a, b) { return manhattan(cols, a, b); }
  function cost(u, v) { return Bel[u] || Bel[v] ? INF : 1; }
  function key(u) { var m = Math.min(Gv[u], Rv[u]); return [m + h(sStart, u) + R.c.km, m]; }
  function lt(a1, a2, b1, b2) { return a1 < b1 || (a1 === b1 && a2 < b2); }
  function setClass(u, k) {
    if (qcls[u] === 1) R.c.over--; else if (qcls[u] === 2) R.c.under--;
    qcls[u] = k;
    if (k === 1) R.c.over++; else if (k === 2) R.c.under++;
  }
  function enqueue(u) { var k = key(u); ver[u]++; heap.push(k[0], k[1], seq++, u, ver[u]); qk1[u] = k[0]; qk2[u] = k[1]; return k; }

  // rhs(u) = min over successors s' of c(u, s') + g(s'); then u is in U
  // exactly when it is locally inconsistent. A queued cell whose key comes
  // out the same keeps its place: no queue operation, and its tie order is
  // the one A* would give it (A* leaves a cell alone unless its g improves)
  function updateVertex(u, log) {
    var oldR = Rv[u], inQ = St[u] === OPEN;
    if (u !== goal) {
      var m = INF;
      for (var d = 0; d < 4; d++) {
        var t = nb[u * 4 + d];
        if (t >= 0 && cost(u, t) < INF && Gv[t] + 1 < m) m = Gv[t] + 1;
      }
      R.set(u, RHS, m);
    }
    var cons = Gv[u] === Rv[u], op = '';
    if (inQ && cons) { ver[u]++; R.set(u, ST, NONE); setClass(u, 0); R.qop('rem'); R.c.open--; op = 'rem'; }
    else if (inQ && !cons) {
      var k = key(u);
      setClass(u, Gv[u] > Rv[u] ? 1 : 2);
      if (k[0] !== qk1[u] || k[1] !== qk2[u]) { enqueue(u); R.qop('upd'); op = 'upd'; }
    }
    else if (!inQ && !cons) { enqueue(u); R.set(u, ST, OPEN); setClass(u, Gv[u] > Rv[u] ? 1 : 2); R.qop('ins'); R.c.open++; op = 'ins'; }
    if (log && (oldR !== Rv[u] || op)) log.push([u, oldR, Rv[u], op]);
  }

  function top() {                          // drop superseded entries
    while (heap.size()) {
      var s = heap.s[0];
      if (St[s] === OPEN && heap.v[0] === ver[s]) return true;
      heap.pop();
    }
    return false;
  }

  function computeShortestPath() {
    for (;;) {
      var any = top(), ks = key(sStart);
      if (!any) break;
      if (!(lt(heap.a[0], heap.b[0], ks[0], ks[1]) || Rv[sStart] !== Gv[sStart])) break;
      var t = heap.pop(), u = t.s, kNew = key(u);
      R.qop('pop');
      if (lt(t.k1, t.k2, kNew[0], kNew[1])) {
        // queued before k_m last grew: put back under its current key
        ver[u]++; heap.push(kNew[0], kNew[1], seq++, u, ver[u]); qk1[u] = kNew[0]; qk2[u] = kNew[1]; R.qop('ins');
        R.c.rekey++;
        R.emit('rekey', { u: u, old: [t.k1, t.k2], key: kNew });
        continue;
      }
      ver[u]++; R.c.open--; setClass(u, 0);
      var gOld = Gv[u], log = [], cat, d, p;
      if (Gv[u] > Rv[u]) {
        R.set(u, G, Rv[u]); R.set(u, ST, CLOSED); lastClosed.push(u);
        cat = R.expanded(u, Gv[u], false);
        for (d = 0; d < 4; d++) { p = nb[u * 4 + d]; if (p >= 0) updateVertex(p, log); }
        R.emit('expand', { u: u, kind: 'over', gOld: gOld, g: Gv[u], rhs: Rv[u], key: [t.k1, t.k2], cat: cat, nb: log, h: h(sStart, u), km: R.c.km });
      } else {
        R.set(u, G, INF); R.set(u, ST, CLOSED); lastClosed.push(u);
        cat = R.expanded(u, INF, true);
        updateVertex(u, log);
        for (d = 0; d < 4; d++) { p = nb[u * 4 + d]; if (p >= 0) updateVertex(p, log); }
        R.emit('expand', { u: u, kind: 'under', gOld: gOld, g: INF, rhs: Rv[u], key: [t.k1, t.k2], cat: cat, nb: log, h: h(sStart, u), km: R.c.km });
      }
    }
  }

  function bestNext(s) {
    var best = -1, bv = INF;
    for (var d = 0; d < 4; d++) {
      var t = nb[s * 4 + d];
      if (t >= 0 && cost(s, t) < INF && 1 + Gv[t] < bv) { bv = 1 + Gv[t]; best = t; }
    }
    return best;
  }

  function emitPath() {
    if (Gv[sStart] === INF) { R.path(null, INF); return; }
    var cells = [sStart], s = sStart;
    while (s !== goal && cells.length <= n) { s = bestNext(s); if (s < 0) break; cells.push(s); }
    R.path(cells, Gv[sStart]);
  }

  function forgetClosed() {               // "expanded in this search" is per search
    for (var k = 0; k < lastClosed.length; k++) if (St[lastClosed[k]] === CLOSED) R.set(lastClosed[k], ST, NONE);
    lastClosed = [];
  }

  return {
    first: function () {
      sStart = sLast = R.c.robot;
      R.newSearch('first', { km: 0 });
      R.set(goal, RHS, 0); R.set(goal, ST, OPEN); enqueue(goal); setClass(goal, 1); R.qop('ins'); R.c.open++;
      R.emit('seed', { cells: [goal], nb: [[goal, INF, 0, 'ins']] });
      computeShortestPath();
      emitPath();
    },
    next: function () { return Gv[sStart] === INF ? -1 : bestNext(sStart); },
    moved: function (to) { sStart = to; },
    changed: function (changes) {
      forgetClosed();
      var kmOld = R.c.km, add = h(sLast, sStart), last = sLast;
      R.c.km = kmOld + add; sLast = sStart;
      R.newSearch('change', { kmOld: kmOld, km: R.c.km, add: add, sLast: last, sStart: sStart });
      // every edge into or out of a changed cell changed cost: re-evaluate
      // the cell and its open neighbours (an edge to a wall was ∞ and still is)
      var seen = {}, cells = [], log = [];
      changes.forEach(function (ch) {
        var x = ch.c;
        if (!seen[x]) { seen[x] = 1; cells.push(x); }
        for (var d = 0; d < 4; d++) {
          var t = nb[x * 4 + d];
          if (t >= 0 && !Bel[t] && !seen[t]) { seen[t] = 1; cells.push(t); }
        }
      });
      cells.forEach(function (u) { updateVertex(u, log); });
      R.emit('seed', { cells: cells, nb: log });
      computeShortestPath();
      emitPath();
    }
  };
}

/* ------------------------------------------------------------- a run */

function sense(R, w, at, radius) {
  var S = R.S, cols = w.cols, r0 = (at / cols) | 0, c0 = at % cols, out = [];
  var rr = radius === INF ? Math.max(w.rows, w.cols) : radius;
  for (var r = Math.max(0, r0 - rr); r <= Math.min(w.rows - 1, r0 + rr); r++) {
    for (var c = Math.max(0, c0 - rr); c <= Math.min(w.cols - 1, c0 + rr); c++) {
      var s = r * cols + c;
      R.set(s, SEEN, 1);
      if (S[BEL][s] !== S[TRUTH][s]) { R.set(s, BEL, S[TRUTH][s]); out.push({ c: s, to: S[TRUTH][s] }); }
    }
  }
  return out;
}

function run(world, algo, opts) {
  opts = opts || {};
  var R = new Recorder(world, opts), w = world;
  var P = algo === 'dstar' ? DStarPlanner(R, w, opts) : AStarPlanner(R, w, opts);
  var robot = w.start, status = 'goal', limit = w.rows * w.cols * 8;
  R.c.robot = robot;
  R.emit('start', { at: robot });
  var ch = sense(R, w, robot, w.sense);
  if (ch.length) R.emit('sense', { changes: ch });
  P.first();
  while (robot !== w.goal) {
    var nx = P.next();
    if (nx < 0) { status = 'fail'; R.emit('fail', {}); break; }
    if (R.S[TRUTH][nx]) throw new Error(algo + ' walked into a wall at ' + nx);
    var from = robot;
    robot = nx; R.c.robot = robot; R.c.moves++;
    R.moves.push({ ev: R.ev.length, from: from, to: robot, exp: R.c.exp, opt: R.truthDist[robot] });
    R.emit('move', { from: from, to: robot });
    P.moved(robot);
    var changes = [];
    w.events.forEach(function (e) {
      if (e.move !== R.c.moves || e.cell === robot) return;
      R.set(e.cell, TRUTH, e.wall);
      R.truthDist = bfs(w.rows, w.cols, R.S[TRUTH], w.goal, R.nb);
      if (R.S[BEL][e.cell] !== e.wall) { R.set(e.cell, BEL, e.wall); changes.push({ c: e.cell, to: e.wall }); }
      R.emit('world', { cell: e.cell, wall: e.wall });
    });
    var seen = sense(R, w, robot, w.sense);
    if (seen.length) R.emit('sense', { changes: seen });
    changes = changes.concat(seen);
    changes.forEach(function (x) { R.pending.push(x.c); });
    if (changes.length) P.changed(changes);
    if (R.c.moves > limit) { status = 'fail'; R.emit('fail', { why: 'limit' }); break; }
  }
  R.closeSearch();
  if (status === 'goal') R.emit('goal', {});
  var c = R.c;
  return {
    algo: algo, world: w, status: status, ev: R.ev, A: R.A, init: R.init, final: R.S,
    searches: R.searches, moves: R.moves, paths: R.paths, opt0: R.opt0,
    total: { exp: c.exp, first: c.first, rep: c.rep, same: c.same, ret: c.ret, rekey: c.rekey,
             moves: c.moves, searches: R.searches.length, km: c.km,
             ins: c.ins, upd: c.upd, rem: c.rem, pop: c.pop, qop: c.ins + c.upd + c.rem + c.pop,
             memMax: c.memMax, openMax: c.openMax,
             maxSearch: R.searches.reduce(function (m, s) { return Math.max(m, s.exp || 0); }, 0) }
  };
}

/* ------------------------------------------------------------- playback

   The board at event i is the initial state with the writes of events 0..i
   applied. Seeking walks there from wherever it is, forwards by applying,
   backwards by undoing. */

function Player(tr) { this.tr = tr; this.S = tr.init.map(function (a) { return a.slice(); }); this.i = -1; }
Player.prototype.seek = function (i) {
  var ev = this.tr.ev, S = this.S, d, k;
  if (i >= ev.length) i = ev.length - 1;
  while (this.i < i) { d = ev[++this.i].d; for (k = 0; k < d.length; k += 4) S[d[k + 1]][d[k]] = d[k + 3]; }
  while (this.i > i) { d = ev[this.i--].d; for (k = d.length - 4; k >= 0; k -= 4) S[d[k + 1]][d[k]] = d[k + 2]; }
};

// the last event at or before clock value t, on series CLK
function locate(arr, t) {
  var lo = 0, hi = arr.length - 1;
  if (t < arr[0]) return 0;
  while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (arr[mid] <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

var api = {
  INF: INF, ALGOS: ALGOS, ORDER: ORDER, PRESETS: PRESETS, PRESET_ORDER: PRESET_ORDER,
  F: { G: G, RHS: RHS, ST: ST, BEL: BEL, SEEN: SEEN, HEAT: HEAT, TRUTH: TRUTH },
  STV: { NONE: NONE, OPEN: OPEN, CLOSED: CLOSED },
  rng: rng, bfs: bfs, manhattan: manhattan, rc: rc, neighbourTable: neighbourTable,
  makeWorld: makeWorld, run: run, Player: Player, locate: locate, SERIES: SERIES
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Replan = api;

})(this);
