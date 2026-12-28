/* An independent second implementation, to check every measurement on the page.

   engine.js runs the three planners fast (a binary heap, lazy deletion,
   typed-array scratch space, a recorder) and the page draws what it
   recorded. This file shares none of that code. It reruns the same robot
   problem the slow, obvious way:

     - the open list / D* Lite's queue is a plain Map, and the best entry is
       found by scanning all of it;
     - A* is the textbook loop; D* Lite is Figure 3 of Koenig & Likhachev
       (AAAI 2002) line by line: CalculateKey, UpdateVertex,
       ComputeShortestPath, the main loop with k_m;
     - distances to the goal come from its own breadth-first search;
     - every measurement is computed from its own definition, from this run's
       own state: what was expanded, what is queued, which values are finite.

   Then compare() holds the recorded run to it, measurement by measurement.
   Both follow one written specification (README, "The setup"): sensing
   order, replanning rule, tie-breaking (f, then g, then first in), and the
   order cells are re-evaluated. Where the spec leaves nothing open, the two
   must agree exactly, so every comparison is equality, not tolerance.

   Used by the page (Measurements tab, "Checks on this run") and by
   tools/check.js over every world, size, seed and sensing range. */

(function (root) {
'use strict';

var INF = Infinity;

/* ------------------------------------------------------------ the grid */

function nbrs(rows, cols, s) {                 // right, down, left, up
  var r = Math.floor(s / cols), c = s % cols, out = [];
  if (c + 1 < cols) out.push(s + 1);
  if (r + 1 < rows) out.push(s + cols);
  if (c - 1 >= 0) out.push(s - 1);
  if (r - 1 >= 0) out.push(s - cols);
  return out;
}

function manh(cols, a, b) {
  return Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) + Math.abs(a % cols - b % cols);
}

// distance from every cell to `from` over cells not marked as walls
function distancesFrom(rows, cols, wall, from) {
  var d = [], i;
  for (i = 0; i < rows * cols; i++) d.push(INF);
  if (wall[from]) return d;
  var frontier = [from];
  d[from] = 0;
  while (frontier.length) {
    var next = [];
    frontier.forEach(function (s) {
      nbrs(rows, cols, s).forEach(function (t) {
        if (!wall[t] && d[t] === INF) { d[t] = d[s] + 1; next.push(t); }
      });
    });
    frontier = next;
  }
  return d;
}

/* ------------------------------------------------------------ A*, the textbook way */

function aStar(w, bel, from, to, ties) {
  var rows = w.rows, cols = w.cols;
  var g = new Map(), parent = new Map(), closed = new Set(), open = new Map();
  var seq = 0, ops = { ins: 0, upd: 0, rem: 0, pop: 0 }, expanded = [];
  function h(s) { return manh(cols, s, to); }
  function better(a, b) {                       // is open entry a ahead of b?
    if (a.f !== b.f) return a.f < b.f;
    if (a.g !== b.g) return ties === 'largeg' ? a.g > b.g : a.g < b.g;
    return a.q < b.q;
  }
  g.set(from, 0);
  open.set(from, { s: from, f: h(from), g: 0, q: seq++ }); ops.ins++;
  var found = false;
  while (open.size) {
    var best = null;
    open.forEach(function (e) { if (!best || better(e, best)) best = e; });
    open.delete(best.s); ops.pop++;
    closed.add(best.s);
    expanded.push({ s: best.s, val: best.g, under: false });
    if (best.s === to) { found = true; break; }
    nbrs(rows, cols, best.s).forEach(function (t) {
      if (bel[t] || closed.has(t)) return;
      var ng = best.g + 1;
      if (g.has(t) && ng >= g.get(t)) return;
      g.set(t, ng); parent.set(t, best.s);
      if (open.has(t)) ops.upd++; else ops.ins++;
      open.set(t, { s: t, f: ng + h(t), g: ng, q: seq++ });
    });
  }
  var route = null;
  if (found) {
    route = [];
    for (var x = to; x !== undefined; x = parent.get(x)) route.push(x);
    if (from !== w.goal) route.reverse();       // forward: parents lead back to the robot
  }
  return { expanded: expanded, route: route, cost: found ? g.get(to) : INF,
           queue: open.size, mem: g.size, ops: ops, closed: closed };
}

/* ------------------------------------------------------------ D* Lite, Figure 3 */

function DStarLite(w, bel, start) {
  var rows = w.rows, cols = w.cols, n = rows * cols, goal = w.goal;
  var g = [], rhs = [], U = new Map(), seq = 0, i;
  for (i = 0; i < n; i++) { g.push(INF); rhs.push(INF); }
  var self = { g: g, rhs: rhs, U: U, km: 0, sStart: start, sLast: start,
               ops: { ins: 0, upd: 0, rem: 0, pop: 0 }, expanded: [], rekeys: 0, keyAbove: 0 };

  function c(u, v) { return bel[u] || bel[v] ? INF : 1; }
  function h(a, b) { return manh(cols, a, b); }
  function calculateKey(s) {
    var m = Math.min(g[s], rhs[s]);
    return [m + h(self.sStart, s) + self.km, m];
  }
  function keyLess(a, b) { return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]); }
  function topEntry() {
    var best = null;
    U.forEach(function (e) {
      if (!best || keyLess(e.k, best.k) || (e.k[0] === best.k[0] && e.k[1] === best.k[1] && e.q < best.q)) best = e;
    });
    return best;
  }
  function updateVertex(u) {
    if (u !== goal) {
      var m = INF;
      nbrs(rows, cols, u).forEach(function (s) { m = Math.min(m, c(u, s) + g[s]); });
      rhs[u] = m;
    }
    var inU = U.has(u), consistent = g[u] === rhs[u];
    if (inU && consistent) { U.delete(u); self.ops.rem++; }
    else if (inU) {
      var k = calculateKey(u), old = U.get(u);
      if (k[0] !== old.k[0] || k[1] !== old.k[1]) { U.set(u, { s: u, k: k, q: seq++ }); self.ops.upd++; }   // same key: same place
    }
    else if (!consistent) { U.set(u, { s: u, k: calculateKey(u), q: seq++ }); self.ops.ins++; }
  }
  self.computeShortestPath = function () {
    self.expanded = []; self.rekeys = 0;
    for (;;) {
      var top = topEntry();
      if (!top) break;
      if (!(keyLess(top.k, calculateKey(self.sStart)) || rhs[self.sStart] !== g[self.sStart])) break;
      var u = top.s, kOld = top.k, kNew = calculateKey(u);
      U.delete(u); self.ops.pop++;
      if (keyLess(kNew, kOld)) self.keyAbove++;        // a queued key above the true one: never, if k_m works
      if (keyLess(kOld, kNew)) {
        U.set(u, { s: u, k: kNew, q: seq++ }); self.ops.ins++; self.rekeys++;
      } else if (g[u] > rhs[u]) {
        g[u] = rhs[u];
        self.expanded.push({ s: u, val: g[u], under: false });
        nbrs(rows, cols, u).forEach(updateVertex);
      } else {
        g[u] = INF;
        self.expanded.push({ s: u, val: INF, under: true });
        updateVertex(u);
        nbrs(rows, cols, u).forEach(updateVertex);
      }
    }
  };
  self.initialize = function () {
    rhs[goal] = 0;
    U.set(goal, { s: goal, k: calculateKey(goal), q: seq++ }); self.ops.ins++;
  };
  // the edges into and out of each changed cell changed cost: re-evaluate the
  // cell, then its neighbours right, down, left, up (an edge to a wall was ∞
  // before and after, so a wall neighbour is left alone), each cell once
  self.edgesChanged = function (cells) {
    self.km += h(self.sLast, self.sStart);
    self.sLast = self.sStart;
    var done = new Set(), order = [];
    cells.forEach(function (x) {
      if (!done.has(x)) { done.add(x); order.push(x); }
      nbrs(rows, cols, x).forEach(function (t) { if (!bel[t] && !done.has(t)) { done.add(t); order.push(t); } });
    });
    order.forEach(updateVertex);
  };
  self.nextCell = function () {
    if (g[self.sStart] === INF) return -1;
    var best = -1, bv = INF;
    nbrs(rows, cols, self.sStart).forEach(function (s) { var v = c(self.sStart, s) + g[s]; if (v < bv) { bv = v; best = s; } });
    return best;
  };
  self.route = function () {
    if (g[self.sStart] === INF) return null;
    var out = [self.sStart], s = self.sStart;
    while (s !== goal && out.length <= n) {
      var best = -1, bv = INF;
      nbrs(rows, cols, s).forEach(function (t) { var v = c(s, t) + g[t]; if (v < bv) { bv = v; best = t; } });
      if (best < 0) break;
      out.push(best); s = best;
    }
    return out;
  };
  self.queueCounts = function () {
    var over = 0, under = 0;
    U.forEach(function (e) { if (g[e.s] > rhs[e.s]) over++; else under++; });
    return { queue: U.size, over: over, under: under };
  };
  self.memory = function () { var m = 0; for (var s = 0; s < n; s++) if (g[s] < INF || rhs[s] < INF) m++; return m; };
  return self;
}

/* ------------------------------------------------------------ the robot, again */

function simulate(world, algo, opts) {
  opts = opts || {};
  var w = world, rows = w.rows, cols = w.cols, n = rows * cols, ties = opts.ties || 'smallg';
  var truth = Array.prototype.slice.call(w.truth), bel = Array.prototype.slice.call(w.prior);
  var robot = w.start, moves = 0, trail = [robot], searches = [], status = 'goal';
  var ever = new Set(), lastVal = new Map(), prevDist = null;

  function sense() {
    var out = [], R = w.sense === INF ? Math.max(rows, cols) : w.sense;
    var r0 = Math.floor(robot / cols), c0 = robot % cols;
    for (var r = Math.max(0, r0 - R); r <= Math.min(rows - 1, r0 + R); r++)
      for (var c = Math.max(0, c0 - R); c <= Math.min(cols - 1, c0 + R); c++) {
        var s = r * cols + c;
        if (bel[s] !== truth[s]) { bel[s] = truth[s]; out.push({ c: s, to: truth[s] }); }
      }
    return out;
  }

  // one record per search, every number computed here from this run's state
  function record(reason, expanded, extra) {
    var rec = { reason: reason, robot: robot, moves: moves, exp: expanded.length,
                first: 0, rep: 0, same: 0, ret: 0, affected: null };
    var d = distancesFrom(rows, cols, bel, w.goal);
    if (prevDist) { var a = 0; for (var s = 0; s < n; s++) if (d[s] !== prevDist[s]) a++; rec.affected = a; }
    prevDist = d;
    rec.goalDist = d;
    rec.trueDist = distancesFrom(rows, cols, truth, w.goal)[robot];
    if (!searches.length) rec.order = expanded.map(function (e) { return e.s; });
    expanded.forEach(function (e) {
      if (!ever.has(e.s)) rec.first++;
      else { rec.rep++; if (e.under) rec.ret++; else if (lastVal.get(e.s) === e.val) rec.same++; }
      ever.add(e.s);
      if (!e.under) lastVal.set(e.s, e.val);
    });
    for (var k in extra) rec[k] = extra[k];
    searches.push(rec);
    return rec;
  }

  sense();
  var route = null, at = 0, D = null;
  function planAStar(reason) {
    var back = algo === 'bwd';
    var res = aStar(w, bel, back ? w.goal : robot, back ? robot : w.goal, ties);
    route = res.route; at = 0;
    var floor = true;
    if (route) route.forEach(function (s) { if (!res.closed.has(s)) floor = false; });
    record(reason, res.expanded, { cost: res.cost, routeLen: route ? route.length : 0, queue: res.queue, over: 0, under: 0,
      mem: res.mem, km: 0, ops: res.ops, rekeys: 0, routeExpanded: floor, route: route });
  }
  function planD(reason) {
    D.computeShortestPath();
    var r = D.route(), q = D.queueCounts();
    record(reason, D.expanded, { cost: D.g[D.sStart], routeLen: r ? r.length : 0, queue: q.queue, over: q.over, under: q.under,
      mem: D.memory(), km: D.km, ops: { ins: D.ops.ins, upd: D.ops.upd, rem: D.ops.rem, pop: D.ops.pop }, rekeys: D.rekeys, route: r,
      keyAbove: D.keyAbove });
  }

  if (algo === 'dstar') { D = DStarLite(w, bel, robot); D.initialize(); planD('first'); }
  else planAStar('first');

  var limit = n * 8;
  while (robot !== w.goal) {
    var next = algo === 'dstar' ? D.nextCell() : (route && at + 1 < route.length ? route[at + 1] : -1);
    if (next < 0) { status = 'fail'; break; }
    robot = next; moves++; trail.push(robot); at++;
    if (D) D.sStart = robot;
    var changes = [];
    w.events.forEach(function (e) {
      if (e.move !== moves || e.cell === robot) return;
      truth[e.cell] = e.wall;
      if (bel[e.cell] !== e.wall) { bel[e.cell] = e.wall; changes.push({ c: e.cell, to: e.wall }); }
    });
    changes = changes.concat(sense());
    if (changes.length) {
      if (D) { D.edgesChanged(changes.map(function (x) { return x.c; })); planD('change'); }
      else {
        var blocked = false, opened = changes.some(function (x) { return !x.to; });
        for (var i = at; route && i < route.length; i++) if (bel[route[i]]) { blocked = true; break; }
        if (blocked) planAStar('blocked'); else if (opened) planAStar('opened');
      }
    }
    if (moves > limit) { status = 'fail'; break; }
  }
  var opt = distancesFrom(rows, cols, w.truth, w.goal)[w.start];
  return { status: status, moves: moves, trail: trail, searches: searches, opt: opt,
           opsTotal: algo === 'dstar' ? D.ops : searches.reduce(function (a, s) {
             return { ins: a.ins + s.ops.ins, upd: a.upd + s.ops.upd, rem: a.rem + s.ops.rem, pop: a.pop + s.ops.pop };
           }, { ins: 0, upd: 0, rem: 0, pop: 0 }) };
}

/* ------------------------------------------------------------ the comparison

   One result per measurement: { id, ok, n (comparisons made), bad, first
   (the first disagreement, in words) }. A recorded run from the page has
   events; one from the counters-only mode (When D* Lite wins, Growth) has
   only its per-search records, and gets the per-search comparisons. */

var MEASURES = [
  ['walk',   'Expansions against steps'],
  ['bars',   'The cost of each search'],
  ['fresh',  'First-time and repeat expansions'],
  ['queue',  'Queue size, over- and underconsistent'],
  ['km',     'k_m'],
  ['mem',    'Cells holding a value'],
  ['trip',   'Expected and actual trip length'],
  ['repair', 'Repair cost against what changed'],
  ['ops',    'Queue operations by kind']
];

function compare(tr, ref) {
  var out = {}, algo = tr.algo;
  MEASURES.forEach(function (m) { out[m[0]] = { id: m[0], title: m[1], ok: true, n: 0, bad: 0, first: '' }; });
  function chk(id, cond, msg) {
    var r = out[id]; r.n++;
    if (!cond) { r.bad++; r.ok = false; if (!r.first) r.first = msg; }
  }
  var S = tr.searches, R = ref.searches, rec = tr.ev && tr.ev.length > 0;

  // the robots must have done the same thing, or nothing else can be compared
  var sameRun = S.length === R.length && tr.total.moves === ref.moves && tr.status === ref.status;
  MEASURES.forEach(function (m) { chk(m[0], sameRun, 'the two runs differ: ' + S.length + ' vs ' + R.length + ' searches, ' + tr.total.moves + ' vs ' + ref.moves + ' steps'); });
  if (!sameRun) return finish(out);

  var cum = 0;
  for (var k = 0; k < S.length; k++) {
    var s = S[k], r = R[k], tag = 'search ' + (k + 1) + ': ';
    cum += r.exp;
    var pe = rec ? tr.paths[k].ev : -1;

    // expansions against steps: where each search starts (steps) and what it adds
    chk('walk', s.robot === r.robot && s.moves === r.moves, tag + 'starts at a different place or step');
    chk('walk', s.exp === r.exp, tag + s.exp + ' expansions, reference ' + r.exp);
    if (rec) chk('walk', tr.A.EXP[pe] === cum, tag + 'cumulative ' + tr.A.EXP[pe] + ', reference ' + cum);

    // each search: total, first-time, repeat, route length (the floor)
    chk('bars', s.exp === r.exp && s.first === r.first && s.rep === r.rep, tag + s.first + ' + ' + s.rep + ' vs reference ' + r.first + ' + ' + r.rep);
    chk('bars', s.pathLen === r.routeLen, tag + 'route of ' + s.pathLen + ' cells, reference ' + r.routeLen);
    if (algo !== 'dstar') chk('bars', r.routeExpanded, tag + 'a route cell was not expanded: the floor does not hold');

    // first-time and repeat, same value, retractions
    chk('fresh', s.first === r.first && s.rep === r.rep && s.same === r.same && s.ret === r.ret,
        tag + 'first/repeat/same/retract ' + [s.first, s.rep, s.same, s.ret].join('/') + ', reference ' + [r.first, r.rep, r.same, r.ret].join('/'));

    // after each search: queue, over, under, k_m, memory
    if (rec) {
      chk('queue', tr.A.OPEN[pe] === r.queue, tag + 'queue ' + tr.A.OPEN[pe] + ', reference ' + r.queue);
      if (algo === 'dstar') chk('queue', tr.A.OVER[pe] === r.over && tr.A.UNDER[pe] === r.under, tag + 'over/under ' + tr.A.OVER[pe] + '/' + tr.A.UNDER[pe] + ', reference ' + r.over + '/' + r.under);
      chk('mem', tr.A.MEM[pe] === r.mem, tag + 'memory ' + tr.A.MEM[pe] + ', reference ' + r.mem);
      if (algo === 'dstar') chk('km', tr.A.KM[pe] === r.km, tag + 'k_m ' + tr.A.KM[pe] + ', reference ' + r.km);
    }
    if (algo === 'dstar' && k > 0) {
      // k_m from its definition: h between the robot's places at successive repairs
      var expect = 0;
      for (var j = 1; j <= k; j++) expect += manh(tr.world.cols, R[j - 1].robot, R[j].robot);
      chk('km', r.km === expect, tag + 'reference k_m ' + r.km + ' is not the sum of h between repair positions, ' + expect);
    }
    if (algo === 'dstar') chk('km', !r.keyAbove, tag + r.keyAbove + ' queued keys were above their true key: k_m failed to keep them lower bounds');

    // trip: the planned cost is the true shortest on the believed map
    chk('trip', s.cost === r.cost && r.cost === r.goalDist[r.robot], tag + 'planned ' + s.cost + ', reference ' + r.cost + ', BFS ' + r.goalDist[r.robot]);

    // repair cost against what changed
    chk('repair', s.affected === r.affected, tag + 'changed distances ' + s.affected + ', reference ' + r.affected);
    chk('repair', s.exp === r.exp, tag + 'expansions ' + s.exp + ', reference ' + r.exp);
  }
  chk('trip', tr.opt0 === ref.opt, 'shortest on the true map ' + tr.opt0 + ', reference ' + ref.opt);
  chk('trip', tr.total.moves === ref.moves, 'steps walked ' + tr.total.moves + ', reference ' + ref.moves);
  chk('walk', tr.total.exp === cum, 'total ' + tr.total.exp + ', reference ' + cum);
  chk('ops', tr.total.ins === ref.opsTotal.ins && tr.total.upd === ref.opsTotal.upd && tr.total.rem === ref.opsTotal.rem && tr.total.pop === ref.opsTotal.pop,
      'by kind ' + [tr.total.ins, tr.total.upd, tr.total.rem, tr.total.pop].join('/') + ', reference ' + [ref.opsTotal.ins, ref.opsTotal.upd, ref.opsTotal.rem, ref.opsTotal.pop].join('/'));

  // a robot that only ever finds walls (nothing opens) can only see its
  // expected trip grow: every plan is a shortest route on a map that only
  // gains walls. Checked wherever that holds.
  var onlyAdds = !anyOpening(tr.world);
  if (onlyAdds) {
    var prev = -1;
    for (k = 0; k < S.length; k++) {
      var t = S[k].moves + S[k].cost;
      chk('trip', t >= prev, 'search ' + (k + 1) + ': expected trip fell from ' + prev + ' to ' + t + ' though no wall ever opened');
      // optimistic: the believed map has no wall the true one lacks
      chk('trip', R[k].cost <= R[k].trueDist, 'search ' + (k + 1) + ': planned ' + R[k].cost + ' is longer than the true remaining ' + R[k].trueDist);
      prev = t;
    }
  }

  if (rec) recount(tr, chk);
  return finish(out);
}

function anyOpening(w) {
  for (var s = 0; s < w.prior.length; s++) if (w.prior[s] && !w.truth[s]) return true;
  return w.events.some(function (e) { return !e.wall; });
}

/* Every series the charts read, recounted at every event from the cell
   values the recording wrote (applied one event at a time), not from the
   engine's running counters. */
function recount(tr, chk) {
  var S = tr.init.map(function (a) { return Array.prototype.slice.call(a); }), A = tr.A, D = tr.algo === 'dstar';
  var G = 0, RHS = 1, ST = 2, OPEN = 1;
  var n = S[0].length, open = 0, mem = 0, over = 0, under = 0, mism = 0, exps = 0, mv = 0, km = 0, nSearch = 0;
  var w = tr.world, badE = 0, firstE = '', badF = 0, firstF = '', badS = 0, firstS = '';
  function contrib(c, sign) {
    var o = S[ST][c] === OPEN;
    if (o) open += sign;
    if (S[G][c] < INF || S[RHS][c] < INF) mem += sign;
    if (o && S[G][c] > S[RHS][c]) over += sign;
    if (o && S[G][c] < S[RHS][c]) under += sign;
    if (o !== (S[G][c] !== S[RHS][c])) mism += sign;
  }
  for (var c = 0; c < n; c++) contrib(c, 1);
  var badQ = 0, badM = 0, badW = 0, badK = 0, badU = 0, firstQ = '', firstM = '', firstW = '', firstK = '', firstU = '';
  for (var i = 0; i < tr.ev.length; i++) {
    var e = tr.ev[i], d = e.d;
    for (var k = 0; k < d.length; k += 4) {
      if (d[k + 1] > ST) { S[d[k + 1]][d[k]] = d[k + 3]; continue; }
      contrib(d[k], -1); S[d[k + 1]][d[k]] = d[k + 3]; contrib(d[k], 1);
    }
    if (e.k === 'expand') exps++;
    if (e.k === 'move') mv++;
    if (e.k === 'search' && D && e.reason !== 'first') km += e.add;
    if (e.k === 'search') {
      nSearch++;
      if (!D && (open || mem)) { badE++; if (!firstE) firstE = 'search ' + nSearch + ' began with ' + open + ' queued and ' + mem + ' values held'; }
    }
    if (D && nSearch === 1 && under) { badF++; if (!firstF) firstF = 'event ' + i + ': ' + under + ' underconsistent cells during the first search'; }
    if (e.k === 'move') {
      var dg = distancesFrom(w.rows, w.cols, S[3], w.goal);
      if (dg[e.to] !== dg[e.from] - 1) { badS++; if (!firstS) firstS = 'step ' + (mv + 1) + ' is not along a shortest route on the believed map'; }
    }
    if (A.OPEN[i] !== open || (D && (A.OVER[i] !== over || A.UNDER[i] !== under))) { badQ++; if (!firstQ) firstQ = 'event ' + i + ': queue ' + A.OPEN[i] + ', board holds ' + open; }
    if (D && mism) { badU++; if (!firstU) firstU = 'event ' + i + ': ' + mism + ' cells where "queued" and "g ≠ rhs" disagree'; }
    if (A.MEM[i] !== mem) { badM++; if (!firstM) firstM = 'event ' + i + ': memory ' + A.MEM[i] + ', board holds ' + mem; }
    if (A.EXP[i] !== exps || A.MOV[i] !== mv) { badW++; if (!firstW) firstW = 'event ' + i + ': counters ' + A.EXP[i] + '/' + A.MOV[i] + ', events ' + exps + '/' + mv; }
    if (A.KM[i] !== km || A.KM[i] > A.MOV[i]) { badK++; if (!firstK) firstK = 'event ' + i + ': k_m ' + A.KM[i] + ', sum of additions ' + km + ', steps ' + A.MOV[i]; }
  }
  chk('queue', badQ === 0, firstQ);
  if (!D) { chk('queue', badE === 0, firstE); chk('mem', badE === 0, firstE); }
  if (D) chk('queue', badF === 0, firstF);
  chk('trip', badS === 0, firstS);
  if (D) chk('queue', badU === 0, firstU);
  chk('mem', badM === 0, firstM);
  chk('walk', badW === 0, firstW);
  chk('km', badK === 0, firstK);
}

function finish(out) { return MEASURES.map(function (m) { return out[m[0]]; }); }

// rerun with the reference and compare, for one recorded or counters-only run
function check(tr, opts) {
  var ref = simulate(tr.world, tr.algo, opts);
  return { ref: ref, results: compare(tr, ref) };
}

var api = { simulate: simulate, compare: compare, check: check, MEASURES: MEASURES, distancesFrom: distancesFrom, anyOpening: anyOpening };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Verify = api;

})(this);
