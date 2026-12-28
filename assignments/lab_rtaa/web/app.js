/* The page. rtaa.js records a whole run as a list of events; this file only
   draws event i. Nothing here changes a heuristic -- that is the point: every
   number on screen came out of the recorded run, so moving backwards through
   the steps is as cheap and as exact as moving forwards. */

(function () {
  'use strict';
  var R = window.RTAA, INF = Infinity;
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';

  var S = { mapKey: 'paper', seed: 11, method: 'rtaa', lookahead: INF,
            grid: null, run: null, i: 0, cell: -1, timer: null, hStar: null, checks: [],
            colour: 'search', rampMax: 1, animSpeed: 1, animToken: 0, animNext: false, animEnd: 0,
            prevI: -1, drag: null, moves: 4, sense: 1, ties: 'random', tieSeed: 1 };
  var RAMP = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#1c5cab', '#0d366b'];   // sequential blue, light to dark
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (REDUCED) S.animSpeed = 0;

  // ---- maps ------------------------------------------------------------------
  var TRAP = [
    '..............',
    '..#########...',
    '..........#...',
    '..S.......#..G',
    '..........#...',
    '..#########...',
    '..............'
  ].join('\n');

  function rng(seed) {
    return function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  }
  // start top-left, goal bottom-right; retried until the goal is reachable,
  // since the paper only considers solvable maps
  function randomGrid(rows, cols, density, seed) {
    var rnd = rng(seed), last = [rows - 1, cols - 1];
    for (var tries = 0; tries < 200; tries++) {
      var walls = [];
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
        if ((r === 0 && c === 0) || (r === last[0] && c === last[1])) continue;
        if (rnd() < density) walls.push([r, c]);
      }
      var g = R.makeGrid(rows, cols, walls, [0, 0], last);
      if (trueDistances(g)[g.start] < INF) return g;
    }
    return R.makeGrid(rows, cols, [], [0, 0], last);
  }
  function makeMap() {
    if (S.mapKey === 'paper') return R.parseMap(R.PAPER_EXAMPLE);
    if (S.mapKey === 'trap') return R.parseMap(TRAP);
    if (S.mapKey === 'custom' && S.custom) return S.custom;
    var n = S.mapKey === 'r12' ? 12 : 20;
    return randomGrid(n, n, 0.28, S.seed);
  }
  function cloneGrid(g) {
    return { rows: g.rows, cols: g.cols, wall: Uint8Array.from(g.wall), start: g.start, goal: g.goal };
  }
  // the dimensions typed into the second toolbar, clamped to what the page can draw
  function typedSize() {
    function num(id, lo, hi, dflt) {
      var v = Math.round(+$(id).value);
      v = isFinite(v) && $(id).value !== '' ? Math.max(lo, Math.min(hi, v)) : dflt;
      $(id).value = v;
      return v;
    }
    return { rows: num('rowsIn', 2, 40, 12), cols: num('colsIn', 2, 40, 16), dens: num('densIn', 0, 45, 25) / 100 };
  }
  // h*: goal distance on the real map, walls and all
  function trueDistances(g) { return R.goalDistances(g, g.wall); }

  // ---- helpers ---------------------------------------------------------------
  function rc(s) { return [Math.floor(s / S.grid.cols), s % S.grid.cols]; }
  function name(s) { var p = rc(s); return '(' + p[0] + ',' + p[1] + ')'; }
  function fmt(x) { return x === INF ? '∞' : String(Math.round(x * 100) / 100); }
  function laText(la) { return la === INF ? '∞' : String(la); }
  function dirName(a, b) {
    var dr = Math.floor(b / S.grid.cols) - Math.floor(a / S.grid.cols), dc = b % S.grid.cols - a % S.grid.cols;
    var v = dr > 0 ? 'down' : dr < 0 ? 'up' : '', h = dc > 0 ? 'right' : dc < 0 ? 'left' : '';
    return v && h ? v + '-' + h : v || h;
  }
  // numbers inside cells: with diagonals they are sums of √2s, so one decimal
  function cfmt(x) { return S.moves === 8 && isFinite(x) ? String(Math.round(x * 10) / 10) : fmt(x); }
  function hName() { return S.moves === 8 ? 'octile distance' : 'Manhattan distance'; }
  function senseText() {
    return S.sense === INF ? 'the whole map' : S.sense === 1 ? (S.moves === 8 ? 'its eight neighbours' : 'its four neighbours')
         : 'every cell within ' + S.sense + (S.moves === 8 ? ' king moves' : ' steps');
  }
  function el(tag, attrs, text) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  var METHOD = { rtaa: 'RTAA*', lrta: 'LRTA*', astar: 'Forward A*' };

  function rampOf(v) {
    if (!(v > 0)) return { fill: '#fff', ink: '#000' };
    if (!isFinite(v)) return { fill: RAMP[5], ink: '#fff' };
    var k = Math.min(5, Math.floor(v / S.rampMax * 6 - 1e-9));
    return { fill: RAMP[k], ink: k >= 3 ? '#fff' : '#000' };
  }

  // the search event that the event at index i belongs to
  function searchOf(i) {
    var evs = S.run.events;
    for (var j = i; j >= 0; j--) if (evs[j].type === 'search') return evs[j];
    return null;
  }
  function updateOf(i) {
    var evs = S.run.events, ep = evs[i].episode;
    if (!ep) return null;
    for (var j = 0; j < evs.length; j++) if (evs[j].type === 'update' && evs[j].episode === ep) return evs[j];
    return null;
  }

  // ---- building a run ---------------------------------------------------------
  function rebuild(keepMap) {
    stop();
    if (!keepMap) S.grid = makeMap();
    S.hStar = R.goalDistances(S.grid, S.grid.wall, S.moves);       // h*, under the current move rules
    $('rowsIn').value = S.grid.rows;
    $('colsIn').value = S.grid.cols;
    $('sizeMsg').textContent = S.hStar[S.grid.start] === INF
      ? (S.lookahead === INF || S.method === 'astar'
         ? 'No route from start to goal: a full search will prove it and stop.'
         : 'No route from start to goal. With a limited lookahead the agent cannot tell: it wanders, h keeps rising, and the run is cut off after 60 searches.')
      : '';
    // With no route, a bounded lookahead never finds out: h rises without end
    // (Theorem 3 assumes a solvable map). Stop after a few searches instead of
    // recording thousands.
    var solvable = S.hStar[S.grid.start] < INF;
    S.run = R.run(S.grid, { method: S.method, lookahead: S.lookahead, moves: S.moves, sense: S.sense,
                            ties: S.ties, tieSeed: S.tieSeed,
                            maxEpisodes: solvable ? 20000 : 60 });
    S.checks = computeChecks(S.run);
    // the colour scale for "how much h has risen" is fixed for the whole run,
    // so a cell's colour only ever changes because its h did
    var h0 = S.run.events[0].h, hEnd = S.run.events[S.run.events.length - 1].h;
    S.rampMax = 1;
    for (var q = 0; q < h0.length; q++) if (isFinite(hEnd[q]) && hEnd[q] - h0[q] > S.rampMax) S.rampMax = hEnd[q] - h0[q];
    S.prevI = -1;
    S.i = 0;
    if (S.cell < 0 || S.cell >= S.grid.rows * S.grid.cols) S.cell = S.grid.start;
    buildSteps();
    buildPerf();
    draw();
  }

  /* The paper's claims, checked on every recorded step rather than asserted:
       Thm 1  no h ever decreases
       Thm 2  h[s] <= c + h[s'] on every edge of the map as the agent knows it
       adm.   h[s] <= gd[s], the goal distance on that same map
       f<=f̄   every expanded s had f(s) <= f(s̄) -- the premise of Thm 1 */
  function computeChecks(run) {
    var out = [], prev = null;
    run.events.forEach(function (ev) {
      var n = ev.h.length, dec = 0, raised = 0, edges = 0, adm = 0, cells = 0;
      if (prev) for (var i = 0; i < n; i++) {
        if (ev.h[i] < prev[i]) dec++; else if (ev.h[i] > prev[i]) raised++;
      }
      var viol = R.consistencyViolations(S.grid, ev.known, ev.h, S.moves).length;
      edges = R.countEdges(S.grid, ev.known, S.moves);
      var gd = R.goalDistances(S.grid, ev.known, S.moves);
      for (var j = 0; j < n; j++) if (!ev.known[j]) { cells++; if (ev.h[j] > gd[j] + 1e-9) adm++; }
      var fbar = null;
      if (ev.type === 'search') {
        fbar = { n: ev.closed.length, bad: ev.closed.filter(function (c) { return ev.g[c] + prev[c] > ev.fbar + 1e-9; }).length };
      }
      out.push({ dec: dec, raised: raised, viol: viol, edges: edges, adm: adm, cells: cells, fbar: fbar });
      prev = ev.h;
    });
    return out;
  }

  // ---- steps listbox ------------------------------------------------------------
  function stepLabel(ev) {
    switch (ev.type) {
      case 'start':  return 'Start: look around';
      case 'search': return 'Search ' + ev.episode + ': ' + ev.closed.length + ' expanded';
      case 'update':
        var up = ev.changes.filter(function (c) { return c.hNew > c.hOld; }).length;
        return ' Update: ' + up + ' of ' + ev.changes.length + ' raised';
      case 'move':
        var tag = ev.why === 'blocked' ? ' — blocked' : ev.why === 'reached-sbar' ? ' — at s̄'
                : ev.why === 'goal' ? ' — goal' : '';
        return ' Move ' + dirName(ev.from, ev.to) + tag;
      case 'done':   return 'Goal reached';
      default:       return 'Stopped: ' + (ev.why || '');
    }
  }
  function buildSteps() {
    var box = $('steps');
    box.innerHTML = '';
    S.run.events.forEach(function (ev, i) {
      var d = document.createElement('div');
      d.innerHTML = '<span class="num">' + (i + 1) + '</span>' + esc(stepLabel(ev));
      if (ev.type === 'search' || ev.type === 'start' || ev.type === 'done') d.className = 'ep';
      d.onclick = function () { stop(); go(i); };
      box.appendChild(d);
    });
  }

  // ---- the board -------------------------------------------------------------------
  function drawBoard(ev) {
    var g = S.grid, svg = $('board');
    // as large as the space allows: the column's width, and the window's height
    // less the toolbars and the key under the board
    var wrap = svg.parentNode;
    var availW = Math.max(200, wrap.clientWidth - 20), availH = Math.max(260, window.innerHeight - 250);
    var cs = Math.max(12, Math.min(110, Math.floor(Math.min(availW / g.cols, availH / g.rows))));
    var W = g.cols * cs, H = g.rows * cs;
    svg.setAttribute('viewBox', '0 0 ' + (W + 1) + ' ' + (H + 1));
    svg.setAttribute('width', W + 1);
    svg.setAttribute('height', H + 1);
    svg.innerHTML = '';

    var defs = el('defs', {});
    // unseen walls: dark hatching on grey -- plainly a wall to us, while the
    // agent still plans straight through it
    var pat = el('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
    pat.appendChild(el('rect', { width: 6, height: 6, fill: '#a8a8a8' }));
    pat.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: '#202020', 'stroke-width': 2.2 }));
    defs.appendChild(pat);
    var mk = el('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' });
    mk.appendChild(el('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#0a246a' }));
    defs.appendChild(mk);
    svg.appendChild(defs);

    var srch = searchOf(S.i);
    var inSearch = ev.type === 'search' || ev.type === 'update';
    var upd = ev.type === 'update' ? ev : null;
    var closedSet = {}, changed = {};
    if (srch && ev.type !== 'done') srch.closed.forEach(function (c) { closedSet[c] = 1; });
    if (upd) upd.changes.forEach(function (c) { changed[c.cell] = c; });
    var learned = S.colour === 'learned', h0 = S.run.events[0].h;
    var animate = S.animNext && !!upd, anim = [];
    var small = cs < 40, tiny = cs < 20, fBig = Math.round(cs * (small ? 0.42 : 0.3)), fSm = Math.max(8, Math.round(cs * 0.17));

    for (var s = 0; s < g.rows * g.cols; s++) {
      var p = rc(s), x = p[1] * cs, y = p[0] * cs;
      var fill = '#fff', ink = '#000', ch = changed[s];
      // while animating, a cell starts out as it was before this update
      var hShown = animate && ch ? ch.hOld : ev.h[s];
      if (ev.known[s]) fill = '#000';
      else if (g.wall[s]) fill = 'url(#hatch)';
      else if (learned) { var lv = rampOf(hShown - h0[s]); fill = lv.fill; ink = lv.ink; }
      else if (closedSet[s]) fill = '#c4c4c4';
      var rect = el('rect', { x: x + 0.5, y: y + 0.5, width: cs, height: cs, fill: fill, stroke: '#808080', 'stroke-width': 1 });
      rect.dataset.cell = s;
      rect.style.cursor = (s === g.start || s === g.goal) ? 'move' : 'default';
      svg.appendChild(rect);
      var flash = null;
      if (animate && ch) {
        flash = el('rect', { x: x + 1, y: y + 1, width: cs - 1, height: cs - 1, fill: ch.hNew > ch.hOld ? '#ffd800' : '#c8c8c8',
                             opacity: 0, 'pointer-events': 'none' });
        svg.appendChild(flash);
      }
      if (learned && closedSet[s] && !ev.known[s] && !g.wall[s]) {   // keep "expanded" visible under the ramp
        svg.appendChild(el('rect', { x: x + 3.5, y: y + 3.5, width: cs - 6, height: cs - 6, fill: 'none', 'pointer-events': 'none',
          stroke: ink === '#fff' ? '#fff' : '#606060', 'stroke-width': 1, 'stroke-dasharray': '3 2' }));
      }
      if (!ev.known[s] && g.wall[s]) {
        svg.appendChild(el('rect', { x: x + 1.5, y: y + 1.5, width: cs - 2, height: cs - 2, fill: 'none',
          stroke: '#000', 'stroke-width': 1, 'stroke-dasharray': '3 2' }));
      }
      if (ev.known[s] || tiny) continue;

      var cx = x + cs / 2, h = ev.h[s], soft = ink === '#fff' ? '#e8eefa' : '#404040';
      if (inSearch && srch.g[s] < INF && !small) {
        var hBefore = upd ? ch ? ch.hOld : h : h;
        svg.appendChild(el('text', { x: x + 3, y: y + fSm + 1, 'font-size': fSm, fill: soft }, cfmt(srch.g[s])));
        svg.appendChild(el('text', { x: x + cs - 3, y: y + fSm + 1, 'font-size': fSm, fill: soft, 'text-anchor': 'end' }, cfmt(srch.g[s] + hBefore)));
      }
      var raised = ch && ch.hNew > ch.hOld, done = raised && !animate;
      var raisedInk = learned ? ink : '#006400';
      var hText = el('text', { x: cx, y: y + cs / 2 + fBig * 0.36, 'font-size': fBig, 'text-anchor': 'middle',
        'font-weight': done ? 'bold' : 'normal', fill: done ? raisedInk : ink }, cfmt(hShown));
      if (g.wall[s]) {   // keep the number readable on the hatching
        hText.setAttribute('stroke', '#fff'); hText.setAttribute('stroke-width', 3);
        hText.setAttribute('paint-order', 'stroke'); hText.setAttribute('stroke-linejoin', 'round');
      }
      svg.appendChild(hText);
      var struck = null;
      if (raised && !small) {
        struck = el('text', { x: x + 3, y: y + cs - 4, 'font-size': fSm, fill: ink === '#fff' ? '#c8d4ee' : '#808080',
                              'text-decoration': 'line-through', opacity: animate ? 0 : 1 }, cfmt(ch.hOld));
        svg.appendChild(struck);
      }
      if (animate && ch) {
        var after = learned ? rampOf(ch.hNew - h0[s]) : null;
        anim.push({ cell: s, hOld: ch.hOld, hNew: ch.hNew, g: ch.g, raised: raised, rect: rect, text: hText, struck: struck,
                    flash: flash, fillAfter: after && after.fill, inkAfter: after ? after.ink : raisedInk,
                    x: cx, y: y + cs / 2, cs: cs, fs: fBig });
      }
      if (!small && (s === g.start || s === g.goal)) {
        svg.appendChild(el('text', { x: x + cs - 4, y: y + cs - 5, 'font-size': fSm, 'text-anchor': 'end', 'font-weight': 'bold',
                                     fill: s === g.goal ? '#b00000' : '#007a33', stroke: '#fff', 'stroke-width': 2.5,
                                     'paint-order': 'stroke', 'stroke-linejoin': 'round' }, s === g.goal ? 'goal' : 'start'));
      }
    }
    // start and goal: a green and a red frame on every step, at every size
    [[g.start, '#007a33'], [g.goal, '#b00000']].forEach(function (m) {
      var q = rc(m[0]);
      svg.appendChild(el('rect', { x: q[1] * cs + 2, y: q[0] * cs + 2, width: cs - 3, height: cs - 3, fill: 'none',
        stroke: m[1], 'stroke-width': tiny ? 2 : 3, 'pointer-events': 'none' }));
    });

    function ctr(c) { var q = rc(c); return (q[1] * cs + cs / 2 + 0.5) + ',' + (q[0] * cs + cs / 2 + 0.5); }

    // the agent's trail so far
    if (ev.trail.length > 1) {
      svg.appendChild(el('polyline', { points: ev.trail.map(ctr).join(' '), fill: 'none', stroke: '#404040',
        'stroke-width': Math.max(1.5, cs * 0.04), 'stroke-dasharray': '2 3' }));
    }
    // s̄ and the planned path to it
    if (srch && ev.type !== 'done') {
      var sb = rc(srch.sbar);
      var ins = tiny ? 3 : 6;      // inside the start/goal frames
      svg.appendChild(el('rect', { x: sb[1] * cs + ins, y: sb[0] * cs + ins, width: cs - 2 * ins + 1, height: cs - 2 * ins + 1,
        fill: 'none', stroke: '#0a246a', 'stroke-width': tiny ? 2 : 3, 'pointer-events': 'none' }));
      var path = srch.path;
      if (ev.type === 'move') path = path.slice(ev.step);
      if (path.length > 1) {
        svg.appendChild(el('polyline', { points: path.map(ctr).join(' '), fill: 'none', stroke: '#0a246a',
          'stroke-width': Math.max(1.5, cs * 0.03), 'stroke-opacity': 0.55, 'marker-end': 'url(#arrow)' }));
      }
    }
    // newly observed walls this step
    (ev.seen || []).forEach(function (w) {
      var q = rc(w);
      svg.appendChild(el('rect', { x: q[1] * cs + 3.5, y: q[0] * cs + 3.5, width: cs - 6, height: cs - 6,
        fill: 'none', stroke: '#ff8c00', 'stroke-width': 3, 'stroke-dasharray': '4 2', 'pointer-events': 'none' }));
    });
    // agent
    var a = rc(ev.agent);
    svg.appendChild(el('circle', { cx: a[1] * cs + cs / 2 + 0.5, cy: a[0] * cs + cs / 2 + 0.5 + (small ? 0 : cs * 0.22),
      r: Math.max(4, cs * (small ? 0.28 : 0.12)), fill: '#000' }));
    // focus rectangle on the inspected cell
    if (S.cell >= 0) {
      var f = rc(S.cell);
      svg.appendChild(el('rect', { x: f[1] * cs + 1.5, y: f[0] * cs + 1.5, width: cs - 2, height: cs - 2,
        fill: 'none', stroke: '#000', 'stroke-width': 1, 'stroke-dasharray': '1 1' }));
    }
    if (anim.length) {
      var order = {};
      upd.changes.forEach(function (c, k) { order[c.cell] = k; });
      anim.sort(function (a, b) { return order[a.cell] - order[b.cell]; });   // expansion order, as in the table
      startAnim(anim, upd, svg);
    }
    else if (!S.drag) $('animLine').textContent = upd ? settledLine(upd) : '\u00a0';
    $('keyClosed').hidden = learned;
    $('keyLearned').hidden = !learned;
    $('rampMax').textContent = fmt(S.rampMax);
    $('boardLegend').textContent = 'Board — ' + g.rows + ' × ' + g.cols + ', ' +
      METHOD[S.method] + (S.method === 'astar' ? '' : ', lookahead ' + laText(S.lookahead)) +
      (S.moves === 8 ? ', 8-way' : '') + (S.sense === 1 ? '' : ', sees ' + (S.sense === INF ? 'everything' : S.sense));
  }

  // ---- the update, animated ------------------------------------------------------------
  /* Cells take their new h one at a time, in the order A* expanded them, which
     is the order of the table below. Each one flashes, counts from its old
     value to its new one, and drops a "+Δ" -- and the line under the board
     shows the arithmetic that produced it. A cell that does not change gets a
     grey flash: it was updated too, to the value it already had, because its
     f was already f(s̄). */
  function cellLine(upd, it) {
    var d = it.hNew - it.hOld, nm = name(it.cell);
    var rule = upd.method === 'rtaa'
      ? 'h' + nm + ' := f(s\u0304) \u2212 g = ' + fmt(upd.fbar) + ' \u2212 ' + fmt(it.g) + ' = ' + fmt(it.hNew)
      : "h'" + nm + " = min over moves (c + h') = " + fmt(it.hNew);
    if (d > 0) return rule + '   (was ' + fmt(it.hOld) + ', +' + fmt(d) + ')';
    return rule + '   unchanged: f' + nm + ' = ' + fmt(it.g + it.hOld) + (upd.method === 'rtaa' ? ' was already f(s\u0304)' : '');
  }
  function settledLine(upd) {
    var up = upd.changes.filter(function (c) { return c.hNew > c.hOld; });
    var tot = up.reduce(function (a, c) { return a + c.hNew - c.hOld; }, 0);
    return 'Update ' + upd.episode + ': ' + up.length + ' of ' + upd.changes.length + ' expanded cells raised, +' + fmt(tot) + ' in total.';
  }
  function ease(p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }

  function startAnim(items, upd, svg) {
    var token = S.animToken, k = S.animSpeed;
    var gap = Math.min(150, 1400 / items.length) * k, dur = 450 * k, fade = 1000 * k;
    var t0 = performance.now(), cur = -1;
    S.animEnd = t0 + gap * (items.length - 1) + fade;
    items.forEach(function (it) {
      if (!it.raised) return;
      it.float = el('text', { x: it.x, y: it.y, 'font-size': Math.max(10, it.fs * 0.75), 'text-anchor': 'middle', 'font-weight': 'bold',
        fill: '#006400', stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke', opacity: 0, 'pointer-events': 'none' },
        '+' + cfmt(it.hNew - it.hOld));
      svg.appendChild(it.float);
    });
    function frame(now) {
      if (token !== S.animToken) return;          // a newer draw took over
      items.forEach(function (it, i) {
        var t = now - t0 - i * gap;
        if (t < 0) return;
        if (i > cur) {
          cur = i;
          $('animLine').textContent = cellLine(upd, it);
          var box = $('updTable').parentNode, old = box.querySelector('tr.flash');
          if (old) old.classList.remove('flash');
          var tr = box.querySelector('tr[data-cell="' + it.cell + '"]');
          if (tr) { tr.classList.add('flash'); box.scrollTop = tr.offsetTop - box.clientHeight / 2; }
        }
        var p = Math.min(1, t / dur);
        if (isFinite(it.hNew)) it.text.textContent = cfmt(p < 1 ? Math.round(it.hOld + (it.hNew - it.hOld) * ease(p)) : it.hNew);
        if (p >= 1 && !it.settled) {
          it.settled = true;
          it.text.textContent = cfmt(it.hNew);
          if (it.fillAfter) it.rect.setAttribute('fill', it.fillAfter);
          if (it.raised) { it.text.setAttribute('font-weight', 'bold'); it.text.setAttribute('fill', it.inkAfter); }
          if (it.struck) it.struck.setAttribute('opacity', 1);
        }
        var q = Math.min(1, t / fade);
        it.flash.setAttribute('opacity', (0.9 * (1 - q)).toFixed(3));
        if (it.float) {
          it.float.setAttribute('opacity', (q < 0.15 ? q / 0.15 : 1 - (q - 0.15) / 0.85).toFixed(3));
          it.float.setAttribute('y', it.y - it.cs * 0.42 * q);
        }
      });
      if (now < S.animEnd) requestAnimationFrame(frame);
      else {
        $('animLine').textContent = settledLine(upd);
        var f = $('updTable').parentNode.querySelector('tr.flash');
        if (f) f.classList.remove('flash');
        items.forEach(function (it) { if (it.float) it.float.remove(); });
      }
    }
    requestAnimationFrame(frame);
  }

  // ---- the table under the board -------------------------------------------------------
  function table(id, head, rows, opts) {
    opts = opts || {};
    var t = $(id), html = '<thead><tr>' + head.map(function (h) {
      return '<th' + (h.n ? ' class="n"' : '') + '>' + h.t + '</th>'; }).join('') + '</tr></thead><tbody>';
    if (!rows.length) html += '<tr><td class="empty" colspan="' + head.length + '">' + (opts.empty || 'Nothing.') + '</td></tr>';
    rows.forEach(function (r) {
      html += '<tr' + (r.cls ? ' class="' + r.cls + '"' : '') + (r.cell !== undefined ? ' data-cell="' + r.cell + '"' : '') +
              (r.key !== undefined ? ' data-key="' + r.key + '"' : '') + '>' +
        r.v.map(function (v, k) { return '<td' + (head[k].n ? ' class="n"' : '') + '>' + v + '</td>'; }).join('') + '</tr>';
    });
    t.innerHTML = html + '</tbody>';
  }

  function drawUpdateTable(ev) {
    var srch = searchOf(S.i), upd = updateOf(S.i);
    if (!srch || ev.type === 'done') {
      $('tableLegend').textContent = 'Heuristic updates';
      table('updTable', [{ t: 'cell' }], [], { empty: ev.type === 'done' ? 'Run finished. Pick any step on the left.' : 'No search yet.' });
      return;
    }
    if (ev.type === 'search' || !upd) {
      $('tableLegend').textContent = 'Search ' + srch.episode + ' — cells in the order A* expanded them';
      var rows = srch.closed.map(function (c, k) {
        return { cell: c, cls: 'click' + (c === S.cell ? ' sel' : ''),
                 v: [k + 1, name(c), fmt(srch.g[c]), fmt(srch.h[c]), fmt(srch.g[c] + srch.h[c])] };
      });
      rows.push({ cell: srch.sbar, cls: 'click cur' + (srch.sbar === S.cell ? ' sel' : ''),
                  v: ['s̄', name(srch.sbar), fmt(srch.gbar), fmt(srch.hbar), fmt(srch.fbar) + ' ← next, not expanded'] });
      table('updTable', [{ t: '#', n: 1 }, { t: 'cell' }, { t: 'g', n: 1 }, { t: 'h', n: 1 }, { t: 'f = g + h' }], rows);
      return;
    }
    var rt = upd.method === 'rtaa';
    $('tableLegend').textContent = 'Update ' + upd.episode + ' — ' +
      (rt ? 'h[s] := f(s̄) − g[s] = ' + fmt(upd.fbar) + ' − g[s]' : "h'[s] = min (c + h'[succ])");
    var rows2 = upd.changes.map(function (c) {
      var d = c.hNew - c.hOld;
      return { cell: c.cell, cls: 'click' + (c.cell === S.cell ? ' sel' : ''),
               v: [name(c.cell), fmt(c.g), fmt(c.hOld),
                   rt ? fmt(upd.fbar) + ' − ' + fmt(c.g) : 'min', fmt(c.hNew),
                   d > 0 ? '<span class="up">+' + fmt(d) + '</span>' : '<span class="same">0</span>'] };
    });
    table('updTable', [{ t: 'cell' }, { t: 'g', n: 1 }, { t: 'h before', n: 1 }, { t: rt ? 'f(s̄) − g' : 'rule', n: 1 },
                       { t: 'h after', n: 1 }, { t: 'Δ', n: 1 }], rows2);
  }

  // ---- the explanation ------------------------------------------------------------------
  function eq(s) { return '<span class="eq">' + s + '</span>'; }
  function line(s) { return '<p class="line">pseudocode ' + s + '</p>'; }

  function explain(ev) {
    var g = S.grid, out = '';
    switch (ev.type) {
    case 'start':
      out += '<p class="head">Start at ' + name(ev.agent) + '</p>';
      out += '<p>The agent does not know the map. It sees walls only in ' + senseText() +
        (S.sense === INF ? '' : ev.seen.length ? ', and found ' + (ev.seen.length > 6 ? ev.seen.length + ' cells' : ev.seen.map(name).join(', ')) + ' blocked' : ', all open') + '.</p>';
      if (S.sense !== INF) {
        out += '<p>Every cell it has not seen is assumed open (the <i>freespace assumption</i>). ' +
          'Walls it has not seen yet are drawn hatched: you can see them, the agent cannot, and it will plan straight through them.</p>';
        out += '<p class="proof"><b>Lookahead is not eyesight.</b> Lookahead is how far A* plans ahead on the map the agent ' +
          '<i>believes</i>. It cannot reveal a wall the agent has not seen: an unlimited lookahead just plans further through ' +
          'cells it wrongly thinks are open. Raise &ldquo;Sees walls within&rdquo; to change what it knows.</p>';
      }
      out += '<p>The initial h is the ' + hName() + ' to the goal' + (S.moves === 8 ? ' (diagonal steps cost √2)' : '') +
        '. It is consistent, which is the one property every proof in the paper starts from.</p>';
      break;

    case 'search':
      out += '<p class="head">Search ' + ev.episode + ': A* from ' + name(ev.from) +
        (S.method === 'astar' ? '' : ', lookahead ' + laText(ev.lookahead)) + '</p>';
      out += '<p>A* expanded ' + ev.closed.length + ' cell' + (ev.closed.length === 1 ? '' : 's') +
        ' (grey), smallest f = g + h first, ties to the larger g, ' +
        (S.ties === 'fixed' ? 'then right, down, left, up (Section 7).' : 'then at random (Section 8; seed ' + S.tieSeed + ').') + '</p>';
      out += ev.stop === 'goal'
        ? '<p>It stopped because the next cell to expand, s̄ = ' + name(ev.sbar) + ', is the goal.</p>'
        : '<p>It stopped because it had expanded ' + ev.closed.length + ' cells, the lookahead. s̄ = ' +
          name(ev.sbar) + ' is the cell it would have expanded next: the edge of this local search space.</p>';
      out += eq('f(s̄) = g(s̄) + h(s̄) = ' + fmt(ev.gbar) + ' + ' + fmt(ev.hbar) + ' = ' + fmt(ev.fbar));
      out += S.method === 'astar'
        ? '<p>Forward A* keeps h as it is, so the next search starts from the same guesses and can walk into the same trap again.</p>'
        : '<p>A* expands in non-decreasing f, so every grey cell had f ≤ ' + fmt(ev.fbar) + '. The update uses exactly that.</p>';
      out += line('{03} astar()');
      break;

    case 'update':
      var up = ev.changes.filter(function (c) { return c.hNew > c.hOld; });
      var total = up.reduce(function (a, c) { return a + c.hNew - c.hOld; }, 0);
      var big = up.slice().sort(function (a, b) { return (b.hNew - b.hOld) - (a.hNew - a.hOld); })[0];
      if (ev.method === 'rtaa') {
        out += '<p class="head">Update ' + ev.episode + ': every expanded cell learns</p>';
        out += eq('h[s] := f(s̄) − g[s] = ' + fmt(ev.fbar) + ' − g[s]');
        out += '<p>' + up.length + ' of ' + ev.changes.length + ' raised, by ' + fmt(total) + ' in total.' +
          (big ? ' Largest: ' + name(big.cell) + ', ' + fmt(big.hOld) + ' → ' + fmt(big.hNew) + '.' : '') + '</p>';
        if (!up.length) out += '<p class="proof"><b>Why nothing rose.</b> Every expanded cell already had f = f(s̄) = ' +
          fmt(ev.fbar) + ', so f(s̄) − g[s] is exactly the h it had. On the map the agent believes in, the ' + hName() +
          ' was already exact for these cells: nothing it knows about blocks the straight route. Learning starts once ' +
          'walls it has found make the ' + hName() + ' wrong.</p>';
        out += '<p class="proof"><b>Why this is still a lower bound.</b> Any route from the agent to the goal ' +
          'costs at least f(s̄) = ' + fmt(ev.fbar) + '. A route through s has already spent g[s] getting there, ' +
          'so what is left, gd[s], is at least ' + fmt(ev.fbar) + ' − g[s].</p>';
        out += '<p class="proof"><b>Why h never goes down</b> (Thm 1). s was expanded, so f(s) ≤ f(s̄), ' +
          'i.e. h[s] ≤ f(s̄) − g[s]. The new value is never below the old one.</p>';
        out += '<p class="proof"><b>Why only expanded cells.</b> Their g is exact. A cell on the open list may ' +
          'have a shorter route A* has not found yet, so f(s̄) − g[s] could overestimate it.</p>';
        out += line('{06–07} for all s ∈ CLOSED: h[s] := g[s̄] + h[s̄] − g[s]');
      } else {
        out += '<p class="head">Update ' + ev.episode + ': LRTA* value iteration</p>';
        out += eq("h'[s] = min over moves ( c(s,s') + h'[s'] )   for s ∈ CLOSED");
        out += '<p>' + up.length + ' of ' + ev.changes.length + ' raised, by ' + fmt(total) + ' in total.</p>';
        out += '<p class="proof">Each expanded cell gets the cheapest way out of the local search space plus the guess beyond it. ' +
          'Section 5 argues this is at least as large as RTAA*’s f(s̄) − g[s], but costs a second search to compute.</p>';
      }
      break;

    case 'move':
      out += '<p class="head">Move ' + dirName(ev.from, ev.to) + ' to ' + name(ev.to) + '</p>';
      if (ev.why === 'goal') {
        out += '<p>The agent is at the goal.</p>';
      } else if (ev.why === 'blocked') {
        var onPath = ev.blocked.filter(function (b) { return ev.path.indexOf(b) > ev.step; });
        out += '<p>From here it sees ' + ev.blocked.map(name).join(', ') + ' is blocked. ' +
          (onPath.length ? 'That cell is on the planned path.'
                         : 'It is not on the path, but it is a corner a planned diagonal step would cut, and diagonals may not cut corners.') +
          ' The cost of that move just went to ∞, so the plan is void: stop and search again from here.</p>';
        out += line('{13–16} cost increased on the path → break');
      } else if (ev.why === 'reached-sbar') {
        out += '<p>This is s̄, the edge of what the last search looked at. The agent has left its local search space, ' +
          'so it searches again.</p>';
        out += line('{09} while s_curr ≠ s̄');
      } else {
        out += '<p>Next cell on the path to s̄.' +
          (ev.seen.length ? ' It saw ' + ev.seen.map(name).join(', ') + ' blocked, but that is not on its path, so it keeps going.' : '') + '</p>';
        out += line('{10–11} follow the cost-minimal path to s̄');
      }
      out += '<p class="same">Moving never changes h. Only the update does.</p>';
      break;

    case 'done':
      var st = ev.stats;
      out += '<p class="head">Goal reached</p>';
      out += '<p>' + st.episodes + ' search' + (st.episodes === 1 ? '' : 'es') + ', ' + st.expansions + ' expansions, trajectory cost ' + fmt(st.cost) +
        (S.hStar ? ' (the shortest route on the real map is ' + fmt(S.hStar[g.start]) + ')' : '') + '.</p>';
      if (S.method !== 'astar') out += '<p>h was raised ' + st.updates + ' times, by ' + fmt(st.hIncrease) + ' in total. ' +
        'Pick a cell to see when and why.</p>';
      break;

    default:
      out += '<p class="head">Stopped</p><p>' + esc(ev.why || '') + '</p>';
    }
    $('why').innerHTML = out;
  }

  // ---- one cell's history ---------------------------------------------------------------
  function drawCell() {
    var s = S.cell, evs = S.run.events, hist = S.run.history[s] || [];
    $('cellLegend').textContent = 'Cell ' + name(s) + ' — h over time';
    var chart = $('cellChart');
    chart.innerHTML = '';
    if (S.grid.wall[s]) {
      chart.innerHTML = '<div class="empty">Wall.</div>';
      table('cellTable', [{ t: 'search' }], [], { empty: 'A wall has no heuristic.' });
      return;
    }

    // step chart of h at every event, with h* for reference
    var W = 440, H = 108, pl = 26, pr = 34, pt = 8, pb = 16;
    var hs = evs.map(function (e) { return e.h[s]; }), hstar = S.hStar[s];
    var top = Math.max.apply(null, hs.concat([hstar]).filter(isFinite)) || 1;
    var xs = function (i) { return pl + (evs.length < 2 ? 0 : i * (W - pl - pr) / (evs.length - 1)); };
    var ys = function (v) { return pt + (H - pt - pb) * (1 - v / top); };
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none' });
    [0, top].forEach(function (v) {
      svg.appendChild(el('line', { x1: pl, x2: W - pr, y1: ys(v), y2: ys(v), stroke: '#e0e0e0' }));
      svg.appendChild(el('text', { x: pl - 4, y: ys(v) + 3, 'text-anchor': 'end', fill: '#5a5a5a' }, fmt(v)));
    });
    if (isFinite(hstar)) {
      svg.appendChild(el('line', { x1: pl, x2: W - pr, y1: ys(hstar), y2: ys(hstar), stroke: '#808080', 'stroke-dasharray': '4 3' }));
      svg.appendChild(el('text', { x: W - pr + 3, y: ys(hstar) + 3, fill: '#5a5a5a' }, 'h* ' + fmt(hstar)));
    }
    var d = '';
    hs.forEach(function (v, i) { d += (i ? 'H' + xs(i) + 'V' + ys(v) : 'M' + xs(0) + ',' + ys(v)); });
    svg.appendChild(el('path', { d: d, fill: 'none', stroke: '#0a246a', 'stroke-width': 2 }));
    hist.forEach(function (h) {
      svg.appendChild(el('circle', { cx: xs(h.event), cy: ys(h.hNew), r: 3, fill: h.hNew > h.hOld ? '#006400' : '#808080' }));
    });
    svg.appendChild(el('line', { x1: xs(S.i), x2: xs(S.i), y1: pt, y2: H - pb, stroke: '#b00000' }));
    svg.appendChild(el('text', { x: pl, y: H - 3, fill: '#5a5a5a' }, 'step 1'));
    svg.appendChild(el('text', { x: W - pr, y: H - 3, fill: '#5a5a5a', 'text-anchor': 'end' }, 'step ' + evs.length));
    chart.appendChild(svg);

    var rows = [{ v: ['—', '', '', '', fmt(evs[0].h[s]), hName() + ', before any search'] }];
    hist.forEach(function (h) {
      var why = h.method === 'rtaa'
        ? 'expanded at g = ' + fmt(h.g) + '; f(s̄) − g = ' + fmt(h.fbar) + ' − ' + fmt(h.g)
        : 'expanded; min over moves of c + h′';
      rows.push({ key: h.event, cls: 'click' + (h.event <= S.i ? '' : ' same') + (h.event === S.i ? ' sel' : ''),
                  v: [h.episode, fmt(h.g), fmt(h.hOld), fmt(h.hNew),
                      h.hNew > h.hOld ? '<span class="up">+' + fmt(h.hNew - h.hOld) + '</span>' : '<span class="same">0</span>', why] });
    });
    table('cellTable', [{ t: 'search', n: 1 }, { t: 'g', n: 1 }, { t: 'h before', n: 1 }, { t: 'h after', n: 1 }, { t: 'Δ', n: 1 }, { t: 'why' }], rows,
          { empty: '' });
    if (!hist.length) {
      var tb = $('cellTable').tBodies[0], tr = document.createElement('tr');
      tr.innerHTML = '<td class="empty" colspan="6">' + (S.method === 'astar' ? 'Forward A* never changes h.'
                    : 'Never expanded, so never updated.') + '</td>';
      tb.appendChild(tr);
    }
  }

  // ---- checks ------------------------------------------------------------------------------
  function drawChecks(ev) {
    var c = S.checks[S.i], rows = [];
    function row(ok, text, ref) {
      rows.push('<tr><td class="mark ' + (ok ? 'pass">✓' : 'fail">✗') + '</td><td>' + text +
                '</td><td class="ref">' + ref + '</td></tr>');
    }
    row(c.dec === 0, S.i === 0 ? 'Initial h: nothing to compare yet.'
        : 'No h went down since the last step' + (c.raised ? ' (' + c.raised + ' went up).' : '.'), 'Thm 1');
    row(c.viol === 0, c.viol ? c.viol + ' edge(s) with h[s] > c(s,s′) + h[s′].'
        : 'h[s] ≤ c(s,s′) + h[s′] on all ' + c.edges + ' edges of the known map.', 'Thm 2');
    row(c.adm === 0, c.adm ? c.adm + ' cell(s) with h above the true distance.'
        : 'h[s] ≤ gd[s] for all ' + c.cells + ' cells: still admissible.', 'Thm 2 ⇒');
    if (c.fbar) row(c.fbar.bad === 0, 'f(s) ≤ f(s̄) for all ' + c.fbar.n + ' expanded cells, which is why the update cannot lower h.', 'Sec. 4');
    $('checks').innerHTML = rows.join('');
  }

  // ---- performance -------------------------------------------------------------------------
  function buildPerf() {
    var combos = [['astar', INF], ['rtaa', S.lookahead], ['lrta', S.lookahead]];
    if (S.lookahead !== INF) combos.push(['rtaa', INF], ['lrta', INF]);
    if (S.lookahead !== 1) combos.push(['rtaa', 1]);
    var rows = combos.map(function (m) {
      var solvable = S.hStar[S.grid.start] < INF;
      var st = R.run(S.grid, { method: m[0], lookahead: m[1], moves: S.moves, sense: S.sense, record: false,
                               ties: S.ties, tieSeed: S.tieSeed,
                               maxEpisodes: solvable ? 5e6 : 60 }).stats;
      var cur = m[0] === S.method && (m[0] === 'astar' || m[1] === S.lookahead);
      return { key: m[0] + '|' + m[1], cls: 'click' + (cur ? ' sel' : ''),
               v: [METHOD[m[0]], m[0] === 'astar' ? '—' : laText(m[1]), st.episodes, st.expansions,
                   st.reached ? fmt(st.cost) : 'no route',
                   m[0] === 'astar' ? '—' : fmt(st.hIncrease)] };
    });
    table('perfTable', [{ t: 'method' }, { t: 'lookahead', n: 1 }, { t: 'searches', n: 1 }, { t: 'expanded', n: 1 },
                        { t: 'cost', n: 1 }, { t: 'Σ h raised', n: 1 }], rows);
  }

  // ---- drawing one step ------------------------------------------------------------------------
  function draw() {
    var ev = S.run.events[S.i];
    S.animToken++;                                  // stop any update still animating
    S.animNext = ev.type === 'update' && S.animSpeed > 0 && S.prevI !== S.i;
    S.prevI = S.i;
    drawBoard(ev);
    S.animNext = false;
    drawUpdateTable(ev);
    explain(ev);
    drawCell();
    drawChecks(ev);

    var items = $('steps').children;
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('sel', k === S.i);
    if (items[S.i]) {
      var box = $('steps'), it = items[S.i];
      if (it.offsetTop < box.scrollTop || it.offsetTop + it.offsetHeight > box.scrollTop + box.clientHeight)
        box.scrollTop = it.offsetTop - box.clientHeight / 2;
    }
    var st = ev.stats;
    $('sbStep').textContent = 'Step ' + (S.i + 1) + ' of ' + S.run.events.length;
    $('sbEp').textContent = 'Search ' + (ev.episode || st.episodes);
    $('sbExp').textContent = 'Expanded ' + st.expansions;
    $('sbCost').textContent = 'Cost ' + fmt(st.cost);
    $('sbMsg').textContent = stepLabel(ev).trim();
  }

  function go(i) { S.i = Math.max(0, Math.min(S.run.events.length - 1, i)); draw(); }
  function stop() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } $('playBtn').textContent = 'Play'; $('playBtn').classList.remove('down'); }
  function play() {
    if (S.timer) return stop();
    if (S.i >= S.run.events.length - 1) S.i = 0;
    $('playBtn').textContent = 'Pause'; $('playBtn').classList.add('down');
    (function next() {
      // an update holds the playback until its animation has finished
      var wait = Math.max(700, S.animEnd - performance.now() + 300);
      S.timer = setTimeout(function () {
        if (S.i >= S.run.events.length - 1) return stop();
        go(S.i + 1);
        next();
      }, wait);
    })();
  }

  // ---- wiring -----------------------------------------------------------------------------------
  // the paper's worked example only matches its figures with Section 7's fixed order
  function setTies(v) { S.ties = v; $('tiesSel').value = v; }
  $('tiesSel').onchange = function () { S.ties = this.value; rebuild(true); };
  $('mapSel').onchange = function () {
    S.mapKey = this.value; S.cell = -1;
    setTies(S.mapKey === 'paper' ? 'fixed' : 'random');
    if (S.mapKey === 'custom' && !S.custom) return $('randBtn').onclick();
    rebuild(false);
  };
  $('methodSel').onchange = function () { S.method = this.value; $('laSel').disabled = S.method === 'astar'; rebuild(true); };
  $('laSel').onchange = function () { S.lookahead = this.value === 'Infinity' ? INF : +this.value; rebuild(true); };
  $('newMapBtn').onclick = function () {
    if (S.mapKey === 'custom') return $('randBtn').onclick();
    if (S.mapKey === 'paper' || S.mapKey === 'trap') { S.mapKey = 'r12'; $('mapSel').value = 'r12'; }
    S.seed = (S.seed * 7 + 13) % 100000; S.cell = -1; rebuild(false);
  };
  $('movesSel').onchange = function () { S.moves = +this.value; rebuild(true); };
  $('senseSel').onchange = function () { S.sense = this.value === 'Infinity' ? INF : +this.value; rebuild(true); };
  $('animSel').value = String(S.animSpeed);
  $('animSel').onchange = function () { S.animSpeed = +this.value; };
  $('colourSel').onchange = function () { S.colour = this.value; S.prevI = S.i; draw(); };
  $('firstBtn').onclick = function () { stop(); go(0); };
  $('prevBtn').onclick = function () { stop(); go(S.i - 1); };
  $('nextBtn').onclick = function () { stop(); go(S.i + 1); };
  $('lastBtn').onclick = function () { stop(); go(S.run.events.length - 1); };
  $('playBtn').onclick = play;

  $('randBtn').onclick = function () {
    var z = typedSize();
    S.seed = (S.seed * 7 + 13) % 100000;
    S.custom = randomGrid(z.rows, z.cols, z.dens, S.seed);
    S.mapKey = 'custom'; $('mapSel').value = 'custom'; S.cell = -1; rebuild(false);
  };
  $('emptyBtn').onclick = function () {
    var z = typedSize();
    S.custom = R.makeGrid(z.rows, z.cols, [], [0, 0], [z.rows - 1, z.cols - 1]);
    S.mapKey = 'custom'; $('mapSel').value = 'custom'; S.cell = -1; rebuild(false);
    $('toolSel').value = 'wall';
  };
  ['rowsIn', 'colsIn', 'densIn'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') $('randBtn').onclick(); });
  });

  /* Clicking the board. "shows its history" selects the cell. The editing tools
     turn whatever map is showing into a Custom one; walls can be dragged, and
     the run is recomputed once, when the mouse comes up. */
  var paint = null;
  function cellAt(e) { var c = e.target.dataset && e.target.dataset.cell; return c === undefined ? -1 : +c; }
  function editable() {
    if (S.mapKey !== 'custom' || S.custom !== S.grid) { S.custom = cloneGrid(S.grid); S.mapKey = 'custom'; $('mapSel').value = 'custom'; }
    S.grid = S.custom;
  }
  function paintCell(c) {
    if (c < 0 || c === S.grid.start || c === S.grid.goal || S.grid.wall[c] === paint.to) return;
    S.grid.wall[c] = paint.to;
    paint.dirty = true;
    drawBoard(S.run.events[S.i]);
  }
  function showDrop(c) {
    var svg = $('board'), old = svg.querySelector('.drop');
    if (old) old.remove();
    if (c < 0) return;
    var cs = +svg.getAttribute('width') / S.grid.cols, p = rc(c);
    var bad = c === (S.drag.which === 'start' ? S.grid.goal : S.grid.start);
    var r = el('rect', { 'class': 'drop', x: p[1] * cs + 1, y: p[0] * cs + 1, width: cs - 2, height: cs - 2,
      fill: S.drag.which === 'start' ? '#007a33' : '#b00000', 'fill-opacity': bad ? 0.1 : 0.35,
      stroke: '#000', 'stroke-dasharray': '3 2', 'pointer-events': 'none' });
    svg.appendChild(r);
    $('animLine').textContent = bad ? 'Start and goal cannot share a cell.'
      : 'Drop to put the ' + S.drag.which + ' at ' + name(c) + (S.grid.wall[c] ? ' (the wall there is removed)' : '') + '.';
  }
  $('board').addEventListener('mousedown', function (e) {
    var c = cellAt(e), tool = $('toolSel').value;
    if (c < 0) return;
    e.preventDefault();
    if ((c === S.grid.start || c === S.grid.goal) && (tool === 'inspect' || tool === 'wall')) {
      S.drag = { which: c === S.grid.start ? 'start' : 'goal', from: c, to: c };
      showDrop(c);
      return;
    }
    if (tool === 'inspect') { S.cell = c; draw(); return; }
    editable();
    if (tool === 'wall') { paint = { to: S.grid.wall[c] ? 0 : 1, dirty: false }; paintCell(c); return; }
    var other = tool === 'start' ? S.grid.goal : S.grid.start;
    if (c === other) return;
    S.grid.wall[c] = 0;
    S.grid[tool] = c;
    S.cell = c;
    rebuild(false);
  });
  $('board').addEventListener('mouseover', function (e) {
    if (S.drag) { var c = cellAt(e); if (c >= 0) { S.drag.to = c; showDrop(c); } return; }
    if (paint) paintCell(cellAt(e));
  });
  document.addEventListener('mouseup', function () {
    if (S.drag) {
      var d = S.drag, other = d.which === 'start' ? S.grid.goal : S.grid.start;
      S.drag = null;
      showDrop(-1);
      if (d.to === d.from) { S.cell = d.from; draw(); return; }      // a click, not a drag
      if (d.to === other) { draw(); return; }
      editable();
      S.grid.wall[d.to] = 0;
      S.grid[d.which] = d.to;
      S.cell = d.to;
      rebuild(false);
      return;
    }
    if (!paint) return;
    var dirty = paint.dirty;
    paint = null;
    if (dirty) rebuild(false);
  });
  ['updTable', 'cellTable', 'perfTable'].forEach(function (id) {
    $(id).addEventListener('click', function (e) {
      var tr = e.target.closest('tr');
      if (!tr) return;
      if (tr.dataset.cell !== undefined) { S.cell = +tr.dataset.cell; draw(); }
      else if (id === 'cellTable' && tr.dataset.key !== undefined) { stop(); go(+tr.dataset.key); }
      else if (id === 'perfTable' && tr.dataset.key) {
        var p = tr.dataset.key.split('|');
        S.method = p[0]; $('methodSel').value = p[0]; $('laSel').disabled = p[0] === 'astar';
        if (p[0] !== 'astar') { S.lookahead = p[1] === 'Infinity' ? INF : +p[1]; $('laSel').value = p[1]; }
        rebuild(true);
      }
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    if ($('page-inspector').hidden) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { stop(); go(S.i + 1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { stop(); go(S.i - 1); e.preventDefault(); }
    else if (e.key === ' ') { play(); e.preventDefault(); }
  });

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (!$('page-inspector').hidden) drawBoard(S.run.events[S.i]); }, 80);
  });
  window.RTAAInspector = {
    redraw: function () { drawBoard(S.run.events[S.i]); },
    // a maze from a benchmark run, replayed under the paper's settings
    openMaze: function (grid, method, lookahead, ties, tieSeed) {
      setTies(ties || 'fixed'); S.tieSeed = tieSeed === undefined ? 1 : tieSeed;
      S.custom = { rows: grid.rows, cols: grid.cols, wall: Uint8Array.from(grid.wall), start: grid.start, goal: grid.goal };
      S.mapKey = 'custom'; $('mapSel').value = 'custom';
      S.method = method; $('methodSel').value = method; $('laSel').disabled = method === 'astar';
      if (method !== 'astar') {
        var v = lookahead === INF ? 'Infinity' : String(lookahead);
        if (!$('laSel').querySelector('option[value="' + v + '"]')) {
          var o = document.createElement('option'); o.value = v; o.textContent = v; $('laSel').appendChild(o);
        }
        $('laSel').value = v; S.lookahead = lookahead;
      }
      S.moves = 4; $('movesSel').value = '4';
      S.sense = 1; $('senseSel').value = '1';
      S.cell = -1;
      rebuild(false);
    }
  };

  setTies(S.mapKey === 'paper' ? 'fixed' : 'random');
  rebuild(false);
})();
