/* The race: controls, the shared clock, the track, and one lane per planner.

   Every lane is a recorded run (engine.js). A tick of the shared clock buys
   every robot the same amount of work; the lane shows the last event its
   robot had reached by then. Nothing is computed per frame except "which
   event is that" (a binary search) and replaying the writes to get there. */

(function () {
'use strict';

var E = window.Replan, F = E.F, STV = E.STV, ALGOS = E.ALGOS, INF = E.INF;
var tex = window.Tex.tex;
var SPEEDS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];
var CLOCK_NAME = { EM: 'expansions + steps', EXP: 'expansions', QOP: 'queue operations', MOV: 'steps' };

var S = {
  algos: ['fwd', 'dstar'], ties: 'smallg', preset: 'demo', n: 21, sense: 1, seed: 1,
  clock: 'EM', t: 0, maxT: 0, playing: false, speed: 2, view: 'search', nums: true,
  edits: {}, world: null, tr: {}, pl: {}, idx: {}
};
var lanes = {}, trackRows = {}, cursorEl = null;
var dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function rcOf(w, s) { return '(' + ((s / w.cols) | 0) + ',' + (s % w.cols) + ')'; }
function v(x) { return x === INF ? '∞' : String(x); }
function tv(x) { return x === INF ? '\\infty' : String(x); }
function hexA(hex, a) {
  var n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
}
function idxAt(a, t) { return E.locate(S.tr[a].A[S.clock], t); }

/* ------------------------------------------------------------ runs */

function compute() {
  var w = E.makeWorld(S.preset, S.n, S.seed, S.sense === 'inf' ? INF : +S.sense);
  Object.keys(S.edits).forEach(function (k) {
    var c = +k;
    if (c !== w.start && c !== w.goal && c < w.truth.length) w.truth[c] = S.edits[k];
  });
  S.world = w;
  S.tr = {}; S.pl = {};
  E.ORDER.forEach(function (a) {
    S.tr[a] = E.run(w, a, { ties: S.ties });
    S.pl[a] = new E.Player(S.tr[a]);
    var heat = S.tr[a].final[F.HEAT], m = 1;
    for (var i = 0; i < heat.length; i++) if (heat[i] > m) m = heat[i];
    S.tr[a].heatMax = m;
  });
  setMaxT();
  $('seedLabel').textContent = (S.preset === 'doorNear' || S.preset === 'doorFar' ? '' : 'map #' + S.seed) +
    (Object.keys(S.edits).length ? ' · ' + Object.keys(S.edits).length + ' cell(s) changed by you' : '');
}

function setMaxT() {
  S.maxT = 0;
  S.algos.forEach(function (a) { var A = S.tr[a].A[S.clock]; S.maxT = Math.max(S.maxT, A[A.length - 1]); });
  if (S.t > S.maxT) S.t = S.maxT;
  $('scrub').max = S.maxT;
}

function rebuild(keepT) {
  var frac = S.maxT ? S.t / S.maxT : 0;
  compute();
  S.t = keepT ? Math.round(frac * S.maxT) : 0;
  buildTrack(); buildLanes();
  if (window.Charts) window.Charts.build(S);
  render();
}

/* ------------------------------------------------------------ controls */

function buildControls() {
  var pick = $('algoPicker');
  pick.innerHTML = E.ORDER.map(function (a) {
    return '<span class="chip' + (S.algos.indexOf(a) >= 0 ? ' on' : '') + '" data-a="' + a + '" style="--c:' + ALGOS[a].color + '"><i></i>' +
      ALGOS[a].name + ' <span class="o">' + ALGOS[a].dir + '</span></span>';
  }).join('');
  pick.onclick = function (e) {
    var ch = e.target.closest('.chip'); if (!ch) return;
    var a = ch.dataset.a, k = S.algos.indexOf(a);
    if (k >= 0 && S.algos.length > 1) S.algos.splice(k, 1); else if (k < 0) S.algos.push(a);
    S.algos.sort(function (x, y) { return E.ORDER.indexOf(x) - E.ORDER.indexOf(y); });
    buildControls(); setMaxT(); buildTrack(); buildLanes();
    if (window.Charts) window.Charts.build(S);
    render();
  };
  var pre = $('preset');
  if (!pre.options.length) pre.innerHTML = E.PRESET_ORDER.map(function (p) { return '<option value="' + p + '">' + E.PRESETS[p].label + '</option>'; }).join('');
  pre.value = S.preset; $('nSel').value = String(S.n); $('senseSel').value = String(S.sense);
  $('clock').value = S.clock;
  // the demo is one fixed 11 x 11 map: size, new map and map number do not apply
  var fixed = S.preset === 'demo';
  [$('nSel').parentNode, $('newMap'), $('seedLabel')].forEach(function (el) { el.style.display = fixed ? 'none' : ''; });
}

function wire() {
  $('preset').onchange = function () { S.preset = this.value; S.edits = {}; buildControls(); rebuild(false); };
  $('nSel').onchange = function () { S.n = +this.value; S.edits = {}; rebuild(false); };
  $('senseSel').onchange = function () { S.sense = this.value; rebuild(false); };
  $('newMap').onclick = function () { S.seed++; S.edits = {}; rebuild(false); };
  $('clock').onchange = function () {
    var a = S.algos[0], i = idxAt(a, S.t);
    S.clock = this.value; setMaxT();
    S.t = S.tr[a].A[S.clock][i];
    buildTrack();
    if (window.Charts) window.Charts.build(S);
    render();
  };
  $('scrub').oninput = function () { stop(); S.t = +this.value; render(); };
  $('playBtn').onclick = function () { if (S.playing) stop(); else play(); };
  $('stepBtn').onclick = function () { stop(); step(1); };
  $('backBtn').onclick = function () { stop(); step(-1); };
  $('firstBtn').onclick = function () { stop(); S.t = 0; render(); };
  $('lastBtn').onclick = function () { stop(); S.t = S.maxT; render(); };
  $('speed').oninput = function () { S.speed = +this.value; speedLabel(); };
  $('numsChk').onchange = function () { S.nums = this.checked; render(); };
  $('viewSeg').onclick = function (e) {
    var b = e.target.closest('button'); if (!b) return;
    S.view = b.dataset.v;
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
    render();
  };
  document.querySelector('.tabs').onclick = function (e) {
    var b = e.target.closest('button'); if (!b) return;
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
    ['race', 'graphs', 'cases', 'growth'].forEach(function (t) { $('page-' + t).hidden = t !== b.dataset.tab; });
    if (b.dataset.tab === 'graphs' && window.Charts) { window.Charts.build(S); render(); }
    if (b.dataset.tab === 'cases' && window.Cases) window.Cases.showCases();
    if (b.dataset.tab === 'growth' && window.Cases) window.Cases.showGrowth();
  };
  document.addEventListener('keydown', function (e) {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
    if (e.key === ' ') { e.preventDefault(); if (S.playing) stop(); else play(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stop(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stop(); step(-1); }
    else if (e.key === 'Home') { stop(); S.t = 0; render(); }
    else if (e.key === 'End') { stop(); S.t = S.maxT; render(); }
  });
  var resizeT = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { buildLanes(); if (window.Charts) window.Charts.build(S); render(); }, 150);
  });
  speedLabel();
}

function speedLabel() { $('speedLabel').textContent = SPEEDS[S.speed - 1] + '/s'; }

var raf = 0, lastTs = 0, acc = 0;
function play() {
  if (S.t >= S.maxT) S.t = 0;
  S.playing = true; $('playBtn').textContent = 'Pause';
  lastTs = 0; acc = 0;
  raf = requestAnimationFrame(frame);
}
function stop() {
  S.playing = false; $('playBtn').textContent = 'Play';
  cancelAnimationFrame(raf);
}
function frame(ts) {
  if (!S.playing) return;
  if (lastTs) acc += (ts - lastTs) / 1000 * SPEEDS[S.speed - 1];
  lastTs = ts;
  var k = Math.floor(acc);
  if (k > 0) {
    acc -= k;
    S.t = Math.min(S.maxT, S.t + k);
    render();
    if (S.t >= S.maxT) { stop(); return; }
  }
  raf = requestAnimationFrame(frame);
}
function step(d) { S.t = Math.max(0, Math.min(S.maxT, S.t + d)); render(); }

/* ------------------------------------------------------------ track */

function buildTrack() {
  var box = $('track');
  trackRows = {};
  var html = '<div class="refs"><div class="cursorLine" id="trackCursor"></div></div>';
  S.algos.forEach(function (a) {
    var tr = S.tr[a], C = tr.A[S.clock], end = C[C.length - 1], c = ALGOS[a].color;
    var ticks = tr.searches.map(function (s) {
      return '<div class="tick" style="left:' + (100 * C[s.ev] / (S.maxT || 1)) + '%"></div>';
    }).join('');
    html += '<div class="trow" data-a="' + a + '" style="--c:' + c + '"><span class="nm">' + ALGOS[a].short + '</span>' +
      '<div class="bar"><div class="ghost" style="width:' + (100 * end / (S.maxT || 1)) + '%"></div><div class="fill"></div>' + ticks +
      '<div class="flag" style="left:' + (100 * end / (S.maxT || 1)) + '%"></div></div><span class="val"></span></div>';
  });
  box.innerHTML = html;
  cursorEl = $('trackCursor');
  S.algos.forEach(function (a) {
    var row = box.querySelector('.trow[data-a="' + a + '"]');
    trackRows[a] = { row: row, fill: row.querySelector('.fill'), val: row.querySelector('.val') };
  });
  box.onclick = function (e) {
    var bar = box.querySelector('.bar'); if (!bar) return;
    var r = bar.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
    if (x < 0 || x > 1) return;
    stop(); S.t = Math.round(x * S.maxT); render();
  };
}

function updateTrack() {
  S.algos.forEach(function (a) {
    var tr = S.tr[a], A = tr.A, i = S.idx[a], C = A[S.clock], end = C[C.length - 1], T = trackRows[a];
    T.fill.style.width = (100 * Math.min(S.t, end) / (S.maxT || 1)) + '%';
    var done = i === tr.ev.length - 1;
    T.row.classList.toggle('done', done);
    T.val.innerHTML = '<b>' + A.EXP[i] + '</b> exp · ' + A.MOV[i] + '/' + tr.total.moves + ' steps · ' +
      (A.SRCH[i] + 1) + ' search' + (A.SRCH[i] ? 'es' : '') + (done ? (tr.status === 'goal' ? ' · <b>at goal</b>' : ' · no route') : '');
  });
  if (cursorEl) cursorEl.style.left = (100 * S.t / (S.maxT || 1)) + '%';
}

/* ------------------------------------------------------------ lanes */

var DESC = {
  fwd: 'searches from the robot to the goal, from scratch each time',
  dstar: 'searches from the goal to the robot, then repairs that search'
};

function buildLanes() {
  var box = $('lanes');
  box.innerHTML = '';
  lanes = {};
  S.algos.forEach(function (a) {
    var el = document.createElement('section');
    el.className = 'panel lane';
    el.style.setProperty('--c', ALGOS[a].color);
    el.innerHTML = '<div class="laneHead"><h2>' + ALGOS[a].name + '</h2><span class="dir">' + DESC[a] + '</span><span class="badge"></span></div>' +
      '<div class="stats"></div><div class="stage"><canvas></canvas><div class="pop"></div></div><div class="laneFoot"></div>';
    box.appendChild(el);
    var L = { el: el, a: a, canvas: el.querySelector('canvas'), pop: el.querySelector('.pop'), stats: el.querySelector('.stats'),
              foot: el.querySelector('.laneFoot'), badge: el.querySelector('.badge'), lastI: -2 };
    L.ctx = L.canvas.getContext('2d');
    lanes[a] = L;
    L.canvas.addEventListener('click', function (e) { toggleWall(L, e); });
  });
  // size them once they are all in the grid: a lane alone in its row is wider
  S.algos.forEach(function (a) { sizeLane(lanes[a]); });
}

function sizeLane(L) {
  var w = S.world, avail = Math.max(160, L.el.clientWidth - 26);
  L.cs = Math.max(5, Math.min(34, Math.floor(Math.min(avail, 560) / w.cols)));
  var W = L.cs * w.cols, H = L.cs * w.rows;
  L.canvas.style.width = W + 'px'; L.canvas.style.height = H + 'px';
  L.canvas.width = W * dpr; L.canvas.height = H * dpr;
}

function toggleWall(L, e) {
  var w = S.world, r = L.canvas.getBoundingClientRect();
  var c = Math.floor((e.clientX - r.left) / L.cs), row = Math.floor((e.clientY - r.top) / L.cs);
  if (c < 0 || row < 0 || c >= w.cols || row >= w.rows) return;
  var s = row * w.cols + c;
  if (s === w.start || s === w.goal) return;
  var base = E.makeWorld(S.preset, S.n, S.seed, 1).truth[s];
  var now = S.edits[s] !== undefined ? S.edits[s] : base;
  if (1 - now === base) delete S.edits[s]; else S.edits[s] = 1 - now;
  stop();
  rebuild(true);
}

var patterns = null;
function makePatterns(ctx) {
  function pat(bg, fg) {
    var c = document.createElement('canvas'); c.width = c.height = 6;
    var x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, 6, 6);
    x.strokeStyle = fg; x.lineWidth = 1.3;
    x.beginPath(); x.moveTo(-1, 7); x.lineTo(7, -1); x.moveTo(5, 7); x.lineTo(7, 5); x.moveTo(-1, 1); x.lineTo(1, -1); x.stroke();
    return ctx.createPattern(c, 'repeat');
  }
  return { unseen: pat('#F1F1EE', '#C2C4C5'), wrong: pat('#3B3D3F', '#FFFFFF') };
}

function drawBoard(L, i) {
  var a = L.a, tr = S.tr[a], A = tr.A, St = S.pl[a].S, w = tr.world, cols = w.cols, rows = w.rows, cs = L.cs, ctx = L.ctx;
  var col = ALGOS[a].color, isD = a === 'dstar', heat = S.view === 'heat';
  if (!patterns) patterns = makePatterns(ctx);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cols * cs, rows * cs);
  var Gv = St[F.G], Rv = St[F.RHS], Stv = St[F.ST], Bel = St[F.BEL], Tru = St[F.TRUTH], Seen = St[F.SEEN], Heat = St[F.HEAT];
  var closedFill = hexA(col, 0.36), openFill = hexA(col, 0.10), keptFill = hexA(col, 0.13);

  for (var s = 0; s < rows * cols; s++) {
    var x = (s % cols) * cs, y = ((s / cols) | 0) * cs;
    if (Bel[s] && Tru[s]) { ctx.fillStyle = '#3B3D3F'; ctx.fillRect(x, y, cs, cs); continue; }
    if (Bel[s]) { ctx.fillStyle = patterns.wrong; ctx.fillRect(x, y, cs, cs); continue; }
    if (Tru[s]) { ctx.fillStyle = patterns.unseen; ctx.fillRect(x, y, cs, cs); continue; }
    ctx.fillStyle = Seen[s] ? '#FFFFFF' : '#ECECE8';
    ctx.fillRect(x, y, cs, cs);
    if (heat) {
      if (Heat[s]) { ctx.fillStyle = hexA(col, 0.12 + 0.8 * Heat[s] / tr.heatMax); ctx.fillRect(x, y, cs, cs); }
      continue;
    }
    var st = Stv[s];
    if (st === STV.CLOSED) { ctx.fillStyle = closedFill; ctx.fillRect(x, y, cs, cs); }
    else if (isD && Gv[s] < INF) { ctx.fillStyle = keptFill; ctx.fillRect(x, y, cs, cs); }
    else if (!isD && Heat[s] && st !== STV.OPEN) { ctx.fillStyle = '#EEEEEA'; ctx.fillRect(x, y, cs, cs); }
    if (st === STV.OPEN) {
      var under = isD && Gv[s] < Rv[s];
      ctx.fillStyle = openFill; ctx.fillRect(x, y, cs, cs);
      ctx.strokeStyle = under ? '#C77C00' : col; ctx.lineWidth = cs >= 12 ? 1.6 : 1;
      if (under) ctx.setLineDash([3, 2]);
      ctx.strokeRect(x + 1, y + 1, cs - 2, cs - 2);
      ctx.setLineDash([]);
    }
  }
  if (cs >= 8) {
    ctx.strokeStyle = 'rgba(0,0,0,.06)'; ctx.lineWidth = 1; ctx.beginPath();
    for (var r = 0; r <= rows; r++) { ctx.moveTo(0, r * cs + 0.5); ctx.lineTo(cols * cs, r * cs + 0.5); }
    for (var c = 0; c <= cols; c++) { ctx.moveTo(c * cs + 0.5, 0); ctx.lineTo(c * cs + 0.5, rows * cs); }
    ctx.stroke();
  }

  // numbers: g top-left; f (A*) or rhs (D* Lite) top-right
  if (S.nums && cs >= 20 && !heat) {
    var target = w.goal;
    ctx.font = (cs >= 28 ? 9 : 8) + 'px ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'top';
    for (s = 0; s < rows * cols; s++) {
      if (Bel[s] || Tru[s]) continue;
      var gx = Gv[s], show = isD ? (gx < INF || Rv[s] < INF) : (Stv[s] !== STV.NONE);
      if (!show) continue;
      x = (s % cols) * cs; y = ((s / cols) | 0) * cs;
      ctx.fillStyle = '#1B1B1B'; ctx.textAlign = 'left';
      ctx.fillText(v(gx), x + 2, y + 2);
      ctx.textAlign = 'right';
      if (isD) { ctx.fillStyle = Rv[s] !== gx ? '#A15F00' : '#8A8C8D'; ctx.fillText(v(Rv[s]), x + cs - 2, y + 2); }
      else if (gx < INF) { ctx.fillStyle = '#6E7071'; ctx.fillText(String(gx + E.manhattan(cols, s, target)), x + cs - 2, y + 2); }
    }
  }

  function centre(s) { return [(s % cols + 0.5) * cs, (((s / cols) | 0) + 0.5) * cs]; }
  function poly(cells, colr, wdt, dash) {
    if (!cells || cells.length < 2) return;
    ctx.strokeStyle = colr; ctx.lineWidth = wdt; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    cells.forEach(function (s2, k) { var p = centre(s2); if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.stroke(); ctx.setLineDash([]);
  }
  // trail
  var trail = [w.start];
  for (var m = 0; m < A.MOV[i]; m++) trail.push(tr.moves[m].to);
  poly(trail, 'rgba(27,27,27,.55)', Math.max(1.5, cs * 0.12), [2, 3]);
  // planned route, from the robot on
  var robot = A.ROB[i], pIdx = A.PATH[i];
  if (pIdx >= 0 && tr.paths[pIdx].cells) {
    var cells = tr.paths[pIdx].cells, k0 = cells.indexOf(robot);
    if (k0 >= 0) poly(cells.slice(k0), col, Math.max(2, cs * 0.2));
  }
  // goal and robot
  var g = centre(w.goal);
  ctx.strokeStyle = '#2E7D32'; ctx.lineWidth = Math.max(2, cs * 0.14);
  ctx.strokeRect(g[0] - cs * 0.38, g[1] - cs * 0.38, cs * 0.76, cs * 0.76);
  var rp = centre(robot);
  ctx.fillStyle = '#1B1B1B'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, cs * 0.08);
  ctx.beginPath(); ctx.arc(rp[0], rp[1], Math.max(3, cs * 0.32), 0, 7); ctx.fill(); ctx.stroke();

  // what this event touched
  var ev = tr.ev[i], focus = [], ring = [];
  if (ev.k === 'expand' || ev.k === 'rekey') { focus.push(ev.u); (ev.nb || []).forEach(function (q) { ring.push(q[0]); }); }
  else if (ev.k === 'sense') ev.changes.forEach(function (q) { focus.push(q.c); });
  else if (ev.k === 'world') focus.push(ev.cell);
  else if (ev.k === 'search' && tr.searches[ev.n]) tr.searches[ev.n].cells.forEach(function (q) { focus.push(q); });
  else if (ev.k === 'seed') ev.cells.forEach(function (q) { ring.push(q); });
  ctx.lineWidth = 1.2; ctx.strokeStyle = '#1B1B1B';
  ring.forEach(function (s2) { var p = centre(s2); ctx.strokeRect(p[0] - cs / 2 + 2.5, p[1] - cs / 2 + 2.5, cs - 5, cs - 5); });
  ctx.lineWidth = Math.max(2, cs * 0.12); ctx.strokeStyle = ev.k === 'expand' || ev.k === 'rekey' ? '#1B1B1B' : '#C77C00';
  focus.forEach(function (s2) { var p = centre(s2); ctx.strokeRect(p[0] - cs / 2 + 1, p[1] - cs / 2 + 1, cs - 2, cs - 2); });
  return focus[0] !== undefined ? focus[0] : robot;
}

/* ------------------------------------------------------------ words */

function describe(a, i) {
  var tr = S.tr[a], w = tr.world, ev = tr.ev[i], A = tr.A, P = function (s) { return rcOf(w, s); };
  var out = { main: '', sub: '', tags: [] };
  var walls = 0, gone = 0;
  switch (ev.k) {
    case 'start':
      out.main = 'Start at ' + P(ev.at) + ', goal at ' + P(w.goal) + '.';
      out.sub = w.sense === INF ? 'It sees the whole map.' : 'It sees ' + w.sense + ' cell' + (w.sense > 1 ? 's' : '') + ' around it.';
      break;
    case 'sense':
      ev.changes.forEach(function (q) { if (q.to) walls++; else gone++; });
      out.main = 'Sees ' + (walls ? walls + ' wall' + (walls > 1 ? 's' : '') + ' its map lacked' : '') + (walls && gone ? ', and ' : '') +
        (gone ? gone + ' wall' + (gone > 1 ? 's' : '') + ' that are not there' : '') + '.';
      out.sub = 'Its map now matches the world around it.';
      break;
    case 'world':
      out.main = 'The door at ' + P(ev.cell) + (ev.wall ? ' shuts.' : ' opens.');
      out.sub = 'The robot is told at once.';
      out.tags.push(['retract', 'the world changed']);
      break;
    case 'search':
      var sr = tr.searches[ev.n];
      if (ev.reason === 'first') out.main = 'Search 1: ' + (a === 'fwd' ? 'from the robot to the goal.' : 'from the goal back to the robot.');
      else if (a === 'dstar') {
        out.main = 'Repair ' + (ev.n + 1) + ': the map changed at ' + sr.changed + ' cell' + (sr.changed > 1 ? 's' : '') + '.';
        out.sub = 'Keeps every g and rhs; k_m grows by h(s_last, s_start) = ' + ev.add + '.';
      } else if (ev.reason === 'blocked') {
        out.main = 'Search ' + (ev.n + 1) + ': the wall at ' + P(ev.at) + ' blocks the route.';
        out.sub = 'Everything from the last search is thrown away.';
      } else {
        out.main = 'Search ' + (ev.n + 1) + ': a wall turned out not to be there.';
        out.sub = 'A shorter route may exist. Everything from the last search is thrown away.';
      }
      break;
    case 'keep':
      out.main = 'New wall' + (ev.n > 1 ? 's' : '') + ', none on the route: no search.';
      out.sub = 'Costs only went up, and not on this route, so it is still a shortest one.';
      break;
    case 'seed':
      var q = 0; ev.nb.forEach(function (x) { if (x[3] === 'ins' || x[3] === 'upd') q++; });
      out.main = ev.cells.length === 1 && ev.cells[0] === w.goal ? 'rhs(goal) = 0: the goal is queued.' :
        'Re-evaluate the ' + ev.cells.length + ' cells next to the change.';
      if (ev.cells.length > 1) out.sub = q + ' now inconsistent and queued; the rest of the map is untouched.';
      break;
    case 'expand':
      if (a === 'dstar') {
        if (ev.kind === 'over') {
          out.main = 'Expand ' + P(ev.u) + ': g ' + v(ev.gOld) + ' → ' + v(ev.g) + ' (= rhs).';
          out.sub = 'Overconsistent: a better value was waiting. ' + ev.nb.length + ' neighbour' + (ev.nb.length === 1 ? '' : 's') + ' re-evaluated.';
        } else {
          out.main = 'Expand ' + P(ev.u) + ': g ' + v(ev.gOld) + ' → ∞.';
          out.sub = 'Underconsistent: g = ' + v(ev.gOld) + ' < rhs = ' + v(ev.rhs) + ': no neighbour supports its old value any more. It and its neighbours are re-evaluated.';
        }
      } else {
        var opened = 0, better = 0;
        ev.nb.forEach(function (x) { if (x[1]) better++; else opened++; });
        out.main = 'Expand ' + P(ev.u) + ': g = ' + ev.g + ', h = ' + ev.h + ', f = ' + (ev.g + ev.h) + '.';
        out.sub = ev.u === ev.target ? 'That is the ' + (a === 'fwd' ? 'goal' : 'robot') + ': the search is done.' :
          (opened || better ? (opened ? opened + ' cell' + (opened === 1 ? '' : 's') + ' opened' : '') + (opened && better ? ', ' : '') + (better ? better + ' improved' : '') + '.' : 'No neighbour gets a better g from it.');
      }
      var cat = { first: ['first', 'first time'], same: ['same', 'repeat, same value as before'], changed: ['changed', 'repeat, new value'], retract: ['retract', 'retraction'] }[ev.cat];
      out.tags.push(cat);
      break;
    case 'rekey':
      out.main = P(ev.u) + ' came off with an old key [' + ev.old.join('; ') + '].';
      out.sub = 'k_m grew since it was queued; its key is now [' + ev.key.join('; ') + ']. Put back, not expanded.';
      out.tags.push(['changed', 'rekey']);
      break;
    case 'path':
      out.main = ev.cells ? 'Route: ' + ev.cost + ' step' + (ev.cost === 1 ? '' : 's') + ' on the map it believes.' : 'No route on the map it believes.';
      var si2 = tr.searches[A.SRCH[i]];
      if (si2 && si2.exp !== undefined) out.sub = 'This search: ' + si2.exp + ' expansion' + (si2.exp === 1 ? '' : 's') + ' (' + si2.rep + ' repeat' + (si2.rep === 1 ? '' : 's') + ').';
      break;
    case 'move':
      out.main = 'Step ' + A.MOV[i] + ' → ' + P(ev.to) + '.';
      break;
    case 'goal':
      out.main = 'At the goal after ' + tr.total.moves + ' steps.';
      out.sub = 'Shortest with the true map: ' + tr.opt0 + '. Work: ' + tr.total.exp + ' expansions in ' + tr.total.searches + ' search' + (tr.total.searches > 1 ? 'es' : '') + '.';
      break;
    case 'fail':
      out.main = 'No route to the goal.';
      break;
  }
  return out;
}

// the arithmetic behind the current event, typeset
function why(a, i) {
  var tr = S.tr[a], w = tr.world, ev = tr.ev[i], St = S.pl[a].S, nb = E.neighbourTable(w.rows, w.cols), A = tr.A;
  var head = '', f = [];
  if (ev.k === 'expand' && a !== 'dstar') {
    head = 'Why this cell';
    var dr = Math.abs(((ev.u / w.cols) | 0) - ((ev.target / w.cols) | 0)), dc = Math.abs(ev.u % w.cols - ev.target % w.cols);
    f.push('h(u) = |\\Delta r| + |\\Delta c| = ' + dr + ' + ' + dc + ' = ' + ev.h);
    f.push('f(u) = g(u) + h(u) = ' + ev.g + ' + ' + ev.h + ' = ' + (ev.g + ev.h));
    return wrap(head, f, 'the cell with the smallest f on the open list; ties go to the smaller g (the same rule D* Lite uses), then first in');
  }
  if (ev.k === 'expand') {
    head = 'Why this cell';
    // before this expansion: over means rhs < g, under means g < rhs
    var rhsB = ev.kind === 'over' ? ev.g : ev.rhs, m = Math.min(ev.gOld, rhsB);
    f.push('m = \\min(g(u), \\mathrm{rhs}(u)) = \\min(' + tv(ev.gOld) + ', ' + tv(rhsB) + ') = ' + tv(m));
    f.push('\\mathrm{key}(u) = [m + h + k_m;\\ m] = [' + tv(m) + ' + ' + ev.h + ' + ' + ev.km + ';\\ ' + tv(m) + '] = [' + tv(ev.key[0]) + ';\\ ' + tv(ev.key[1]) + ']');
    if (ev.kind === 'over') f.push('g(u) = ' + tv(ev.gOld) + ' > \\mathrm{rhs}(u) = ' + tv(ev.g) + '\\;\\Rightarrow\\; g(u) \\coloneq ' + tv(ev.g));
    else f.push('g(u) = ' + tv(ev.gOld) + ' < \\mathrm{rhs}(u) = ' + tv(ev.rhs) + '\\;\\Rightarrow\\; g(u) \\coloneq \\infty');
    var first = null;
    for (var k = 0; k < ev.nb.length; k++) if (ev.nb[k][0] !== ev.u && ev.nb[k][1] !== ev.nb[k][2]) { first = ev.nb[k]; break; }
    if (first) {
      var s = first[0], terms = [];
      for (var d = 0; d < 4; d++) {
        var t = nb[s * 4 + d];
        if (t < 0) continue;
        terms.push(St[F.BEL][s] || St[F.BEL][t] ? '\\infty' : '1 + ' + tv(St[F.G][t]));
      }
      f.push('\\mathrm{rhs}' + rcOf(w, s) + ' = \\min(' + terms.join(',\\ ') + ') = ' + tv(first[2]));
    }
    return wrap(head, f, 'h = h(s_start, u), the Manhattan distance to the robot. D* Lite expands the smallest key: its first part is f, its second breaks ties toward the smaller g. A neighbour\u2019s rhs is the min over its own neighbours of c + g.');
  }
  if (ev.k === 'rekey') {
    return wrap('Why it was put back', ['k_{old} = [' + ev.old.join(';\\ ') + '] < \\mathrm{key}(u) = [' + ev.key.map(tv).join(';\\ ') + ']'],
      'the robot moved since this key was computed; k_m makes old keys lower bounds, so one that comes out too low is recomputed rather than trusted');
  }
  if (ev.k === 'search' && a === 'dstar' && ev.reason !== 'first') {
    return wrap('Why k_m changes', ['k_m \\coloneq k_m + h(s_{last}, s_{start}) = ' + ev.kmOld + ' + ' + ev.add + ' = ' + ev.km],
      'the robot moved, so the h(s_start, u) inside queued keys is out of date by up to ' + ev.add + '. Rather than recompute them all, D* Lite adds ' + ev.add + ' to every key it computes from now on, which keeps each queued key at or below its true key (checked: none was ever above)');
  }
  if (ev.k === 'move' && a === 'dstar') {
    var bestT = [];
    for (var d2 = 0; d2 < 4; d2++) {
      var t2 = nb[ev.from * 4 + d2];
      if (t2 >= 0) bestT.push(St[F.BEL][t2] ? '\\infty' : '1 + ' + tv(St[F.G][t2]));
    }
    return wrap('Why this step', ['s_{start} \\coloneq \\arg\\min_{s\'}(c(s_{start},s\') + g(s\'))', '\\min(' + bestT.join(',\\ ') + ') = ' + tv(1 + St[F.G][ev.to])],
      'no route is stored: the robot steps to the neighbour with the smallest 1 + g; along its route those g values are the true distances to the goal (checked after every repair)');
  }
  if (ev.k === 'move') return wrap('Why this step', [], 'the next cell of the route the last search returned');
  if (ev.k === 'path' && a === 'dstar' && ev.cells) {
    return wrap('The route', ['g(s_{start}) = ' + tv(ev.cost)], 'read off by stepping to the neighbour with the smallest 1 + g, from the robot to the goal');
  }
  var si = tr.searches[A.SRCH[i]];
  if (si && si.exp !== undefined && ev.k === 'path') {
    return wrap('This search', [], si.exp + ' expansions: ' + si.first + ' first time, ' + si.rep + ' repeat' + (a === 'dstar' ? '' : ' (' + si.same + ' with the same value as before)') + '.');
  }
  return wrap('', [], '');
}

function wrap(head, formulas, note) {
  if (!head && !note) return '';
  return '<span class="lbl2">' + esc(head) + '</span>' + formulas.map(function (x) { return '<span class="why">' + tex(x) + '</span>'; }).join('') +
    (note ? '<div>' + esc(note) + '</div>' : '');
}

/* ------------------------------------------------------------ render */

function laneStats(a, i) {
  var tr = S.tr[a], A = tr.A, si = tr.searches[A.SRCH[i]], thisS = si ? A.EXP[i] - si.exp0 : 0;
  var h = '<span class="k">expansions <b>' + A.EXP[i] + '</b></span>' +
    '<span>this search <b>' + thisS + '</b></span>' +
    '<span>repeats <b>' + A.REP[i] + '</b></span>' +
    '<span>' + (a === 'dstar' ? 'queue' : 'open list') + ' <b>' + A.OPEN[i] + '</b>' + (a === 'dstar' ? ' <span class="warn">(<b>' + A.UNDER[i] + '</b> under)</span>' : '') + '</span>';
  if (a === 'dstar') h += '<span>k<sub>m</sub> <b>' + A.KM[i] + '</b></span>';
  h += '<span>holding a value <b>' + A.MEM[i] + '</b></span><span>steps <b>' + A.MOV[i] + '</b></span>';
  return h;
}

function render() {
  S.algos.forEach(function (a) {
    var L = lanes[a]; if (!L) return;
    var i = idxAt(a, S.t), tr = S.tr[a];
    S.idx[a] = i;
    S.pl[a].seek(i);
    var focus = drawBoard(L, i);
    L.stats.innerHTML = laneStats(a, i);
    var ev = tr.ev[i], done = i === tr.ev.length - 1;
    L.badge.textContent = done ? (tr.status === 'goal' ? 'at goal' : 'no route') :
      (ev.k === 'expand' || ev.k === 'rekey' || ev.k === 'search' || ev.k === 'seed') ? 'searching' : 'walking';
    L.badge.classList.toggle('done', done);
    if (L.lastI !== i) {
      L.lastI = i;
      var d = describe(a, i);
      L.pop.innerHTML = esc(d.main) + (d.sub ? '<span class="ln2">' + esc(d.sub) + '</span>' : '') +
        (d.tags.length ? '<span class="tags">' + d.tags.map(function (t) { return '<span class="tag ' + t[0] + '">' + esc(t[1]) + '</span>'; }).join('') + '</span>' : '');
      L.foot.innerHTML = why(a, i);
      placePop(L, focus);
    }
  });
  updateTrack();
  $('scrub').value = S.t;
  $('tLabel').textContent = 't = ' + S.t + ' ' + CLOCK_NAME[S.clock];
  if (window.Charts) window.Charts.update(S);
}

function placePop(L, cell) {
  var w = S.world, cs = L.cs, c = cell % w.cols, r = (cell / w.cols) | 0;
  var cx = L.canvas.offsetLeft + (c + 0.5) * cs, top = L.canvas.offsetTop + r * cs;
  L.pop.classList.add('show');
  var ph = L.pop.offsetHeight, stageW = L.pop.parentNode.clientWidth, pw = L.pop.offsetWidth;
  var left = Math.max(pw / 2 + 2, Math.min(stageW - pw / 2 - 2, cx));
  L.pop.style.left = left + 'px';
  L.pop.style.setProperty('--ax', (50 + (cx - left) / pw * 100) + '%');
  var y = top - ph - 8;
  if (y < 0) y = top + cs + 8;
  L.pop.style.top = y + 'px';
}

/* ------------------------------------------------------------ start */

function load(o) {
  stop();
  if (o.preset) S.preset = o.preset;
  if (o.n) S.n = o.n;
  if (o.seed) S.seed = o.seed;
  if (o.sense !== undefined) S.sense = String(o.sense);
  if (o.ties) S.ties = o.ties;
  S.edits = {};
  buildControls();
  document.querySelector('.tabs button[data-tab="race"]').click();
  rebuild(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.Race = { S: S, load: load, idxAt: idxAt, rebuild: rebuild };
buildControls();
wire();
compute();
buildTrack(); buildLanes();
if (window.Charts) window.Charts.build(S);
render();
if (window.Cases) window.Cases.init();

})();
