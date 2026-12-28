/* Real-Time Adaptive A* (Koenig & Likhachev, AAMAS 2006), as a recorder.

   The page never runs the search itself. It asks this module for a complete
   run, and the run comes back as a list of events -- sense, search, update,
   move -- each carrying enough state to redraw the board at that moment and
   to say WHY the step happened. Scrubbing the timeline is just indexing it.

   Everything follows Figure 1 of the paper and the setup of Section 7:
     - 4-connected grid, every move costs 1, Manhattan distance as initial h;
     - unknown terrain under the freespace assumption: a cell counts as open
       until the agent, standing next to it, observes that it is blocked;
     - A* breaks ties in favour of larger g, then randomly (Section 8), or,
       with opts.ties = 'fixed', right, down, left, up (Section 7, whose
       figures depend on that order);
     - after each search, every expanded s gets  h[s] := f(s̄) - g[s]   {06-07}
     - the agent then follows the path to s̄, stopping early if it observes a
       blocked cell on that path (an action cost increased)            {09-16}

   Two options go beyond the paper, both off by default:
     opts.moves  8: diagonal moves too, costing √2, with the octile distance
                 as initial h. A diagonal may not cut a corner: it is blocked
                 if either cell it slips between is a known wall.
     opts.tieSeed  seeds the random tie-break, so a run is reproducible; the
                 C++ engine draws the same numbers at the same moments
     opts.sense  how far the agent sees walls: 1 (the paper: its neighbours),
                 more, or Infinity (the whole map known from the start).

   Two other methods share the machinery so the page can compare them:
     'astar'  repeated forward A*: lookahead ∞, heuristics never updated;
     'lrta'   LRTA* (Section 5): h'[s] = min_a (c[s,a] + h'[succ(s,a)])
              over the expanded states, solved by Dijkstra from the frontier. */

(function (root) {
  'use strict';

  var INF = Infinity, SQRT2 = Math.SQRT2, EPS = 1e-9;
  // "right, down, left and up", highest priority first (Section 7); with
  // diagonals on, the four diagonals follow in the same turning order
  var DIRS = [[0, 1, 'right'], [1, 0, 'down'], [0, -1, 'left'], [-1, 0, 'up'],
              [1, 1, 'down-right'], [1, -1, 'down-left'], [-1, -1, 'up-left'], [-1, 1, 'up-right']];

  function makeGrid(rows, cols, walls, start, goal) {
    var wall = new Uint8Array(rows * cols);
    walls.forEach(function (w) { wall[w[0] * cols + w[1]] = 1; });
    return { rows: rows, cols: cols, wall: wall,
             start: start[0] * cols + start[1], goal: goal[0] * cols + goal[1] };
  }

  // A text map: '#' wall, 'S' start, 'G' goal, anything else open.
  function parseMap(text) {
    var lines = text.split('\n').map(function (l) { return l.replace(/\s+$/, ''); })
                    .filter(function (l) { return l.length; });
    var walls = [], start = null, goal = null, cols = 0;
    lines.forEach(function (line, r) {
      cols = Math.max(cols, line.length);
      for (var c = 0; c < line.length; c++) {
        if (line[c] === '#') walls.push([r, c]);
        if (line[c] === 'S') start = [r, c];
        if (line[c] === 'G') goal = [r, c];
      }
    });
    if (!start || !goal) throw new Error('map needs an S and a G');
    return makeGrid(lines.length, cols, walls, start, goal);
  }

  // the initial heuristic: the true distance on an empty grid
  function baseH(grid, s, moves) {
    var dr = Math.abs(Math.floor(s / grid.cols) - Math.floor(grid.goal / grid.cols));
    var dc = Math.abs(s % grid.cols - grid.goal % grid.cols);
    return moves === 8 ? dr + dc + (SQRT2 - 2) * Math.min(dr, dc) : dr + dc;   // octile : Manhattan
  }
  function manhattan(grid, s) { return baseH(grid, s, 4); }

  /* Per-grid scratch space, reused by every search on that grid. A search
     does not clear anything: a cell's g counts only if it was written under
     the current stamp. At lookahead 1 on the paper's 151x151 mazes a run is
     about 250,000 searches, and clearing 22,801 cells for each would cost far
     more than the searches themselves.
     The edge table: for cell s and direction i (K = 4 or 8 of them), adj[s*K+i]
     is the neighbour or -1, cost[] its price, and for a diagonal ca/cb are the
     two cells it slips between. */
  function scratch(grid, moves) {
    moves = moves === 8 ? 8 : 4;
    var key = '_scr' + moves;
    if (grid[key]) return grid[key];
    var n = grid.rows * grid.cols, K = moves;
    var adj = new Int32Array(n * K).fill(-1), cost = new Float64Array(n * K);
    var ca = new Int32Array(n * K).fill(-1), cb = new Int32Array(n * K).fill(-1);
    for (var s = 0; s < n; s++) {
      var r = Math.floor(s / grid.cols), c = s % grid.cols;
      for (var i = 0; i < K; i++) {
        var nr = r + DIRS[i][0], nc = c + DIRS[i][1];
        if (nr < 0 || nr >= grid.rows || nc < 0 || nc >= grid.cols) continue;
        adj[s * K + i] = nr * grid.cols + nc;
        cost[s * K + i] = i < 4 ? 1 : SQRT2;
        if (i >= 4) { ca[s * K + i] = nr * grid.cols + c; cb[s * K + i] = r * grid.cols + nc; }
      }
    }
    grid[key] = { K: K, adj: adj, cost: cost, ca: ca, cb: cb,
                  g: new Float64Array(n), parent: new Int32Array(n), seq: new Float64Array(n),
                  gen: new Uint32Array(n), shut: new Uint32Array(n), stamp: 0,
                  val: new Float64Array(n), mark: new Uint32Array(n), pos: new Int32Array(n) };
    return grid[key];
  }
  // can the agent, as far as it knows, take edge j?
  function open(X, known, j) {
    var t = X.adj[j];
    return t >= 0 && !known[t] && (X.ca[j] < 0 || (!known[X.ca[j]] && !known[X.cb[j]]));
  }
  function edgeIndex(X, a, b) {
    for (var j = a * X.K; j < a * X.K + X.K; j++) if (X.adj[j] === b) return j;
    return -1;
  }

  // neighbour cells, ignoring walls (the page uses this for counting)
  function neighbours(grid, s, moves) {
    var X = scratch(grid, moves), out = [];
    for (var j = s * X.K; j < s * X.K + X.K; j++) if (X.adj[j] >= 0) out.push(X.adj[j]);
    return out;
  }

  /* A binary heap keyed on (f ascending, g descending, generation order).
     Entries are never updated in place: an improved cell is pushed again and
     the old entry is skipped when it surfaces. Because the key is unique, the
     heap hands cells back in exactly the order a scan of the open list for
     the smallest key would. */
  function Heap() { this.f = []; this.g = []; this.q = []; this.s = []; }
  // with diagonals, f and g are sums of 1s and √2s: compare them with a
  // tolerance, or rounding decides ties the paper means to break on g
  Heap.prototype.less = function (i, j) {
    if (Math.abs(this.f[i] - this.f[j]) > EPS) return this.f[i] < this.f[j];
    if (Math.abs(this.g[i] - this.g[j]) > EPS) return this.g[i] > this.g[j];
    return this.q[i] < this.q[j];
  };
  Heap.prototype.swap = function (i, j) {
    var t;
    t = this.f[i]; this.f[i] = this.f[j]; this.f[j] = t;
    t = this.g[i]; this.g[i] = this.g[j]; this.g[j] = t;
    t = this.q[i]; this.q[i] = this.q[j]; this.q[j] = t;
    t = this.s[i]; this.s[i] = this.s[j]; this.s[j] = t;
  };
  Heap.prototype.push = function (f, g, q, s) {
    var i = this.s.length;
    this.f.push(f); this.g.push(g); this.q.push(q); this.s.push(s);
    while (i > 0) { var p = (i - 1) >> 1; if (!this.less(i, p)) break; this.swap(i, p); i = p; }
  };
  Heap.prototype.pop = function () {       // leaves the popped entry at the end
    var n = this.s.length - 1;
    this.swap(0, n);
    var i = 0;
    for (;;) {
      var l = 2 * i + 1, r = l + 1, m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m); i = m;
    }
    var top = { g: this.g[n], q: this.q[n], s: this.s[n] };
    this.f.pop(); this.g.pop(); this.q.pop(); this.s.pop();
    return top;
  };

  /* One A* search from `start` on the map as the agent currently knows it.
     Returns the expanded states in expansion order (CLOSED) and s̄: the state
     that was about to be expanded when the search stopped -- because it is
     the goal, or because `lookahead` states have already been expanded.
     g and parent live in the grid's scratch space until the next search. */
  /* mulberry32: 32-bit integer arithmetic only, so the C++ engine reproduces
     it bit for bit. Returns integers in [0, 2^32). */
  function tieRng(seed) {
    var a = seed | 0;
    return function () {
      a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return (t ^ t >>> 14) >>> 0;
    };
  }

  // rnd: the tie-break draw for each newly generated or improved cell; without
  // it, generation order (right, down, left, up from each expanded cell) decides
  function astar(grid, known, h, start, lookahead, moves, rnd) {
    var X = scratch(grid, moves), K = X.K, adj = X.adj, cost = X.cost, g = X.g, parent = X.parent, seq = X.seq;
    var st = ++X.stamp, heap = new Heap(), counter = 0, closed = [];
    g[start] = 0; parent[start] = -1; seq[start] = rnd ? rnd() : counter++; X.gen[start] = st;
    heap.push(h[start], 0, seq[start], start);

    while (heap.s.length) {
      var top = heap.pop(), s = top.s;
      if (X.shut[s] === st || top.q !== seq[s]) continue;      // stale entry
      if (s === grid.goal || closed.length >= lookahead) {
        return { sbar: s, closed: closed, stamp: st, scr: X, stop: s === grid.goal ? 'goal' : 'lookahead' };
      }
      X.shut[s] = st;
      closed.push(s);
      for (var j = s * K, e = j + K; j < e; j++) {
        if (!open(X, known, j)) continue;                       // known blocked: cost ∞
        var t = adj[j];
        if (X.shut[t] === st) continue;
        var gs = g[s] + cost[j];
        if (X.gen[t] !== st || gs < g[t] - EPS) {
          X.gen[t] = st; g[t] = gs; parent[t] = s; seq[t] = rnd ? rnd() : counter++;
          heap.push(gs + h[t], gs, seq[t], t);
        }
      }
    }
    return { sbar: -1, closed: closed, stamp: st, scr: X, stop: 'empty' };
  }
  function gOf(res, s) { return res.scr.gen[s] === res.stamp ? res.scr.g[s] : INF; }

  function pathTo(res) {
    var p = [], s = res.sbar;
    while (s !== -1) { p.push(s); s = res.scr.parent[s]; }
    return p.reverse();
  }

  // LRTA*'s update, Section 5: h'[s] = min_a (c + h'[succ]) over expanded s,
  // with unexpanded states fixed. A Dijkstra outward from the unexpanded
  // neighbours solves that system exactly. Writes the new values into h.
  function lrtaUpdate(grid, known, h, closed, moves) {
    var X = scratch(grid, moves), K = X.K, adj = X.adj, cost = X.cost, val = X.val, mark = X.mark, st = ++X.stamp;
    var heap = new Heap(), i, j, s, t;
    for (i = 0; i < closed.length; i++) { mark[closed[i]] = st; val[closed[i]] = INF; }
    for (i = 0; i < closed.length; i++) {
      s = closed[i];
      for (j = s * K; j < s * K + K; j++) {
        if (!open(X, known, j)) continue;
        t = adj[j];
        if (mark[t] !== st && cost[j] + h[t] < val[s]) val[s] = cost[j] + h[t];
      }
      if (val[s] < INF) heap.push(val[s], 0, i, s);
    }
    while (heap.s.length) {
      var top = heap.pop(); s = top.s;
      if (mark[s] !== st) continue;             // already final
      mark[s] = 0;
      h[s] = val[s];
      for (j = s * K; j < s * K + K; j++) {    // edges are symmetric: t -> s costs what s -> t does
        if (!open(X, known, j)) continue;
        t = adj[j];
        if (mark[t] === st && val[s] + cost[j] < val[t] - EPS) { val[t] = val[s] + cost[j]; heap.push(val[t], 0, 0, t); }
      }
    }
    for (i = 0; i < closed.length; i++) if (mark[closed[i]] === st) h[closed[i]] = INF;  // no way out
  }

  /* Run one method to the goal.
       opts.method       'rtaa' (default) | 'astar' | 'lrta'
       opts.lookahead    states to expand per search; Infinity for no limit
       opts.record       false: keep only the totals (for the benchmark)
       opts.clock        a function returning milliseconds; when given, the
                         time spent searching and updating is added up
       opts.maxEpisodes  safety stop
       opts.moves, opts.sense  see the top of the file */
  function run(grid, opts) {
    opts = opts || {};
    var method = opts.method || 'rtaa';
    var lookahead = method === 'astar' ? INF : (opts.lookahead || INF);
    var record = opts.record !== false, clock = opts.clock || null;
    var maxEpisodes = opts.maxEpisodes || (record ? 20000 : 5e6);
    var moves = opts.moves === 8 ? 8 : 4, radius = opts.sense || 1;
    var ties = opts.ties === 'fixed' ? 'fixed' : 'random';
    var rnd = ties === 'random' ? tieRng(opts.tieSeed === undefined ? 1 : opts.tieSeed) : null;
    var n = grid.rows * grid.cols, X = scratch(grid, moves), adj = X.adj;

    var h = new Float64Array(n);
    for (var s = 0; s < n; s++) h[s] = baseH(grid, s, moves);
    var known = new Uint8Array(n);
    var agent = grid.start;
    var events = [], trail = [agent];
    var stats = { expansions: 0, episodes: 0, cost: 0, steps: 0, updates: 0, hIncrease: 0, searchMs: 0, reached: false };
    // per cell: every change to its h, and the episode that made it
    var history = {};
    var hOld = record ? null : new Float64Array(0);

    function snap(ev) {
      if (!record) return ev;
      ev.h = Float64Array.from(h);
      ev.known = Uint8Array.from(known);
      ev.agent = agent;
      ev.trail = trail.slice();
      ev.stats = Object.assign({}, stats);
      events.push(ev);
      return ev;
    }

    // the walls within `radius` of the agent: steps for 4-way, king moves for 8-way
    function sense(at) {
      var seen = [], ar = Math.floor(at / grid.cols), ac = at % grid.cols;
      var r = Math.min(radius, grid.rows + grid.cols);      // rows + cols reaches every cell, either metric
      for (var dr = -r; dr <= r; dr++) for (var dc = -r; dc <= r; dc++) {
        if ((moves === 8 ? Math.max(Math.abs(dr), Math.abs(dc)) : Math.abs(dr) + Math.abs(dc)) > r) continue;
        var nr = ar + dr, nc = ac + dc;
        if (nr < 0 || nr >= grid.rows || nc < 0 || nc >= grid.cols) continue;
        var t = nr * grid.cols + nc;
        if (grid.wall[t] && !known[t]) { known[t] = 1; seen.push(t); }
      }
      return seen;
    }

    snap({ type: 'start', seen: sense(agent) });

    while (agent !== grid.goal) {
      if (stats.episodes >= maxEpisodes) { snap({ type: 'fail', why: 'episode limit' }); break; }
      stats.episodes++;
      var ep = stats.episodes;
      var t0 = clock ? clock() : 0;
      var res = astar(grid, known, h, agent, lookahead, moves, rnd);
      stats.expansions += res.closed.length;

      if (res.sbar < 0) {
        if (clock) stats.searchMs += clock() - t0;
        snap({ type: 'fail', episode: ep, why: 'no path' });
        break;
      }

      var sbar = res.sbar, closed = res.closed;
      var gbar = gOf(res, sbar), fbar = gbar + h[sbar];
      var path = pathTo(res);
      var gSnap = null;
      if (record) {
        gSnap = new Float64Array(n).fill(INF);
        var gen = [];
        for (var i = 0; i < n; i++) { var gi = gOf(res, i); if (gi < INF) { gSnap[i] = gi; gen.push(i); } }
        snap({ type: 'search', episode: ep, from: agent, closed: closed, generated: gen, g: gSnap,
               sbar: sbar, fbar: fbar, gbar: gbar, hbar: h[sbar],
               stop: res.stop, path: path, lookahead: lookahead });
      }

      // ---- the heuristic update, {06-07} ---------------------------------
      if (method !== 'astar' && closed.length) {
        if (hOld && hOld.length < closed.length) hOld = new Float64Array(closed.length * 2);
        var before = record ? closed.map(function (c) { return h[c]; }) : hOld;
        var k;
        if (!record) for (k = 0; k < closed.length; k++) before[k] = h[closed[k]];
        if (method === 'lrta') lrtaUpdate(grid, known, h, closed, moves);
        else for (k = 0; k < closed.length; k++) h[closed[k]] = fbar - gOf(res, closed[k]);
        for (k = 0; k < closed.length; k++) { stats.updates++; stats.hIncrease += h[closed[k]] - before[k]; }
        if (clock) stats.searchMs += clock() - t0;

        if (record) {
          var changes = closed.map(function (c, k2) {
            return { cell: c, g: gSnap[c], hOld: before[k2], hNew: h[c], f: gSnap[c] + before[k2] };
          });
          changes.forEach(function (ch) {
            (history[ch.cell] = history[ch.cell] || []).push({
              episode: ep, event: events.length, g: ch.g, hOld: ch.hOld,
              hNew: ch.hNew, fbar: fbar, sbar: sbar, method: method });
          });
          snap({ type: 'update', episode: ep, method: method, changes: changes,
                 sbar: sbar, fbar: fbar, closed: closed, g: gSnap, path: path });
        }
      } else if (clock) stats.searchMs += clock() - t0;

      // ---- follow the path toward s̄, {09-16} --------------------------------
      // After each step the agent looks around. If what it saw makes any
      // step still ahead impossible -- the cell is a wall, or a diagonal now
      // cuts a known corner -- that action's cost has risen: stop {13-16}.
      for (var m = 1; m < path.length; m++) {
        var from = agent;
        agent = path[m];
        if (record) trail.push(agent);
        stats.cost += X.cost[edgeIndex(X, from, agent)];
        stats.steps++;
        var seen = sense(agent), hit = [];
        if (seen.length) {
          for (var q = m; q < path.length - 1 && !hit.length; q++) {
            var jq = edgeIndex(X, path[q], path[q + 1]);
            if (open(X, known, jq)) continue;
            [path[q + 1], X.ca[jq], X.cb[jq]].forEach(function (w) { if (w >= 0 && seen.indexOf(w) >= 0) hit.push(w); });
            if (!hit.length) hit.push(path[q + 1]);
          }
        }
        if (record) {
          var why = agent === grid.goal ? 'goal'
                  : hit.length ? 'blocked'
                  : m === path.length - 1 ? 'reached-sbar' : null;
          snap({ type: 'move', episode: ep, from: from, to: agent, seen: seen,
                 blocked: hit, why: why, path: path, step: m });
        }
        if (hit.length) break;
      }
    }
    stats.reached = agent === grid.goal;
    if (stats.reached) snap({ type: 'done' });
    return { grid: grid, method: method, lookahead: lookahead, moves: moves, sense: radius, ties: ties,
             events: events, history: history, stats: stats };
  }

  // Goal distances on the map as known at some moment (Dijkstra back from the
  // goal; edges are symmetric). Used to check admissibility live: h <= gd.
  function goalDistances(grid, known, moves) {
    var X = scratch(grid, moves), K = X.K, n = grid.rows * grid.cols;
    var d = new Float64Array(n).fill(INF), heap = new Heap();
    d[grid.goal] = 0; heap.push(0, 0, 0, grid.goal);     // the distance rides in q, so pop() returns it
    while (heap.s.length) {
      var top = heap.pop(), s = top.s;
      if (top.q > d[s] + EPS) continue;                     // superseded by a shorter route
      for (var j = s * K; j < s * K + K; j++) {
        if (!open(X, known, j)) continue;
        var t = X.adj[j], v = d[s] + X.cost[j];
        if (v < d[t] - EPS) { d[t] = v; heap.push(v, 0, v, t); }
      }
    }
    return d;
  }

  // Theorem 2, checked edge by edge: h[s] <= c[s,a] + h[succ(s,a)].
  function consistencyViolations(grid, known, h, moves) {
    var X = scratch(grid, moves), K = X.K, bad = [];
    for (var s = 0; s < grid.rows * grid.cols; s++) {
      if (known[s] || s === grid.goal) continue;
      for (var j = s * K; j < s * K + K; j++) {
        if (open(X, known, j) && h[s] > X.cost[j] + h[X.adj[j]] + EPS) bad.push([s, X.adj[j]]);
      }
    }
    return bad;
  }
  // how many edges the agent believes it can take (for the page's checks line)
  function countEdges(grid, known, moves) {
    var X = scratch(grid, moves), K = X.K, n = 0;
    for (var s = 0; s < grid.rows * grid.cols; s++) {
      if (known[s]) continue;
      for (var j = s * K; j < s * K + K; j++) if (open(X, known, j)) n++;
    }
    return n;
  }

  /* The paper's test terrain (Section 8, Figure 8): a four-connected maze
     whose corridors are carved by depth-first search, with the start and goal
     on two random open cells. Every open cell is reachable, so every maze is
     solvable. `rnd` returns a number in [0, 1). The corridor lattice needs odd
     dimensions, so an even size loses its last row or column to wall. */
  function dfsMaze(rows, cols, rnd) {
    var wall = new Uint8Array(rows * cols).fill(1), open = [];
    var R = Math.floor((rows - 1) / 2), C = Math.floor((cols - 1) / 2);
    if (R < 1 || C < 1) throw new Error('a maze needs at least 3 x 3');
    var seen = new Uint8Array(R * C), stack = [0];
    seen[0] = 1; wall[cols + 1] = 0;
    var steps = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    while (stack.length) {
      var cur = stack[stack.length - 1], cr = Math.floor(cur / C), cc = cur % C, opts = [];
      for (var i = 0; i < 4; i++) {
        var nr = cr + steps[i][0], nc = cc + steps[i][1];
        if (nr >= 0 && nr < R && nc >= 0 && nc < C && !seen[nr * C + nc]) opts.push([nr, nc]);
      }
      if (!opts.length) { stack.pop(); continue; }
      var nx = opts[Math.floor(rnd() * opts.length)];
      seen[nx[0] * C + nx[1]] = 1;
      wall[(2 * nx[0] + 1) * cols + 2 * nx[1] + 1] = 0;
      wall[(cr + nx[0] + 1) * cols + cc + nx[1] + 1] = 0;          // the wall between them
      stack.push(nx[0] * C + nx[1]);
    }
    for (var s = 0; s < rows * cols; s++) if (!wall[s]) open.push(s);
    var a = open[Math.floor(rnd() * open.length)], b = a;
    while (b === a) b = open[Math.floor(rnd() * open.length)];
    return { rows: rows, cols: cols, wall: wall, start: a, goal: b };
  }

  // Section 7, Figure 3.
  var PAPER_EXAMPLE = [
    '.....',
    '.....',
    '..#..',
    '..#..',
    '..S#G'
  ].join('\n');

  var api = { run: run, parseMap: parseMap, makeGrid: makeGrid, astar: astar,
              neighbours: neighbours, manhattan: manhattan, goalDistances: goalDistances,
              consistencyViolations: consistencyViolations, countEdges: countEdges, baseH: baseH,
              PAPER_EXAMPLE: PAPER_EXAMPLE, DIRS: DIRS, dfsMaze: dfsMaze, tieRng: tieRng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RTAA = api;
})(this);
