/* The paper's experiment (Section 8), as a library the page and the command
   line share.

   Terrain: four-connected mazes carved by depth-first search, start and goal
   on random open cells, unknown to the agent (freespace assumption). Every
   method and lookahead runs on the same set of mazes, maze i always built
   from the same seed, so two runs with the same settings agree maze for maze.

   Measures, named after Table 1's columns:
     (b) cell expansions       (c) search episodes     (d) trajectory cost
     (e) moves per search      (f) total search time   (g) time per search
     (h) time per move         (i) increase of h per update (h'[s] - h[s])
   (b), (d) and (f) carry a standard error of the mean, as in the paper. */

(function (root) {
  'use strict';
  var R = (typeof module !== 'undefined' && module.exports) ? require('./rtaa.js') : root.RTAA;
  var INF = Infinity;

  function rng(seed) {
    seed = (seed >>> 0) % 2147483648 || 1;
    return function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  }
  function mazeAt(i, size, seed) { return R.dfsMaze(size, size, rng(seed * 100003 + i * 7919 + 1)); }
  // one tie-break seed per maze, shared by every method on it: Theorem 5's
  // "if they break ties in the same way" then holds by construction
  function tieSeedAt(i, seed) { return ((seed * 100003 + i * 7919 + 1) >>> 0) ^ 0x9E3779B9; }

  // "1, 9, 17-25, inf" -> [1, 9, 17, 18, ..., 25, Infinity]
  function parseLookaheads(text) {
    var out = [];
    String(text).split(/[,\s]+/).forEach(function (tok) {
      if (!tok) return;
      if (/^(inf|infinity|∞)$/i.test(tok)) { out.push(INF); return; }
      var m = tok.match(/^(\d+)-(\d+)(?::(\d+))?$/);
      if (m) { for (var v = +m[1]; v <= +m[2]; v += +(m[3] || 1)) out.push(v); return; }
      if (/^\d+$/.test(tok) && +tok > 0) out.push(+tok);
    });
    out = out.filter(function (v, i) { return out.indexOf(v) === i; });
    return out.sort(function (a, b) { return a - b; });
  }

  function configs(methods, lookaheads) {
    var out = [];
    ['rtaa', 'lrta'].forEach(function (m) {
      if (methods.indexOf(m) >= 0) lookaheads.forEach(function (la) { out.push({ method: m, lookahead: la }); });
    });
    if (methods.indexOf('astar') >= 0) out.push({ method: 'astar', lookahead: INF });
    out.forEach(function (c) { c.key = c.method + '|' + c.lookahead; });
    return out;
  }

  function Tally(cfg) {
    this.cfg = cfg; this.n = 0; this.failed = 0;
    this.s = { exp: 0, ep: 0, cost: 0, ms: 0, upd: 0, hinc: 0 };
    this.q = { exp: 0, cost: 0, ms: 0 };
  }
  Tally.prototype.add = function (st) {
    if (!st.reached) { this.failed++; return; }
    this.n++;
    var v = { exp: st.expansions, ep: st.episodes, cost: st.cost, ms: st.searchMs, upd: st.updates, hinc: st.hIncrease };
    for (var k in this.s) this.s[k] += v[k];
    for (var j in this.q) this.q[j] += v[j] * v[j];
  };
  Tally.prototype.mean = function (k) { return this.n ? this.s[k] / this.n : NaN; };
  Tally.prototype.sem = function (k) {        // standard deviation of the mean
    if (this.n < 2) return NaN;
    var m = this.mean(k), vr = (this.q[k] - this.n * m * m) / (this.n - 1);
    return Math.sqrt(Math.max(0, vr) / this.n);
  };
  // one row of Table 1; times in microseconds, as the paper reports them
  Tally.prototype.row = function () {
    var s = this.s;
    return {
      method: this.cfg.method, lookahead: this.cfg.lookahead, n: this.n, failed: this.failed,
      exp: this.mean('exp'), expSem: this.sem('exp'),
      ep: this.mean('ep'),
      cost: this.mean('cost'), costSem: this.sem('cost'),
      movesPerSearch: s.cost / s.ep,
      timeUs: this.mean('ms') * 1000, timeSem: this.sem('ms') * 1000,
      usPerSearch: s.ms * 1000 / s.ep,
      usPerMove: s.ms * 1000 / s.cost,
      hPerUpdate: s.upd ? s.hinc / s.upd : NaN
    };
  };

  /* A benchmark in progress. step() runs one (maze, config) pair and returns
     false when everything is done, so a page can interleave it with painting
     and a script can just loop. */
  function Bench(opts) {
    this.size = opts.size; this.mazes = opts.mazes; this.seed = opts.seed || 1;
    this.clock = opts.clock; this.engine = opts.engine || 'JavaScript';
    this.lookaheads = opts.lookaheads; this.methods = opts.methods;
    this.ties = opts.ties === 'fixed' ? 'fixed' : 'random';
    this.runs = [];                  // one row per (maze, config), in the shared results format
    this.cfgs = configs(opts.methods, opts.lookaheads);
    this.tally = {};
    var self = this;
    this.cfgs.forEach(function (c) { self.tally[c.key] = new Tally(c); });
    this.i = 0; this.j = 0; this.maze = null; this.done = 0;
    this.total = this.mazes * this.cfgs.length;
    // Theorem 5: at lookahead 1 the two methods should agree on every maze
    this.t5 = { mazes: 0, same: 0 }; this.t5cur = {};
    this.solveMs = 0;
  }
  Bench.prototype.step = function () {
    if (this.i >= this.mazes || !this.cfgs.length) return false;
    if (!this.maze) this.maze = mazeAt(this.i, this.size, this.seed);
    var c = this.cfgs[this.j], t0 = this.clock();
    var st = R.run(this.maze, { method: c.method, lookahead: c.lookahead, record: false, clock: this.clock,
                                ties: this.ties, tieSeed: tieSeedAt(this.i, this.seed) }).stats;
    this.solveMs += this.clock() - t0;
    this.tally[c.key].add(st);
    this.runs.push([this.i, this.j, st.expansions, st.episodes, st.cost, st.searchMs * 1000, st.updates, st.hIncrease, st.reached ? 1 : 0]);
    if (c.lookahead === 1 && c.method !== 'astar') this.t5cur[c.method] = st.expansions + '/' + st.cost;
    this.done++;
    if (++this.j >= this.cfgs.length) {
      if (this.t5cur.rtaa && this.t5cur.lrta) {
        this.t5.mazes++;
        if (this.t5cur.rtaa === this.t5cur.lrta) this.t5.same++;
      }
      this.t5cur = {}; this.j = 0; this.i++; this.maze = null;
    }
    return this.i < this.mazes;
  };
  // the run so far, in the format the C++ engine writes (see cpp/rtaa_bench.cpp)
  Bench.prototype.results = function () {
    var self = this;
    return { format: 'rtaa-bench-1', engine: this.engine,
             settings: { size: this.size, mazes: this.mazes, seed: this.seed, moves: 4, sense: 1, ties: this.ties,
                         lookaheads: this.lookaheads.map(jsonLa), methods: this.methods.slice() },
             configs: this.cfgs.map(function (c) { return { method: c.method, lookahead: jsonLa(c.lookahead) }; }),
             columns: COLUMNS.slice(), runs: this.runs.slice(), elapsedSec: self.solveMs / 1000 };
  };
  Bench.prototype.summary = function () { return { rows: this.rows(), t5: this.t5 }; };
  Bench.prototype.rows = function () {
    var self = this;
    return this.cfgs.map(function (c) { return self.tally[c.key].row(); }).filter(function (r) { return r.n > 0; });
  };

  var COLUMNS = ['maze', 'config', 'expansions', 'episodes', 'cost', 'searchUs', 'updates', 'hIncrease', 'reached'];
  function jsonLa(v) { return v === INF ? null : v; }
  function fromJsonLa(v) { return v === null || v === undefined ? INF : v; }

  /* Table 1 from a results file, C++ or JavaScript alike, by the same Tally
     the live benchmark uses -- so the two engines' tables differ only where
     their runs do. */
  function summarize(res) {
    var cfgs = res.configs.map(function (c) {
      var la = c.method === 'astar' ? INF : fromJsonLa(c.lookahead);
      return { method: c.method, lookahead: la, key: c.method + '|' + la };
    });
    var tallies = cfgs.map(function (c) { return new Tally(c); });
    var t5 = { mazes: 0, same: 0 }, one = {};
    cfgs.forEach(function (c, j) { if (c.lookahead === 1 && c.method !== 'astar') one[c.method] = j; });
    var byMaze = {};
    res.runs.forEach(function (r) {
      tallies[r[1]].add({ expansions: r[2], episodes: r[3], cost: r[4], searchMs: r[5] / 1000,
                          updates: r[6], hIncrease: r[7] === null ? Infinity : r[7], reached: !!r[8] });
      if (r[1] === one.rtaa || r[1] === one.lrta) (byMaze[r[0]] = byMaze[r[0]] || {})[r[1] === one.rtaa ? 'rtaa' : 'lrta'] = r[2] + '/' + r[4];
    });
    Object.keys(byMaze).forEach(function (k) {
      var m = byMaze[k];
      if (m.rtaa && m.lrta) { t5.mazes++; if (m.rtaa === m.lrta) t5.same++; }
    });
    var rows = tallies.map(function (t) { return t.row(); }).filter(function (r) { return r.n > 0; });
    return { rows: rows, t5: t5, cfgs: cfgs };
  }

  /* The paper's headline comparison: give each method a time budget per
     search (or per move), let it use the lookahead with the cheapest route
     among those that fit, and compare the routes. */
  function underBudget(rows, limitUs, per) {
    var field = per === 'move' ? 'usPerMove' : 'usPerSearch', out = {};
    ['rtaa', 'lrta'].forEach(function (m) {
      var fit = rows.filter(function (r) { return r.method === m && r[field] <= limitUs; });
      fit.sort(function (a, b) { return a.cost - b.cost; });
      out[m] = fit[0] || null;
    });
    return out;
  }

  // A few statements the data either supports or does not; the page prints them.
  function findings(sum) {
    var bench = sum, rows = sum.rows, out = [];
    function of(m) { return rows.filter(function (r) { return r.method === m; }); }
    var rt = of('rtaa'), lr = of('lrta'), fa = of('astar')[0];
    if (bench.t5.mazes) out.push({ ok: bench.t5.same === bench.t5.mazes, ref: 'Thm 5',
      text: 'At lookahead 1, RTAA* and LRTA* expanded the same cells and walked the same route on ' +
            bench.t5.same + ' of ' + bench.t5.mazes + ' mazes.' });
    var finite = rt.filter(function (r) { return r.lookahead < INF; });
    if (finite.length >= 3) {
      var best = finite.slice().sort(function (a, b) { return a.exp - b.exp; })[0];
      var inside = best !== finite[0] && best !== finite[finite.length - 1];
      out.push({ ok: inside, ref: 'Fig. 9', text: 'RTAA* expansions are lowest at lookahead ' + best.lookahead +
        (inside ? ', inside the range: too little lookahead means many short searches, too much means expanding cells the agent never uses.'
                : ', at the end of the range tried; widen the lookaheads to see whether the curve turns.') });
    }
    if (rt.length >= 2) {
      var a = rt[0], z = rt[rt.length - 1];
      out.push({ ok: z.cost < a.cost, ref: 'Fig. 9', text: 'Trajectory cost falls from ' + fmt(a.cost) + ' at lookahead ' + la(a.lookahead) +
        ' to ' + fmt(z.cost) + ' at ' + la(z.lookahead) + ': a bigger local search gives better-informed moves.' });
    }
    var pairs = rt.filter(function (r) { return r.lookahead > 1; }).map(function (r) {
      return [r, lr.filter(function (x) { return x.lookahead === r.lookahead; })[0]];
    }).filter(function (p) { return p[1]; });
    if (pairs.length) {
      var more = pairs.filter(function (p) { return p[1].hPerUpdate >= p[0].hPerUpdate; }).length;
      // Sections 5 and 8 claim tendencies, not laws: above lookahead 1 the two
      // methods walk different routes, so a majority is what the claim predicts.
      out.push({ ok: more * 2 > pairs.length, ref: 'Sec. 5', text: 'LRTA* raised h at least as much per update as RTAA* at ' + more + ' of ' +
        pairs.length + ' lookaheads above 1. The paper says LRTA*\u2019s update \u201ctends to\u201d be more informed.' });
      var faster = pairs.filter(function (p) { return p[0].usPerSearch < p[1].usPerSearch; }).length;
      out.push({ ok: faster * 2 > pairs.length, ref: 'Sec. 8', text: 'RTAA* spent less time per search than LRTA* at ' + faster + ' of ' +
        pairs.length + ' lookaheads above 1: its update costs no second search.' });
    }
    var rinf = rt.filter(function (r) { return r.lookahead === INF; })[0];
    if (fa && rinf) out.push({ ok: fa.exp >= rinf.exp, ref: 'Sec. 7', text: 'Forward A* (no learning) expanded ' + fmt(fa.exp) +
      ' cells per maze against ' + fmt(rinf.exp) + ' for RTAA* at lookahead ∞: without updates it re-expands the same dead ends.' });
    return out;
  }

  function fmt(x) {
    if (!isFinite(x)) return '—';
    return x >= 100 ? Math.round(x).toLocaleString('en-US') : (Math.round(x * 100) / 100).toString();
  }
  function la(v) { return v === INF ? '∞' : String(v); }

  var PAPER = { size: 151, mazes: 2500, lookaheads: '1-89:8, inf' };

  var api = { Bench: Bench, parseLookaheads: parseLookaheads, underBudget: underBudget, findings: findings,
              summarize: summarize, fromJsonLa: fromJsonLa, COLUMNS: COLUMNS, tieSeedAt: tieSeedAt,
              // results written before random ties existed were all fixed-order
              tiesOf: function (res) { return (res.settings && res.settings.ties) || 'fixed'; },
              mazeAt: mazeAt, fmt: fmt, la: la, PAPER: PAPER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RTAABench = api;
})(this);
