/* The Benchmark tab: runs bench.js a slice at a time so the page stays
   responsive, and redraws Table 1, Figure 9, the time-budget comparison and
   the findings as results come in. */

(function () {
  'use strict';
  var B = window.RTAABench, INF = Infinity;
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  var NAME = { rtaa: 'RTAA*', lrta: 'LRTA*', astar: 'Forward A*' };
  // validated as a pair against white (dataviz validate_palette.js: all checks pass)
  var COLOR = { rtaa: '#1f4fb4', lrta: '#c05a00', astar: '#808080' };
  var fmt = B.fmt, la = B.la;

  var S = { bench: null, running: false, t0: 0, lastPaint: 0, picked: {} };

  // ---- tabs ---------------------------------------------------------------------
  // each tab button shows page-<name>; a tab that needs to redraw when shown
  // registers itself in window.RTAATabs
  window.RTAATabs = window.RTAATabs || {};
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.onclick = function () {
      document.querySelectorAll('.tabs button').forEach(function (x) {
        x.classList.toggle('on', x === b);
        $('page-' + x.dataset.tab).hidden = x !== b;
      });
      if (b.dataset.tab === 'inspector' && window.RTAAInspector) window.RTAAInspector.redraw();
      if (window.RTAATabs[b.dataset.tab]) window.RTAATabs[b.dataset.tab]();
    };
  });
  window.RTAATabs.bench = function () { paint(); };

  // ---- settings -------------------------------------------------------------------
  function settings() {
    var size = Math.max(5, Math.min(301, Math.round(+$('bSize').value) || 61));
    if (size % 2 === 0) size++;
    $('bSize').value = size;
    var mazes = Math.max(1, Math.min(10000, Math.round(+$('bMazes').value) || 1));
    $('bMazes').value = mazes;
    var methods = [];
    if ($('bRtaa').checked) methods.push('rtaa');
    if ($('bLrta').checked) methods.push('lrta');
    if ($('bAstar').checked) methods.push('astar');
    return { size: size, mazes: mazes, seed: Math.max(1, Math.round(+$('bSeed').value) || 1),
             lookaheads: B.parseLookaheads($('bLas').value), methods: methods, ties: $('bTies').value };
  }
  function estimate() {
    var z = settings();
    var n = (z.methods.indexOf('rtaa') >= 0) * z.lookaheads.length + (z.methods.indexOf('lrta') >= 0) * z.lookaheads.length +
            (z.methods.indexOf('astar') >= 0);
    $('bEstimate').textContent = n + ' configuration' + (n === 1 ? '' : 's') + ' × ' + z.mazes.toLocaleString('en-US') +
      ' maze' + (z.mazes === 1 ? '' : 's') + ' = ' + (n * z.mazes).toLocaleString('en-US') + ' runs. ' +
      (z.size >= 121 ? 'Mazes this size take about a second each for the full set of lookaheads.' : '');
  }
  ['bSize', 'bMazes', 'bSeed', 'bLas', 'bRtaa', 'bLrta', 'bAstar'].forEach(function (id) { $(id).addEventListener('input', estimate); });
  $('bPaper').onclick = function () {
    $('bSize').value = B.PAPER.size; $('bMazes').value = B.PAPER.mazes; $('bLas').value = B.PAPER.lookaheads;
    $('bRtaa').checked = $('bLrta').checked = $('bAstar').checked = true;
    estimate();
    $('bEstimate').textContent += ' The paper’s full run: expect the better part of an hour.';
  };
  $('bQuick').onclick = function () {
    $('bSize').value = 41; $('bMazes').value = 50; $('bLas').value = B.PAPER.lookaheads;
    estimate();
  };

  // ---- running ----------------------------------------------------------------------
  function lock(on) {
    ['bSize', 'bMazes', 'bSeed', 'bLas', 'bTies', 'bRtaa', 'bLrta', 'bAstar', 'bRun', 'bPaper', 'bQuick'].forEach(function (id) { $(id).disabled = on; });
    $('bStop').disabled = !on;
  }
  $('bRun').onclick = function () {
    var z = settings();
    if (!z.methods.length || !z.lookaheads.length) { $('bProgress').textContent = 'Pick at least one method and one lookahead.'; return; }
    z.clock = function () { return performance.now(); };
    S.bench = new B.Bench(z);
    S.running = true; S.t0 = performance.now(); S.lastPaint = 0;
    lock(true);
    $('figLegend').textContent = 'Figure 9 — per maze, against lookahead (' + z.size + ' × ' + z.size + ' mazes)';
    tick();
  };
  $('bStop').onclick = function () { S.running = false; lock(false); paint(); progress(true); };

  function tick() {
    if (!S.running) return;
    var until = performance.now() + 40, more = true;
    while (more && performance.now() < until) more = S.bench.step();
    progress(!more);
    if (!more) { S.running = false; lock(false); paint(); return; }
    if (performance.now() - S.lastPaint > 700) { S.lastPaint = performance.now(); paint(); }
    setTimeout(tick, 0);
  }
  function clockText(ms) {
    var s = Math.round(ms / 1000), m = Math.floor(s / 60);
    return m >= 60 ? Math.floor(m / 60) + ':' + ('0' + m % 60).slice(-2) + ':' + ('0' + s % 60).slice(-2) : m + ':' + ('0' + s % 60).slice(-2);
  }
  function progress(finished) {
    var b = S.bench, frac = b.done / b.total, el = performance.now() - S.t0;
    $('bBar').style.width = (100 * frac).toFixed(1) + '%';
    var txt = (finished && b.done === b.total ? 'Done: ' : finished ? 'Stopped at ' : 'Maze ') +
      (b.done === b.total ? b.mazes : b.i + 1) + ' of ' + b.mazes + ' · ' +
      b.done.toLocaleString('en-US') + ' of ' + b.total.toLocaleString('en-US') + ' runs · ' + clockText(el) + ' elapsed';
    if (!finished && frac > 0.01) txt += ' · about ' + clockText(el / frac - el) + ' left';
    $('bProgress').textContent = txt;
  }

  // ---- Table 1 ------------------------------------------------------------------------
  function drawTable(rows, ids, picked, emptyText) {
    ids = ids || { table: 't1', legend: 't1Legend' }; picked = picked || {};
    var head = ['(a) lookahead', '(b) expansions', '±', '(c) searches', '(d) cost', '±', '(e) moves / search',
                '(f) search time µs', '±', '(g) µs / search', '(h) µs / move', '(i) h raised / update'];
    var html = '<thead><tr>' + head.map(function (h, i) { return '<th' + (i ? ' class="n"' : '') + '>' + h + '</th>'; }).join('') + '</tr></thead><tbody>';
    if (!rows.length) html += '<tr><td class="empty" colspan="' + head.length + '">' + (emptyText || 'Press Run. Results appear here as mazes finish.') + '</td></tr>';
    var cur = '';
    rows.forEach(function (r) {
      if (r.method !== cur) {
        cur = r.method;
        html += '<tr class="section"><td colspan="' + head.length + '">' + NAME[cur] +
          (r.failed ? ' — ' + r.failed + ' run(s) did not reach the goal' : '') + '</td></tr>';
      }
      var pick = picked[r.method] === r;
      html += '<tr' + (pick ? ' class="pick"' : '') + '><td>' + la(r.lookahead) + (pick ? ' ◄ budget' : '') + '</td>' +
        [fmt(r.exp), '<span class="sem">' + fmt(r.expSem) + '</span>', fmt(r.ep), fmt(r.cost), '<span class="sem">' + fmt(r.costSem) + '</span>',
         fmt(r.movesPerSearch), fmt(r.timeUs), '<span class="sem">' + fmt(r.timeSem) + '</span>', fmt(r.usPerSearch), fmt(r.usPerMove),
         r.method === 'astar' ? '—' : fmt(r.hPerUpdate)].map(function (v) { return '<td class="n">' + v + '</td>'; }).join('') + '</tr>';
    });
    $(ids.table).innerHTML = html + '</tbody>';
    var n = rows.reduce(function (m, r) { return Math.max(m, r.n); }, 0);
    $(ids.legend).textContent = 'Table 1 — averaged over ' + (n ? n.toLocaleString('en-US') + ' maze' + (n === 1 ? '' : 's') : 'the mazes') +
      '; ± is the standard deviation of the mean';
  }

  // ---- Figure 9: three small multiples, one measure each -------------------------------
  function el(tag, attrs, text) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function niceMax(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  function short(v) {
    if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
    return String(Math.round(v * 10) / 10);
  }
  function marker(g, m, x, y) {
    if (m === 'lrta') g.appendChild(el('rect', { x: x - 3.5, y: y - 3.5, width: 7, height: 7, fill: COLOR[m], stroke: '#fff', 'stroke-width': 1 }));
    else g.appendChild(el('circle', { cx: x, cy: y, r: 4, fill: COLOR[m], stroke: '#fff', 'stroke-width': 1 }));
  }

  function drawKey(id) {
    var html = '';
    ['rtaa', 'lrta'].forEach(function (m) {
      html += '<span><svg width="26" height="10"><line x1="0" x2="26" y1="5" y2="5" stroke="' + COLOR[m] + '" stroke-width="2"/>' +
        (m === 'lrta' ? '<rect x="9.5" y="1.5" width="7" height="7" fill="' + COLOR[m] + '"/>' : '<circle cx="13" cy="5" r="4" fill="' + COLOR[m] + '"/>') +
        '</svg>' + NAME[m] + '</span>';
    });
    html += '<span><svg width="26" height="10"><line x1="0" x2="26" y1="5" y2="5" stroke="#808080" stroke-width="2" stroke-dasharray="4 3"/></svg>Forward A* (no lookahead limit)</span>';
    $(id || 'chartKey').innerHTML = html;
  }

  function drawChart(id, field, rows) {
    var box = $(id);
    box.innerHTML = '';
    var W = Math.max(220, box.clientWidth), H = Math.max(160, box.clientHeight);
    var series = { rtaa: [], lrta: [] }, fa = null;
    rows.forEach(function (r) { if (r.method === 'astar') fa = r; else series[r.method].push(r); });
    var finite = [], hasInf = false;
    rows.forEach(function (r) {
      if (r.method === 'astar') return;
      if (r.lookahead === INF) hasInf = true; else if (finite.indexOf(r.lookahead) < 0) finite.push(r.lookahead);
    });
    finite.sort(function (a, b) { return a - b; });
    if (!finite.length && !hasInf) { box.innerHTML = '<div class="empty">No results yet.</div>'; return; }

    var pl = 44, pr = hasInf ? 46 : 14, pt = 12, pb = 26;
    var x0 = pl, x1 = W - pr;
    var lo = finite[0], hi = finite[finite.length - 1];
    function X(v) {
      if (v === INF) return W - 22;
      return finite.length === 1 ? (x0 + x1) / 2 : x0 + (v - lo) * (x1 - x0) / (hi - lo);
    }
    var vals = [];
    ['rtaa', 'lrta'].forEach(function (m) { series[m].forEach(function (r) { vals.push(r[field]); }); });
    var top = niceMax(Math.max.apply(null, vals) * 1.04);
    var faOff = fa && fa[field] > top;
    function Y(v) { return pt + (H - pt - pb) * (1 - Math.min(v, top) / top); }

    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H });
    for (var k = 0; k <= 4; k++) {
      var v = top * k / 4, y = Y(v);
      svg.appendChild(el('line', { x1: x0, x2: W - 8, y1: y, y2: y, stroke: k ? '#ececec' : '#808080' }));
      svg.appendChild(el('text', { x: x0 - 5, y: y + 3, 'text-anchor': 'end' }, short(v)));
    }
    // x ticks: every lookahead if few, else about six
    var every = Math.max(1, Math.ceil(finite.length / 7));
    finite.forEach(function (v, i) {
      if (i % every && i !== finite.length - 1) return;
      svg.appendChild(el('text', { x: X(v), y: H - pb + 13, 'text-anchor': 'middle' }, v));
    });
    if (hasInf) {
      var bx = x1 + 12;
      svg.appendChild(el('path', { d: 'M' + (bx - 3) + ',' + (H - pb + 4) + 'l3,-8 M' + (bx + 1) + ',' + (H - pb + 4) + 'l3,-8', stroke: '#808080', fill: 'none' }));
      svg.appendChild(el('text', { x: X(INF), y: H - pb + 13, 'text-anchor': 'middle' }, '∞'));
    }
    svg.appendChild(el('text', { x: (x0 + x1) / 2, y: H - 2, 'text-anchor': 'middle' }, 'lookahead'));

    if (fa) {
      var fy = Y(fa[field]);
      svg.appendChild(el('line', { x1: x0, x2: W - 8, y1: fy, y2: fy, stroke: '#808080', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
      svg.appendChild(el('text', { x: x0 + 4, y: fy + (faOff ? 11 : -4) }, 'forward A* ' + short(fa[field]) + (faOff ? ' ↑ off scale' : '')));
    }
    var ends = [];
    ['rtaa', 'lrta'].forEach(function (m) {
      var pts = series[m].filter(function (r) { return r.lookahead !== INF; });
      if (pts.length > 1) svg.appendChild(el('polyline', { points: pts.map(function (r) { return X(r.lookahead) + ',' + Y(r[field]); }).join(' '),
        fill: 'none', stroke: COLOR[m], 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      var g = el('g', {});
      series[m].forEach(function (r) { marker(g, m, X(r.lookahead), Y(r[field])); });
      svg.appendChild(g);
      if (pts.length) { var last = pts[pts.length - 1]; ends.push({ m: m, x: X(last.lookahead), y: Y(last[field]) }); }
    });
    // direct labels at the right end of each line: the higher line labelled
    // above its end, the lower one below, so the two never sit on each other
    ends.sort(function (a, b) { return a.y - b.y; });
    ends.forEach(function (e, i) {
      var below = ends.length === 2 && i === 1;
      svg.appendChild(el('text', { x: e.x - 6, y: below ? e.y + 15 : e.y - 8, 'text-anchor': 'end', fill: '#000' }, NAME[e.m]));
    });

    // hover: a guide at the nearest lookahead and the values there
    var guide = el('line', { y1: pt, y2: H - pb, stroke: '#000', 'stroke-dasharray': '1 2', visibility: 'hidden' });
    svg.appendChild(guide);
    var hit = el('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' });
    svg.appendChild(hit);
    var tip = document.createElement('div');
    tip.className = 'tip';
    box.appendChild(svg);
    box.appendChild(tip);
    var xs = finite.slice(); if (hasInf) xs.push(INF);
    hit.addEventListener('mousemove', function (ev) {
      var rect = svg.getBoundingClientRect(), mx = (ev.clientX - rect.left) * W / rect.width;
      var best = xs[0];
      xs.forEach(function (v) { if (Math.abs(X(v) - mx) < Math.abs(X(best) - mx)) best = v; });
      guide.setAttribute('x1', X(best)); guide.setAttribute('x2', X(best)); guide.setAttribute('visibility', 'visible');
      var lines = ['<b>lookahead ' + la(best) + '</b>'];
      ['rtaa', 'lrta'].forEach(function (m) {
        var r = series[m].filter(function (q) { return q.lookahead === best; })[0];
        if (r) lines.push(NAME[m] + ': ' + fmt(r[field]));
      });
      if (fa) lines.push('Forward A*: ' + fmt(fa[field]));
      tip.innerHTML = lines.join('<br>');
      tip.style.display = 'block';
      var px = X(best) * rect.width / W;
      tip.style.left = Math.min(px + 10, rect.width - tip.offsetWidth - 4) + 'px';
      tip.style.top = '6px';
    });
    hit.addEventListener('mouseleave', function () { guide.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; });
  }

  // ---- the time budget -------------------------------------------------------------------
  // returns the rows each method picks under the budget, for the table to mark
  function drawBudget(rows, ids) {
    ids = ids || { per: 'bPer', slider: 'bBudget', val: 'bBudgetVal', out: 'bBudgetOut' };
    var per = $(ids.per).value, field = per === 'move' ? 'usPerMove' : 'usPerSearch';
    var cand = rows.filter(function (r) { return r.method !== 'astar' && r[field] > 0 && isFinite(r[field]); });
    if (!cand.length) { $(ids.val).textContent = ''; $(ids.out).innerHTML = '<p class="note">No results yet.</p>'; return {}; }
    var lo = Math.min.apply(null, cand.map(function (r) { return r[field]; }));
    var hi = Math.max.apply(null, cand.map(function (r) { return r[field]; }));
    var t = +$(ids.slider).value / 1000;
    var limit = lo * Math.pow(hi / lo, t);                  // log scale: the times span decades
    $(ids.val).textContent = fmt(limit) + ' µs per ' + per;
    var pick = B.underBudget(rows, limit, per);
    var out = '';
    ['rtaa', 'lrta'].forEach(function (m) {
      var r = pick[m];
      out += '<p><b>' + NAME[m] + '</b>: ' + (r ? 'lookahead ' + la(r.lookahead) + ' fits (' + fmt(r[field]) + ' µs), route cost ' + fmt(r.cost) + '.'
        : 'no lookahead tried is fast enough.') + '</p>';
    });
    if (pick.rtaa && pick.lrta) {
      var a = pick.rtaa.cost, b = pick.lrta.cost;
      var worse = a < b ? 'LRTA*' : 'RTAA*', pct = Math.abs(a - b) / Math.min(a, b) * 100;
      out += '<p>' + (Math.abs(a - b) < 1e-9 ? 'Same cost.' : worse + '’s route is <b>' + pct.toFixed(0) + '% longer</b> under the same budget.') +
        (a < b ? ' RTAA*’s cheaper update buys it a larger lookahead, which more than pays for its less informed h.'
         : pick.rtaa.lookahead <= pick.lrta.lookahead
           ? ' Here RTAA* cannot afford a larger lookahead than LRTA*, so LRTA*’s better-informed update wins. RTAA*’s advantage needs its speed to buy it more lookahead: try a finer lookahead grid or a larger maze.'
           : '') + '</p>';
      out += '<p class="note">The paper: at 20 µs per search, RTAA* at lookahead 67 against LRTA* at 43 (LRTA* 23% longer); ' +
        'at 4 µs per move, 79 against 53 (13% longer). Its lookaheads were finer than 1, 9, 17, &hellip;; try <code>1-89:2, inf</code>.</p>';
    }
    $(ids.out).innerHTML = out;
    return pick;
  }
  $('bPer').onchange = function () { paint(); };
  $('bBudget').oninput = function () { paint(); };

  // ---- findings ------------------------------------------------------------------------------
  function drawFindings(summary, id) {
    var f = summary ? B.findings(summary) : [];
    $(id || 'bFindings').innerHTML = f.length ? f.map(function (x) {
      return '<tr><td class="mark ' + (x.ok ? 'pass">✓' : 'fail">✗') + '</td><td>' + x.text + '</td><td class="ref">' + x.ref + '</td></tr>';
    }).join('') : '<tr><td class="note">Run the benchmark to check the paper’s claims.</td></tr>';
  }

  function paint() {
    if ($('page-bench').hidden) return;
    var rows = S.bench ? S.bench.rows() : [];
    S.picked = drawBudget(rows);          // first: it decides which rows the table highlights
    drawTable(rows, null, S.picked);
    drawKey();
    drawChart('figExp', 'exp', rows);
    drawChart('figCost', 'cost', rows);
    drawChart('figTime', 'timeUs', rows);
    drawFindings(S.bench ? S.bench.summary() : null);
    $('bSave').disabled = !S.bench || S.running || !S.bench.runs.length;
  }

  // keep a browser run on the server, so the C++ tab can compare against it
  $('bSave').onclick = function () {
    var res = S.bench.results();
    res.engine = 'JavaScript (' + (navigator.userAgent.match(/(Chrome|Firefox|Safari)\/[\d.]+/) || ['browser'])[0] + ')';
    $('bSave').disabled = true;
    fetch('/api/js/save', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-RTAA': '1' }, body: JSON.stringify(res) })
      .then(function (r) { return r.json(); })
      .then(function (d) { $('bProgress').textContent = d.id ? 'Saved as ' + d.id + ': it is listed in the C++ Benchmark tab.' : 'Not saved: ' + d.error; })
      .catch(function () { $('bProgress').textContent = 'Not saved: start the page with tools/serve.py to keep runs.'; })
      .then(function () { $('bSave').disabled = false; });
  };

  window.RTAAViews = { drawTable: drawTable, drawChart: drawChart, drawKey: drawKey, drawBudget: drawBudget,
                       drawFindings: drawFindings, NAME: NAME, COLOR: COLOR, el: el, niceMax: niceMax, short: short };
  var rt = null;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(paint, 100); });

  estimate();
  paint();
})();
