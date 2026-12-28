/* The "When D* Lite wins" and Growth tabs.

   Both rerun the planners in counters-only mode (no events recorded), in small
   chunks so the page stays responsive, and cache what they computed. */

(function () {
'use strict';

var E = window.Replan, ALGOS = E.ALGOS;
var SEEDS = 8;
// the columns: the two planners, and A* with its usual larger-g tie rule
var COLS = [
  { key: 'fwd', algo: 'fwd', ties: 'smallg', label: 'A*' },
  { key: 'dstar', algo: 'dstar', ties: 'smallg', label: 'D* Lite' },
  { key: 'fwdL', algo: 'fwd', ties: 'largeg', label: 'A*', sub: 'larger-g ties' }
];
var UNKNOWN = ['maze', 'scatter', 'rooms', 'oldmap'];

function $(id) { return document.getElementById(id); }
function color(k) { return ALGOS[k === 'fwdL' ? 'fwd' : k].color; }
function nm(k) {
  var c = COLS.filter(function (x) { return x.key === k; })[0];
  return '<span class="c" style="--c:' + color(k) + '">' + c.label + (c.sub ? ' (' + c.sub + ')' : '') + '</span>';
}
function fmt(x) { return x >= 100 ? String(Math.round(x)) : x >= 10 ? x.toFixed(1) : x.toFixed(2); }
function seedsFor(p) { return p === 'demo' || p === 'doorNear' || p === 'doorFar' ? 1 : SEEDS; }

// run a list of jobs a few at a time, then call done
function chunked(jobs, each, progress, done) {
  var k = 0, token = {};
  function go() {
    var t0 = Date.now();
    while (k < jobs.length && Date.now() - t0 < 30) each(jobs[k++]);
    progress(k / jobs.length);
    if (k < jobs.length) token.t = setTimeout(go, 0); else done();
  }
  go();
  return token;
}

/* ------------------------------------------------------------ cases */

var caseCache = {}, caseJob = null;

function showCases() {
  var n = +$('caseN').value;
  $('caseSeeds').textContent = SEEDS;
  if (caseCache[n]) { drawCases(n, caseCache[n]); return; }
  if (caseJob) clearTimeout(caseJob.t);
  var jobs = [], res = {};
  E.PRESET_ORDER.forEach(function (p) {
    res[p] = {};
    COLS.forEach(function (c) { res[p][c.key] = { exp: 0, max: 0, moves: 0, runs: 0, searches: [], first: 0, later1: 0, laterRep: 0, laterSame: 0, laterRet: 0 }; });
    for (var s = 1; s <= seedsFor(p); s++) COLS.forEach(function (c) { jobs.push({ p: p, s: s, c: c }); });
  });
  var worlds = {};
  res._check = { runs: 0, agree: 0, first: '' };
  $('caseTable').innerHTML = '<p class="hint">Running ' + jobs.length + ' crossings, and each again with the independent re-run&hellip;</p>';
  $('caseCheck').textContent = '';
  caseJob = chunked(jobs, function (j) {
    var wk = j.p + '/' + j.s, w = worlds[wk] || (worlds[wk] = E.makeWorld(j.p, n, j.s, 1));
    var tr = E.run(w, j.c.algo, { ties: j.c.ties, record: false });
    var r = res[j.p][j.c.key], t = tr.total;
    r.exp += t.exp; r.max += t.maxSearch; r.moves += t.moves; r.runs++;
    tr.searches.forEach(function (se, k) {
      if (k === 0) { r.first += se.exp; return; }
      r.later1 += se.first; r.laterRep += se.rep; r.laterSame += se.same; r.laterRet += se.ret;
      if (j.c.key !== 'fwdL') r.searches.push([se.affected, se.exp, j.p]);
    });
    // every number above, again from the second implementation
    var v = window.Verify.check(tr, { ties: j.c.ties }), C = res._check;
    C.runs++;
    var bad = v.results.filter(function (x) { return !x.ok; });
    if (!bad.length) C.agree++; else if (!C.first) C.first = E.PRESETS[j.p].label + ', map ' + j.s + ', ' + j.c.label + ': ' + bad[0].first;
  }, function (f) { $('caseProg').firstChild.style.width = (100 * f) + '%'; }, function () {
    caseCache[n] = res; caseJob = null;
    drawCases(n, res);
  });
}

function drawCases(n, res) {
  var cur = window.Race && window.Race.S;
  var h = '<table class="data"><thead><tr><th>World</th>' + COLS.map(function (c) {
    return '<th style="color:' + color(c.key) + '">' + c.label + (c.sub ? '<small>' + c.sub + '</small>' : '<small>&nbsp;</small>') + '</th>';
  }).join('') + '<th>D* Lite &divide; A*<small>same tie rule</small></th></tr></thead><tbody>';
  E.PRESET_ORDER.forEach(function (p) {
    var row = res[p], vals = COLS.map(function (c) { return row[c.key].exp / row[c.key].runs; });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var ratio = vals[1] / vals[0];
    h += '<tr class="pick' + (cur && cur.preset === p ? ' cur' : '') + '" data-p="' + p + '"><td>' + E.PRESETS[p].label + '</td>' +
      COLS.map(function (c, k) {
        var r = row[c.key];
        return '<td class="' + (vals[k] === lo ? 'best' : vals[k] === hi ? 'worst' : '') + '">' + Math.round(vals[k]) +
          '<small>largest search ' + Math.round(r.max / r.runs) + '</small></td>';
      }).join('') + '<td>' + ratio.toFixed(2) + '&times;<small>' + (ratio < 1 ? (1 / ratio).toFixed(1) + '&times; less work' : ratio > 1 ? 'more work' : 'the same') + '</small></td></tr>';
  });
  h += '</tbody></table>';
  $('caseTable').innerHTML = h;
  Array.prototype.forEach.call($('caseTable').querySelectorAll('tr.pick'), function (tr) {
    tr.onclick = function () { window.Race.load({ preset: tr.dataset.p, n: n, seed: 1, sense: 1 }); };
  });

  var C = res._check;
  $('caseCheck').className = 'verified' + (C.agree === C.runs ? '' : ' bad');
  $('caseCheck').innerHTML = (C.agree === C.runs ? '&#10003; ' : '&#10007; ') + 'Every number in this tab was reproduced by the independent re-run (<code>web/verify.js</code>): ' +
    C.agree + ' of ' + C.runs + ' crossings agree on every search' + (C.first ? '. First disagreement: ' + esc(C.first) : '') + '.';

  // findings, every number read from the runs above
  function mean(p, k) { return res[p][k].exp / res[p][k].runs; }
  function meanFirst(p, k) { return res[p][k].first / res[p][k].runs; }
  var unk = UNKNOWN.map(function (p) { return mean(p, 'fwd') / mean(p, 'dstar'); });
  var notes = [], cells = n * n;
  var affD = [], aRep = 0, aLater = 0;
  UNKNOWN.forEach(function (p) {
    res[p].dstar.searches.forEach(function (q) { affD.push(q[0]); });
    aRep += res[p].fwd.laterRep; aLater += res[p].fwd.laterRep + res[p].fwd.later1;
  });
  notes.push('<p><b>Reuse.</b> In the four unknown-terrain worlds ' + nm('dstar') + ' did ' + Math.min.apply(null, unk).toFixed(1) + '&ndash;' + Math.max.apply(null, unk).toFixed(1) +
    '&times; less work than ' + nm('fwd') + ' with the same tie rule. After its first search, ' + pc(aRep, aLater) + ' of A*&rsquo;s expansions were of cells it had already expanded in an earlier search. ' +
    'Between two of D* Lite&rsquo;s searches, the median change altered the distance to the goal of ' + median(affD) + ' of the ' + cells + ' cells.</p>');
  var nb = res.doorNear, fb = res.doorFar;
  var rep = function (r) { return r.later1 + r.laterRep; };
  var aff = function (r) { return r.searches.length ? r.searches[0][0] : 0; };
  notes.push('<p><b>Where the change is.</b> A door shuts next to the robot: it changes the distance to the goal of ' + aff(nb.dstar) + ' cells, and D* Lite&rsquo;s repair costs ' + rep(nb.dstar) +
    ' expansions against ' + rep(nb.fwd) + ' for A* starting over. The same detour, but the door is next to the goal: it changes ' + aff(fb.dstar) + ' cells; D* Lite retracts ' + fb.dstar.laterRet +
    ' values (g &#8788; &infin;) and its repair costs ' + rep(fb.dstar) + ' against ' + rep(fb.fwd) + (rep(fb.dstar) > rep(fb.fwd) ? ': worse than starting over.' : '.') + '</p>');
  notes.push('<p><b>Nothing changes.</b> On the known map each searches once: A* ' + Math.round(mean('known', 'fwd')) + ', D* Lite ' + Math.round(mean('known', 'dstar')) +
    '. D* Lite&rsquo;s first search is a full search like A*&rsquo;s; what it keeps only pays off once something changes.</p>');
  var win = UNKNOWN.filter(function (p) { return mean(p, 'dstar') < mean(p, 'fwdL'); }), lose = UNKNOWN.filter(function (p) { return mean(p, 'dstar') >= mean(p, 'fwdL'); });
  notes.push('<p><b>Ties.</b> On scattered walls, A*&rsquo;s first search expanded ' + Math.round(meanFirst('scatter', 'fwd')) + ' cells on average when equal-f ties go to the smaller g, and ' +
    Math.round(meanFirst('scatter', 'fwdL')) + ' when they go to the larger g. With larger-g ties, A* did less total work than D* Lite in ' + (lose.length ? andList(lose.map(function (p) { return E.PRESETS[p].short; })) : 'none of the four') +
    (win.length ? ', and more in ' + andList(win.map(function (p) { return E.PRESETS[p].short; })) : '') + '. D* Lite cannot switch: the second part of its key, min(g, rhs), sends ties to the smaller g.</p>');
  $('caseNote').innerHTML = notes.join('');

  // where the work went, over the unknown-terrain worlds
  var s = '<table class="data"><thead><tr><th>Planner</th><th>first search</th><th>later searches, cells never expanded before</th><th>later searches, cells expanded before</th></tr></thead><tbody>';
  COLS.slice(0, 2).forEach(function (c) {
    var f = 0, l1 = 0, lr = 0, ls = 0;
    UNKNOWN.forEach(function (p) { var r = res[p][c.key]; f += r.first; l1 += r.later1; lr += r.laterRep; ls += r.laterSame; });
    var tot = f + l1 + lr;
    s += '<tr><td class="nm" style="--c:' + color(c.key) + '">' + c.label + '</td><td>' + pc(f, tot) + '</td><td>' + pc(l1, tot) + '</td><td>' + pc(lr, tot) + '</td></tr>';
  });
  s += '</tbody></table>';
  $('splitTable').innerHTML = s;
  $('splitNote').innerHTML = '<p>Shares of all expansions in the four unknown-terrain worlds, summed over every map. The last column is work done again: cells a later search expanded that an earlier search had already expanded.</p>';

  drawRepair(res);
}
function median(xs) { var s = xs.slice().sort(function (a, b) { return a - b; }); return s.length ? s[(s.length - 1) >> 1] : 0; }
function andList(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function pc(a, b) { return b ? (100 * a / b).toFixed(0) + '%' : '–'; }

function drawRepair(res) {
  var box = $('repairChart'), pts = [], mx = 2;
  ['fwd', 'dstar'].forEach(function (k) {
    E.PRESET_ORDER.forEach(function (p) {
      res[p][k].searches.forEach(function (q) { pts.push({ k: k, x: q[0] + 1, y: q[1] + 1, p: q[2] }); mx = Math.max(mx, q[0] + 1, q[1] + 1); });
    });
  });
  mx *= 1.3;
  window.Plot.lineChart(box, { xMin: 1, yMin: 1, xMax: mx, yMax: mx, logX: true, logY: true, series: [], mr: 40,
    xLabel: 'cells whose goal distance changed, + 1', yLabel: 'expansions in that replan, + 1', refs: [{ fn: function (x) { return x; }, label: 'y = x' }] });
  var svg = box.querySelector('svg'), W = box.clientWidth || 500, H = box.clientHeight || 330;
  var m = { l: 54, r: 40, t: 16, b: 36 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
  var s = '';
  pts.forEach(function (q) {
    var x = m.l + Math.log(q.x) / Math.log(mx) * pw, y = m.t + ph - Math.log(q.y) / Math.log(mx) * ph;
    s += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.6" fill="' + ALGOS[q.k].color + '" opacity=".55"/>';
  });
  svg.insertAdjacentHTML('beforeend', s);
  var corr = ['fwd', 'dstar'].map(function (k) {
    var mine = pts.filter(function (q) { return q.k === k; });
    return { k: k, r: window.Plot.spearman(mine.map(function (q) { return q.x; }), mine.map(function (q) { return q.y; })), n: mine.length };
  });
  $('repairNote').innerHTML = corr.map(function (c) {
    var mine = pts.filter(function (q) { return q.k === c.k; });
    var under = mine.filter(function (q) { return q.y <= q.x; }).length;
    return '<p>' + nm(c.k) + ': ' + c.n + ' replans, median ' + median(mine.map(function (q) { return q.y - 1; })) + ' expansions; at or under the diagonal in ' +
      pc(under, mine.length) + ' (it expanded no more cells than had changed distance).</p>';
  }).join('') + '<p>A* never looks at what changed: it searches again from nothing. D* Lite starts from the cells next to the change and stops once the robot&rsquo;s own value is settled, so it can finish before every changed distance is repaired.</p>';
}

/* ------------------------------------------------------------ growth */

var growCache = {}, growJob = null;
var GCOLS = COLS;

function showGrowth() {
  var sel = $('gPreset');
  if (!sel.options.length) sel.innerHTML = UNKNOWN.map(function (p) { return '<option value="' + p + '">' + E.PRESETS[p].label + '</option>'; }).join('');
  var p = sel.value, max = +$('gMax').value, key = p + '/' + max;
  var sizes = [11, 15, 21, 31, 41, 61, 81].filter(function (x) { return x <= max; });
  var seeds = 5;
  if (growCache[key]) { drawGrowth(growCache[key], sizes); return; }
  if (growJob) clearTimeout(growJob.t);
  var jobs = [], res = {};
  sizes.forEach(function (n) {
    res[n] = {};
    GCOLS.forEach(function (c) { res[n][c.key] = { exp: 0, perMove: 0, maxSearch: 0, qop: 0, memMax: 0, searches: 0, firstIsMax: 0, runs: 0 }; });
    for (var s = 1; s <= seeds; s++) GCOLS.forEach(function (c) { jobs.push({ n: n, s: s, c: c }); });
  });
  var worlds = {};
  res._check = { runs: 0, agree: 0, first: '' };
  $('gNote').textContent = 'running ' + jobs.length + ' crossings, and each again with the independent re-run…';
  $('growthCheck').textContent = '';
  growJob = chunked(jobs, function (j) {
    var wk = j.n + '/' + j.s, w = worlds[wk] || (worlds[wk] = E.makeWorld(p, j.n, j.s, 1));
    var tr = E.run(w, j.c.algo, { ties: j.c.ties, record: false }), t = tr.total, r = res[j.n][j.c.key];
    r.exp += t.exp; r.perMove += t.exp / Math.max(1, t.moves); r.maxSearch += t.maxSearch; r.qop += t.qop; r.memMax += t.memMax;
    r.searches += t.searches; if (tr.searches[0].exp === t.maxSearch) r.firstIsMax++; r.runs++;
    var v = window.Verify.check(tr, { ties: j.c.ties }), C = res._check, bad = v.results.filter(function (x) { return !x.ok; });
    C.runs++;
    if (!bad.length) C.agree++; else if (!C.first) C.first = j.n + '×' + j.n + ', map ' + j.s + ', ' + j.c.label + ': ' + bad[0].first;
  }, function (f) { $('gProg').firstChild.style.width = (100 * f) + '%'; }, function () {
    growCache[key] = res; growJob = null; $('gNote').textContent = seeds + ' maps per size, averaged';
    drawGrowth(res, sizes);
  });
}

// least-squares slope of log(value) against log(cells): the exponent
function slopeOf(res, sizes, key, metric) {
  var X = sizes.map(function (n) { return Math.log(n * n); }), Y = sizes.map(function (n) { var r = res[n][key]; return Math.log(Math.max(r[metric] / r.runs, 1e-9)); });
  var mx = X.reduce(function (a, b) { return a + b; }, 0) / X.length, my = Y.reduce(function (a, b) { return a + b; }, 0) / Y.length, sxy = 0, sxx = 0;
  for (var i = 0; i < X.length; i++) { sxy += (X[i] - mx) * (Y[i] - my); sxx += (X[i] - mx) * (X[i] - mx); }
  return sxy / sxx;
}

function drawGrowth(res, sizes) {
  var metric = $('gMetric').value, ser = [], lo = Infinity, hi = 0;
  var slopes = {};
  GCOLS.forEach(function (c) {
    var pts = sizes.map(function (n) { var r = res[n][c.key]; return [n * n, r[metric] / r.runs]; });
    pts.forEach(function (q) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); });
    slopes[c.key] = slopeOf(res, sizes, c.key, metric);
    ser.push({ name: c.key, label: c.label + (c.sub ? ' (larger g)' : '') + ' ' + slopes[c.key].toFixed(2), c: color(c.key), pts: pts, marks: pts, dash: c.sub ? '5 3' : null });
  });
  var C = res._check;
  $('growthCheck').className = 'verified' + (C.agree === C.runs ? '' : ' bad');
  $('growthCheck').innerHTML = (C.agree === C.runs ? '&#10003; ' : '&#10007; ') + 'Every crossing behind this chart was reproduced by the independent re-run (<code>web/verify.js</code>): ' +
    C.agree + ' of ' + C.runs + ' agree on every search' + (C.first ? '. First disagreement: ' + esc(C.first) : '') + '. Slopes are least-squares fits of log value against log cells.';
  window.Plot.lineChart($('growthChart'), { xMin: sizes[0] * sizes[0], xMax: sizes[sizes.length - 1] * sizes[sizes.length - 1], logX: true, logY: true,
    yMin: Math.max(0.5, lo / 1.5), yMax: hi * 1.5, xLabel: 'cells (n²)', yLabel: $('gMetric').selectedOptions[0].text, series: ser, clipAll: true, noGhost: true, mr: 170 });
  var big = sizes[sizes.length - 1], fm = 0, fr = 0;
  sizes.forEach(function (n) { fm += res[n].dstar.firstIsMax; fr += res[n].dstar.runs; });
  var sS = slopeOf(res, sizes, 'fwd', 'searches'), sE = slopeOf(res, sizes, 'fwd', 'exp');
  $('growthNote').innerHTML = '<p>Slopes (the exponent of cells): ' + GCOLS.map(function (c) { return nm(c.key) + ' ' + slopes[c.key].toFixed(2); }).join(', ') + '.</p>' +
    (metric === 'exp' || metric === 'qop' || metric === 'searches' ? '<p>A*&rsquo;s total is its number of searches times what each costs, and both grow with the map: searches like cells<sup>' + sS.toFixed(2) +
      '</sup>, its total like cells<sup>' + sE.toFixed(2) + '</sup>. D* Lite&rsquo;s total grows like cells<sup>' + slopeOf(res, sizes, 'dstar', 'exp').toFixed(2) + '</sup>.</p>' : '') +
    (metric === 'maxSearch' ? '<p>D* Lite&rsquo;s largest search was its first in ' + fm + ' of its ' + fr + ' runs: incremental search makes the later searches cheap, not the first.</p>' : '') +
    (metric === 'memMax' ? '<p>At ' + big + '&times;' + big + ', D* Lite held at most ' + Math.round(res[big].dstar.memMax / res[big].dstar.runs) + ' values at once on average, A* ' +
      Math.round(res[big].fwd.memMax / res[big].fwd.runs) + '. D* Lite carries its values from search to search; each A* search starts with none (checked in the Measurements tab).</p>' : '');
  var h = '<table class="data"><thead><tr><th>cells</th>' + GCOLS.map(function (c) { return '<th style="color:' + color(c.key) + '">' + c.label + (c.sub ? '<small>larger g</small>' : '<small>&nbsp;</small>') + '</th>'; }).join('') + '</tr></thead><tbody>';
  sizes.forEach(function (n, k) {
    h += '<tr><td>' + n + '&times;' + n + ' = ' + (n * n) + '</td>' + GCOLS.map(function (c) {
      var r = res[n][c.key], val = r[metric] / r.runs;
      if (!k) return '<td>' + fmt(val) + '</td>';
      var pr = res[sizes[k - 1]][c.key], prev = pr[metric] / pr.runs, cellsRatio = (n * n) / (sizes[k - 1] * sizes[k - 1]);
      var perDouble = Math.pow(val / prev, 1 / (Math.log(cellsRatio) / Math.LN2));
      return '<td>' + fmt(val) + '<small>&times;' + perDouble.toFixed(2) + ' per doubling</small></td>';
    }).join('') + '</tr>';
  });
  $('doubling').innerHTML = h + '</tbody></table>';
}

function init() {
  $('caseN').onchange = showCases;
  $('gPreset').onchange = showGrowth;
  $('gMax').onchange = showGrowth;
  $('gMetric').onchange = showGrowth;
}

window.Cases = { init: init, showCases: showCases, showGrowth: showGrowth };

})();
