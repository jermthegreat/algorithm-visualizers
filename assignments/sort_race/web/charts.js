/* The Graphs and Growth tabs.

   Every race chart is drawn once per input from the recorded traces, and each
   tick only moves the reveal clip, the dots and the cursor. That keeps play
   smooth: nothing is recomputed per frame except "where is each algorithm at
   tick t", which is a binary search.

   The growth tab reruns the same algorithms in counters-only mode at sizes the
   race page cannot draw, in small chunks so the page stays responsive. */

(function () {
'use strict';

var A = window.Sorts, SORTS = A.SORTS, ORDER = A.ORDER;
var NS = 'http://www.w3.org/2000/svg';
var charts = [];     // race charts: { update(S) }
var built = false;

function $(id) { return document.getElementById(id); }
function log2(x) { return Math.log(x) / Math.LN2; }
function fmt(x, d) { return (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function nm(name) { return '<span class="c" style="--c:' + SORTS[name].color + '">' + SORTS[name].short + '</span>'; }

/* -------------------------------------------------------- a line chart */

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

/* ----------------------------------------------------------- race charts */

function cards(defs) {
  var box = $('graphs');
  box.innerHTML = '';
  var out = {};
  defs.forEach(function (d) {
    var sec = document.createElement('section');
    sec.className = 'panel chartCard' + (d.span ? ' span2' : '');
    sec.innerHTML = '<h2 class="ttl">' + d.title + ' <span class="hint">' + d.hint + '</span></h2>' +
                    '<div class="' + (d.cls || 'chart') + '"></div><div class="note"></div>';
    box.appendChild(sec);
    out[d.id] = { body: sec.children[1], note: sec.children[2] };
  });
  return out;
}

function atT(S, name) { return window.Race.locate(S.tr[name], S.t); }

function buildRace(S) {
  charts = [];
  var n = S.values.length, pairs = n * (n - 1) / 2, lb = Math.ceil(A.log2fact(n));
  var tick = S.clock === 'cmp' ? 'tick (one comparison each)' : 'tick (one comparison or write each)';
  var C = cards([
    { id: 'know', title: 'What each comparison teaches', hint: window.term('pairs ordered', 'known') + ' vs. comparisons. Sorted means every ' + window.term('pair', 'pair') + ' is known.' },
    { id: 'waste', title: 'Wasted comparisons', cls: 'hbars', hint: window.term('wasted', 'wasted') + ' vs. useful comparisons' },
    { id: 'rounds', title: 'Comparisons per round', cls: 'multiples', span: true, hint: 'one bar per pass, recursion level or heap sift. This is where the n² and the n log n come from.' },
    { id: 'inv', title: 'Disorder left', hint: window.term('inversions', 'inversion') + ' left vs. tick' },
    { id: 'jump', title: 'How far one move fixes things', cls: 'hbars', hint: window.term('inversions', 'inversion') + ' fixed per move' },
    { id: 'mem', title: 'Extra memory', hint: 'extra cells vs. tick' },
    { id: 'trade', title: 'Comparisons against writes', hint: 'the finished totals; lower-left is cheaper on both' }
  ]);

  // 1. knowledge
  (function () {
    var maxC = 1;
    S.algos.forEach(function (a) { maxC = Math.max(maxC, S.tr[a].cmp); });
    var series = S.algos.map(function (a) {
      var tr = S.tr[a], pts = [[0, 0]];
      tr.events.forEach(function (e) { if (e.k === 'cmp') pts.push([e.C, e.K]); });
      return { name: SORTS[a].short, c: SORTS[a].color, pts: pts };
    });
    var ch = lineChart(C.know.body, {
      xMax: maxC, yMax: pairs * 1.04, xLabel: 'comparisons made', yLabel: 'pairs ordered', series: series,
      refs: [{ y: pairs, label: 'all ' + pairs + ' pairs: sorted' }, { x: lb, label: '⌈log₂ n!⌉ = ' + lb + ': no sort can finish sooner' }]
    });
    var best = S.algos.slice().sort(function (x, y) { return S.tr[x].cmp - S.tr[y].cmp; });
    var b = best[0], w = best[best.length - 1];
    C.know.note.innerHTML =
      '<p>A comparison sort is done exactly when it knows the order of all ' + pairs + ' pairs. ' + nm(b) + ' gets there in <b>' + S.tr[b].cmp +
      '</b> comparisons, <b>' + fmt(pairs / S.tr[b].cmp, 1) + '</b> pairs each' + (b !== w ? '; ' + nm(w) + ' needs <b>' + S.tr[w].cmp + '</b>, <b>' + fmt(pairs / S.tr[w].cmp, 1) + '</b> each' : '') + '.</p>' +
      '<p>One answer can order many pairs at once when it lands between two runs that are already sorted: learning 12 &lt; 30, where 30 is the smallest of its run, puts 12 below the whole run. Merge sort only ever compares heads of sorted runs, which is why its line climbs so steeply. Nothing can beat <b>log₂ n!</b>: n! possible orders, and each yes/no answer at best halves them.</p>';
    charts.push({ update: function (S) {
      S.algos.forEach(function (a, i) {
        var l = atT(S, a), e = l.e >= 0 ? S.tr[a].events[l.e] : null;
        ch.reveal(i, l.done ? Infinity : (e ? e.C : 0));
        ch.dot(i, e ? e.C : 0, e ? e.K : 0);
      });
    } });
  })();

  // 2. wasted
  (function () {
    var maxC = 1;
    S.algos.forEach(function (a) { maxC = Math.max(maxC, S.tr[a].cmp); });
    var html = '';
    S.algos.forEach(function (a) {
      html += '<div class="hrow" style="--c:' + SORTS[a].color + '"><span class="nm">' + SORTS[a].short + '</span>' +
              '<div class="hb"><div class="hg" style="width:' + (S.tr[a].cmp / maxC * 100) + '%"></div><div class="hu"></div><div class="hw"></div></div><span class="hv"></span></div>';
    });
    C.waste.body.innerHTML = html + '<div class="hkey"><span><i class="u"></i>taught something new</span><span><i class="w"></i>already implied</span></div>';
    var rows = C.waste.body.querySelectorAll('.hrow');
    var worst = S.algos.slice().sort(function (x, y) { return S.tr[y].RED[S.tr[y].RED.length - 1] / S.tr[y].cmp - S.tr[x].RED[S.tr[x].RED.length - 1] / S.tr[x].cmp; })[0];
    var wr = S.tr[worst].RED[S.tr[worst].RED.length - 1];
    var none = S.algos.filter(function (a) { return S.tr[a].RED[S.tr[a].RED.length - 1] === 0; });
    C.waste.note.innerHTML = wr
      ? '<p>' + nm(worst) + ' re-asks the most: <b>' + wr + '</b> of its ' + S.tr[worst].cmp + ' comparisons had answers it already held. ' +
        (worst === 'selection' ? 'Each pass compares the remaining values against the running minimum again, forgetting that the last pass already ranked most of them.' :
         worst === 'bubble' ? 'Later passes revisit neighbours whose order earlier passes already established through a third value.' :
         worst === 'heap' ? 'Each extraction moves a small value to the root and re-checks it against children it was already compared with.' : '') + '</p>' +
        (none.length ? '<p>' + none.map(nm).join(', ') + ' never waste one: every comparison is between elements with no known relation yet.</p>' : '')
      : '<p>No algorithm here wasted a comparison on this input.</p>';
    charts.push({ update: function (S) {
      S.algos.forEach(function (a, i) {
        var l = atT(S, a), tr = S.tr[a], e = l.e;
        var c = e >= 0 ? tr.events[e].C : 0, r = e >= 0 ? tr.RED[e] : 0;
        rows[i].querySelector('.hu').style.width = ((c - r) / maxC * 100) + '%';
        rows[i].querySelector('.hw').style.left = ((c - r) / maxC * 100) + '%';
        rows[i].querySelector('.hw').style.width = (r / maxC * 100) + '%';
        rows[i].querySelector('.hv').innerHTML = '<b>' + r + '</b> of ' + c + (c ? ' (' + Math.round(100 * r / c) + '%)' : '');
      });
    } });
  })();

  // 3. per round
  (function () {
    var box = C.rounds.body, parts = [];
    box.innerHTML = '';
    S.algos.forEach(function (a) {
      var tr = S.tr[a], off = a === 'insertion' ? 1 : 0;
      var rounds = tr.rounds.slice(off);
      var card = document.createElement('div');
      card.className = 'mCard';
      card.style.setProperty('--c', SORTS[a].color);
      card.innerHTML = '<h3>' + SORTS[a].name + '</h3><p class="cap">' + roundCaption(a, tr, rounds, n) + '</p><div class="chart small"></div>';
      box.appendChild(card);
      var cb = card.querySelector('.chart'), W = cb.clientWidth || 260, H = 120, m = { l: 30, r: 6, t: 8, b: 18 };
      var pw = W - m.l - m.r, ph = H - m.t - m.b, R = rounds.length || 1;
      var ymax = Math.max(n - 1, 1);
      rounds.forEach(function (r) { ymax = Math.max(ymax, r.cmp); });
      var bw = pw / R, s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
      [0, ymax].forEach(function (v) { var y = m.t + ph - v / ymax * ph; s += '<line class="grid" x1="' + m.l + '" x2="' + (m.l + pw) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (m.l - 4) + '" y="' + (y + 3) + '" text-anchor="end">' + v + '</text>'; });
      rounds.forEach(function (r, i) {
        var h = r.cmp / ymax * ph;
        s += '<rect x="' + (m.l + i * bw + (bw > 3 ? 0.5 : 0)) + '" y="' + (m.t + ph - h) + '" width="' + Math.max(0.6, bw - (bw > 3 ? 1 : 0)) + '" height="' + h + '" fill="' + SORTS[a].color + '" opacity=".18"/>';
      });
      s += '<g class="live"></g>';
      if (a === 'bubble' || a === 'selection' || a === 'insertion') {
        // the bound every row stays under: n-1-i for a pass, i for a key
        var first = a === 'insertion' ? 1 : n - 1, lastB = a === 'insertion' ? n - 1 : 1;
        s += '<path class="refL" fill="none" d="M' + (m.l + bw / 2) + ',' + (m.t + ph - first / ymax * ph) +
             ' L' + (m.l + (n - 1.5) * bw) + ',' + (m.t + ph - lastB / ymax * ph) + '"/>';
      } else if (a === 'merge' || a === 'quick') {
        var yn = m.t + ph - (n - 1) / ymax * ph;
        s += '<line class="refL" x1="' + m.l + '" x2="' + (m.l + pw) + '" y1="' + yn + '" y2="' + yn + '"/><text class="refT" x="' + (m.l + pw - 2) + '" y="' + (yn - 3) + '" text-anchor="end">n−1 per level</text>';
      } else if (a === 'heap') {
        var xb = m.l + tr.extra.buildRounds * bw;
        s += '<line class="refL" x1="' + xb + '" x2="' + xb + '" y1="' + m.t + '" y2="' + (m.t + ph) + '"/>' +
             '<text class="refT" x="' + (xb - 3) + '" y="' + (m.t + 9) + '" text-anchor="end">build</text><text class="refT" x="' + (xb + 3) + '" y="' + (m.t + 9) + '">extract</text>';
      }
      s += '<text x="' + (m.l + pw / 2) + '" y="' + (H - 3) + '" text-anchor="middle">' + SORTS[a].roundName + 's (' + rounds.length + ')</text></svg>';
      cb.innerHTML = s;
      parts.push({ a: a, live: cb.querySelector('.live'), m: m, bw: bw, ph: ph, ymax: ymax, off: off, last: null });
    });
    C.rounds.note.innerHTML = '<p>Add the bars up and you have the total. The quadratic sorts draw a staircase of about n bars falling from n to 1: area n\u00b2/2. Merge and quick sort draw a few bars of about n each, one per level, and there are only about log\u2082 n levels: area n log\u2082 n. Heap sort draws n short bars, each about 2 log\u2082 n tall.</p>';
    charts.push({ update: function (S) {
      parts.forEach(function (p) {
        var tr = S.tr[p.a], l = atT(S, p.a), e = l.e;
        if (p.last === e) return;
        p.last = e;
        var counts = {};
        for (var i = 0; i <= e; i++) { var x = tr.events[i]; if (x.k === 'cmp') counts[x.R] = (counts[x.R] || 0) + 1; }
        var s = '', cur = e >= 0 && !l.done ? tr.events[e].R : -1;
        for (var r in counts) {
          var idx = +r - p.off;
          if (idx < 0) continue;
          var h = counts[r] / p.ymax * p.ph;
          s += '<rect x="' + (p.m.l + idx * p.bw + (p.bw > 3 ? 0.5 : 0)) + '" y="' + (p.m.t + p.ph - h) + '" width="' + Math.max(0.6, p.bw - (p.bw > 3 ? 1 : 0)) + '" height="' + h + '" fill="' + SORTS[p.a].color + '"' + (+r === cur ? ' stroke="#1B1B1B" stroke-width="1"' : '') + '/>';
        }
        p.live.innerHTML = s;
      });
    } });
  })();

  // 4. inversions on the shared clock
  (function () {
    var maxT = 1, maxI = 1;
    S.algos.forEach(function (a) {
      var tr = S.tr[a], T = tr.T[S.clock];
      maxT = Math.max(maxT, T[T.length - 1]);
      tr.events.forEach(function (e) { if (e.I > maxI) maxI = e.I; });
      if (tr.inv0 > maxI) maxI = tr.inv0;
    });
    var series = S.algos.map(function (a) {
      var tr = S.tr[a], T = tr.T[S.clock], pts = [[0, tr.inv0]];
      tr.events.forEach(function (e, i) { pts.push([T[i], e.I]); });
      return { name: SORTS[a].short, c: SORTS[a].color, pts: pts };
    });
    var ch = lineChart(C.inv.body, { xMax: maxT, yMax: maxI * 1.05, xLabel: tick, yLabel: 'inversions left', series: series, labelAtEnd: false });
    var inv0 = S.tr[S.algos[0]].inv0;
    var adj = S.algos.filter(function (a) { return a === 'bubble' || a === 'insertion'; });
    var big = S.algos.slice().sort(function (x, y) { return maxFix(S.tr[y]) - maxFix(S.tr[x]); })[0];
    var rose = S.algos.filter(function (a) { var m = 0; S.tr[a].events.forEach(function (e) { if (e.I > m) m = e.I; }); return m > S.tr[a].inv0; });
    C.inv.note.innerHTML = '<p>The input starts with <b>' + inv0 + '</b> of ' + pairs + ' pairs out of order.' +
      (adj.length ? ' ' + adj.map(nm).join(' and ') + ' only ever exchange neighbours, and swapping two neighbours fixes exactly one inversion, so they need at least ' + inv0 +
        ' moves: about n²/4 on random input, which is the quadratic floor for any neighbour-swapping sort.' : '') + '</p>' +
      (maxFix(S.tr[big]) > 1 ? '<p>' + nm(big) + '’s best single move fixed <b>' + maxFix(S.tr[big]) + '</b> at once: moving values far is how the fast sorts escape that floor.</p>' : '') +
      (rose.length ? '<p>' + rose.map(nm).join(', ') + ' made the array <b>less</b> sorted on the way' + (rose.indexOf('heap') >= 0 ? ': a max-heap keeps big values near the front, the opposite of ascending order' : '') + '.</p>' : '');
    charts.push({ update: function (S) {
      ch.cursor(S.t);
      S.algos.forEach(function (a, i) {
        var tr = S.tr[a], l = atT(S, a), e = l.e >= 0 ? tr.events[l.e] : null;
        ch.reveal(i, l.done ? Infinity : S.t);
        ch.dot(i, Math.min(S.t, tr.T[S.clock][tr.T[S.clock].length - 1]), e ? e.I : tr.inv0);
      });
    } });
  })();

  // 5. per-move effect
  (function () {
    var rowsData = S.algos.map(function (a) {
      var tr = S.tr[a], moves = 0, fix = 0, mx = 0;
      tr.events.forEach(function (e) { if (e.dInv !== undefined) { moves++; fix -= e.dInv; if (-e.dInv > mx) mx = -e.dInv; } });
      return { a: a, avg: moves ? fix / moves : 0, mx: mx, moves: moves };
    });
    var top = 1;
    rowsData.forEach(function (r) { top = Math.max(top, r.mx); });
    C.jump.body.innerHTML = rowsData.map(function (r) {
      return '<div class="hrow" style="--c:' + SORTS[r.a].color + '"><span class="nm">' + SORTS[r.a].short + '</span>' +
        '<div class="hb"><div class="hg" style="width:' + (r.mx / top * 100) + '%"></div><div class="hu" style="width:' + (Math.max(0, r.avg) / top * 100) + '%"></div></div>' +
        '<span class="hv">avg <b>' + fmt(r.avg, 1) + '</b> · best ' + r.mx + '</span></div>';
    }).join('') + '<div class="hkey"><span><i class="u"></i>average per move (net)</span><span><i class="g"></i>best single move</span></div>';
    var one = rowsData.filter(function (r) { return r.moves && r.mx === 1; }).map(function (r) { return nm(r.a); });
    C.jump.note.innerHTML = '<p>' + (one.length ? one.join(' and ') + ' never fix more than one inversion per move. ' : '') +
      'A swap across distance d can fix up to 2d−1 inversions; the n log n sorts make long moves, the quadratic ones short ones. Selection sort moves far but rarely, which is why it writes so little.</p>';
  })();

  // 6. memory
  (function () {
    var maxT = 1, maxM = 1;
    S.algos.forEach(function (a) {
      var tr = S.tr[a], T = tr.T[S.clock];
      maxT = Math.max(maxT, T[T.length - 1]);
      tr.events.forEach(function (e) { if (e.A + e.D > maxM) maxM = e.A + e.D; });
    });
    var series = S.algos.map(function (a) {
      var tr = S.tr[a], T = tr.T[S.clock], pts = [[0, 0]];
      tr.events.forEach(function (e, i) { pts.push([T[i], e.A + e.D]); });
      return { name: SORTS[a].short, c: SORTS[a].color, pts: pts };
    });
    var ch = lineChart(C.mem.body, { xMax: maxT, yMax: Math.max(maxM * 1.1, n * 0.25), xLabel: tick, yLabel: 'extra cells', series: series,
      refs: [{ y: n, label: 'n = ' + n }, { y: Math.ceil(log2(n)), label: 'log₂ n' }] });
    var qd = S.tr.quick.maxDepth, md = S.tr.merge.maxAux;
    C.mem.note.innerHTML = '<p>' + (S.algos.indexOf('merge') >= 0 ? nm('merge') + ' borrows up to <b>' + md + '</b> cells for its last merge: the price of never wasting a comparison. ' : '') +
      (S.algos.indexOf('quick') >= 0 ? nm('quick') + '’s call stack reached <b>' + qd + '</b> frames' + (qd > Math.ceil(log2(n)) + 2 ? ', far past log₂ n ≈ ' + fmt(log2(n), 1) + ': lopsided pivots cost memory as well as time.' : ', close to log₂ n.') + ' ' : '') +
      'Bubble, selection and insertion use a single temporary; heap sort’s sift-down recursion is at most log₂ n deep.</p>';
    charts.push({ update: function (S) {
      ch.cursor(S.t);
      S.algos.forEach(function (a, i) {
        var tr = S.tr[a], l = atT(S, a), e = l.e >= 0 ? tr.events[l.e] : null;
        ch.reveal(i, l.done ? Infinity : S.t);
        ch.dot(i, Math.min(S.t, tr.T[S.clock][tr.T[S.clock].length - 1]), e ? e.A + e.D : 0);
      });
    } });
  })();

  // 7. trade-off
  (function () {
    var mx = 1, my = 1;
    S.algos.forEach(function (a) { mx = Math.max(mx, S.tr[a].cmp); my = Math.max(my, S.tr[a].wr); });
    var series = S.algos.map(function (a) { return { name: SORTS[a].short, c: SORTS[a].color, pts: [[S.tr[a].cmp, S.tr[a].wr]], marks: [[S.tr[a].cmp, S.tr[a].wr]] }; });
    lineChart(C.trade.body, { xMax: mx * 1.1, yMax: my * 1.15, xLabel: 'comparisons (finished)', yLabel: 'writes (finished)', series: series, labelAtEnd: true, noGhost: true, mr: 70, clipAll: true });
    var fewW = S.algos.slice().sort(function (x, y) { return S.tr[x].wr - S.tr[y].wr; })[0];
    var fewC = S.algos.slice().sort(function (x, y) { return S.tr[x].cmp - S.tr[y].cmp; })[0];
    C.trade.note.innerHTML = '<p>Fewest writes: ' + nm(fewW) + ' (' + S.tr[fewW].wr + '). Fewest comparisons: ' + nm(fewC) + ' (' + S.tr[fewC].cmp + '). ' +
      'Which one is "fastest" depends on what costs more on your machine: a write to flash memory or a slow comparison of long strings can flip the race. Switch the clock to <i>comparison or write</i> and replay.</p>';
  })();
}

function maxFix(tr) { var m = 0; tr.events.forEach(function (e) { if (e.dInv !== undefined && -e.dInv > m) m = -e.dInv; }); return m; }

function roundCaption(a, tr, rounds, n) {
  var c = rounds.map(function (r) { return r.cmp; });
  function head(k) { return c.slice(0, k).join(', ') + (c.length > k ? ', …' : ''); }
  if (a === 'bubble') return 'Passes: ' + head(5) + ' — each one shorter by one. Summed: a triangle, n(n−1)/2 at worst.';
  if (a === 'selection') return 'Passes: ' + head(5) + ' — the same staircase on every input, no early exit.';
  if (a === 'insertion') return 'Keys: ' + head(6) + ' — each key costs 1 + how many larger values sit before it.';
  if (a === 'merge') return 'Levels, top to bottom: ' + c.filter(function (x) { return x; }).join(', ') + ' — about n each, ⌈log₂ n⌉ = ' + Math.ceil(log2(n)) + ' levels.';
  if (a === 'quick') return 'Depths: ' + head(8) + ' — about n per level while splits are even; a lopsided split adds a level that saves almost nothing.';
  return 'Sifts: build (' + tr.extra.buildRounds + ') then one per extraction, each about 2 per level of a ' + (Math.floor(log2(n)) + 1) + '-level heap.';
}

/* ---------------------------------------------------------- growth tab */

var SIZES = [8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048];
var cache = {}, job = 0;

function sweep(algos, preset, max, done) {
  var key = preset + '|' + max;
  if (!cache[key]) cache[key] = {};
  var store = cache[key], my = ++job;
  var todo = [];
  algos.forEach(function (a) { if (!store[a]) todo.push(a); });
  (function next() {
    if (my !== job) return;
    if (!todo.length) { done(store); return; }
    var a = todo.shift(), rows = [];
    $('scaleNote').textContent = 'measuring ' + SORTS[a].name.toLowerCase() + '…';
    setTimeout(function () {
      SIZES.forEach(function (n) {
        if (n > max) return;
        var seeds = preset === 'sorted' || preset === 'reversed' || preset === 'pipe' ? 1 : 3, acc = { cmp: 0, wr: 0, maxDepth: 0 };
        for (var s = 1; s <= seeds; s++) {
          var t = A.trace(a, A.makeInput(preset, n, s * 104729 + n), true);
          acc.cmp += t.cmp; acc.wr += t.wr; acc.maxDepth += t.maxDepth;
        }
        rows.push({ n: n, cmp: acc.cmp / seeds, wr: acc.wr / seeds, maxDepth: acc.maxDepth / seeds });
      });
      store[a] = rows;
      next();
    }, 0);
  })();
}

function slope(rows, metric) {
  var pts = rows.slice(-4).filter(function (r) { return r[metric] > 0; });
  if (pts.length < 2) return 0;
  var mx = 0, my = 0, i;
  pts.forEach(function (r) { mx += Math.log(r.n); my += Math.log(r[metric]); });
  mx /= pts.length; my /= pts.length;
  var num = 0, den = 0;
  for (i = 0; i < pts.length; i++) { var dx = Math.log(pts[i].n) - mx; num += dx * (Math.log(pts[i][metric]) - my); den += dx * dx; }
  return den ? num / den : 0;
}

function verdict(r) {
  if (r > 3.2) return 'n²';
  if (r > 2.08) return 'n log n';
  if (r > 1.6) return 'n';
  if (r > 1.03) return 'log n';
  return '1';
}

function renderGrowth(S) {
  var metric = $('metric').value, preset = $('scalePreset').value, max = +$('scaleMax').value;
  var algos = S.algos.slice();
  sweep(algos, preset, max, function (store) {
    $('scaleNote').textContent = '';
    var ymax = 1, ymin = Infinity;
    algos.forEach(function (a) { store[a].forEach(function (r) { ymax = Math.max(ymax, r[metric]); if (r[metric] > 0) ymin = Math.min(ymin, r[metric]); }); });
    ymin = Math.max(0.5, Math.min(ymin, 4));
    var refs;
    if (metric === 'maxDepth') refs = [{ fn: function (n) { return n; }, label: 'n' }, { fn: function (n) { return log2(n); }, label: 'log₂ n' }];
    else refs = [{ fn: function (n) { return n * (n - 1) / 2; }, label: 'n(n−1)/2' }, { fn: function (n) { return n * log2(n); }, label: 'n log₂ n' }, { fn: function (n) { return n; }, label: 'n' }];
    var series = algos.map(function (a) {
      var rows = store[a].filter(function (r) { return r[metric] > 0; });
      var sl = slope(store[a], metric);
      return { name: a, label: SORTS[a].short + '  slope ' + fmt(sl, 2), c: SORTS[a].color, pts: rows.map(function (r) { return [r.n, r[metric]]; }), marks: rows.map(function (r) { return [r.n, r[metric]]; }) };
    });
    lineChart($('growthChart'), { xMin: 8, xMax: max, yMin: ymin, yMax: ymax * 1.5, logX: true, logY: true, xLabel: 'n (log scale)', yLabel: $('metric').selectedOptions[0].text + ' (log scale)',
      series: series, refs: refs, noGhost: true, clipAll: true, mr: 130 });

    var steep = series.slice().sort(function (x, y) { return slope(store[y.name], metric) - slope(store[x.name], metric); });
    $('growthNote').innerHTML = '<p>On a log–log plot, cost = c·n<sup>k</sup> is a straight line of slope k, whatever c is. Constants move a line up or down; only the slope decides who wins as n grows. ' +
      'Steepest here: ' + nm(steep[0].name) + ' (' + fmt(slope(store[steep[0].name], metric), 2) + '); flattest: ' + nm(steep[steep.length - 1].name) + ' (' + fmt(slope(store[steep[steep.length - 1].name], metric), 2) + ').</p>' +
      (metric === 'cmp' ? '<p>n log n has no single slope: it creeps from about 1.3 toward 1, because log n grows ever more slowly. At small n the quadratic sorts can still be cheaper — find where the lines cross.</p>' : '');

    // doubling table
    var ns = store[algos[0]].map(function (r) { return r.n; });
    var pairsIdx = [];
    for (var i = 0; i < ns.length; i++) for (var j = i + 1; j < ns.length; j++) if (ns[j] === 2 * ns[i]) pairsIdx.push([i, j]);
    pairsIdx = pairsIdx.slice(-4);
    var h = '<table class="data"><tr><th>algorithm</th>' + pairsIdx.map(function (p) { return '<th>' + ns[p[0]] + '→' + ns[p[1]] + '</th>'; }).join('') + '<th>grows like</th></tr>';
    algos.forEach(function (a) {
      var rows = store[a], lastR = 0;
      h += '<tr><td class="nm" style="--c:' + SORTS[a].color + '">' + SORTS[a].short + '</td>';
      pairsIdx.forEach(function (p) {
        var r = rows[p[0]][metric] ? rows[p[1]][metric] / rows[p[0]][metric] : 0;
        lastR = r;
        h += '<td' + (r > 3.2 ? ' class="q"' : '') + '>' + (r ? fmt(r, 2) : '–') + '</td>';
      });
      h += '<td><b>' + verdict(lastR) + '</b></td></tr>';
    });
    $('doubling').innerHTML = h + '</table><div class="note"><p>Doubling n multiplies an n² cost by 4 and an n log n cost by a bit over 2. This is the test to run on code you cannot read: time it at n and 2n.</p></div>';

    renderShape(S, metric);
  });
}

function renderShape(S, metric) {
  var n = +$('shapeN').value, algos = S.algos.slice(), presets = A.PRESETS;
  var data = presets.map(function (p) {
    return { p: p, v: algos.map(function (a) {
      var seeds = p.id === 'sorted' || p.id === 'reversed' || p.id === 'pipe' ? 1 : 3, acc = 0;
      for (var s = 1; s <= seeds; s++) acc += A.trace(a, A.makeInput(p.id, n, s * 104729 + n), true)[metric];
      return acc / seeds;
    }) };
  });
  var box = $('shapeChart'), W = box.clientWidth || 800;
  var barH = 9, gap = 14, groupH = algos.length * barH + gap;
  var H = presets.length * groupH + 40;
  box.style.height = H + 'px';
  var m = { l: 170, r: 70, t: 10, b: 28 }, pw = W - m.l - m.r;
  var vmax = 1;
  data.forEach(function (d) { d.v.forEach(function (v) { vmax = Math.max(vmax, v); }); });
  var vmin = 1;
  function sx(v) { return m.l + (Math.log(Math.max(v, vmin)) - Math.log(vmin)) / (Math.log(vmax * 1.2) - Math.log(vmin)) * pw; }
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  logTicks(1, vmax * 1.2).forEach(function (v) { var x = sx(v); s += '<line class="grid" x1="' + x + '" x2="' + x + '" y1="' + m.t + '" y2="' + (H - m.b) + '"/><text x="' + x + '" y="' + (H - m.b + 13) + '" text-anchor="middle">' + fmtTick(v) + '</text>'; });
  if (metric !== 'maxDepth') {
    [[n * (n - 1) / 2, 'n(n−1)/2'], [n * log2(n), 'n log₂ n']].forEach(function (r) {
      var x = sx(r[0]);
      s += '<line class="refL" x1="' + x + '" x2="' + x + '" y1="' + m.t + '" y2="' + (H - m.b) + '"/><text class="refT" x="' + (x + 3) + '" y="' + (H - m.b - 3) + '">' + r[1] + '</text>';
    });
  }
  data.forEach(function (d, gi) {
    var y0 = m.t + gi * groupH;
    s += '<text x="' + (m.l - 10) + '" y="' + (y0 + algos.length * barH / 2 + 4) + '" text-anchor="end" style="font-size:11px;fill:#1B1B1B;font-weight:600">' + esc(d.p.label) + '</text>';
    d.v.forEach(function (v, ai) {
      var y = y0 + ai * barH;
      s += '<rect x="' + m.l + '" y="' + y + '" width="' + Math.max(1, sx(v) - m.l) + '" height="' + (barH - 2) + '" fill="' + SORTS[algos[ai]].color + '"/>';
      s += '<text x="' + (sx(v) + 4) + '" y="' + (y + barH - 2.5) + '" style="font-size:8.5px">' + Math.round(v) + '</text>';
    });
  });
  s += '<text x="' + (m.l + pw / 2) + '" y="' + (H - 3) + '" text-anchor="middle">' + $('metric').selectedOptions[0].text + ' at n = ' + n + ' (log scale)</text></svg>';
  box.innerHTML = s;

  // the sentences: each algorithm's best and worst input, and the biggest swing
  var lines = algos.map(function (a, ai) {
    var best = 0, worst = 0;
    data.forEach(function (d, i) { if (d.v[ai] < data[best].v[ai]) best = i; if (d.v[ai] > data[worst].v[ai]) worst = i; });
    var swing = data[worst].v[ai] / Math.max(1, data[best].v[ai]);
    return { a: a, best: data[best].p.label.toLowerCase(), worst: data[worst].p.label.toLowerCase(), swing: swing };
  });
  lines.sort(function (x, y) { return y.swing - x.swing; });
  $('shapeNote').innerHTML = '<p>' + lines.map(function (l) {
    return nm(l.a) + ': best on ' + l.best + ', worst on ' + l.worst + (l.swing > 1.5 ? ' (×' + fmt(l.swing, l.swing > 10 ? 0 : 1) + ')' : ' (barely changes)');
  }).join('<br>') + '</p><p>The same input can be best for one algorithm and worst for another: already-sorted data is free for insertion sort and the worst case for this quick sort, whose last-element pivot then splits 0 | n−1 every time.</p>';
}

/* ----------------------------------------------------------------- api */

var current = null;
window.Charts = {
  build: function (S) {
    current = S;
    built = false;
    if (S.tab === 'graphs') { buildRace(S); built = true; this.update(S); }
    if (S.tab === 'scaling') renderGrowth(S);
  },
  update: function (S) {
    if (S.tab !== 'graphs') return;
    if (!built) { buildRace(S); built = true; }
    charts.forEach(function (c) { c.update(S); });
  },
  show: function (tab, S) {
    if (tab === 'graphs') { buildRace(S); built = true; this.update(S); }
    if (tab === 'scaling') renderGrowth(S);
  }
};

['metric', 'scalePreset', 'scaleMax'].forEach(function (id) {
  $(id).addEventListener('change', function () { if (current) renderGrowth(current); });
});
$('shapeN').addEventListener('change', function () { if (current) renderShape(current, $('metric').value); });

})();
