/* Best, average and worst case, measured.

   For every algorithm this tab builds the input that is its best case and the
   one that is its worst (algos.js, makeSpecial), runs it, and averages a few
   hundred random inputs for the middle column. The strengths and weaknesses
   below the table are sentences filled in from those measurements, so they
   stay true when n changes.

   Every cell is clickable: it loads that input into the race, because the
   point that sticks is watching one algorithm's best case be another's worst. */

(function () {
'use strict';

var A = window.Sorts, SORTS = A.SORTS, ORDER = A.ORDER;
function $(id) { return document.getElementById(id); }
function log2(x) { return Math.log(x) / Math.LN2; }
function fmt(x, d) { return (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d); }
function nm(name) { return '<span class="c" style="--c:' + SORTS[name].color + '">' + SORTS[name].short + '</span>'; }

/* Which input is which case, and the formula a textbook gives for it. */
var CASES = {
  bubble: {
    best: { input: 'sorted', label: 'already sorted', why: 'one pass finds no swap and the early exit stops it' },
    avg: { why: 'the early exit almost never fires before the last few passes' },
    worst: { input: 'reversed', label: 'reversed', why: 'every pair is inverted, so every comparison is followed by a swap' }
  },
  selection: {
    best: { input: 'sorted', label: 'already sorted', why: 'the same scans happen; only the swaps drop to zero' },
    avg: { why: 'comparisons do not depend on the input at all' },
    worst: { input: 'rotated', label: 'rotated by one', why: 'same comparisons, and now every pass needs a swap: n−1 of them' }
  },
  insertion: {
    best: { input: 'sorted', label: 'already sorted', why: 'every key stops at its first comparison' },
    avg: { why: 'each key walks past about half of the sorted part' },
    worst: { input: 'reversed', label: 'reversed', why: 'every key walks all the way to the front' }
  },
  merge: {
    best: { input: 'sorted', label: 'already sorted', why: 'each merge empties the left half before the right, then copies the rest for free' },
    avg: { why: 'merges usually run close to the end before one side empties' },
    worst: { input: 'mergeWorst', label: 'interleaved', why: 'the halves alternate, so every merge compares to its last element' }
  },
  quick: {
    best: { input: 'quickBest', label: 'median always last', why: 'every pivot is the median, so the tree is perfectly balanced' },
    avg: { why: 'a random pivot is usually near enough the middle' },
    worst: { input: 'sorted', label: 'already sorted', why: 'the last value is always the largest: every split is 0 | rest, depth n' }
  },
  heap: {
    best: { input: 'heapBest', label: 'found by search', why: 'no tidy best input exists; a search keeps swaps that cut comparisons' },
    avg: { why: 'each extraction sifts a small value most of the way down' },
    worst: { input: 'heapWorst', label: 'found by search', why: 'a search keeps swaps that add comparisons; it cannot get far' }
  }
};

// the short form shown in each cell; the full derivation opens below the table
var SHORT = {
  bubble: { best: 'n - 1', avg: '\\sum_{p=1}^{P} (n - p)', worst: '\\frac{n(n-1)}{2}' },
  selection: { best: '\\frac{n(n-1)}{2}', avg: '\\frac{n(n-1)}{2}', worst: '\\frac{n(n-1)}{2}' },
  insertion: { best: 'n - 1', avg: '\\frac{n(n-1)}{4} + n - H_n', worst: '\\frac{n(n-1)}{2}' },
  merge: { best: '\\frac{n}{2} \\log_2 n', avg: 'n \\log_2 n - n \\sum_j \\frac{1}{2^j + 1}', worst: 'n \\lceil \\log_2 n \\rceil - 2^{\\lceil \\log_2 n \\rceil} + 1' },
  quick: { best: '(n - 1) + 2\\,C\\left(\\tfrac{n-1}{2}\\right)', avg: '2(n + 1) H_n - 4n', worst: '\\frac{n(n-1)}{2}' },
  heap: { best: '\\le 2n \\lfloor \\log_2 n \\rfloor', avg: '\\le 2n \\lfloor \\log_2 n \\rfloor', worst: '\\le 2n \\lfloor \\log_2 n \\rfloor' }
};
var KIND_LABEL = { exact: 'exact', expected: 'expected', ceiling: 'measured \u00b7 under the ceiling', measured: 'measured' };
var picked = { algo: 'quick', kind: 'avg' };

var SAMPLES = 200;
var memo = {};

function measure(n) {
  if (memo[n]) return memo[n];
  var out = {};
  ORDER.forEach(function (a) {
    var c = CASES[a], best = A.trace(a, A.makeInput(c.best.input, n, 1), true), worst = A.trace(a, A.makeInput(c.worst.input, n, 1), true);
    var sum = 0, sumW = 0, lo = Infinity, hi = 0, passes = 0;
    for (var s = 1; s <= SAMPLES; s++) {
      var t = A.trace(a, A.makeInput('random', n, s * 7919 + n * 13), true);
      sum += t.cmp; sumW += t.wr; lo = Math.min(lo, t.cmp); hi = Math.max(hi, t.cmp);
      if (a === 'bubble') passes += t.extra.passes;
    }
    var nearly = A.trace(a, A.makeInput('nearly', n, 3), true);
    var equal = A.trace(a, (function () { var e = []; for (var i = 0; i < n; i++) e.push(5); return e; })(), true);
    out[a] = {
      best: best, worst: worst, avg: sum / SAMPLES, avgW: sumW / SAMPLES, lo: lo, hi: hi,
      passes: passes / SAMPLES, nearly: nearly, equal: equal, samples: SAMPLES
    };
  });
  memo[n] = out;
  return out;
}

/* Who wins on which input: one row per algorithm, one column per input. */
var COLS = [
  { id: 'sorted', label: 'sorted' }, { id: 'nearly', label: 'nearly sorted' }, { id: 'random', label: 'random' },
  { id: 'few', label: 'few distinct' }, { id: 'pipe', label: 'organ pipe' }, { id: 'reversed', label: 'reversed' },
  { id: 'rotated', label: 'rotated' }, { id: 'mergeWorst', label: 'interleaved' }, { id: 'quickBest', label: 'median last' }
];

function render() {
  var n = +$('caseN').value;
  var m = measure(n);
  renderTable(n, m);
  renderSpread(n, m);
  renderWho(n);
  renderCards(n, m);
}

function cell(a, kind, n, m) {
  var c = CASES[a][kind], d = window.How.forCase(a, kind, n, m[a]);
  var big = d.kind === 'expected' ? fmt(d.value, 1) : String(Math.round(d.value));
  var w = kind === 'avg' ? m[a].avgW : m[a][kind].wr;
  return '<td class="case ' + kind + (picked.algo === a && picked.kind === kind ? ' picked' : '') + '" data-algo="' + a + '" data-kind="' + kind + '" title="Show how this number is calculated">' +
    '<div class="big">' + big + '</div>' +
    '<div class="f">' + window.How.tex(SHORT[a][kind]) + '</div>' +
    '<div class="inp">' + (c.label || 'random inputs') + ' \u00b7 ' + KIND_LABEL[d.kind] + '</div>' +
    '<div class="w">writes ' + Math.round(w) + '</div></td>';
}

function renderTable(n, m) {
  var h = '<table class="cases"><tr><th></th><th>Best case</th><th>Average case</th><th>Worst case</th><th>worst \u00f7 best</th></tr>';
  ORDER.forEach(function (a) {
    var r = m[a], spread = r.worst.cmp / Math.max(1, r.best.cmp);
    h += '<tr style="--c:' + SORTS[a].color + '"><td class="nm"><b>' + SORTS[a].name + '</b><span>O(' + SORTS[a].bigO.best + ') \u00b7 O(' + SORTS[a].bigO.avg + ') \u00b7 O(' + SORTS[a].bigO.worst + ')</span></td>' +
      cell(a, 'best', n, m) + cell(a, 'avg', n, m) + cell(a, 'worst', n, m) +
      '<td class="spr"><b>\u00d7' + fmt(spread, spread >= 10 ? 0 : 1) + '</b></td></tr>';
  });
  h += '</table>';
  $('caseTable').innerHTML = h;
  Array.prototype.forEach.call($('caseTable').querySelectorAll('td.case'), function (td) {
    td.addEventListener('click', function () {
      picked = { algo: td.dataset.algo, kind: td.dataset.kind };
      Array.prototype.forEach.call($('caseTable').querySelectorAll('td.case'), function (x) { x.classList.toggle('picked', x === td); });
      renderHow(n, m);
      $('caseHow').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });
  var lb = Math.ceil(A.log2fact(n));
  $('caseNote').innerHTML = '<p>Counts are comparisons at n = ' + n + ', counted the way the six labs count them. Click any cell to see how its number is calculated, with n plugged in. For scale: no comparison sort can beat <b>\u2308log\u2082 n!\u2309 = ' + lb +
    '</b> in its worst case.</p>';
  renderHow(n, m);
}

function renderHow(n, m) {
  var a = picked.algo, kind = picked.kind, c = CASES[a][kind];
  var d = window.How.forCase(a, kind, n, m[a]);
  var names = { best: 'best case', avg: 'average case', worst: 'worst case' };
  $('caseHow').style.setProperty('--c', SORTS[a].color);
  $('caseHow').innerHTML = '<h2 class="ttl">How it\u2019s calculated <span class="hint">' + SORTS[a].name + ' \u00b7 ' + names[kind] + ' \u00b7 n = ' + n +
    (c.label ? ' \u00b7 input: ' + c.label : '') + '</span>' +
    '<button class="raceIt">Race this input \u25b8</button></h2>' + window.How.render(d);
  $('caseHow').querySelector('.raceIt').addEventListener('click', function () { raceOn(c.input || 'random', a); });
}

function renderSpread(n, m) {
  var box = $('spreadChart'), W = box.clientWidth || 800;
  var rowH = 34, H = ORDER.length * rowH + 46;
  box.style.height = H + 'px';
  var ml = 110, mr = 30, pw = W - ml - mr, top = 12;
  var vmin = Infinity, vmax = 1;
  ORDER.forEach(function (a) { vmin = Math.min(vmin, m[a].best.cmp); vmax = Math.max(vmax, m[a].worst.cmp); });
  vmin = Math.max(1, vmin * 0.7); vmax *= 1.3;
  function sx(v) { return ml + (Math.log(v) - Math.log(vmin)) / (Math.log(vmax) - Math.log(vmin)) * pw; }
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  var ticks = [], v;
  for (v = Math.pow(2, Math.ceil(log2(vmin))); v <= vmax; v *= 2) ticks.push(v);
  if (ticks.length > 10) ticks = ticks.filter(function (_, i) { return i % 2 === 0; });
  ticks.forEach(function (t) { var x = sx(t); s += '<line class="grid" x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + (H - 30) + '"/><text x="' + x + '" y="' + (H - 16) + '" text-anchor="middle">' + t + '</text>'; });
  [[Math.ceil(A.log2fact(n)), 'log₂ n!'], [n * log2(n), 'n log₂ n'], [n * (n - 1) / 2, 'n(n−1)/2']].forEach(function (r, i) {
    var x = sx(r[0]);
    s += '<line class="refL" x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + (H - 30) + '"/><text class="refT" x="' + (x + 3) + '" y="' + (top + 8 + i * 11) + '">' + r[1] + '</text>';
  });
  ORDER.forEach(function (a, i) {
    var r = m[a], y = top + 14 + i * rowH, col = SORTS[a].color;
    s += '<text x="' + (ml - 10) + '" y="' + (y + 4) + '" text-anchor="end" style="font-size:11px;font-weight:700;fill:' + col + '">' + SORTS[a].short + '</text>';
    s += '<rect x="' + sx(r.lo) + '" y="' + (y - 7) + '" width="' + Math.max(2, sx(r.hi) - sx(r.lo)) + '" height="14" fill="' + col + '" opacity=".16"/>';
    s += '<line x1="' + sx(r.best.cmp) + '" x2="' + sx(r.worst.cmp) + '" y1="' + y + '" y2="' + y + '" stroke="' + col + '" stroke-width="2"/>';
    s += '<line x1="' + sx(r.best.cmp) + '" x2="' + sx(r.best.cmp) + '" y1="' + (y - 6) + '" y2="' + (y + 6) + '" stroke="' + col + '" stroke-width="2"/>';
    s += '<line x1="' + sx(r.worst.cmp) + '" x2="' + sx(r.worst.cmp) + '" y1="' + (y - 6) + '" y2="' + (y + 6) + '" stroke="' + col + '" stroke-width="2"/>';
    s += '<circle cx="' + sx(r.avg) + '" cy="' + y + '" r="4.5" fill="#fff" stroke="' + col + '" stroke-width="2"/>';
    s += '<text x="' + (sx(r.best.cmp) - 5) + '" y="' + (y + 15) + '" text-anchor="end" style="font-size:9px">' + r.best.cmp + '</text>';
    s += '<text x="' + (sx(r.worst.cmp) + 5) + '" y="' + (y + 15) + '" style="font-size:9px">' + r.worst.cmp + '</text>';
  });
  s += '<text x="' + (ml + pw / 2) + '" y="' + (H - 2) + '" text-anchor="middle">comparisons at n = ' + n + ' (log scale)</text></svg>';
  box.innerHTML = s;

  var widest = ORDER.slice().sort(function (x, y) { return m[y].worst.cmp / m[y].best.cmp - m[x].worst.cmp / m[x].best.cmp; });
  $('spreadNote').innerHTML = '<p>Each line runs from the best case to the worst; the dot is the average and the pale band is what ' + SAMPLES +
    ' random inputs actually produced. A short line is a <b>guarantee</b>: ' + nm('selection') + ' cannot vary at all, ' + nm('merge') + ' and ' + nm('heap') +
    ' barely. A long line is a <b>gamble</b>: ' + nm(widest[0]) + ' spans ×' + fmt(m[widest[0]].worst.cmp / m[widest[0]].best.cmp, 0) + ' and ' + nm(widest[1]) + ' ×' +
    fmt(m[widest[1]].worst.cmp / m[widest[1]].best.cmp, 0) + '. Notice the band sits near the average, not the extremes: random inputs almost never hit either case, which is why the average is the number that predicts real runs on unstructured data, and the worst case is the one that matters when inputs can be chosen against you.</p>';
}

function renderWho(n) {
  var data = COLS.map(function (col) {
    var v = A.makeInput(col.id, n, 5);
    return ORDER.map(function (a) { return A.trace(a, v, true).cmp; });
  });
  var h = '<table class="who"><tr><th></th>' + COLS.map(function (c) { return '<th data-input="' + c.id + '" title="Race all six on this input">' + c.label + '</th>'; }).join('') + '</tr>';
  ORDER.forEach(function (a, ai) {
    h += '<tr><td class="nm" style="--c:' + SORTS[a].color + '">' + SORTS[a].short + '</td>';
    COLS.forEach(function (c, ci) {
      var col = data[ci], v = col[ai];
      var rank = 1 + col.filter(function (x) { return x < v; }).length;
      var shade = rank === 1 ? 'r1' : rank === 2 ? 'r2' : rank >= ORDER.length ? 'rL' : '';
      h += '<td class="' + shade + '" data-input="' + c.id + '">' + v + '<span>' + rank + '</span></td>';
    });
    h += '</tr>';
  });
  $('whoTable').innerHTML = h + '</table>';
  Array.prototype.forEach.call($('whoTable').querySelectorAll('[data-input]'), function (td) {
    td.addEventListener('click', function () { raceOn(td.dataset.input, null, true); });
  });
  // the sentences come from the table itself, so they stay true at every n
  var said = ORDER.map(function (a, ai) {
    var wins = [], loses = [];
    COLS.forEach(function (c, ci) {
      var col = data[ci], v = col[ai], mn = Math.min.apply(null, col), mx = Math.max.apply(null, col);
      if (mn === mx) return;
      if (v === mn) wins.push(c.label);
      if (v === mx) loses.push(c.label);
    });
    if (!wins.length && !loses.length) return '';
    return nm(a) + (wins.length ? ' fewest on <b>' + wins.join(', ') + '</b>' : '') + (wins.length && loses.length ? ';' : '') +
           (loses.length ? ' most on <b>' + loses.join(', ') + '</b>' : '') + '.';
  }).filter(Boolean);
  $('whoNote').innerHTML = '<p>Comparisons at n = ' + n + ', with each algorithm\u2019s rank on that input (1 = fewest; ties share a rank). No row wins everywhere:</p><p>' +
    said.join('<br>') + '</p><p>Click a column header to race all six on that input.</p>';
}

function renderCards(n, m) {
  var tri = n * (n - 1) / 2, lb = Math.ceil(A.log2fact(n));
  function pct(a, b) { return Math.round(100 * (a - b) / b); }
  var card = {
    bubble: {
      plus: ['Adaptive: sorted input costs <b>' + m.bubble.best.cmp + '</b> comparisons and no swaps, because a pass with no swap proves the array sorted.',
             'Stable and in place; the simplest correct sort to write.'],
      minus: ['Reversed input: <b>' + m.bubble.worst.cmp + '</b> comparisons and <b>' + m.bubble.worst.sw + '</b> swaps (' + m.bubble.worst.wr + ' writes), the most writing of any algorithm here.',
              'On random input the early exit barely helps: it still ran <b>' + fmt(m.bubble.passes, 1) + '</b> of n−1 = ' + (n - 1) + ' passes on average.',
              'Moves values one place per swap, so it needs at least one swap per inversion.']
    },
    selection: {
      plus: ['Fewest writes: at most n−1 = ' + (n - 1) + ' swaps on any input (' + m.selection.worst.wr + ' writes at worst), against n(n\u22121)/4 = ' + (n * (n - 1) / 4) + ' shifts on average for insertion sort. Matters when writing is expensive (flash memory, large records).',
             'Completely predictable: always exactly ' + tri + ' comparisons.'],
      minus: ['Not adaptive: an already sorted array still costs all <b>' + m.selection.best.cmp + '</b> comparisons.',
              'Wastes comparisons: each pass re-ranks values the previous pass already compared.',
              'Not stable: the long swap can jump a value over an equal one.']
    },
    insertion: {
      plus: ['Best case <b>' + m.insertion.best.cmp + '</b>, and nearly sorted input costs only <b>' + m.insertion.nearly.cmp + '</b>: its cost is n plus the number of inversions, so it is the right tool for almost-sorted data.',
             'Never wastes a comparison; stable; in place; can sort data as it arrives. Real libraries switch to it for small sub-arrays.'],
      minus: ['Reversed input: <b>' + m.insertion.worst.cmp + '</b> comparisons and as many shifts, ' + Math.round(m.insertion.worst.cmp / m.insertion.best.cmp) + '× its best.',
              'Average n(n\u22121)/4 + n \u2212 H\u2099 = ' + fmt(n * (n - 1) / 4 + n - A.harmonic(n), 1) + ' (measured ' + fmt(m.insertion.avg, 1) + '): it moves values one place at a time.']
    },
    merge: {
      plus: ['Guaranteed: even its worst case (<b>' + m.merge.worst.cmp + '</b>) is only ' + pct(m.merge.worst.cmp, lb) + '% above the log₂ n! = ' + lb + ' limit no comparison sort can beat.',
             'Never wastes a comparison, and it is stable.'],
      minus: ['Needs n = ' + n + ' extra cells for its buffers.',
              'Writes about 2n per level whatever the input: <b>' + m.merge.best.wr + '</b> writes even on already sorted data, where insertion sort writes ' + m.insertion.best.wr + '.',
              'Best case (' + m.merge.best.cmp + ') is still n log n: it cannot notice that the input was sorted.']
    },
    quick: {
      plus: ['Average <b>' + Math.round(m.quick.avg) + '</b> comparisons with few writes (' + Math.round(m.quick.avgW) + '), in place: the fastest in practice on random data, which is why it is the default in many libraries.',
             'Best case <b>' + m.quick.best.cmp + '</b> when every pivot is the median.'],
      minus: ['This version picks the last value as pivot, so <b>already sorted</b> input is its worst case: <b>' + m.quick.worst.cmp + '</b> comparisons and recursion depth ' + m.quick.worst.extra.maxDepth + '. Reversed and all-equal input (' + m.quick.equal.cmp + ') are just as bad.',
              'Not stable. The usual fix for the worst case is a random or median-of-three pivot, which makes it astronomically unlikely rather than impossible.']
    },
    heap: {
      plus: ['Guaranteed n log n <b>and</b> in place: the only one here with both. Worst found: <b>' + m.heap.worst.cmp + '</b>.',
             'Its spread is tiny (×' + fmt(m.heap.worst.cmp / m.heap.best.cmp, 2) + '): no input can ambush it.'],
      minus: ['About ' + fmt(m.heap.avg / m.merge.avg, 1) + '× merge sort’s comparisons on average (' + Math.round(m.heap.avg) + ' vs ' + Math.round(m.merge.avg) + ').',
              'Not adaptive: already sorted input costs ' + A.trace('heap', A.makeInput('sorted', n, 1), true).cmp + ', more than a random one.',
              'Not stable, and it jumps from index k to 2k, which is hard on caches.']
    }
  };
  $('caseCards').innerHTML = ORDER.map(function (a) {
    var c = card[a];
    return '<section class="panel swCard" style="--c:' + SORTS[a].color + '"><h3>' + SORTS[a].name + '</h3>' +
      '<ul class="plus">' + c.plus.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
      '<ul class="minus">' + c.minus.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
      '<p class="use"><b>Reach for it when:</b> ' + useWhen(a) + '</p></section>';
  }).join('');
}

function useWhen(a) {
  return {
    bubble: 'teaching, or checking whether a tiny array is already sorted.',
    selection: 'writes are far costlier than comparisons.',
    insertion: 'the data is small or nearly sorted, or arrives one value at a time.',
    merge: 'you need a guarantee and stability, and can spare n cells (linked lists, external sorting).',
    quick: 'the data is random-looking and in memory, with a pivot rule that defends the worst case.',
    heap: 'you need a hard n log n bound with no extra memory.'
  }[a];
}

function raceOn(input, algo, all) {
  var S = window.Race.S, n = +$('caseN').value;
  S.custom = null;
  S.n = n;
  $('nSel').value = String(n);
  S.preset = input;
  $('preset').value = input;
  if (all) S.algos = ORDER.slice();
  else if (algo && S.algos.indexOf(algo) < 0) { S.algos.push(algo); S.algos.sort(function (x, y) { return ORDER.indexOf(x) - ORDER.indexOf(y); }); }
  Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) {
    var on = S.algos.indexOf(c.dataset.algo) >= 0;
    c.classList.toggle('on', on); c.setAttribute('aria-checked', on);
  });
  document.querySelector('.tabs button[data-tab="race"]').click();
  window.Race.rebuild();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.Cases = { render: render };
$('caseN').addEventListener('change', render);

})();
