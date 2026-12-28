/* Sorting Side by Side: the race page.

   One shared clock, t. Every algorithm's recorded trace (algos.js) is read at
   the same t: under "one comparison" each algorithm has made exactly t
   comparisons, so whoever is further along at the same t is doing less work
   per element sorted. A lane shows the event that contains its t-th unit of
   work plus any free events right after it (a swap is free on the comparison
   clock), so the popup reads "17 > 9 ? yes" and "swap" together.

   Rendering is a pure function of (trace, t): stepping back, scrubbing and
   play are all the same call. Bars are keyed by element id and glide between
   positions with a CSS transform transition, which is the whole animation. */

(function () {
'use strict';

var A = window.Sorts, SORTS = A.SORTS, ORDER = A.ORDER;
var SPEEDS = [1, 2, 3, 5, 8, 12, 20, 35, 60, 120];   // ticks per second
var NS = 'http://www.w3.org/2000/svg';

var S = {
  algos: ['bubble', 'merge', 'quick', 'heap'],
  preset: 'random', n: 16, seed: 11, custom: null,
  clock: 'cmp', t: 0, playing: false, speed: 4,
  values: [], tr: {}, maxT: 1, tab: 'race'
};
window.RaceState = S;

function $(id) { return document.getElementById(id); }

// the same one-line definitions as the "What these words mean" box, for hover tips
var TERMS = {
  pair: 'Pair: any two numbers in the array, near or far.',
  inversion: 'Inversion: a pair in the wrong order (the bigger number comes first). Sorted has 0.',
  known: 'Order known: pairs the algorithm has proven by comparing, directly or through a chain (3 < 7 and 7 < 9 means 3 < 9).',
  wasted: 'Wasted comparison: comparing a pair whose order was already known.'
};
window.TERMS = TERMS;
function term(text, key) { return '<span class="term" title="' + TERMS[key] + '">' + text + '</span>'; }
window.term = term;
function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function fmt(x, d) { return (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d); }
function log2(x) { return Math.log(x) / Math.LN2; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function ordinal(k) { return k + (k === 1 ? 'st' : k === 2 ? 'nd' : k === 3 ? 'rd' : 'th'); }

/* ------------------------------------------------------------ the traces */

function derive(tr) {
  // running totals the lane footers and charts read at any event
  var ev = tr.events, L = ev.length, i, red = 0, moves = 0, fix = 0, up = 0;
  tr.RED = new Int32Array(L); tr.MOVES = new Int32Array(L); tr.FIX = new Int32Array(L); tr.UP = new Int32Array(L);
  for (i = 0; i < L; i++) {
    var e = ev[i];
    if (e.k === 'cmp' && e.redundant) red++;
    if (e.dInv !== undefined) {
      moves++;
      if (e.dInv < 0) fix -= e.dInv; else up += e.dInv;
    }
    tr.RED[i] = red; tr.MOVES[i] = moves; tr.FIX[i] = fix; tr.UP[i] = up;
  }
  tr.maxRow = 0;
  tr.nodes.forEach(function (nd) { if (nd.d > tr.maxRow) tr.maxRow = nd.d; });
  return tr;
}

function total(tr) { var T = tr.T[S.clock]; return T.length ? T[T.length - 1] : 0; }

/* Which event a lane shows at tick t: the one holding its t-th unit of work,
   extended over the zero-cost events that follow it. -1 is the input. A lane
   reads as finished from the tick after its last unit, so its final
   comparison still gets a tick of its own. */
function locate(tr, t) {
  var T = tr.T[S.clock], L = T.length;
  if (t <= 0 || !L) return { e: -1, e0: -1, done: false };
  var tot = T[L - 1];
  if (t > tot) return { e: L - 1, e0: L - 1, done: true };
  var lo = 0, hi = L - 1;
  while (lo < hi) { var mid = (lo + hi) >> 1; if (T[mid] >= t) hi = mid; else lo = mid + 1; }
  var e0 = lo, e = lo;
  while (e + 1 < L && T[e + 1] === T[e]) e++;
  return { e: e, e0: e0, done: false };
}
window.RaceLocate = locate;

function rebuild(keepT) {
  var n = S.custom ? S.custom.length : S.n;
  S.values = S.custom ? S.custom.slice() : A.makeInput(S.preset, n, S.seed);
  S.tr = {};
  ORDER.forEach(function (name) { S.tr[name] = derive(A.trace(name, S.values)); });
  recomputeMax();
  if (!keepT) S.t = 0;
  buildTrack();
  buildLanes();
  if (window.Charts) window.Charts.build(S);
  render();
}

function recomputeMax() {
  S.maxT = 1;
  // +1: the tick on which the slowest algorithm shows as finished
  S.algos.forEach(function (a) { S.maxT = Math.max(S.maxT, total(S.tr[a]) + 1); });
  $('scrub').max = S.maxT;
}

/* ------------------------------------------------------------- controls */

function buildControls() {
  var pick = $('algoPicker');
  ORDER.forEach(function (name) {
    var a = SORTS[name];
    var c = el('span', 'chip', '<i></i>' + a.short + ' <span class="o">O(' + a.bigO.avg + ')</span>');
    c.style.setProperty('--c', a.color);
    c.dataset.algo = name;
    c.setAttribute('role', 'checkbox');
    c.tabIndex = 0;
    function toggle() {
      var i = S.algos.indexOf(name);
      if (i >= 0) { if (S.algos.length === 1) return; S.algos.splice(i, 1); }
      else S.algos.push(name);
      S.algos.sort(function (x, y) { return ORDER.indexOf(x) - ORDER.indexOf(y); });
      syncChips();
      recomputeMax();
      if (S.t > S.maxT) S.t = S.maxT;
      buildTrack(); buildLanes();
      if (window.Charts) window.Charts.build(S);
      render();
    }
    c.addEventListener('click', toggle);
    c.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
    pick.appendChild(c);
  });
  syncChips();

  A.PRESETS.forEach(function (p) {
    $('preset').appendChild(new Option(p.label, p.id));
    $('scalePreset').appendChild(new Option(p.label.toLowerCase(), p.id));
  });
  var grp = document.createElement('optgroup');
  grp.label = 'Best / worst cases';
  A.SPECIAL.forEach(function (p) { grp.appendChild(new Option(p.label, p.id)); });
  $('preset').appendChild(grp);
  $('preset').value = S.preset;
  $('preset').addEventListener('change', function () { S.preset = this.value; S.custom = null; $('custom').value = ''; rebuild(); });
  $('nSel').addEventListener('change', function () { S.n = +this.value; S.custom = null; $('custom').value = ''; rebuild(); });
  $('shuffleBtn').addEventListener('click', function () { S.seed = (S.seed * 48271 + 11) % 2147483647; S.custom = null; $('custom').value = ''; rebuild(); });
  function useCustom() {
    var nums = $('custom').value.split(/[\s,;]+/).filter(function (s) { return s !== ''; }).map(Number);
    if (nums.some(function (x) { return !isFinite(x); })) { flash('Only numbers, separated by commas or spaces.'); return; }
    if (nums.length < 2 || nums.length > 64) { flash('Between 2 and 64 numbers, please (you gave ' + nums.length + ').'); return; }
    S.custom = nums;
    rebuild();
  }
  $('customBtn').addEventListener('click', useCustom);
  $('custom').addEventListener('keydown', function (e) { if (e.key === 'Enter') useCustom(); });

  $('playBtn').addEventListener('click', function () { S.playing ? pause() : play(); });
  $('stepBtn').addEventListener('click', function () { pause(); setT(S.t + 1); });
  $('backBtn').addEventListener('click', function () { pause(); setT(S.t - 1); });
  $('firstBtn').addEventListener('click', function () { pause(); setT(0); });
  $('lastBtn').addEventListener('click', function () { pause(); setT(S.maxT); });
  $('scrub').addEventListener('input', function () { pause(); setT(+this.value); });
  $('clock').addEventListener('change', function () {
    var frac = S.t / S.maxT;
    S.clock = this.value;
    recomputeMax();
    S.t = Math.round(frac * S.maxT);
    buildTrack();
    if (window.Charts) window.Charts.build(S);
    render();
  });
  $('speed').value = S.speed;
  $('speed').addEventListener('input', function () { S.speed = +this.value; applySpeed(); });
  applySpeed();

  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' && e.target.type === 'text') return;
    if (tag === 'select') return;
    var big = e.shiftKey ? 10 : 1;
    if (e.key === ' ') { e.preventDefault(); S.playing ? pause() : play(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); pause(); setT(S.t + big); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); setT(S.t - big); }
    else if (e.key === 'Home') { pause(); setT(0); }
    else if (e.key === 'End') { pause(); setT(S.maxT); }
  });

  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
    b.addEventListener('click', function () {
      S.tab = b.dataset.tab;
      Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (x) { x.classList.toggle('on', x === b); });
      ['race', 'cases', 'graphs', 'scaling'].forEach(function (id) { $('page-' + id).hidden = id !== S.tab; });
      if (S.tab === 'race') { layoutAll(); render(); }
      if (S.tab === 'cases' && window.Cases) { $('caseN').value = String([8, 16, 32, 64].indexOf(S.values.length) >= 0 ? S.values.length : 32); window.Cases.render(); }
      if (window.Charts) window.Charts.show(S.tab, S);
    });
  });

  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { buildTrack(); layoutAll(); render(); if (window.Charts) window.Charts.build(S); }, 120);
  });
}

function syncChips() {
  Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) {
    var on = S.algos.indexOf(c.dataset.algo) >= 0;
    c.classList.toggle('on', on);
    c.setAttribute('aria-checked', on);
  });
}

var flashTimer;
function flash(msg) {
  var c = $('custom');
  c.setCustomValidity(msg); c.reportValidity();
  clearTimeout(flashTimer);
  flashTimer = setTimeout(function () { c.setCustomValidity(''); }, 2500);
}

/* ---------------------------------------------------------------- player */

var last = 0, acc = 0;
function play() {
  if (S.t >= S.maxT) setT(0);
  S.playing = true; $('playBtn').textContent = 'Pause';
  last = performance.now(); acc = 0;
  requestAnimationFrame(frame);
}
function pause() { S.playing = false; $('playBtn').textContent = 'Play'; }
function frame(now) {
  if (!S.playing) return;
  acc += (now - last) / 1000 * SPEEDS[S.speed - 1];
  last = now;
  var k = Math.floor(acc);
  if (k > 0) { acc -= k; setT(S.t + k); }
  if (S.t >= S.maxT) { pause(); return; }
  requestAnimationFrame(frame);
}
function applySpeed() {
  var tps = SPEEDS[S.speed - 1];
  $('speedLabel').textContent = tps + '/s';
  // the glide must finish before the next tick, or bars trail the algorithm
  var mt = tps > 25 ? 0 : Math.min(0.32, 0.85 / tps);
  document.documentElement.style.setProperty('--moveTime', mt + 's');
}
function setT(t) {
  S.t = Math.max(0, Math.min(S.maxT, Math.round(t)));
  render();
}

/* ----------------------------------------------------------------- track */

var track = { rows: {} };
function buildTrack() {
  var box = $('track');
  box.innerHTML = '';
  track.rows = {};
  var refs = el('div', 'refs');
  box.appendChild(refs);
  var n = S.values.length;
  if (S.clock === 'cmp') {
    [[Math.ceil(A.log2fact(n)), 'log₂ n! (no sort can do better)'],
     [Math.round(n * log2(n)), 'n log₂ n'],
     [n * (n - 1) / 2, 'n(n−1)/2']].forEach(function (r) {
      if (r[0] > S.maxT) return;
      var d = el('div', 'ref', '<span>' + r[1] + ' = ' + r[0] + '</span>');
      d.style.left = (r[0] / S.maxT * 100) + '%';
      refs.appendChild(d);
    });
  }
  // stagger labels that would collide
  var spans = refs.querySelectorAll('.ref span'), lastX = -1e9, lvl = 0;
  Array.prototype.forEach.call(refs.querySelectorAll('.ref'), function (r, i) {
    var x = parseFloat(r.style.left);
    lvl = (x - lastX < 22) ? lvl + 1 : 0;
    spans[i].style.marginBottom = (lvl * 12) + 'px';
    lastX = x;
  });
  S.algos.forEach(function (name) {
    var a = SORTS[name], tr = S.tr[name];
    var row = el('div', 'trow');
    row.style.setProperty('--c', a.color);
    row.innerHTML = '<span class="nm">' + a.short + '</span><div class="bar"><div class="ghost"></div><div class="fill"></div><div class="flag"></div></div><span class="val"></span>';
    var tot = total(tr);
    row.querySelector('.ghost').style.width = (tot / S.maxT * 100) + '%';
    row.querySelector('.flag').style.left = 'calc(' + (tot / S.maxT * 100) + '% - 1px)';
    box.appendChild(row);
    track.rows[name] = row;
  });
  var cur = el('div', 'cursorLine');
  refs.appendChild(cur);
  track.cursor = cur;

  function scrubAt(ev) {
    var r = refs.getBoundingClientRect();
    var f = (ev.clientX - r.left) / r.width;
    pause();
    setT(f * S.maxT);
  }
  var dragging = false;
  box.onpointerdown = function (ev) { dragging = true; box.setPointerCapture(ev.pointerId); scrubAt(ev); };
  box.onpointermove = function (ev) { if (dragging) scrubAt(ev); };
  box.onpointerup = function () { dragging = false; };
}

function renderTrack() {
  var ranks = rankings();
  track.cursor.style.left = (S.t / S.maxT * 100) + '%';
  S.algos.forEach(function (name) {
    var tr = S.tr[name], row = track.rows[name], tot = total(tr);
    var u = Math.min(S.t, tot);
    row.querySelector('.fill').style.width = (u / S.maxT * 100) + '%';
    var done = S.t > tot;
    row.classList.toggle('done', done);
    row.querySelector('.val').innerHTML = done
      ? 'finished ' + ordinal(ranks[name]) + ' at <b>' + tot + '</b>'
      : '<b>' + u + '</b> / ' + tot + (S.clock === 'cmp' ? ' comparisons' : ' ops');
  });
}

function rankings() {
  var list = S.algos.slice().sort(function (x, y) { return total(S.tr[x]) - total(S.tr[y]); });
  var r = {}, k = 0, prev = -1;
  list.forEach(function (name, i) { var t = total(S.tr[name]); if (t !== prev) k = i + 1; prev = t; r[name] = k; });
  return r;
}

/* ----------------------------------------------------------------- lanes */

var lanes = [];
var laneModes = {};     // remembered per algorithm across rebuilds
var howOpen = {};

function buildLanes() {
  var box = $('lanes');
  box.innerHTML = '';
  lanes = [];
  S.algos.forEach(function (name) {
    var a = SORTS[name];
    var sec = el('section', 'panel lane');
    sec.style.setProperty('--c', a.color);
    sec.innerHTML =
      '<div class="laneHead"><h2>' + a.name + '</h2>' +
      '<span class="bigo">O(' + a.bigO.avg + ') <span class="dim">best ' + a.bigO.best + ' · worst ' + a.bigO.worst +
      ' · extra space ' + a.space + (a.stable ? ' · stable' : '') + '</span></span>' +
      (a.strip !== 'rows' ? '<button class="codeBtn viewBtn" title="Switch between the tree and the compact work strip">Work strip</button>' : '') +
      '<button class="codeBtn" title="Show the code with the running line lit">Code</button><span class="badge">ready</span></div>' +
      '<div class="stats"></div>' +
      '<div class="stage"><svg></svg><div class="pop"></div></div>' +
      '<div class="laneFoot"><div class="cap"></div><div class="ins"></div>' +
      '<details class="how laneHow"><summary>How this count is calculated</summary><div class="howBody"></div></details></div>' +
      '<pre class="code" hidden></pre>';
    box.appendChild(sec);
    var lane = {
      name: name, a: a, sec: sec, svg: sec.querySelector('svg'), pop: sec.querySelector('.pop'),
      stats: sec.querySelector('.stats'), badge: sec.querySelector('.badge'),
      cap: sec.querySelector('.cap'), ins: sec.querySelector('.ins'), code: sec.querySelector('.code')
    };
    lane.code.innerHTML = a.code.map(function (line, i) {
      return '<span class="ln" data-l="' + (i + 1) + '"><span class="no">' + (i + 1) + '</span>' + esc(line) + '</span>';
    }).join('');
    lane.mode = a.strip === 'rows' ? 'work' : (laneModes[name] || 'tree');
    sec.querySelector('.codeBtn:not(.viewBtn)').addEventListener('click', function () {
      lane.code.hidden = !lane.code.hidden;
      this.classList.toggle('on', !lane.code.hidden);
    });
    var vb = sec.querySelector('.viewBtn');
    if (vb) {
      vb.textContent = lane.mode === 'tree' ? 'Work strip' : 'Tree view';
      vb.addEventListener('click', function () {
        lane.mode = laneModes[name] = lane.mode === 'tree' ? 'work' : 'tree';
        vb.textContent = lane.mode === 'tree' ? 'Work strip' : 'Tree view';
        layoutLane(lane);
        renderLane(lane, rankings());
      });
    }
    var how = sec.querySelector('.laneHow');
    how.open = !!howOpen[name];
    how.addEventListener('toggle', function () { howOpen[name] = how.open; });
    if (window.How) how.querySelector('.howBody').innerHTML = window.How.render(window.How.run(name, S.tr[name]));
    lanes.push(lane);
  });
  layoutAll();
}

function layoutAll() { lanes.forEach(layoutLane); }

function svgEl(tag, attrs, parent) {
  var e = document.createElementNS(NS, tag);
  for (var k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

/* The same row height in every lane, set by n alone, so a strip's area is
   comparable across lanes: a row is one pass or one recursion level, at most n
   comparisons either way. A triangle n rows tall against a band log n rows
   tall is the n^2 vs n log n difference, drawn to scale. */
function rowH(n) { return Math.max(3, Math.min(14, Math.floor(170 / Math.max(1, n - 1)))); }
var HEAP_ROW = 18;

function layoutLane(lane) {
  var tr = S.tr[lane.name], n = S.values.length, a = lane.a;
  var W = lane.svg.parentNode.clientWidth || 520;
  if (W < 50) return;
  var g = { W: W, x0: 50, x1: W - 10, n: n };
  g.slot = (g.x1 - g.x0) / n;
  g.bw = Math.max(1, g.slot * (n > 40 ? 0.76 : 0.82));
  g.yB = 26; g.BH = 168; g.yBase = g.yB + g.BH; g.maxH = 104;
  var vmin = Math.min.apply(null, S.values), vmax = Math.max.apply(null, S.values);
  g.h = function (v) { return vmax === vmin ? g.maxH * 0.6 : 5 + (v - vmin) / (vmax - vmin) * (g.maxH - 5); };
  g.cx = function (p) { return g.x0 + (p + 0.5) * g.slot; };
  g.bx = function (p) { return g.x0 + p * g.slot + (g.slot - g.bw) / 2; };
  g.yS = g.yBase + 24;
  g.mode = lane.mode;
  if (a.strip === 'rows') { g.rows = n - 1; g.rh = rowH(n); }
  else if (a.strip === 'tree') { g.rows = tr.maxRow + 1; g.rh = rowH(n); }
  else { g.rows = Math.floor(log2(Math.max(1, n))) + 1; g.rh = HEAP_ROW; }
  g.SH = Math.max(g.rows * g.rh, 6);
  if (lane.mode === 'tree' && a.strip === 'tree') {
    // boxes tall enough to hold their values, a gap for the connectors, and
    // room underneath for the "n per level" arrow and the n log n line
    g.yS = g.yBase + 30;
    g.TR = g.slot >= 15 ? 26 : 22; g.TG = 16;
    // A sorted input sends quick sort n levels deep. Squeeze the levels to fit
    // a fixed height rather than let one lane run off the page: the steep
    // staircase still reads as "deep", and the depth arrow carries the number.
    var pitch = Math.min(g.TR + g.TG, Math.floor(440 / g.rows));
    if (pitch < g.TR + g.TG) { g.TR = Math.max(3, Math.round(pitch * 0.72)); g.TG = pitch - g.TR; }
    g.SH = g.rows * (g.TR + g.TG) - g.TG + 50;
  } else if (lane.mode === 'tree') {
    g.yS = g.yBase + 30;
    g.TR = 46;
    g.SH = g.rows * g.TR + 40;
  }
  var H = g.yS + g.SH + 8;
  lane.g = g;

  var svg = lane.svg;
  svg.innerHTML = '';
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('height', H);
  var defs = svgEl('defs', {}, svg);
  var mk = svgEl('marker', { id: 'ah-' + lane.name, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
  svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: a.color }, mk);

  // n, drawn across the array
  var dim = svgEl('g', {}, svg);
  svgEl('line', { x1: g.x0, x2: g.x1, y1: 11, y2: 11, 'class': 'dimLine', 'marker-start': 'url(#ahk)', 'marker-end': 'url(#ahk)' }, dim);
  svgEl('line', { x1: g.x0, x2: g.x0, y1: 5, y2: 17, 'class': 'dimLine' }, dim);
  svgEl('line', { x1: g.x1, x2: g.x1, y1: 5, y2: 17, 'class': 'dimLine' }, dim);
  var ahk = svgEl('marker', { id: 'ahk', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, defs);
  svgEl('path', { d: 'M0,1 L10,5 L0,9 z', fill: '#1B1B1B' }, ahk);
  var lbl = 'n = ' + n + ' elements';
  var tw = lbl.length * 7 + 12;
  svgEl('rect', { x: (g.x0 + g.x1) / 2 - tw / 2, y: 3, width: tw, height: 16, fill: '#fff' }, dim);
  svgEl('text', { x: (g.x0 + g.x1) / 2, y: 15, 'class': 'dimText', 'text-anchor': 'middle' }, dim).textContent = lbl;

  lane.gReg = svgEl('g', {}, svg);
  svgEl('line', { x1: g.x0, x2: g.x1, y1: g.yBase + 0.5, y2: g.yBase + 0.5, stroke: '#CFCFCC' }, svg);
  lane.gRun = svgEl('g', {}, svg);
  lane.gBars = svgEl('g', {}, svg);
  lane.gArrows = svgEl('g', {}, svg);
  lane.gPtr = svgEl('g', {}, svg);
  lane.gStripDim = svgEl('g', {}, svg);
  lane.gStrip = svgEl('g', { 'class': 'strip' }, svg);

  lane.els = [];
  var showVals = n <= 24 && g.bw >= 13;
  S.values.forEach(function (v, id) {
    var e = svgEl('g', { 'class': 'el' }, lane.gBars);
    var h = g.h(v);
    svgEl('rect', { x: 0, y: g.yBase - h, width: g.bw, height: h }, e);
    if (showVals) {
      var t = svgEl('text', { x: g.bw / 2, y: g.yBase - h + 10 }, e);
      t.textContent = v;
      if (h < 13) t.setAttribute('y', g.yBase - h - 3);
    }
    lane.els.push(e);
  });
  // fresh bars would otherwise glide in from x = 0 on their first placement
  svg.classList.add('noanim');
  lane.fresh = true;
}

function renderLanes() {
  var ranks = rankings();
  lanes.forEach(function (lane) { renderLane(lane, ranks); });
}

function renderLane(lane, ranks) {
  var tr = S.tr[lane.name], g = lane.g, n = S.values.length;
  if (!g) return;
  var loc = locate(tr, S.t), e = loc.e, ev = e >= 0 ? tr.events[e] : null;
  var ord = ev ? ev.ord : identity(n);
  var view = ev ? ev.view : null;
  var group = [];
  if (!loc.done && e >= 0) for (var i = loc.e0; i <= e; i++) group.push(tr.events[i]);

  // bars
  var hot = {}, pos = {};
  group.forEach(function (x) {
    if (x.k === 'cmp' || x.k === 'swap') { hot[x.p] = 1; hot[x.q] = 1; }
    else if (x.dInv !== undefined) hot[x.q] = 1;
  });
  ord.forEach(function (id, p) { pos[id] = p; });
  lane.els.forEach(function (node, id) {
    var p = pos[id];
    var lifted = view && view.lifted === id && !loc.done;
    node.style.transform = 'translate(' + g.bx(p) + 'px,' + (lifted ? -20 : 0) + 'px)';
    var cls = 'el';
    if (view && view.fin[p]) cls += ' fin';
    if (hot[p]) cls += ' hot';
    if (view && view.mark === p && !loc.done) cls += ' mark';
    if (lifted) cls += ' lift';
    node.setAttribute('class', cls);
  });

  // regions behind the bars, sorted runs under them
  var regs = '', runs = '';
  if (view && !loc.done) {
    view.regions.forEach(function (r) {
      if (r.b < r.a) return;
      regs += '<rect class="reg ' + r.cls + '" x="' + (g.x0 + r.a * g.slot) + '" y="' + g.yB + '" width="' + ((r.b - r.a + 1) * g.slot) + '" height="' + g.BH + '"/>';
    });
    view.runs.forEach(function (r) {
      if (r.b <= r.a) return;
      runs += '<line class="runLine" x1="' + (g.x0 + r.a * g.slot + 1) + '" x2="' + (g.x0 + (r.b + 1) * g.slot - 1) + '" y1="' + (g.yBase + 3) + '" y2="' + (g.yBase + 3) + '"/>';
    });
  }
  lane.gReg.innerHTML = regs;
  lane.gRun.innerHTML = runs;

  // pointers
  var ptrs = '';
  if (view && !loc.done) {
    var at = {};
    view.ptr.forEach(function (pt) { if (pt.p >= 0 && pt.p < n) (at[pt.p] = at[pt.p] || []).push(pt.t); });
    for (var p in at) {
      ptrs += '<text class="ptr k" x="' + g.cx(+p) + '" y="' + (g.yBase + 15) + '">' + esc(at[p].join(' ')) + '</text>';
    }
  }
  lane.gPtr.innerHTML = ptrs;

  // arrows for this tick
  var arr = '', mid = null, spanTop = Infinity;
  function top(p) { return g.yBase - g.h(S.values[ord[p]]); }
  group.forEach(function (x) {
    if (x.k === 'cmp') {
      var y = Math.min(top(x.p), top(x.q)) - 7;
      arr += '<path class="arrow cmp" d="M' + g.cx(x.p) + ',' + (top(x.p) - 2) + ' V' + y + ' H' + g.cx(x.q) + ' V' + (top(x.q) - 2) + '"/>';
      if (mid === null) mid = (g.cx(x.p) + g.cx(x.q)) / 2;
      spanTop = Math.min(spanTop, y);
    } else if (x.k === 'swap' && x.p !== x.q) {
      var y0 = Math.min(top(x.p), top(x.q)) - 12, dx = Math.abs(g.cx(x.q) - g.cx(x.p));
      var peak = y0 - Math.min(46, 8 + dx * 0.22);
      arr += '<path class="arrow" marker-start="url(#ah-' + lane.name + ')" marker-end="url(#ah-' + lane.name + ')" d="M' + g.cx(x.p) + ',' + y0 +
             ' Q' + ((g.cx(x.p) + g.cx(x.q)) / 2) + ',' + peak + ' ' + g.cx(x.q) + ',' + y0 + '"/>';
      if (mid === null) mid = (g.cx(x.p) + g.cx(x.q)) / 2;
    } else if (x.dInv !== undefined && x.p !== x.q) {
      var yy = top(x.q) - 12, d2 = Math.abs(g.cx(x.q) - g.cx(x.p));
      var pk = yy - Math.min(40, 8 + d2 * 0.2);
      arr += '<path class="arrow" marker-end="url(#ah-' + lane.name + ')" d="M' + g.cx(x.p) + ',' + yy +
             ' Q' + ((g.cx(x.p) + g.cx(x.q)) / 2) + ',' + pk + ' ' + g.cx(x.q) + ',' + yy + '"/>';
      if (mid === null) mid = (g.cx(x.p) + g.cx(x.q)) / 2;
    }
  });
  lane.gArrows.innerHTML = arr;

  if (lane.fresh) {
    lane.fresh = false;
    lane.svg.getBoundingClientRect();
    requestAnimationFrame(function () { lane.svg.classList.remove('noanim'); });
  }
  renderStrip(lane, tr, loc, ev);
  renderPopup(lane, group, mid);
  renderStats(lane, tr, loc, ev, ranks);
  renderCode(lane, group);
}

var idCache = {};
function identity(n) {
  if (!idCache[n]) { idCache[n] = []; for (var i = 0; i < n; i++) idCache[n].push(i); }
  return idCache[n];
}

/* ------------------------------------------------- the work strip (n x rows) */

function renderStrip(lane, tr, loc, ev) {
  if (lane.mode === 'tree' && lane.a.strip === 'tree') return renderTree(lane, tr, loc, ev);
  if (lane.mode === 'tree' && lane.a.strip === 'heap') return renderHeapTree(lane, tr, loc, ev);
  var g = lane.g, a = lane.a, n = g.n, e = loc.e, out = '', dimOut = '';
  var rowsUsed = 0;
  if (a.strip === 'rows') {
    var off = lane.name === 'insertion' ? 1 : 0, cur = ev ? ev.R : -1;
    tr.rounds.forEach(function (r, ri) {
      var row = ri - off;
      if (row < 0 || !ev) return;
      var lo, hi, cls;
      if (ri < cur || loc.done) { lo = r.lo; hi = r.hi; cls = 'row0'; }
      else if (ri === cur && ev.X) { lo = ev.X[0]; hi = ev.X[1]; cls = 'rowCur'; }
      else return;
      if (!(hi >= lo)) return;
      rowsUsed = row + 1;
      out += '<rect class="' + cls + '" x="' + (g.x0 + lo * g.slot) + '" y="' + (g.yS + row * g.rh) + '" width="' + ((hi - lo + 1) * g.slot) +
             '" height="' + Math.max(1, g.rh - (g.rh >= 5 ? 1 : 0.5)) + '"/>';
    });
    // the full triangle, faint, so the reader sees the area being filled
    if (lane.name !== 'insertion') {
      var pts = lane.name === 'bubble'
        ? [[0, 0], [n, 0], [2, n - 1], [0, n - 1]]
        : [[0, 0], [n, 0], [n, n - 1], [n - 2, n - 1]];
      out = '<polygon fill="none" stroke="#CFCFCC" stroke-dasharray="3 3" points="' + pts.map(function (q) {
        return (g.x0 + q[0] * g.slot) + ',' + (g.yS + q[1] * g.rh);
      }).join(' ') + '"/>' + out;
    }
  } else if (a.strip === 'tree') {
    var top = ev ? ev.N : -1;
    tr.nodes.forEach(function (nd, ni) {
      if (!ev || nd.s > e) return;
      var x = g.x0 + nd.lo * g.slot + 0.5, w = Math.max(1, (nd.hi - nd.lo) * g.slot - 1);
      var y = g.yS + nd.d * g.rh, h = Math.max(1, g.rh - (g.rh >= 5 ? 1 : 0.5));
      rowsUsed = Math.max(rowsUsed, nd.d + 1);
      var cls;
      if (loc.done || nd.e <= e) cls = 'done';
      else if (ni === top) cls = 'act';
      else cls = 'open';
      if (lane.name === 'quick' && nd.pe <= e && cls !== 'done') cls = ni === top ? 'act' : 'done';
      out += '<rect class="node ' + cls + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"/>';
      if (lane.name === 'quick' && nd.p >= 0 && nd.pe <= e)
        out += '<rect class="piv" x="' + (g.x0 + nd.p * g.slot + 0.5) + '" y="' + y + '" width="' + Math.max(1, g.slot - 1) + '" height="' + h + '"/>';
    });
    if (lane.name === 'quick') {
      var bal = Math.floor(log2(n)) + 1;
      if (g.rows > bal) {
        var yl = g.yS + bal * g.rh;
        out += '<line class="ideal" x1="' + g.x0 + '" x2="' + g.x1 + '" y1="' + yl + '" y2="' + yl + '"/>' +
               '<text class="idealT" x="' + (g.x1 - 2) + '" y="' + (yl - 3) + '" text-anchor="end">balanced splits stop here (' + bal + ' levels)</text>';
      }
    }
  } else {
    // the heap: node k drawn at array position k, on row floor(log2(k+1)), so
    // the tree is visibly the array cut into rows of 1, 2, 4, 8 ...
    var end = ev ? ev.view.heapEnd : n, path = ev && !loc.done ? ev.view.path : [];
    var onPath = {}, hotEdge = {};
    path.forEach(function (k, i) { onPath[k] = 1; if (i) hotEdge[path[i - 1] + '-' + k] = 1; });
    if (ev && !loc.done) ev.view.ptr.forEach(function (p) { if (p.t === 'k') onPath[p.p] = 1; });
    var r = Math.max(1.5, Math.min(4.5, g.slot * 0.38));
    function cy(k) { return g.yS + Math.floor(log2(k + 1)) * g.rh + g.rh / 2; }
    var k;
    for (k = 1; k < n; k++) {
      var par = (k - 1) >> 1;
      var on = hotEdge[par + '-' + k] ? ' on' : '';
      out += '<line class="hEdge' + on + '" x1="' + g.cx(par) + '" y1="' + cy(par) + '" x2="' + g.cx(k) + '" y2="' + cy(k) + '"' +
             (k >= end && !on ? ' opacity=".35"' : '') + '/>';
    }
    for (k = 0; k < n; k++) {
      var c = k >= end || loc.done ? 'off' : (onPath[k] ? 'on' : '');
      out += '<circle class="hNode ' + c + '" cx="' + g.cx(k) + '" cy="' + cy(k) + '" r="' + r + '"/>';
    }
    for (var lv = 0; lv < g.rows; lv++) {
      out += '<text class="capText" x="' + (g.x0 - 6) + '" y="' + (g.yS + lv * g.rh + g.rh / 2 + 3) + '" text-anchor="end">' + Math.pow(2, lv) + '</text>';
    }
    rowsUsed = g.rows;
  }
  lane.gStrip.innerHTML = out;

  // the vertical dimension: how many rows this strip is, which is the "log n"
  // or the "n" that multiplies the width
  var shown = a.strip === 'heap' ? g.rows : Math.max(rowsUsed, 0);
  if (shown > 0) {
    var xL = a.strip === 'heap' ? 12 : 18, y0 = g.yS, y1 = g.yS + shown * g.rh;
    dimOut += '<line class="dimLine" x1="' + xL + '" x2="' + xL + '" y1="' + y0 + '" y2="' + y1 + '" marker-start="url(#ahk)" marker-end="url(#ahk)"/>';
    dimOut += '<line class="dimLine" x1="' + (xL - 5) + '" x2="' + (xL + 5) + '" y1="' + y0 + '" y2="' + y0 + '"/><line class="dimLine" x1="' + (xL - 5) + '" x2="' + (xL + 5) + '" y1="' + y1 + '" y2="' + y1 + '"/>';
    var label = stripDimLabel(lane, shown, n);
    if (y1 - y0 >= label.length * 6.2 + 8) {
      dimOut += '<text class="dimText" transform="translate(' + (xL - 5) + ',' + ((y0 + y1) / 2) + ') rotate(-90)" text-anchor="middle">' + label + '</text>';
    } else {
      dimOut += '<text class="dimText" x="' + (xL + 8) + '" y="' + (y1 + 11) + '">' + stripDimShort(lane, shown) + '</text>';
    }
  }
  lane.gStripDim.innerHTML = dimOut;
}

/* ------------------------------------------- tree views (merge, quick, heap) */

function vArrow(x, y0, y1, label) {
  var o = '<line class="dimLine bold" x1="' + x + '" x2="' + x + '" y1="' + y0 + '" y2="' + y1 + '" marker-start="url(#ahk)" marker-end="url(#ahk)"/>' +
          '<line class="dimLine" x1="' + (x - 6) + '" x2="' + (x + 6) + '" y1="' + y0 + '" y2="' + y0 + '"/>' +
          '<line class="dimLine" x1="' + (x - 6) + '" x2="' + (x + 6) + '" y1="' + y1 + '" y2="' + y1 + '"/>';
  if (y1 - y0 >= label.length * 6.4 + 10)
    o += '<text class="dimText" transform="translate(' + (x - 7) + ',' + ((y0 + y1) / 2) + ') rotate(-90)" text-anchor="middle">' + label + '</text>';
  return o;
}

function hArrow(x0, x1, y, label, cls) {
  var tw = label.length * 6.3 + 14, xm = (x0 + x1) / 2;
  return '<line class="dimLine bold" x1="' + x0 + '" x2="' + x1 + '" y1="' + y + '" y2="' + y + '" marker-start="url(#ahk)" marker-end="url(#ahk)"/>' +
         '<line class="dimLine" x1="' + x0 + '" x2="' + x0 + '" y1="' + (y - 6) + '" y2="' + (y + 6) + '"/><line class="dimLine" x1="' + x1 + '" x2="' + x1 + '" y1="' + (y - 6) + '" y2="' + (y + 6) + '"/>' +
         '<rect x="' + (xm - tw / 2) + '" y="' + (y - 8) + '" width="' + tw + '" height="16" fill="#fff"/>' +
         '<text class="dimText ' + (cls || '') + '" x="' + xm + '" y="' + (y + 4) + '" text-anchor="middle">' + label + '</text>';
}

/* Merge and quick sort as recursion trees. A node sits on its level, spanning
   exactly the slots of its range, so every level is the whole array split
   into pieces: n wide on every level, and as many levels as the recursion is
   deep. The values inside are the range's contents -- live while the call is
   open, frozen at the moment it returned once it is done. */
function renderTree(lane, tr, loc, ev) {
  var g = lane.g, n = g.n, e = loc.e, out = '', name = lane.name;
  var ord = ev ? ev.ord : identity(n), top = ev ? ev.N : -1;
  var hot = {};
  if (!loc.done && e >= 0) for (var i = loc.e0; i <= e; i++) {
    var x = tr.events[i];
    if (x.k === 'cmp' || x.k === 'swap') { hot[x.p] = 1; hot[x.q] = 1; } else if (x.dInv !== undefined) hot[x.q] = 1;
  }
  var vmin = Math.min.apply(null, S.values), vmax = Math.max.apply(null, S.values);
  var numbers = g.slot >= 15 && g.TR >= 18, bars = g.TR >= 10, deepest = 0;
  function rowY(d) { return g.yS + d * (g.TR + g.TG); }
  var visible = tr.nodes.map(function (nd) { return ev && nd.s <= e; });
  // connectors first, so boxes sit on top of them
  tr.nodes.forEach(function (nd, ni) {
    if (!visible[ni] || nd.d === 0 || g.TG < 6) return;
    var par = null;
    for (var k = ni - 1; k >= 0; k--) if (tr.nodes[k].d === nd.d - 1 && tr.nodes[k].lo <= nd.lo && tr.nodes[k].hi >= nd.hi) { par = tr.nodes[k]; break; }
    if (!par) return;
    var px = g.x0 + (par.lo + par.hi) / 2 * g.slot, cx = g.x0 + (nd.lo + nd.hi) / 2 * g.slot;
    out += '<path class="tEdge" d="M' + px + ',' + (rowY(par.d) + g.TR) + ' C' + px + ',' + (rowY(nd.d) - g.TG / 2) + ' ' + cx + ',' + (rowY(par.d) + g.TR + g.TG / 2) + ' ' + cx + ',' + rowY(nd.d) + '"/>';
  });
  tr.nodes.forEach(function (nd, ni) {
    if (!visible[ni]) return;
    deepest = Math.max(deepest, nd.d + 1);
    var done = loc.done || nd.e <= e, act = !done && ni === top;
    var y = rowY(nd.d), x0 = g.x0 + nd.lo * g.slot + 1, w = (nd.hi - nd.lo) * g.slot - 2;
    var snap = done ? (loc.done ? ord : tr.events[nd.e].ord) : ord;
    out += '<rect class="tBox' + (done ? ' done' : act ? ' act' : ' open') + '" x="' + x0 + '" y="' + y + '" width="' + Math.max(1, w) + '" height="' + g.TR + '"/>';
    var pivot = name === 'quick' && nd.pe <= e ? nd.p : -1;
    for (var p = nd.lo; p < nd.hi; p++) {
      var v = S.values[snap[p]], isHot = act && hot[p];
      if (p === pivot) out += '<rect class="tPiv" x="' + (g.x0 + p * g.slot + 1.5) + '" y="' + (y + 1.5) + '" width="' + Math.max(1, g.slot - 3) + '" height="' + (g.TR - 3) + '"/>';
      if (isHot) out += '<rect class="tHot" x="' + (g.x0 + p * g.slot + 1.5) + '" y="' + (y + 1.5) + '" width="' + Math.max(1, g.slot - 3) + '" height="' + (g.TR - 3) + '"/>';
      if (numbers) {
        out += '<text class="tVal' + (isHot || p === pivot ? ' on' : '') + '" x="' + g.cx(p) + '" y="' + (y + g.TR / 2 + 4) + '">' + v + '</text>';
      } else if (bars) {
        // too narrow for digits: a tiny bar per value, so a sorted node reads as a staircase
        var bh = vmax === vmin ? (g.TR - 6) / 2 : 2 + (v - vmin) / (vmax - vmin) * (g.TR - 8);
        out += '<rect class="tBar' + (isHot || p === pivot ? ' on' : '') + '" x="' + (g.x0 + p * g.slot + g.slot * 0.18) + '" y="' + (y + g.TR - 3 - bh) + '" width="' + Math.max(1, g.slot * 0.64) + '" height="' + bh + '"/>';
      }
    }
  });
  var bal = Math.floor(log2(n)) + 1;
  if (name === 'quick' && g.rows > bal) {
    var yl = rowY(bal) - g.TG / 2;
    out += '<line class="ideal" x1="' + g.x0 + '" x2="' + g.x1 + '" y1="' + yl + '" y2="' + yl + '"/>' +
           '<text class="idealT" x="' + (g.x1 - 2) + '" y="' + (yl - 3) + '" text-anchor="end">a balanced tree would end here: ' + bal + ' levels</text>';
  }
  lane.gStrip.innerHTML = out;

  var dim = '', levels = name === 'merge' ? g.rows : deepest;
  if (levels > 0) {
    var y1 = rowY(levels - 1) + g.TR;
    var lab = name === 'merge' ? 'log₂ n = ' + fmt(log2(n), log2(n) % 1 ? 1 : 0) + ' levels (+ leaves)' : 'depth ' + levels + ' (log₂ n = ' + fmt(log2(n), 1) + ')';
    dim += vArrow(20, g.yS, y1, lab);
    if (y1 - g.yS < lab.length * 6.4 + 10) dim += '<text class="dimText" x="8" y="' + (y1 + 13) + '">' + (name === 'merge' ? 'log n' : 'depth ' + levels) + '</text>';
  }
  var yb = g.yS + g.rows * (g.TR + g.TG) - g.TG + 16;
  dim += hArrow(g.x0, g.x1, yb, 'every level spans all n = ' + n + ': at most n comparisons per level');
  var work = name === 'merge'
    ? 'ceiling n × ⌈log₂ n⌉ = ' + n + ' × ' + Math.ceil(log2(n)) + ' = ' + (n * Math.ceil(log2(n))) + '  ·  this run: ' + tr.cmp
    : 'ceiling n × depth = ' + n + ' × ' + g.rows + ' = ' + (n * g.rows) + '  ·  this run: ' + tr.cmp;
  dim += '<text class="formula" x="' + ((g.x0 + g.x1) / 2) + '" y="' + (yb + 26) + '" text-anchor="middle">' + work + '</text>';
  lane.gStripDim.innerHTML = dim;
}

/* Heap sort as the binary tree it is, next to the array it lives in. Node k
   is array slot k; its children are 2k+1 and 2k+2. The same slot lights in
   both views, and the sorted tail drops out of the tree as it locks. */
function renderHeapTree(lane, tr, loc, ev) {
  var g = lane.g, n = g.n, e = loc.e, out = '';
  var ord = ev ? ev.ord : identity(n), end = ev ? ev.view.heapEnd : n;
  var L = g.rows, span = g.x1 - g.x0;
  var leafW = span / Math.pow(2, L - 1);
  var r = Math.max(3, Math.min(13, leafW / 2 - 1.5));
  function nx(k) { var lv = Math.floor(log2(k + 1)); return g.x0 + (k - (Math.pow(2, lv) - 1) + 0.5) * span / Math.pow(2, lv); }
  function ny(k) { return g.yS + Math.floor(log2(k + 1)) * g.TR + 14; }
  var hot = {}, swaps = [], path = ev && !loc.done ? ev.view.path : [];
  if (!loc.done && e >= 0) for (var i = loc.e0; i <= e; i++) {
    var x = tr.events[i];
    if (x.k === 'cmp') { hot[x.p] = 1; hot[x.q] = 1; }
    if (x.k === 'swap') { hot[x.p] = 1; hot[x.q] = 1; swaps.push(x); }
  }
  var onPath = {}, hotEdge = {};
  path.forEach(function (k, j) { onPath[k] = 1; if (j) hotEdge[path[j - 1] + '-' + k] = 1; });
  var k;
  for (k = 1; k < n; k++) {
    var par = (k - 1) >> 1, on = hotEdge[par + '-' + k] || (hot[par] && hot[k]);
    out += '<line class="hEdge' + (on ? ' on' : '') + '" x1="' + nx(par) + '" y1="' + ny(par) + '" x2="' + nx(k) + '" y2="' + ny(k) + '"' + (k >= end && !loc.done ? ' stroke-dasharray="2 3"' : '') + '/>';
  }
  for (k = 0; k < n; k++) {
    var off = k >= end && !loc.done, cls = loc.done ? 'fin' : off ? 'fin off' : hot[k] ? 'hot' : onPath[k] ? 'path' : '';
    out += '<circle class="hT ' + cls + '" cx="' + nx(k) + '" cy="' + ny(k) + '" r="' + r + '"/>';
    if (r >= 8) out += '<text class="hTv ' + cls + '" x="' + nx(k) + '" y="' + (ny(k) + 3.5) + '">' + S.values[ord[k]] + '</text>';
  }
  swaps.forEach(function (sw) {
    var a = sw.p, b = sw.q, x1 = nx(a), y1 = ny(a), x2 = nx(b), y2 = ny(b);
    var mx = (x1 + x2) / 2 + (y2 - y1) * 0.35, my = (y1 + y2) / 2 - (x2 - x1) * 0.15;
    out += '<path class="arrow" marker-start="url(#ah-heap)" marker-end="url(#ah-heap)" d="M' + x1 + ',' + y1 + ' Q' + mx + ',' + my + ' ' + x2 + ',' + y2 + '"/>';
  });
  lane.gStrip.innerHTML = out;

  var y1 = g.yS + (L - 1) * g.TR + 14;
  var dim = vArrow(20, g.yS + 14, y1, '⌊log₂ n⌋ + 1 = ' + L + ' levels');
  if (y1 - g.yS < 140) dim += '<text class="dimText" x="8" y="' + (y1 + 22) + '">' + L + ' levels</text>';
  var yb = g.yS + L * g.TR + 4;
  dim += '<text class="formula" x="' + ((g.x0 + g.x1) / 2) + '" y="' + (yb + 14) + '" text-anchor="middle">' +
         'ceiling 2n⌊log₂ n⌋ = 2 × ' + n + ' × ' + (L - 1) + ' = ' + (2 * n * (L - 1)) + '  ·  this run: ' + tr.cmp + '</text>';
  lane.gStripDim.innerHTML = dim;
}

function stripDimLabel(lane, rows, n) {
  if (lane.name === 'merge') return rows + ' levels (log₂ n = ' + fmt(log2(n), 1) + ')';
  if (lane.name === 'quick') return 'depth ' + rows;
  if (lane.name === 'heap') return rows + ' levels';
  if (lane.name === 'insertion') return rows + ' keys';
  return rows + ' passes';
}
function stripDimShort(lane, rows) {
  if (lane.name === 'merge' || lane.name === 'heap') return rows + ' levels';
  if (lane.name === 'quick') return 'depth ' + rows;
  return rows + ' rows';
}

/* --------------------------------------------------------------- popup */

function renderPopup(lane, group, mid) {
  var pop = lane.pop, g = lane.g;
  var lines = [], tags = [];
  group.forEach(function (x) {
    if (x.say && x.k !== 'ret' && x.k !== 'done') lines.push(x.say);
    if (x.k === 'cmp') {
      if (x.redundant) tags.push('<span class="tag waste">wasted: ' + esc(x.why) + '</span>');
      else if (x.gain > 1) tags.push('<span class="tag good">+' + x.gain + ' pairs ordered by one comparison</span>');
      else if (x.gain === 1) tags.push('<span class="tag">+1 pair ordered</span>');
      else tags.push('<span class="tag">equal values: nothing new</span>');
    }
    if (x.dInv !== undefined) {
      if (x.dInv < -1) tags.push('<span class="tag good">−' + (-x.dInv) + ' inversions in one move</span>');
      else if (x.dInv === -1) tags.push('<span class="tag">−1 inversion</span>');
      else if (x.dInv > 0) tags.push('<span class="tag up">+' + x.dInv + ' inversions: less sorted</span>');
    }
    if (x.tag === 'early exit') tags.push('<span class="tag good">early exit</span>');
  });
  if (!lines.length || mid === null) {
    if (lines.length && mid === null) mid = (g.x0 + g.x1) / 2;
    else { pop.classList.remove('show'); return; }
  }
  if (lines.length > 3) lines = [lines[0]].concat(lines.slice(-2));
  pop.innerHTML = esc(lines[0]) + lines.slice(1).map(function (l) { return '<span class="ln2">' + esc(l) + '</span>'; }).join('') +
                  (tags.length ? '<span class="tags">' + tags.join('') + '</span>' : '');
  pop.classList.add('show');
  var w = pop.offsetWidth, W = g.W;
  var left = Math.max(w / 2 + 2, Math.min(W - w / 2 - 2, mid));
  pop.style.left = left + 'px';
  pop.style.setProperty('--ax', Math.max(8, Math.min(w - 8, mid - (left - w / 2))) + 'px');
}

/* --------------------------------------------------- stats, footer, code */

function renderStats(lane, tr, loc, ev, ranks) {
  var n = S.values.length, name = lane.name;
  var C = ev ? ev.C : 0, W = ev ? ev.W : 0, I = ev ? ev.I : tr.inv0, K = ev ? ev.K : 0;
  var sp = '', spv = '';
  if (name === 'bubble' || name === 'selection') { sp = 'swaps'; spv = ev ? ev.sw : 0; }
  if (name === 'insertion') { sp = 'shifts'; spv = ev ? ev.sh : 0; }
  if (name === 'merge') { sp = 'extra cells'; spv = ev ? ev.A : 0; }
  if (name === 'quick') { sp = 'stack depth'; spv = ev ? ev.D : 0; }
  if (name === 'heap') { sp = 'phase'; spv = !ev ? '\u2013' : loc.done ? 'done' : (ev.R < tr.extra.buildRounds ? 'build' : 'extract'); }
  // labels are built once and only the numbers change, so a hover tip is not
  // torn down under the pointer on every tick
  if (!lane.statB) {
    lane.stats.innerHTML =
      '<span class="k">comparisons<b></b></span><span>writes<b></b></span><span>' + sp + '<b></b></span>' +
      '<span>' + term('inversions', 'inversion') + ' left<b></b></span>' +
      '<span>' + term('order known', 'known') + '<b></b></span>';
    lane.statB = lane.stats.querySelectorAll('b');
  }
  var vals = [C, W, spv, I, Math.round(100 * K / Math.max(1, tr.pairs)) + '%'];
  for (var i = 0; i < vals.length; i++) if (lane.statB[i].textContent !== String(vals[i])) lane.statB[i].textContent = vals[i];

  var tot = total(tr);
  if (loc.done) {
    lane.badge.className = 'badge done';
    lane.badge.textContent = 'finished ' + ordinal(ranks[name]) + ' · t = ' + tot;
  } else {
    lane.badge.className = 'badge';
    lane.badge.textContent = S.t === 0 ? 'ready' : Math.round(100 * S.t / Math.max(1, tot)) + '% of its run';
  }

  lane.cap.innerHTML = structureCaption(lane, tr, ev, loc);

  var e = loc.e, txt;
  if (loc.done) {
    var c = tr.cmp;
    txt = 'Finished in <b>' + c + '</b> comparisons. For comparison at n = ' + n + ': n(n\u22121)/2 = <b>' + (n * (n - 1) / 2) + '</b>, n log\u2082 n = <b>' + Math.round(n * log2(n)) +
          '</b>. Each comparison ordered <b>' + fmt(tr.pairs / Math.max(1, c), 1) + '</b> pairs on average; ' +
          (tr.RED[e] ? '<b>' + tr.RED[e] + '</b> (' + Math.round(100 * tr.RED[e] / Math.max(1, c)) + '%) told it nothing new.' : 'none was wasted.');
  } else if (e < 0) {
    txt = 'Input has <b>' + tr.inv0 + '</b> inversions (pairs out of order) out of ' + tr.pairs + ' pairs.';
  } else {
    txt = 'So far each comparison ordered <b>' + fmt(K / Math.max(1, C), 1) + '</b> pairs' +
          (tr.RED[e] ? ', <b>' + tr.RED[e] + '</b> wasted' : '') +
          (tr.MOVES[e] ? '; each move removed <b>' + fmt((tr.FIX[e] - tr.UP[e]) / tr.MOVES[e], 1) + '</b> inversions net' : '') + '.';
  }
  lane.ins.innerHTML = txt;
}

function structureCaption(lane, tr, ev, loc) {
  // every number here is a formula with n plugged in, shown as the arithmetic,
  // and anything that is a ceiling rather than the count says so
  var n = S.values.length, name = lane.name, L = Math.ceil(log2(n)), F = Math.floor(log2(n));
  var tri = n * (n - 1) / 2;
  if (name === 'bubble') {
    var passes = ev ? (loc.done ? tr.extra.passes : ev.R + 1) : 0;
    var early = tr.extra.passes < n - 1;
    return 'One row per pass, each one shorter. The dashed triangle is every pass running: <b>n(n\u22121)/2 = ' + n + '\u00b7' + (n - 1) + '/2 = ' + tri + '</b>.' +
           (early ? ' This input stops after <b>' + tr.extra.passes + '</b> passes, when a pass makes no swap.' : ' Passes so far: <b>' + passes + '</b>.');
  }
  if (name === 'selection')
    return 'Every pass scans the whole unsorted part, whatever the input, so the triangle always fills: <b>n(n\u22121)/2 = ' + n + '\u00b7' + (n - 1) + '/2 = ' + tri + '</b> comparisons, exactly. At most one swap per pass.';
  if (name === 'insertion') {
    var fr = A.frontReachers(tr.input);
    return 'Each row is how far one key walked left. Comparisons = inversions + (n\u22121) \u2212 keys that reach the front = <b>' + tr.inv0 + ' + ' + (n - 1) + ' \u2212 ' + fr + ' = ' + tr.cmp + '</b>.';
  }
  if (name === 'merge')
    return 'Width <b>n</b> on every level, <b>\u2308log\u2082 n\u2309 = ' + L + '</b> levels of merging, at most n comparisons per level: ceiling <b>n \u00d7 \u2308log\u2082 n\u2309 = ' + n + ' \u00d7 ' + L + ' = ' + (n * L) +
           '</b>. Runs land under it because a merge stops comparing when one half runs out.';
  if (name === 'quick') {
    var d = 0;
    if (ev) tr.nodes.forEach(function (nd) { if (nd.s <= loc.e && nd.d + 1 > d) d = nd.d + 1; });
    return 'Split wherever the pivot landed; each level partitions at most n values. Depth so far <b>' + d + '</b>; balanced splits need <b>\u230alog\u2082 n\u230b + 1 = ' + (F + 1) +
           '</b>, sorted input needs <b>n = ' + n + '</b>.';
  }
  return 'The array read in rows of 1, 2, 4, 8\u2026: <b>\u230alog\u2082 n\u230b + 1 = ' + (F + 1) + '</b> rows. A sift-down costs at most 2 comparisons per level: ceiling <b>2n\u230alog\u2082 n\u230b = 2 \u00d7 ' + n + ' \u00d7 ' + F + ' = ' + (2 * n * F) + '</b>.';
}

function renderCode(lane, group) {
  if (lane.code.hidden) return;
  var lit = {};
  group.forEach(function (x) { if (x.line) lit[x.line] = 1; });
  Array.prototype.forEach.call(lane.code.children, function (s) { s.classList.toggle('on', !!lit[s.dataset.l]); });
}

/* ---------------------------------------------------------------- render */

function render() {
  $('scrub').value = S.t;
  $('tLabel').textContent = 't = ' + S.t + ' / ' + S.maxT;
  if (S.tab === 'race') { renderTrack(); renderLanes(); }
  if (window.Charts) window.Charts.update(S);
}

window.Race = { S: S, locate: locate, total: total, rebuild: rebuild, setT: setT };

buildControls();
rebuild();

(function () {
  var box = $('words');
  try { if (localStorage.getItem('sortRace.words') === 'closed') box.open = false; } catch (e) {}
  box.addEventListener('toggle', function () {
    try { localStorage.setItem('sortRace.words', box.open ? 'open' : 'closed'); } catch (e) {}
  });
})();

})();
