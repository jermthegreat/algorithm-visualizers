/* The Measurements tab: what each planner is doing, measured while it does it.

   Every chart is drawn once per run from the recorded series, and each tick
   only moves dots, cursors and reveal clips. The line chart is the one from
   sort_race/web/charts.js; window.Plot shares it with the other tabs. */

(function () {
'use strict';

var E = window.Replan, ALGOS = E.ALGOS, INF = E.INF;
var NS = 'http://www.w3.org/2000/svg';

function $(id) { return document.getElementById(id); }
function log2(x) { return Math.log(x) / Math.LN2; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function nm(a) { return '<span class="c" style="--c:' + ALGOS[a].color + '">' + ALGOS[a].name + '</span>'; }
function fmtN(x) { return x >= 10000 ? Math.round(x / 1000) + 'k' : String(Math.round(x)); }
function pct(a, b) { return b ? Math.round(100 * a / b) + '%' : '–'; }

function niceTicks(max, count) {
  if (max <= 0) return [0];
  var step = Math.pow(10, Math.floor(Math.log(max / count) / Math.LN10));
  var err = max / count / step;
  if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
  var out = [];
  for (var v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

function fmtTick(v) {
  if (v >= 1e6) return (v / 1e6) + 'M';
  if (v >= 1e4) return (v / 1e3) + 'k';
  return String(v);
}

/* o: { xMax, yMax, xMin, yMin, logX, logY, xLabel, yLabel, series:[{name, c, pts}], refs:[{x|y, label}], mt, mr }
   Returns an object whose reveal(name, x) clips a series at x and dot(name, x, y) places its marker. */
function lineChart(box, o) {
  box.innerHTML = '';
  var W = box.clientWidth || 500, H = box.clientHeight || 250;
  var m = { l: 54, r: o.mr || 92, t: o.mt || 16, b: 36 };
  var pw = Math.max(40, W - m.l - m.r), ph = Math.max(40, H - m.t - m.b);
  var xMin = o.xMin || 0, yMin = o.yMin || 0;
  var lx = o.logX, ly = o.logY;
  function sx(x) { return m.l + (lx ? (log2(x) - log2(xMin)) / (log2(o.xMax) - log2(xMin)) : (x - xMin) / ((o.xMax - xMin) || 1)) * pw; }
  function sy(y) { return m.t + ph - (ly ? (Math.log(Math.max(y, yMin)) - Math.log(yMin)) / (Math.log(o.yMax) - Math.log(yMin)) : (y - yMin) / ((o.yMax - yMin) || 1)) * ph; }
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '"><defs>';
  var uid = 'c' + Math.random().toString(36).slice(2, 8);
  o.series.forEach(function (se, i) {
    s += '<clipPath id="' + uid + i + '"><rect x="0" y="0" width="' + (o.clipAll ? W : 0) + '" height="' + H + '"/></clipPath>';
  });
  s += '</defs>';

  // grid and axes
  var yt = ly ? logTicks(yMin, o.yMax) : niceTicks(o.yMax, 5);
  var xt = lx ? logTicks(xMin, o.xMax) : niceTicks(o.xMax, 6);
  yt.forEach(function (v) { if (v < yMin || v > o.yMax) return; var y = sy(v); s += '<line class="grid" x1="' + m.l + '" x2="' + (m.l + pw) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (m.l - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + fmtTick(v) + '</text>'; });
  xt.forEach(function (v) { if (v < xMin || v > o.xMax) return; var x = sx(v); s += '<line class="grid" x1="' + x + '" x2="' + x + '" y1="' + m.t + '" y2="' + (m.t + ph) + '" opacity=".5"/><text x="' + x + '" y="' + (m.t + ph + 14) + '" text-anchor="middle">' + fmtTick(v) + '</text>'; });
  s += '<line class="axis" x1="' + m.l + '" x2="' + (m.l + pw) + '" y1="' + (m.t + ph) + '" y2="' + (m.t + ph) + '"/>';
  s += '<line class="axis" x1="' + m.l + '" x2="' + m.l + '" y1="' + m.t + '" y2="' + (m.t + ph) + '"/>';
  s += '<text x="' + (m.l + pw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(o.xLabel) + '</text>';
  s += '<text transform="translate(12,' + (m.t + ph / 2) + ') rotate(-90)" text-anchor="middle">' + esc(o.yLabel) + '</text>';

  (o.refs || []).forEach(function (r) {
    if (r.x !== undefined) {
      if (r.x > o.xMax || r.x < xMin) return;
      var x = sx(r.x);
      s += '<line class="refL" x1="' + x + '" x2="' + x + '" y1="' + m.t + '" y2="' + (m.t + ph) + '"/>';
      s += '<text class="refT" x="' + (x + 4) + '" y="' + (m.t + 10 + (r.dy || 0)) + '">' + esc(r.label) + '</text>';
    } else if (r.fn) {
      var d = '', k, steps = 40;
      for (k = 0; k <= steps; k++) {
        var xv = lx ? Math.pow(2, log2(xMin) + (log2(o.xMax) - log2(xMin)) * k / steps) : xMin + (o.xMax - xMin) * k / steps;
        var yv = r.fn(xv);
        if (yv > o.yMax * 1.02 || yv < yMin) continue;
        d += (d ? 'L' : 'M') + sx(xv).toFixed(1) + ',' + sy(yv).toFixed(1);
      }
      if (d) {
        s += '<path class="refL" fill="none" d="' + d + '"/>';
        var last = d.split(/[ML]/).pop().split(',');
        s += '<text class="refT" x="' + (+last[0] + 4) + '" y="' + (+last[1] + 3) + '">' + esc(r.label) + '</text>';
      }
    } else {
      if (r.y > o.yMax || r.y < yMin) return;
      var y = sy(r.y);
      s += '<line class="refL" x1="' + m.l + '" x2="' + (m.l + pw) + '" y1="' + y + '" y2="' + y + '"/>';
      s += '<text class="refT" x="' + (m.l + 4) + '" y="' + (y - 4) + '">' + esc(r.label) + '</text>';
    }
  });

  // series: a faint full line, the same line solid under a reveal clip
  var ends = [];
  o.series.forEach(function (se, i) {
    var pts = thin(se.pts, pw * 2), d = '';
    pts.forEach(function (p, k) { d += (k ? 'L' : 'M') + sx(p[0]).toFixed(1) + ',' + sy(p[1]).toFixed(1); });
    if (!o.noGhost) s += '<path class="seriesGhost" stroke="' + se.c + '" d="' + d + '"/>';
    s += '<path class="series" stroke="' + se.c + '" d="' + d + '" clip-path="url(#' + uid + i + ')"' + (se.dash ? ' stroke-dasharray="' + se.dash + '"' : '') + '/>';
    if (se.marks) se.marks.forEach(function (p) { s += '<circle cx="' + sx(p[0]) + '" cy="' + sy(p[1]) + '" r="2.5" fill="' + se.c + '"/>'; });
    var lp = pts[pts.length - 1];
    if (lp) ends.push({ y: sy(lp[1]), x: sx(lp[0]), name: se.label || se.name, c: se.c });
  });
  // end labels, pushed apart so they never overlap
  ends.sort(function (a, b) { return a.y - b.y; });
  for (var k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 12) ends[k].y = ends[k - 1].y + 12;
  ends.forEach(function (e) {
    s += '<text class="lab" x="' + (o.labelAtEnd ? e.x + 5 : m.l + pw + 6) + '" y="' + (e.y + 3) + '" fill="' + e.c + '" style="fill:' + e.c + '">' + esc(e.name) + '</text>';
  });
  s += '<line class="cur" x1="0" x2="0" y1="' + m.t + '" y2="' + (m.t + ph) + '" visibility="hidden"/>';
  o.series.forEach(function (se, i) { s += '<circle class="dot" data-i="' + i + '" r="3.5" fill="' + se.c + '" stroke="#fff" stroke-width="1.5" visibility="hidden"/>'; });
  s += '</svg>';
  box.innerHTML = s;

  var svg = box.firstChild, clips = svg.querySelectorAll('clipPath rect'), dots = svg.querySelectorAll('.dot'), cur = svg.querySelector('.cur');
  return {
    reveal: function (i, x) { clips[i].setAttribute('width', x === Infinity ? W : Math.max(0, sx(Math.min(x, o.xMax)) + 0.5)); },
    dot: function (i, x, y) {
      if (x === null) { dots[i].setAttribute('visibility', 'hidden'); return; }
      dots[i].setAttribute('visibility', 'visible');
      dots[i].setAttribute('cx', sx(Math.min(x, o.xMax))); dots[i].setAttribute('cy', sy(y));
    },
    cursor: function (x) {
      if (x === null) { cur.setAttribute('visibility', 'hidden'); return; }
      cur.setAttribute('visibility', 'visible');
      cur.setAttribute('x1', sx(Math.min(x, o.xMax))); cur.setAttribute('x2', sx(Math.min(x, o.xMax)));
    }
  };
}

function logTicks(min, max) {
  var out = [], base = max / min > 1e3 ? 10 : 2, v = Math.pow(base, Math.ceil(Math.log(min) / Math.log(base) - 1e-9));
  for (; v <= max * 1.0001; v *= base) out.push(v);
  if (out.length > 9) out = out.filter(function (_, i) { return i % 2 === 0; });
  return out;
}

// keep a step series' shape while dropping points closer than one pixel apart
function thin(pts, maxN) {
  if (pts.length <= maxN) return pts;
  var out = [], step = pts.length / maxN, i;
  for (i = 0; i < pts.length; i += step) out.push(pts[Math.floor(i)]);
  out.push(pts[pts.length - 1]);
  return out;
}


/* ------------------------------------------------------------ the cards

   Every chart card has three parts: the chart, a note whose every number is
   read off this run, and "How it's calculated, and how it's checked": the
   definition, the formula, the formula with this run's numbers at the
   current tick, and the result of holding the recorded run to the
   independent re-run in verify.js. */

var charts = [], cardsNow = [], built = false, dirty = true;

function visible() { return !$('page-graphs').hidden; }
function tex(s, d) { return window.Tex.tex(s, d); }

function cards(defs) {
  var box = $('graphs');
  box.innerHTML = '';
  var out = {};
  var chk = document.createElement('section');
  chk.className = 'panel chartCard span2 checkPanel';
  box.appendChild(chk);
  out.checks = { body: chk };
  defs.forEach(function (d) {
    var sec = document.createElement('section');
    sec.className = 'panel chartCard' + (d.span ? ' span2' : '');
    sec.innerHTML = '<h2 class="ttl">' + d.title + ' <span class="hint">' + d.hint + '</span></h2>' +
      '<div class="' + (d.cls || 'chart') + '"></div><div class="note"></div>' +
      '<details class="howBox"><summary>How it&rsquo;s calculated, and how it&rsquo;s checked</summary><div class="howBody"></div></details>';
    box.appendChild(sec);
    out[d.id] = { body: sec.children[1], note: sec.children[2], details: sec.children[3], howBody: sec.querySelector('.howBody') };
  });
  return out;
}

// a series of (x, y) taken at every event where either changed
function series(tr, X, Y) {
  var pts = [], A = tr.A, px = NaN, py = NaN;
  for (var j = 0; j < tr.ev.length; j++) {
    var x = A[X][j], y = A[Y][j];
    if (x !== px || y !== py) { pts.push([x, y]); px = x; py = y; }
  }
  return pts;
}

// a + b + c = total, eliding the middle of a long sum; the full list goes underneath
function sumTex(list) {
  var tot = list.reduce(function (x, y) { return x + y; }, 0);
  if (list.length <= 1) return String(tot);
  if (list.length <= 8) return list.join(' + ') + ' = ' + tot;
  return list.slice(0, 4).join(' + ') + ' + \\ldots + ' + list.slice(-2).join(' + ') + ' = ' + tot;
}
function allTerms(list) {
  return list.length > 8 ? '<div class="terms">all ' + list.length + ' terms: ' + list.join(', ') + '</div>' : '';
}

/* ------------------------------------------------------------ checks */

function runChecks(S) {
  S.algos.forEach(function (a) {
    var t = S.tr[a];
    if (!t._check) {
      var c = window.Verify.check(t, { ties: S.ties });
      t._check = c.results; t._ref = c.ref;
    }
  });
}
function result(S, a, id) { return S.tr[a]._check.filter(function (r) { return r.id === id; })[0]; }

function checkPanel(S, box) {
  var rows = window.Verify.MEASURES, total = 0, bad = 0;
  var h = '<h2 class="ttl">Checks on this run <span class="hint">every measurement on this tab, recomputed by a second implementation that shares no code with the one that drew it, and compared number for number</span></h2>' +
    '<div class="tableWrap"><table class="data checks"><thead><tr><th>Measurement</th>' +
    S.algos.map(function (a) { return '<th style="color:' + ALGOS[a].color + '">' + ALGOS[a].name + '</th>'; }).join('') + '</tr></thead><tbody>';
  rows.forEach(function (m) {
    h += '<tr><td>' + m[1].replace('k_m', 'k<sub>m</sub>') + '</td>' + S.algos.map(function (a) {
      if (m[0] === 'km' && a !== 'dstar') return '<td class="na">not used by A*</td>';
      var r = result(S, a, m[0]);
      total += r.n; bad += r.bad;
      return r.ok ? '<td class="pass">&#10003; ' + r.n + ' agree</td>' : '<td class="failc">&#10007; ' + r.bad + ' of ' + r.n + ' differ<small>' + esc(r.first) + '</small></td>';
    }).join('') + '</tr>';
  });
  h += '</tbody></table></div><div class="note"><p>' + (bad ? '<b>' + bad + ' of ' + total + ' comparisons disagree.</b>' : '<b>All ' + total + ' comparisons agree.</b>') +
    ' The second implementation (<code>web/verify.js</code>) reruns the same robots the slow, obvious way: a plain list scanned for the best cell instead of a heap, ' +
    'D* Lite line by line from Figure 3 of Koenig &amp; Likhachev (2002), its own breadth-first search, and every measurement computed from its own definition. ' +
    'Each chart&rsquo;s &ldquo;How it&rsquo;s calculated&rdquo; says exactly what was compared. ' +
    '<code>node assignments/astar_dstar/tools/check.js</code> runs the same comparison over 1,260 runs.</p></div>';
  box.innerHTML = h;
}

function checkLine(S, id, only) {
  return '<div class="howCheck"><span class="lbl2">Checked on this run</span>' + S.algos.filter(function (a) { return !only || only === a; }).map(function (a) {
    var r = result(S, a, id);
    return '<span class="' + (r.ok ? 'pass' : 'failc') + '">' + (r.ok ? '&#10003; ' : '&#10007; ') + '<b style="color:' + ALGOS[a].color + '">' + ALGOS[a].short + '</b> ' +
      (r.ok ? r.n + ' comparisons agree' : r.bad + ' of ' + r.n + ' differ: ' + esc(r.first)) + '</span>';
  }).join('') + '</div>';
}

/* ------------------------------------------------------------ how each one is calculated

   def: what is counted, in words. formula + symbols: the definition as a
   formula. now(S, a): that formula with this planner's numbers at the current
   tick. checked: what verify.js compares. */

function searchAt(t, i) { return t.searches[t.A.SRCH[i]]; }
function expsSoFar(t, i) {
  var k = t.A.SRCH[i], out = [];
  for (var j = 0; j <= k; j++) out.push(j < k ? t.searches[j].exp : t.A.EXP[i] - t.searches[j].exp0);
  return out;
}

var HOW = {
  walk: {
    def: 'An <b>expansion</b> is one cell taken off the open list (A*) or D* Lite&rsquo;s queue and given its value for this search: A* closes it (the target counts when it is popped, as in the A* lab&rsquo;s C++ solution); D* Lite sets g &#8788; rhs (overconsistent) or g &#8788; &infin; (underconsistent). A D* Lite pop whose key turned out to be out of date is put back and is <i>not</i> an expansion (a rekey). A <b>step</b> is one move to a neighbouring cell.',
    formula: 'E(t) = \\sum_{k=1}^{K(t)} e_k',
    symbols: [['E(t)', 'expansions so far, at the current tick'], ['K(t)', 'searches begun so far'], ['e_k', 'expansions in search k (the current one counted up to now)'], ['S(t)', 'steps taken so far']],
    now: function (S, a) {
      var t = S.tr[a], i = S.idx[a], list = expsSoFar(t, i);
      return tex('E = ' + sumTex(list)) + ', ' + tex('S = ' + t.A.MOV[i]) + allTerms(list);
    },
    kind: 'exact', kindText: 'a count of events.',
    checked: 'where each search starts (cell and step) and its e<sub>k</sub>, the running total after every search, and the counters at every event recounted from the recorded expand and move events.'
  },
  bars: {
    def: '<b>e<sub>k</sub></b>: expansions in search k. <b>f<sub>k</sub></b> of them were of cells this planner had never expanded before in the run, <b>r<sub>k</sub></b> of cells it had. The black tick is <b>L<sub>k</sub></b>, the number of cells on the route search k returned. A search from scratch must expand every cell of the route it returns, so for A* e<sub>k</sub> &ge; L<sub>k</sub> (checked for every A* search). D* Lite reads its route off stored g values, so it can go under.',
    formula: 'e_k = f_k + r_k, \\qquad e_k \\ge L_k \\text{ (A*)}',
    symbols: [['e_k', 'expansions in search k'], ['f_k', 'of cells never expanded before in this run'], ['r_k', 'of cells expanded before'], ['L_k', 'cells on the route it returned (route length + 1)']],
    now: function (S, a) {
      var t = S.tr[a], i = S.idx[a], s = searchAt(t, i), A = t.A, k = A.SRCH[i];
      var f = A.FIRST[i] - s.first0, r = A.REP[i] - s.rep0;
      var done = s.exp !== undefined && i >= s.evEnd;
      return 'search ' + (k + 1) + ': ' + tex('e_{' + (k + 1) + '} = f + r = ' + f + ' + ' + r + ' = ' + (f + r)) +
        (s.pathLen !== undefined ? ', ' + tex('L_{' + (k + 1) + '} = ' + s.pathLen) : ' (still searching)') + (done ? '' : '');
    },
    kind: 'exact', kindText: 'counts of expansions and route cells.',
    checked: 'e<sub>k</sub>, f<sub>k</sub>, r<sub>k</sub> and L<sub>k</sub> for every search against the reference, which classifies its own expansions; for A*, that every route cell was expanded in its search.'
  },
  fresh: {
    def: '<b>F</b>: expansions of a cell for the first time in this run. <b>R = E &minus; F</b>: expansions of a cell already expanded earlier in the run (in an earlier search or, for D* Lite, earlier in the same repair). A repeat is one of three kinds: <b>V</b>, same value (the cell got exactly the g its last value-setting expansion gave it: work redone for the same answer); <b>X</b>, a retraction (D* Lite sets g &#8788; &infin;); <b>N</b>, a new value. For A*, g is measured from the robot, which has moved since, so an equal g is a coincidence rather than a recomputed value.',
    formula: 'E = F + R, \\qquad R = V + X + N',
    symbols: [['F', 'first-time expansions (= cells expanded at least once)'], ['R', 'repeat expansions'], ['V', 'repeats that gave the same g as before'], ['X', 'retractions, g ≔ ∞ (D* Lite only)'], ['N', 'repeats that gave a new g']],
    now: function (S, a) {
      var A = S.tr[a].A, i = S.idx[a], R = A.REP[i], V = A.SAME[i], X = A.RET[i];
      return tex('E = F + R = ' + A.FIRST[i] + ' + ' + R + ' = ' + A.EXP[i]) + ', ' + tex('R = V + X + N = ' + V + ' + ' + X + ' + ' + (R - V - X));
    },
    kind: 'exact', kindText: 'counts, from each expansion and the values the cell had been given before.',
    checked: 'F, R, V and X for every search, recomputed by the reference from its own expansions and its own g values.'
  },
  open: {
    def: '<b>Q(t)</b>: cells on A*&rsquo;s open list, each counted once however many heap entries it has, or cells in D* Lite&rsquo;s queue U. A* starts every search with an empty list. D* Lite&rsquo;s U carries over between searches and holds exactly the locally inconsistent cells, g &ne; rhs.',
    formula: 'Q = |\\mathrm{OPEN}| \\text{ (A*)}, \\qquad Q = |U| = |\\{u : g(u) \\ne \\mathrm{rhs}(u)\\}| \\text{ (D* Lite)}',
    symbols: [['Q', 'cells queued now'], ['U', 'D* Lite’s priority queue']],
    now: function (S, a) { var A = S.tr[a].A, i = S.idx[a]; return a === 'dstar' ? tex('Q = |U| = ' + A.OPEN[i]) + ' (' + A.OVER[i] + ' over, ' + A.UNDER[i] + ' under)' : tex('Q = ' + A.OPEN[i]); },
    kind: 'exact', kindText: 'a count of cells.',
    checked: 'the queue after every search against the reference&rsquo;s; the count at every event against a recount of the board; A*&rsquo;s list empty at the start of every search; for D* Lite, U equal to {g &ne; rhs} at every event.', check: 'queue'
  },
  cons: {
    def: '<b>Overconsistent</b>, g &gt; rhs: a lower value is waiting to be accepted, like a cell on A*&rsquo;s frontier. <b>Underconsistent</b>, g &lt; rhs: no neighbour supports the value it has any more; D* Lite will set g &#8788; &infin; and recompute. Both are counted among the cells in U.',
    formula: 'O = |\\{u \\in U : g(u) > \\mathrm{rhs}(u)\\}|, \\qquad N_u = |\\{u \\in U : g(u) < \\mathrm{rhs}(u)\\}|, \\qquad |U| = O + N_u',
    symbols: [['O', 'overconsistent cells in U'], ['N_u', 'underconsistent cells in U']],
    now: function (S, a) { if (a !== 'dstar') return '&ndash;'; var A = S.tr[a].A, i = S.idx[a]; return tex('|U| = O + N_u = ' + A.OVER[i] + ' + ' + A.UNDER[i] + ' = ' + A.OPEN[i]); },
    kind: 'exact', kindText: 'a count of cells.',
    checked: 'O and N<sub>u</sub> after every repair against the reference; at every event against a recount of the board; no underconsistent cell during the first search.', check: 'queue', only: 'dstar'
  },
  km: {
    def: '<b>k<sub>m</sub></b> starts at 0. At every repair D* Lite adds h(s<sub>last</sub>, s<sub>start</sub>), the Manhattan distance from where the robot stood at the previous repair (the start, for the first) to where it stands now, then sets s<sub>last</sub> &#8788; s<sub>start</sub>. Every key computed from then on includes it. A queued key keeps the k<sub>m</sub> it was computed with, which leaves it at or below its true key, so a stale key is found when it is popped and recomputed (a rekey).',
    formula: 'k_m = \\sum_{j=1}^{J} h(s^{(j-1)}, s^{(j)}) \\le \\text{steps}',
    symbols: [['J', 'repairs so far'], ['s^{(j)}', 'the robot’s cell at repair j (for j = 0, the start)'], ['h', 'Manhattan distance']],
    now: function (S, a) {
      if (a !== 'dstar') return '&ndash;';
      var t = S.tr[a], i = S.idx[a], adds = [];
      t.searches.forEach(function (s, k) { if (k > 0 && s.ev <= i) adds.push(s.add); });
      return tex('k_m = ' + (adds.length ? sumTex(adds) : '0')) + ', ' + tex('\\text{steps} = ' + t.A.MOV[i]) + allTerms(adds);
    },
    kind: 'exact', kindText: 'a sum of integer distances.',
    checked: 'k<sub>m</sub> after every repair against the reference, and against the sum of h between the robot&rsquo;s cells at successive repairs; k<sub>m</sub> &le; steps at every event; in the reference, no queued key was ever above its true key.', only: 'dstar'
  },
  mem: {
    def: '<b>M(t)</b>: cells whose g or rhs is finite in the planner&rsquo;s memory. A* builds g for one search and forgets it all when the next begins. D* Lite carries g and rhs from search to search; a cell leaves the count when both become &infin;.',
    formula: 'M = |\\{s : g(s) < \\infty \\text{ or } \\mathrm{rhs}(s) < \\infty\\}|',
    symbols: [['M', 'cells holding a value now']],
    now: function (S, a) { var t = S.tr[a], i = S.idx[a]; return tex('M = ' + t.A.MEM[i]) + ' of ' + (t.world.rows * t.world.cols) + ' cells'; },
    kind: 'exact', kindText: 'a count of cells.',
    checked: 'M after every search against the reference; at every event against a recount of the board; A* holding nothing at the start of every search.'
  },
  trip: {
    def: 'At every plan k: <b>T<sub>k</sub> = s<sub>k</sub> + c<sub>k</sub></b>, the steps already taken plus the cost of the route planned on the map the robot believes, which is the shortest distance from the robot to the goal on that map. <b>Actual</b>: steps walked when it reaches the goal. <b>Optimum</b>: the shortest route on the true map, from the start.',
    formula: 'T_k = s_k + c_k, \\qquad c_k = d_{\\text{believed}}(\\text{robot}, \\text{goal})',
    symbols: [['s_k', 'steps taken when plan k was made'], ['c_k', 'cost of plan k'], ['d', 'breadth-first distance']],
    now: function (S, a) {
      var t = S.tr[a], i = S.idx[a], p = t.paths[t.A.PATH[i]], done = i === t.ev.length - 1;
      if (!p || !p.cells) return 'no plan yet';
      return tex('T = s + c = ' + p.moves + ' + ' + p.cost + ' = ' + (p.moves + p.cost)) + (done ? ', actual ' + t.total.moves : '') + ', optimum ' + t.opt0;
    },
    kind: 'exact', kindText: 'step counts and shortest-path distances.',
    checked: 'every c<sub>k</sub> against the reference&rsquo;s breadth-first search on the believed map; every step along a shortest route on the believed map; steps walked and the optimum against the reference; where no wall ever opens, every plan at or under the true remaining distance and T<sub>k</sub> never falling.'
  },
  repair: {
    def: 'For every search after the first: <b>x<sub>k</sub></b> is the number of cells whose distance to the goal on the believed map is different from what it was at the planner&rsquo;s previous search (breadth-first search on both maps; walls and cut-off cells count as &infin;). It is a property of the map change, the same whatever the planner. <b>y<sub>k</sub> = e<sub>k</sub></b>. The chart plots x + 1 and y + 1 so that zeros fit on log scales.',
    formula: 'x_k = |\\{s : d_k(s) \\ne d_{k-1}(s)\\}|, \\qquad y_k = e_k',
    symbols: [['d_k(s)', 'distance from s to the goal on the map believed at search k'], ['e_k', 'expansions in search k']],
    now: function (S, a) {
      var t = S.tr[a], i = S.idx[a], k = t.A.SRCH[i], s = t.searches[k];
      if (k === 0 || s.affected === null || s.affected === undefined) return 'first search: no previous map to compare';
      return 'search ' + (k + 1) + ': ' + tex('x = ' + s.affected) + ', ' + tex('y = ' + (t.A.EXP[i] - s.exp0));
    },
    kind: 'exact', kindText: 'counts from two breadth-first searches.',
    checked: 'x<sub>k</sub> by the reference&rsquo;s own breadth-first search on the maps before and after, and y<sub>k</sub>, for every search.'
  },
  ops: {
    def: 'Logical queue operations, not heap pushes: <b>insert</b> (a cell joins), <b>update</b> (a queued cell&rsquo;s key changes; a cell whose key comes out the same keeps its place and is not counted), <b>remove</b> (a queued cell becomes consistent and leaves; D* Lite only), <b>pop</b> (the best cell is taken off; for D* Lite this includes rekeys, which also insert). Superseded heap entries are an implementation detail and are not counted.',
    formula: 'Q_{ops} = I + U + R + P',
    symbols: [['I, U, R, P', 'inserts, updates, removals, pops']],
    now: function (S, a) { var c = splitOps(S.tr[a])[S.idx[a]]; return tex('Q_{ops} = ' + c.ins + ' + ' + c.upd + ' + ' + c.rem + ' + ' + c.pop + ' = ' + (c.ins + c.upd + c.rem + c.pop)); },
    kind: 'exact', kindText: 'counts of operations.',
    checked: 'totals by kind against the reference&rsquo;s own count; <code>tools/check.js</code> also holds the per-event split to the engine&rsquo;s counter at every event.'
  }
};

function renderHow(S, id, card) {
  var H = HOW[id];
  card.howBody.innerHTML = '<p class="howWhy">' + H.def + '</p><div class="howFormula">' + tex(H.formula, true) + '</div>' +
    '<table class="howParams"><tbody>' + H.symbols.map(function (r) { return '<tr><td class="sym">' + tex(r[0]) + '</td><td>' + r[1] + '</td></tr>'; }).join('') + '</tbody></table>' +
    '<div class="howSteps"><span class="lbl2">This run, at the current tick</span><div class="nowRows"></div></div>' +
    '<p class="howKind ' + H.kind + '">' + H.kindText + '</p>' +
    checkLine(S, H.check || id, H.only) + '<p class="howChecked">Compared: ' + H.checked + '</p>';
  var rowsBox = card.howBody.querySelector('.nowRows'), last = '';
  cardsNow.push(function (S) {
    if (!card.details.open) return;
    var sig = S.algos.map(function (a) { return S.idx[a]; }).join(',');
    if (sig === last) return;
    last = sig;
    rowsBox.innerHTML = S.algos.filter(function (a) { return !H.only || H.only === a; }).map(function (a) {
      return '<div class="nowRow"><b style="color:' + ALGOS[a].color + '">' + ALGOS[a].short + '</b> ' + H.now(S, a) + '</div>';
    }).join('');
  });
  card.details.addEventListener('toggle', function () { last = ''; update(S); });
}

/* ------------------------------------------------------------ the charts */

function build(S) {
  if (!visible()) { dirty = true; return; }
  dirty = false; built = true;
  charts = []; cardsNow = []; opsCache = {};
  runChecks(S);
  var hasD = S.algos.indexOf('dstar') >= 0, CK = S.clock, clockName = { EM: 'expansions + steps', EXP: 'expansions', QOP: 'queue operations', MOV: 'steps' }[CK];
  var defs = [
    { id: 'walk', title: 'Searching against walking', hint: 'expansions so far (up) against steps taken (across): a vertical rise is a search, a flat run is walking' },
    { id: 'bars', title: 'What each search cost', hint: 'one bar per search; solid = cells expanded for the first time, hatched = expanded before; black tick = cells on the route it returned', cls: 'searchBars' },
    { id: 'fresh', title: 'Fresh work or work done again', hint: 'expansions so far; hatched = cells expanded before; faint = the whole run', cls: 'hbars' },
    { id: 'repair', title: 'Repair cost against what changed', hint: 'each replan: cells whose distance to the goal changed (across) against its expansions (up); log scales; the ring is the current search' },
    { id: 'open', title: 'Queue size', hint: 'cells on the open list (A*) or in D* Lite’s queue, against the shared clock' },
    { id: 'mem', title: 'Cells holding a value', hint: 'cells with a finite g or rhs: what the planner is remembering, against the shared clock' }
  ];
  if (hasD) defs.push(
    { id: 'cons', title: 'Inside D* Lite’s queue', hint: 'overconsistent (g > rhs) and underconsistent (g < rhs) cells, against the shared clock' },
    { id: 'km', title: 'k<sub>m</sub>, the key modifier', hint: 'D* Lite adds h(s_last, s_start) at every repair instead of re-sorting its queue; dashed: steps taken' });
  defs.push(
    { id: 'trip', title: 'How long each robot expected the trip to be', hint: 'steps taken + length of the planned route, at every plan; dashed: the shortest route on the true map' },
    { id: 'ops', title: 'Queue operations by kind', hint: 'so far; inserts, key updates, removals, pops', cls: 'hbars' });
  var C = cards(defs);
  var algos = S.algos, tr = S.tr;
  checkPanel(S, C.checks.body);
  defs.forEach(function (d) { renderHow(S, d.id, C[d.id]); });

  // 1. searching against walking -------------------------------------------
  (function () {
    var maxX = 1, maxY = 1;
    var ser = algos.map(function (a) {
      var t = tr[a], pts = series(t, 'MOV', 'EXP');
      maxX = Math.max(maxX, t.total.moves); maxY = Math.max(maxY, t.total.exp);
      return { name: a, label: ALGOS[a].short, c: ALGOS[a].color, pts: pts };
    });
    var ch = lineChart(C.walk.body, { xMax: maxX, yMax: maxY * 1.05, xLabel: 'steps taken', yLabel: 'expansions so far', series: ser });
    var note = algos.map(function (a) {
      var t = tr[a], s0 = t.searches[0] ? t.searches[0].exp : 0, rest = t.total.exp - s0, rs = t.searches.length - 1;
      return '<p>' + nm(a) + ': <b>' + s0 + '</b> in the first search, then <b>' + rest + '</b> in ' + rs + ' more' +
        (rs ? ' (' + (rest / rs).toFixed(1) + ' each on average)' : '') + ' over ' + t.total.moves + ' steps.</p>';
    }).join('');
    C.walk.note.innerHTML = note;
    charts.push(function (S) {
      algos.forEach(function (a, k) {
        var i = S.idx[a], A = tr[a].A, searching = tr[a].ev[i].k !== 'move' && i < tr[a].ev.length - 1;
        ch.reveal(k, A.MOV[i] - (searching ? 0.001 : 0) + (i === tr[a].ev.length - 1 ? 1e9 : 0));
        ch.dot(k, A.MOV[i], A.EXP[i]);
      });
    });
  })();

  // 2. what each search cost -------------------------------------------------
  (function () {
    var maxE = 1;
    algos.forEach(function (a) { tr[a].searches.forEach(function (s) { maxE = Math.max(maxE, s.exp, s.pathLen || 0); }); });
    var box = C.bars.body, rows = {};
    box.innerHTML = '';
    algos.forEach(function (a) {
      var t = tr[a], d = document.createElement('div');
      d.className = 'sbRow'; d.style.setProperty('--c', ALGOS[a].color); d.style.color = ALGOS[a].color;
      var zero = t.searches.filter(function (s) { return s.exp === 0; }).length;
      d.innerHTML = '<h3>' + ALGOS[a].name + '<span>' + t.searches.length + ' searches' + (zero ? ', ' + zero + ' of them with no expansions' : '') +
        '; largest ' + t.total.maxSearch + '</span></h3>';
      box.appendChild(d);
      var W = d.clientWidth || 500, H = 92, m = { l: 34, r: 6, t: 6, b: 16 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
      var N = t.searches.length, bw = pw / Math.max(N, 1), gap = bw > 4 ? 1 : 0;
      var s = '<svg viewBox="0 0 ' + W + ' ' + H + '"><defs><pattern id="hatch-' + a + '" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#fff"/><rect width="2" height="5" fill="' + ALGOS[a].color + '"/></pattern></defs>';
      [0, maxE].forEach(function (v) {
        var y = m.t + ph - v / maxE * ph;
        s += '<line x1="' + m.l + '" x2="' + (m.l + pw) + '" y1="' + y + '" y2="' + y + '" stroke="#E3E3E1"/><text x="' + (m.l - 4) + '" y="' + (y + 3) + '" text-anchor="end">' + fmtN(v) + '</text>';
      });
      t.searches.forEach(function (se, k) {
        var x = m.l + k * bw, h1 = se.first / maxE * ph, h2 = se.rep / maxE * ph, y0 = m.t + ph;
        s += '<g class="sb" data-k="' + k + '"><title>search ' + (k + 1) + ': e = ' + se.exp + ' (' + se.first + ' first time + ' + se.rep + ' expanded before), route ' + se.pathLen + ' cells</title>' +
          '<rect class="b1" x="' + x + '" y="' + (y0 - h1) + '" width="' + Math.max(0.5, bw - gap) + '" height="' + h1 + '"/>' +
          '<rect class="b2" fill="url(#hatch-' + a + ')" x="' + x + '" y="' + (y0 - h1 - h2) + '" width="' + Math.max(0.5, bw - gap) + '" height="' + h2 + '"/>';
        if (se.pathLen) { var yl = y0 - se.pathLen / maxE * ph; s += '<line class="lenMark" x1="' + x + '" x2="' + (x + Math.max(1, bw - gap)) + '" y1="' + yl + '" y2="' + yl + '"/>'; }
        s += '</g>';
      });
      s += '<rect class="cur" x="0" y="' + m.t + '" width="' + Math.max(2, bw) + '" height="' + ph + '" visibility="hidden"/>';
      s += '<text x="' + m.l + '" y="' + (H - 3) + '">search 1</text><text x="' + (m.l + pw) + '" y="' + (H - 3) + '" text-anchor="end">search ' + N + '</text></svg>';
      d.insertAdjacentHTML('beforeend', s);
      rows[a] = { groups: d.querySelectorAll('.sb'), cur: d.querySelector('.cur'), x0: m.l, bw: bw, last: -2 };
    });
    var notes = algos.map(function (a) {
      var t = tr[a], under = t.searches.filter(function (s) { return s.pathLen && s.exp < s.pathLen; }).length;
      if (a !== 'dstar') return '<p>' + nm(a) + ': every one of its ' + t.searches.length + ' searches expanded every cell of the route it returned, so no bar is under its tick (checked on this run).</p>';
      return '<p>' + nm(a) + ': ' + under + ' of its ' + (t.searches.length - 1) + ' repairs are under their tick: they returned routes whose cells they did not expand, because those cells&rsquo; g values were already stored.</p>';
    });
    C.bars.note.innerHTML = notes.join('');
    charts.push(function (S) {
      algos.forEach(function (a) {
        var R = rows[a], k = tr[a].A.SRCH[S.idx[a]];
        if (k === R.last) return;
        R.last = k;
        Array.prototype.forEach.call(R.groups, function (g, j) { g.classList.toggle('fut', j > k); });
        R.cur.setAttribute('visibility', k >= 0 ? 'visible' : 'hidden');
        R.cur.setAttribute('x', R.x0 + k * R.bw);
      });
    });
  })();

  // 3. fresh work or work done again ------------------------------------------
  (function () {
    var maxE = 1;
    algos.forEach(function (a) { maxE = Math.max(maxE, tr[a].total.exp); });
    var box = C.fresh.body;
    box.innerHTML = algos.map(function (a) {
      return '<div class="hrow" data-a="' + a + '" style="--c:' + ALGOS[a].color + '"><span class="nm">' + ALGOS[a].short + '</span>' +
        '<div class="hb"><div class="hg" style="width:' + (100 * tr[a].total.exp / maxE) + '%"></div><div class="hu"></div><div class="hw"></div></div><span class="hv"></span></div>';
    }).join('') + '<div class="hkey"><span><i class="u"></i>first time (F)</span><span><i class="w"></i>expanded before (R)</span><span><i class="g"></i>whole run</span></div>';
    var rowsEl = {};
    algos.forEach(function (a) { var r = box.querySelector('.hrow[data-a="' + a + '"]'); rowsEl[a] = { u: r.querySelector('.hu'), w: r.querySelector('.hw'), v: r.querySelector('.hv') }; });
    C.fresh.note.innerHTML = algos.map(function (a) {
      var t = tr[a].total, N = t.rep - t.same - t.ret;
      if (a === 'fwd') return '<p>' + nm(a) + ': ' + t.rep + ' of its ' + t.exp + ' expansions (' + pct(t.rep, t.exp) + ') were of cells it had expanded before, and only ' + t.same +
        ' of those gave the cell the same g. Its g is the distance from the robot, and the robot had moved since its last search, so the old values were distances from a different cell and could not be reused as they were. D* Lite searches from the goal, which does not move.</p>';
      return '<p>' + nm(a) + ': ' + t.rep + ' of its ' + t.exp + ' expansions (' + pct(t.rep, t.exp) + ') were of cells it had expanded before: ' + t.ret + ' retractions (g &#8788; &infin;), ' +
        t.same + ' that restored a value it had before, and ' + N + ' that gave a new value.</p>';
    }).join('');
    charts.push(function (S) {
      algos.forEach(function (a) {
        var A = tr[a].A, i = S.idx[a], R = rowsEl[a];
        R.u.style.width = (100 * A.FIRST[i] / maxE) + '%';
        R.w.style.left = (100 * A.FIRST[i] / maxE) + '%';
        R.w.style.width = (100 * A.REP[i] / maxE) + '%';
        R.v.innerHTML = '<b>' + A.FIRST[i] + '</b> first · <b>' + A.REP[i] + '</b> again' +
          (a === 'dstar' ? ' (' + A.RET[i] + ' retracted)' : '');
      });
    });
  })();

  // 4. repair cost against what changed ----------------------------------------
  (function () {
    var box = C.repair.body, pts = [], maxX = 2, maxY = 2;
    algos.forEach(function (a) {
      tr[a].searches.forEach(function (s, k) {
        if (k === 0 || s.affected === null || s.affected === undefined) return;
        pts.push({ a: a, k: k, x: s.affected + 1, y: s.exp + 1 });
        maxX = Math.max(maxX, s.affected + 1); maxY = Math.max(maxY, s.exp + 1);
      });
    });
    if (!pts.length) {
      box.innerHTML = '<svg viewBox="0 0 500 250"><text class="empty" x="250" y="125" text-anchor="middle">No replans: the map never changed for any robot.</text></svg>';
      C.repair.note.innerHTML = '';
      return;
    }
    var mx = Math.max(maxX, maxY) * 1.3;
    lineChart(box, { xMin: 1, yMin: 1, xMax: mx, yMax: mx, logX: true, logY: true, xLabel: 'cells whose goal distance changed, + 1', yLabel: 'expansions in that search, + 1',
      series: [], refs: [{ fn: function (x) { return x; }, label: 'y = x' }], mr: 40 });
    var svg = box.querySelector('svg'), W = box.clientWidth || 500, H = box.clientHeight || 250;
    var m = { l: 54, r: 40, t: 16, b: 36 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
    function sx(x) { return m.l + log2(x) / log2(mx) * pw; }
    function sy(y) { return m.t + ph - Math.log(y) / Math.log(mx) * ph; }
    var g = document.createElementNS(NS, 'g');
    pts.forEach(function (p) {
      var c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', sx(p.x)); c.setAttribute('cy', sy(p.y)); c.setAttribute('r', 3.6);
      c.setAttribute('fill', ALGOS[p.a].color); c.setAttribute('class', 'dotS');
      c.appendChild(document.createElementNS(NS, 'title')).textContent = ALGOS[p.a].name + ', search ' + (p.k + 1) + ': x = ' + (p.x - 1) + ' changed, y = ' + (p.y - 1) + ' expansions';
      p.el = c; g.appendChild(c);
    });
    var ring = document.createElementNS(NS, 'circle');
    ring.setAttribute('class', 'ring'); ring.setAttribute('r', 7); ring.setAttribute('visibility', 'hidden');
    g.appendChild(ring); svg.appendChild(g);
    C.repair.note.innerHTML = algos.map(function (a) {
      var mine = pts.filter(function (p) { return p.a === a; });
      if (!mine.length) return '';
      var under = mine.filter(function (p) { return p.y <= p.x; }).length;
      var ys = mine.map(function (p) { return p.y - 1; }).sort(function (x, y) { return x - y; });
      return '<p>' + nm(a) + ': ' + mine.length + ' replans, median ' + ys[(ys.length - 1) >> 1] + ' expansions; ' + under + ' of them (' + pct(under, mine.length) +
        ') expanded no more cells than had changed distance (on or under the diagonal).</p>';
    }).join('') + '<p>A* never looks at what changed: it searches again from nothing, so x does not enter into what it pays. D* Lite starts from the cells next to the change.</p>';
    charts.push(function (S) {
      var cur = null;
      pts.forEach(function (p) {
        var k = tr[p.a].A.SRCH[S.idx[p.a]];
        p.el.setAttribute('opacity', p.k <= k ? 1 : 0.15);
        if (p.k === k && p.a === S.algos[S.algos.length - 1]) cur = p;
      });
      if (cur) { ring.setAttribute('visibility', 'visible'); ring.setAttribute('cx', sx(cur.x)); ring.setAttribute('cy', sy(cur.y)); ring.setAttribute('stroke', ALGOS[cur.a].color); }
      else ring.setAttribute('visibility', 'hidden');
    });
  })();

  // 5, 6, 7: series against the shared clock -------------------------------------
  function clockChart(card, Y, yLabel, note, extra) {
    var maxY = 1, ser = [];
    algos.forEach(function (a) {
      var t = tr[a];
      if (extra && extra.only && extra.only !== a) return;
      (extra && extra.multi ? extra.multi : [{ Y: Y, suffix: '', c: ALGOS[a].color }]).forEach(function (m) {
        var pts = series(t, CK, m.Y);
        pts.forEach(function (p) { if (p[1] > maxY) maxY = p[1]; });
        ser.push({ a: a, Y: m.Y, name: a + m.Y, label: ALGOS[a].short + m.suffix, c: m.c, pts: pts, dash: m.dash });
      });
    });
    var ch = lineChart(card.body, { xMax: Math.max(1, S.maxT), yMax: maxY * 1.08, xLabel: clockName, yLabel: yLabel, series: ser });
    card.note.innerHTML = note;
    charts.push(function (S) {
      ser.forEach(function (se, k) {
        var i = S.idx[se.a], A = tr[se.a].A;
        ch.reveal(k, i === tr[se.a].ev.length - 1 ? Infinity : S.t);
        ch.dot(k, A[CK][i], A[se.Y][i]);
      });
      ch.cursor(S.t);
    });
  }
  var peak = function (a, k) { return Math.max.apply(null, tr[a].A[k]); };
  clockChart(C.open, 'OPEN', 'cells queued', algos.map(function (a) {
    var t = tr[a];
    return '<p>' + nm(a) + ': at most <b>' + peak(a, 'OPEN') + '</b> queued at once' + (a === 'dstar'
      ? '. Its queue carries over from search to search (' + t.A.OPEN[t.A.OPEN.length - 1] + ' cells still queued at the goal), and at every one of the ' + t.ev.length + ' events it held exactly the cells with g &ne; rhs (checked).'
      : ', starting from empty at each of its ' + t.searches.length + ' searches (checked).') + '</p>';
  }).join(''));
  clockChart(C.mem, 'MEM', 'cells with a value', algos.map(function (a) {
    var t = tr[a], n = t.world.rows * t.world.cols;
    return '<p>' + nm(a) + ': at most <b>' + peak(a, 'MEM') + '</b> of ' + n + ' cells at once' + (a === 'dstar'
      ? ', carried from one search to the next; ' + t.A.MEM[t.A.MEM.length - 1] + ' at the goal.'
      : ', and none at the start of each of its ' + t.searches.length + ' searches (checked).') + '</p>';
  }).join(''));
  if (hasD) {
    var d = tr.dstar.total, underFirst = 0, ev1 = tr.dstar.searches.length > 1 ? tr.dstar.searches[1].ev : tr.dstar.ev.length;
    for (var q = 0; q < ev1; q++) underFirst = Math.max(underFirst, tr.dstar.A.UNDER[q]);
    clockChart(C.cons, 'OVER', 'cells in the queue',
      '<p>Peak ' + peak('dstar', 'OVER') + ' overconsistent and ' + peak('dstar', 'UNDER') + ' underconsistent at once. During the first search there were ' + underFirst +
      ' underconsistent cells (checked): a first search only ever lowers values. This run: <b>' + d.ret + '</b> retractions in ' + (d.searches - 1) + ' repairs, and ' + d.rekey + ' rekeys.</p>',
      { only: 'dstar', multi: [{ Y: 'OVER', suffix: ' over', c: ALGOS.dstar.color }, { Y: 'UNDER', suffix: ' under', c: '#C77C00', dash: '5 3' }] });
    (function () {
      var t = tr.dstar, ptsK = series(t, 'MOV', 'KM'), ptsM = [], adds = t.searches.slice(1).map(function (s) { return s.add; });
      for (var mv = 0; mv <= t.total.moves; mv++) ptsM.push([mv, mv]);
      var ch = lineChart(C.km.body, { xMax: Math.max(1, t.total.moves), yMax: Math.max(2, t.total.moves) * 1.05, xLabel: 'steps taken', yLabel: 'k_m',
        series: [{ name: 'km', label: 'k_m', c: ALGOS.dstar.color, pts: ptsK }, { name: 'mv', label: 'steps', c: '#A6A8A9', pts: ptsM, dash: '4 3' }] });
      C.km.note.innerHTML = '<p>k<sub>m</sub> ends at <b>' + t.total.km + '</b>, the sum of ' + adds.length + ' additions, after ' + t.total.moves +
        ' steps. It stayed at or under the steps line at every event (checked): each addition is h between two cells the robot stood on, and h is never more than the steps walked between them. ' +
        t.total.rekey + ' pops found a key made stale by k<sub>m</sub> and put it back; the reference found none queued above its true key (checked).</p>';
      charts.push(function (S) {
        var i = S.idx.dstar, A = t.A;
        ch.reveal(0, i === t.ev.length - 1 ? Infinity : A.MOV[i]);
        ch.reveal(1, Infinity);
        ch.dot(0, A.MOV[i], A.KM[i]);
      });
    })();
  }

  // 8. trip length -------------------------------------------------------------
  (function () {
    var maxX = 1, maxY = 1, w = tr[algos[0]].world, opt = tr[algos[0]].opt0;
    var ser = algos.map(function (a) {
      var t = tr[a], pts = [];
      t.paths.forEach(function (p, k) {
        if (!p.cells) return;
        var nextM = k + 1 < t.paths.length ? t.paths[k + 1].moves : t.total.moves;
        pts.push([p.moves, p.moves + p.cost]);
        pts.push([nextM, p.moves + p.cost]);
        maxY = Math.max(maxY, p.moves + p.cost);
      });
      maxX = Math.max(maxX, t.total.moves);
      return { name: a, label: ALGOS[a].short, c: ALGOS[a].color, pts: pts };
    });
    var ch = lineChart(C.trip.body, { xMax: maxX, yMin: 0, yMax: maxY * 1.08, xLabel: 'steps taken', yLabel: 'expected trip length', series: ser,
      refs: [{ y: opt, label: 'shortest on the true map: ' + opt }] });
    var opens = window.Verify.anyOpening(w), lengths = algos.map(function (a) { return tr[a].total.moves; });
    var differ = lengths.some(function (x) { return x !== lengths[0]; });
    C.trip.note.innerHTML = algos.map(function (a) {
      var t = tr[a], firstP = t.paths[0] && t.paths[0].cells ? t.paths[0].cost : '–';
      return '<p>' + nm(a) + ': first plan ' + firstP + ' steps, walked ' + t.total.moves + ' (' + (t.total.moves - opt >= 0 ? '+' : '') + (t.total.moves - opt) + ' against the optimum).</p>';
    }).join('') +
      '<p>Every step every robot took was along a shortest route on the map it believed at that moment (checked). ' +
      (opens ? 'In this world some walls the robot believed in are not there, so a plan can get shorter and the line can fall.'
             : 'No wall ever opens in this world, so every plan was at or under the true remaining distance and no line ever falls (both checked).') +
      (differ ? ' The trips differ in length because equal-length routes led the robots past different walls.' : '') + '</p>';
    charts.push(function (S) {
      algos.forEach(function (a, k) {
        var i = S.idx[a], A = tr[a].A, p = tr[a].paths[A.PATH[i]];
        ch.reveal(k, i === tr[a].ev.length - 1 ? Infinity : A.MOV[i]);
        if (p && p.cells) ch.dot(k, A.MOV[i], p.moves + p.cost); else ch.dot(k, null);
      });
    });
  })();

  // 9. queue operations by kind -------------------------------------------------
  (function () {
    var maxQ = 1;
    algos.forEach(function (a) { maxQ = Math.max(maxQ, tr[a].total.qop); });
    var box = C.ops.body, kinds = [['ins', 'insert', 1], ['upd', 'update key', 0.7], ['rem', 'remove', 0.45], ['pop', 'pop', 0.25]];
    box.innerHTML = algos.map(function (a) {
      return '<div class="hrow" data-a="' + a + '" style="--c:' + ALGOS[a].color + '"><span class="nm">' + ALGOS[a].short + '</span><div class="hb">' +
        '<div class="hg" style="width:' + (100 * tr[a].total.qop / maxQ) + '%"></div>' +
        kinds.map(function (k) { return '<div class="hu q' + k[0] + '" style="opacity:' + k[2] + '"></div>'; }).join('') + '</div><span class="hv"></span></div>';
    }).join('') + '<div class="hkey">' + kinds.map(function (k) { return '<span><i class="u" style="opacity:' + k[2] + '"></i>' + k[1] + '</span>'; }).join('') + '</div>';
    var rowsEl = {};
    algos.forEach(function (a) { rowsEl[a] = box.querySelector('.hrow[data-a="' + a + '"]'); });
    C.ops.note.innerHTML = algos.map(function (a) {
      var t = tr[a].total;
      return '<p>' + nm(a) + ': ' + t.qop + ' operations for ' + t.exp + ' expansions (' + (t.qop / Math.max(1, t.exp)).toFixed(1) + ' each)' +
        (a === 'dstar' ? '; ' + t.rem + ' removals of cells that became consistent, and ' + t.rekey + ' rekeys.' : '.') + '</p>';
    }).join('');
    charts.push(function (S) {
      algos.forEach(function (a) {
        var i = S.idx[a], c = splitOps(tr[a])[i], x = 0, el = rowsEl[a];
        kinds.forEach(function (k) {
          var d = el.querySelector('.q' + k[0]);
          d.style.left = (100 * x / maxQ) + '%'; d.style.width = (100 * c[k[0]] / maxQ) + '%';
          x += c[k[0]];
        });
        el.querySelector('.hv').innerHTML = '<b>' + (c.ins + c.upd + c.rem + c.pop) + '</b> (' + c.ins + ' / ' + c.upd + ' / ' + c.rem + ' / ' + c.pop + ')';
      });
    });
  })();

  update(S);
}

/* per-kind queue counts at every event. The engine keeps them as totals; at
   event granularity they follow from the events themselves: an A* expansion
   is one pop plus one insert or update per neighbour it improved; a D* Lite
   expansion is one pop plus whatever its re-evaluations did; a rekey is a pop
   and an insert; a seed is its re-evaluations; a new A* search inserts its
   root just after the search event, so it lands on the first expansion.
   tools/check.js holds these to the engine's counters at every event. */
var opsCache = {};
function splitOps(t) {
  if (t._ops) return t._ops;
  var c = { ins: 0, upd: 0, rem: 0, pop: 0 }, out = [], root = false;
  t.ev.forEach(function (e) {
    if (e.k === 'search' && t.algo !== 'dstar') root = true;
    else if (e.k === 'expand') {
      if (root) { c.ins++; root = false; }
      c.pop++;
      if (t.algo === 'dstar') e.nb.forEach(function (q) { if (q[3]) c[q[3]]++; });
      else e.nb.forEach(function (q) { if (q[1]) c.upd++; else c.ins++; });
    } else if (e.k === 'rekey') { c.pop++; c.ins++; }
    else if (e.k === 'seed') e.nb.forEach(function (q) { if (q[3]) c[q[3]]++; });
    out.push({ ins: c.ins, upd: c.upd, rem: c.rem, pop: c.pop });
  });
  t._ops = out;
  return out;
}

function spearman(xs, ys) {
  function ranks(v) {
    var idx = v.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return a[0] - b[0]; }), r = new Array(v.length);
    for (var i = 0; i < idx.length;) {
      var j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (var k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  }
  var rx = ranks(xs), ry = ranks(ys), n = xs.length, mx = 0, my = 0, sxy = 0, sxx = 0, syy = 0;
  for (var i = 0; i < n; i++) { mx += rx[i]; my += ry[i]; }
  mx /= n; my /= n;
  for (i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) * (rx[i] - mx); syy += (ry[i] - my) * (ry[i] - my); }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

function update(S) {
  if (!visible()) return;
  if (dirty || !built) { build(S); return; }
  charts.forEach(function (f) { f(S); });
  cardsNow.forEach(function (f) { f(S); });
}

window.Charts = { build: build, update: update, splitOps: splitOps };
window.Plot = { lineChart: lineChart, niceTicks: niceTicks, logTicks: logTicks, spearman: spearman };

})();
