/* "How it's calculated": every count on the page as a formula, its
   parameters, and n plugged in.

   tex() turns the small piece of LaTeX these formulas use into MathML, which
   browsers typeset natively -- no library, no network, and the page still
   opens from file://. It knows \frac, \sum, sub/superscripts, floor/ceil,
   \log, \text, \mathrm and a handful of symbols, which is all this page needs.

   The derivations below are exact for these implementations (tools/check.js
   holds each one to the recorded runs), so plugging n in gives the number on
   the page. Where only a ceiling or a measurement exists, it says so. */

(function () {
'use strict';

var A = window.Sorts;

/* ------------------------------------------------------------ tex -> mathml */

var SYM = {
  cdot: '⋅', times: '×', le: '≤', ge: '≥', approx: '≈', ldots: '…', cdots: '⋯',
  lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', to: '→', infty: '∞',
  sum: '∑', mid: '|', ne: '≠', Rightarrow: '⇒'
};
var FENCE = { lceil: 1, rceil: 1, lfloor: 1, rfloor: 1 };

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function tex(src, display) {
  var p = { s: src, i: 0 };
  var body = seq(p, null);
  return '<math' + (display ? ' display="block"' : '') + '><mrow>' + body + '</mrow></math>';
}

function seq(p, end) {
  var out = '';
  while (p.i < p.s.length) {
    if (end && p.s[p.i] === end) { p.i++; break; }
    var a = atom(p);
    if (a === null) continue;
    out += scripts(p, a);
  }
  return out;
}

function group(p) {
  while (p.s[p.i] === ' ') p.i++;
  if (p.s[p.i] === '{') { p.i++; return '<mrow>' + seq(p, '}') + '</mrow>'; }
  var a = atom(p);
  return a === null ? '<mrow></mrow>' : a.html;
}

function scripts(p, a) {
  var sub = null, sup = null;
  for (var k = 0; k < 2; k++) {
    if (p.s[p.i] === '_') { p.i++; sub = group(p); }
    else if (p.s[p.i] === '^') { p.i++; sup = group(p); }
  }
  if (sub === null && sup === null) return a.html;
  if (a.big) {
    if (sub !== null && sup !== null) return '<munderover>' + a.html + sub + sup + '</munderover>';
    return sub !== null ? '<munder>' + a.html + sub + '</munder>' : '<mover>' + a.html + sup + '</mover>';
  }
  if (sub !== null && sup !== null) return '<msubsup>' + a.html + sub + sup + '</msubsup>';
  return sub !== null ? '<msub>' + a.html + sub + '</msub>' : '<msup>' + a.html + sup + '</msup>';
}

function readGroupRaw(p) {
  while (p.s[p.i] === ' ') p.i++;
  if (p.s[p.i] !== '{') return '';
  var depth = 0, start = ++p.i;
  for (; p.i < p.s.length; p.i++) {
    if (p.s[p.i] === '{') depth++;
    else if (p.s[p.i] === '}') { if (!depth) break; depth--; }
  }
  return p.s.slice(start, p.i++);
}

function atom(p) {
  var c = p.s[p.i];
  if (c === ' ') { p.i++; return null; }
  if (c === '{') { p.i++; return { html: '<mrow>' + seq(p, '}') + '</mrow>' }; }
  if (c === '\\') {
    p.i++;
    var m = /^[A-Za-z]+/.exec(p.s.slice(p.i));
    if (!m) {
      var ch = p.s[p.i++], gap = { ',': '0.17em', ':': '0.22em', ';': '0.28em', ' ': '0.3em' }[ch];
      return gap ? { html: '<mspace width="' + gap + '"/>' } : { html: '<mo>' + esc(ch) + '</mo>' };
    }
    var cmd = m[0];
    p.i += cmd.length;
    if (cmd === 'frac' || cmd === 'tfrac' || cmd === 'dfrac') {
      var num = group(p), den = group(p);
      return { html: '<mfrac' + (cmd === 'tfrac' ? ' displaystyle="false"' : '') + '>' + num + den + '</mfrac>' };
    }
    if (cmd === 'text') return { html: '<mtext>' + esc(readGroupRaw(p)) + '</mtext>' };
    if (cmd === 'mathrm') return { html: '<mi mathvariant="normal">' + esc(readGroupRaw(p)) + '</mi>' };
    if (cmd === 'log') return { html: '<mi>log</mi>' };
    if (cmd === 'quad') return { html: '<mspace width="1em"/>' };
    if (cmd === 'qquad') return { html: '<mspace width="2em"/>' };
    if (cmd === 'left' || cmd === 'right') {
      if (p.s[p.i] === '\\') return atom(p);     // \left\lfloor and friends
      var d = p.s[p.i++];
      return d === '.' ? null : { html: '<mo stretchy="true">' + esc(d) + '</mo>' };
    }
    if (cmd === 'sum') return { html: '<mo largeop="true" movablelimits="false">' + SYM.sum + '</mo>', big: true };
    if (SYM[cmd]) return { html: '<mo' + (FENCE[cmd] ? ' stretchy="false"' : '') + '>' + SYM[cmd] + '</mo>' };
    return { html: '<mi>' + esc(cmd) + '</mi>' };
  }
  if (/[0-9.]/.test(c)) {
    var num2 = /^[0-9]*\.?[0-9]+/.exec(p.s.slice(p.i))[0];
    p.i += num2.length;
    return { html: '<mn>' + num2 + '</mn>' };
  }
  if (/[A-Za-z]/.test(c)) { p.i++; return { html: '<mi>' + c + '</mi>' }; }
  p.i++;
  if (c === '-') c = '−';
  // plain brackets keep their size; only \left / \right stretch
  if ('()[]|'.indexOf(c) >= 0) return { html: '<mo stretchy="false">' + esc(c) + '</mo>' };
  return { html: '<mo>' + esc(c) + '</mo>' };
}

/* --------------------------------------------------------------- helpers */

function lg(n) { return Math.log(n) / Math.LN2; }
function f(x, d) { return (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d); }
function num(x) { return Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : f(x, 2); }
var N = ['n', 'number of values being sorted'];

/* A derivation: { title, formula, params:[[symbol, meaning, value]], steps:[tex], value, kind, note }
   kind: exact (plugging in gives the count), expected (an average over all
   inputs), ceiling (an upper bound the count never passes), measured (no
   closed form; the number comes from running it). */

function sumTerms(first, last) {
  if (first === last) return String(first);
  if (Math.abs(first - last) <= 3) { var t = [], k; for (k = first; first > last ? k >= last : k <= last; first > last ? k-- : k++) t.push(k); return t.join(' + '); }
  return first + ' + ' + (first > last ? first - 1 : first + 1) + ' + \\cdots + ' + last;
}

var CASE = {};

CASE.bubble = {
  best: function (n) {
    return { formula: 'C = n - 1', kind: 'exact', value: n - 1,
      why: 'One pass compares each of the n − 1 neighbour pairs once, makes no swap, and the early exit stops the sort.',
      params: [N], steps: ['C = ' + n + ' - 1 = ' + (n - 1)] };
  },
  worst: function (n) {
    return { formula: 'C = \\sum_{p=1}^{n-1} (n - p) = \\frac{n(n-1)}{2}', kind: 'exact', value: n * (n - 1) / 2,
      why: 'Reversed input needs all n − 1 passes, and pass p compares the n − p pairs not yet locked at the end.',
      params: [N, ['p', 'pass number, 1 to n − 1', '']],
      steps: ['C = ' + sumTerms(n - 1, 1) + ' = \\frac{' + n + ' \\cdot ' + (n - 1) + '}{2} = ' + n * (n - 1) / 2] };
  },
  avg: function (n, m) {
    return { formula: 'C = \\sum_{p=1}^{P} (n - p)', kind: 'measured', value: m.avg,
      why: 'Each pass p still costs n − p, but the number of passes P depends on the input: the sort stops after the first pass with no swap. No simple closed form gives its average, so this one is measured.',
      params: [N, ['P', 'passes actually run (1 to n − 1); on random input it varies', 'mean ' + f(m.passes, 1)]],
      steps: ['n - 1 = ' + (n - 1) + ' \\;\\le\\; C \\;\\le\\; \\frac{n(n-1)}{2} = ' + n * (n - 1) / 2],
      note: 'Measured mean over ' + m.samples + ' random inputs: ' + f(m.avg, 1) + '.' };
  }
};

function selection(label) {
  return function (n) {
    return { formula: 'C = \\sum_{i=0}^{n-2} (n - 1 - i) = \\frac{n(n-1)}{2}', kind: 'exact', value: n * (n - 1) / 2,
      why: 'Pass i scans every value after position i to find the minimum, whatever the input. ' + label,
      params: [N, ['i', 'the position being filled, 0 to n − 2', '']],
      steps: ['C = ' + sumTerms(n - 1, 1) + ' = \\frac{' + n + ' \\cdot ' + (n - 1) + '}{2} = ' + n * (n - 1) / 2] };
  };
}
CASE.selection = {
  best: selection('Sorted input changes only the swaps: zero.'),
  avg: selection('Comparisons do not depend on the input at all.'),
  worst: selection('Rotated input changes only the swaps: n − 1 of them.')
};

var INS_PARAMS = [N,
  ['I', 'inversions in the input: pairs in the wrong order. Each one costs one shift, and each shift one comparison', ''],
  ['f', 'keys smaller than everything before them. They walk to the front, so the comparison that would stop them never happens', '']];
function insParams(I, fr) { return INS_PARAMS.map(function (r, k) { return [r[0], r[1], k === 1 ? String(I) : k === 2 ? String(fr) : String(r[2] || '')]; }); }

CASE.insertion = {
  best: function (n) {
    return { formula: 'C = I + (n - 1) - f', kind: 'exact', value: n - 1,
      why: 'Sorted input has no inversions and no key reaches the front: each key costs exactly the one comparison that stops it.',
      params: insParams(0, 0).map(function (r) { if (r[0] === 'n') r[2] = String(n); return r; }),
      steps: ['C = 0 + (' + n + ' - 1) - 0 = ' + (n - 1)] };
  },
  worst: function (n) {
    var I = n * (n - 1) / 2;
    return { formula: 'C = I + (n - 1) - f', kind: 'exact', value: I,
      why: 'Reversed input: every pair is inverted, and every key is the smallest so far, so all n − 1 of them reach the front.',
      params: insParams('n(n−1)/2 = ' + I, n - 1).map(function (r) { if (r[0] === 'n') r[2] = String(n); return r; }),
      steps: ['C = ' + I + ' + (' + n + ' - 1) - ' + (n - 1) + ' = ' + I] };
  },
  avg: function (n, m) {
    var H = A.harmonic(n), v = n * (n - 1) / 4 + n - H;
    return { formula: '\\mathrm{E}[C] = \\mathrm{E}[I] + (n - 1) - \\mathrm{E}[f] = \\frac{n(n-1)}{4} + n - H_n', kind: 'expected', value: v,
      why: 'Any given pair is inverted with probability ½, so E[I] = n(n−1)/4. The key at position i is the smallest so far with probability 1/(i+1), so E[f] = Hₙ − 1.',
      params: [N,
        ['\\mathrm{E}[\\,\\cdot\\,]', 'the average over every possible ordering of the input', ''],
        ['H_n', 'the n-th harmonic number, 1 + ½ + ⅓ + … + 1/n', f(H, 3)]],
      steps: ['\\mathrm{E}[C] = \\frac{' + n + ' \\cdot ' + (n - 1) + '}{4} + ' + n + ' - ' + f(H, 3) + ' = ' + f(v, 2)],
      note: 'Measured mean over ' + m.samples + ' random inputs: ' + f(m.avg, 1) + '.' };
  }
};

var MERGE_PARAMS = [
  ['a,\\, b', 'sizes of the two sorted halves being merged', ''],
  ['r', 'values left in one half when the other runs out; they are copied without comparing', '']];

CASE.merge = {
  best: function (n) {
    var v = A.mergeSortedCount(n), k = Math.round(lg(n)), pow = Math.pow(2, k) === n;
    return { formula: pow ? 'C = \\sum_{\\text{merges}} a = \\frac{n}{2} \\log_2 n' : 'C = \\sum_{\\text{merges}} a', kind: 'exact', value: v,
      why: 'Every merge is C = a + b − r. On sorted input the left half always runs out first, leaving all b values of the right half: r = b, so each merge costs just a. Every level holds n values, so its left halves hold n/2, and there are log₂ n levels.',
      params: [N].concat(MERGE_PARAMS, [['\\log_2 n', 'levels of merging (halving n until 1)', pow ? String(k) : f(lg(n), 2)]]),
      steps: pow ? ['C = \\frac{' + n + '}{2} \\cdot ' + k + ' = ' + v] : ['C = ' + v] };
  },
  worst: function (n) {
    var L = Math.ceil(lg(n)), v = n * L - Math.pow(2, L) + 1;
    return { formula: 'C = \\sum_{\\text{merges}} (a + b - 1) = n \\lceil \\log_2 n \\rceil - 2^{\\lceil \\log_2 n \\rceil} + 1', kind: 'exact', value: v,
      why: 'Interleaved input makes the halves alternate to the very end, so only one value is ever left over: r = 1 in every merge. The a + b add up to n per level over ⌈log₂ n⌉ levels, and the −1s once per merge.',
      params: [N].concat(MERGE_PARAMS, [['\\lceil \\log_2 n \\rceil', 'levels of merging', String(L)]]),
      steps: ['C = ' + n + ' \\cdot ' + L + ' - 2^{' + L + '} + 1 = ' + (n * L) + ' - ' + Math.pow(2, L) + ' + 1 = ' + v] };
  },
  avg: function (n, m) {
    var v = A.mergeAvgCount(n), k = Math.round(lg(n)), pow = Math.pow(2, k) === n, terms = [], j, s = 0;
    for (j = 0; j < k; j++) { terms.push('\\tfrac{1}{' + (Math.pow(2, j) + 1) + '}'); s += 1 / (Math.pow(2, j) + 1); }
    return { formula: pow ? '\\mathrm{E}[C] = \\sum_{\\text{merges}} \\left(a + b - \\frac{a}{b+1} - \\frac{b}{a+1}\\right) = n \\log_2 n - n \\sum_{j=0}^{k-1} \\frac{1}{2^j + 1}'
                         : '\\mathrm{E}[C] = \\sum_{\\text{merges}} \\left(a + b - \\frac{a}{b+1} - \\frac{b}{a+1}\\right)', kind: 'expected', value: v,
      why: 'When two random sorted halves merge, the expected number of a-values left over after b runs out is a/(b+1), and the same the other way round. Subtract those expected leftovers from a + b in every merge.',
      params: [N].concat(MERGE_PARAMS, pow ? [['k', 'levels of merging, log₂ n', String(k)], ['j', 'level, counting up from the smallest merges (halves of size 2ʲ)', '']] : []),
      steps: pow ? ['\\mathrm{E}[C] = ' + n + ' \\cdot ' + k + ' - ' + n + '\\left(' + terms.join(' + ') + '\\right) = ' + (n * k) + ' - ' + f(n * s, 2) + ' = ' + f(v, 2)] : ['\\mathrm{E}[C] = ' + f(v, 2)],
      note: 'Measured mean over ' + m.samples + ' random inputs: ' + f(m.avg, 1) + '.' };
  }
};

var QUICK_S = ['s', 'size of the range being partitioned: every value but the pivot is compared with the pivot once', ''];

CASE.quick = {
  best: function (n) {
    var a = (n - 1) >> 1, b = n - 1 - a, v = A.quickBestCount(n);
    return { formula: 'C(n) = (n - 1) + C\\left(\\left\\lfloor \\tfrac{n-1}{2} \\right\\rfloor\\right) + C\\left(\\left\\lceil \\tfrac{n-1}{2} \\right\\rceil\\right), \\quad C(0) = C(1) = 0', kind: 'exact', value: v,
      why: 'With the median always last, the partition costs n − 1 and leaves two halves of the remaining n − 1 values, which are sorted the same way.',
      params: [N, ['C(k)', 'comparisons to sort k values this way', '']],
      steps: ['C(' + n + ') = ' + (n - 1) + ' + C(' + a + ') + C(' + b + ') = ' + (n - 1) + ' + ' + A.quickBestCount(a) + ' + ' + A.quickBestCount(b) + ' = ' + v] };
  },
  avg: function (n, m) {
    var H = A.harmonic(n), v = 2 * (n + 1) * H - 4 * n;
    return { formula: '\\mathrm{E}[C] = 2(n + 1) H_n - 4n', kind: 'expected', value: v,
      why: 'On random input the pivot’s rank is equally likely to be anything, so E[C(n)] = (n − 1) + (2/n)(E[C(0)] + … + E[C(n−1)]). That recurrence solves to this.',
      params: [N, ['\\mathrm{E}[\\,\\cdot\\,]', 'the average over every possible ordering of the input', ''], ['H_n', 'the n-th harmonic number, 1 + ½ + ⅓ + … + 1/n', f(H, 3)]],
      steps: ['\\mathrm{E}[C] = 2 \\cdot ' + (n + 1) + ' \\cdot ' + f(H, 3) + ' - 4 \\cdot ' + n + ' = ' + f(v, 2)],
      note: 'Measured mean over ' + m.samples + ' random inputs: ' + f(m.avg, 1) + '. The textbook "≈ 1.39 n log₂ n" is the same thing for very large n only.' };
  },
  worst: function (n) {
    return { formula: 'C = \\sum_{s=2}^{n} (s - 1) = \\frac{n(n-1)}{2}', kind: 'exact', value: n * (n - 1) / 2,
      why: 'On sorted input the last value is always the largest, so each partition peels off only the pivot: ranges of size n, n − 1, …, 2.',
      params: [N, QUICK_S],
      steps: ['C = ' + sumTerms(n - 1, 1) + ' = \\frac{' + n + ' \\cdot ' + (n - 1) + '}{2} = ' + n * (n - 1) / 2] };
  }
};

function heapCase(label) {
  return function (n, m, which) {
    var L = Math.floor(lg(n)), cap = 2 * n * L, t = which === 'avg' ? null : m[which];
    var val = which === 'avg' ? m.avg : t.cmp;
    return { formula: 'C = C_{\\text{build}} + C_{\\text{extract}} \\;\\le\\; 2n \\lfloor \\log_2 n \\rfloor', kind: 'ceiling', value: val,
      why: 'Each step of a sift-down costs at most 2 comparisons (find the larger child, then compare the parent with it) and moves one level down, and a heap has ⌊log₂ n⌋ levels below the root. ' + label + ' No simple formula gives the exact count, so it is measured and checked against this ceiling.',
      params: [N, ['\\lfloor \\log_2 n \\rfloor', 'levels below the root of a heap of n values', String(L)],
               ['C_{\\text{build}}', 'comparisons while building the heap', t ? String(t.extra.buildCmp) : ''],
               ['C_{\\text{extract}}', 'comparisons while moving each maximum to the end', t ? String(t.extra.extractCmp) : '']],
      steps: (t ? ['C = ' + t.extra.buildCmp + ' + ' + t.extra.extractCmp + ' = ' + t.cmp] : []).concat(['2n \\lfloor \\log_2 n \\rfloor = 2 \\cdot ' + n + ' \\cdot ' + L + ' = ' + cap]),
      note: which === 'avg' ? 'Measured mean over ' + m.samples + ' random inputs: ' + f(m.avg, 1) + '.' : 'Found by a seeded search over swaps of the input.' };
  };
}
CASE.heap = {
  best: heapCase('The best input was found by search.'),
  avg: heapCase('On random input the count lands well under the ceiling.'),
  worst: heapCase('The worst input was found by search; even it stays under the ceiling.')
};

/* ------------------------------------------------- this run, in a race lane */

function runDerivation(name, tr) {
  var n = tr.n, v = tr.input;
  if (name === 'bubble') {
    var P = tr.extra.passes;
    return { formula: 'C = \\sum_{p=1}^{P} (n - p)', kind: 'exact', value: tr.cmp,
      why: 'Pass p compares the n − p neighbour pairs not yet locked at the end. The sort stops after the first pass that makes no swap, so P can be less than n − 1.',
      params: [[N[0], N[1], String(n)], ['P', 'passes this run made' + (P < n - 1 ? ' (stopped early)' : ''), String(P)], ['p', 'pass number', '']],
      steps: ['C = ' + sumTerms(n - 1, n - P) + ' = ' + tr.cmp] };
  }
  if (name === 'selection') {
    var d = CASE.selection.avg(n);
    d.params[0] = [N[0], N[1], String(n)];
    return d;
  }
  if (name === 'insertion') {
    var I = tr.inv0, fr = A.frontReachers(v);
    return { formula: 'C = I + (n - 1) - f', kind: 'exact', value: tr.cmp,
      why: 'Each shift costs one comparison, and each key costs one more to stop, except keys that walk all the way to the front.',
      params: insParams(I, fr).map(function (r) { if (r[0] === 'n') r[2] = String(n); return r; }),
      steps: ['C = ' + I + ' + (' + n + ' - 1) - ' + fr + ' = ' + tr.cmp] };
  }
  if (name === 'merge') {
    var sizes = 0, merges = 0, left = 0;
    tr.nodes.forEach(function (nd) { if (nd.hi - nd.lo >= 2) { sizes += nd.hi - nd.lo; merges++; } });
    tr.events.forEach(function (e) { if (e.k === 'drain') left += e.cost2; });
    var L = Math.ceil(lg(n));
    return { formula: 'C = \\sum_{\\text{merges}} (a + b - r) \\;\\le\\; n \\lceil \\log_2 n \\rceil - 2^{\\lceil \\log_2 n \\rceil} + 1', kind: 'exact', value: tr.cmp,
      why: 'Each comparison in a merge outputs one value, until one half runs out; the r values left in the other half are copied without comparing. At worst r = 1 every time, which gives the ceiling.',
      params: [[N[0], N[1], String(n)], ['a,\\, b', 'sizes of the two halves in each merge', 'add up to ' + sizes + ' over ' + merges + ' merges'],
               ['r', 'values left over and copied for free in each merge', 'add up to ' + left], ['\\lceil \\log_2 n \\rceil', 'levels of merging', String(L)]],
      steps: ['C = ' + sizes + ' - ' + left + ' = ' + tr.cmp, '\\text{ceiling: } ' + n + ' \\cdot ' + L + ' - 2^{' + L + '} + 1 = ' + (n * L - Math.pow(2, L) + 1)] };
  }
  if (name === 'quick') {
    var S = 0, k = 0;
    tr.nodes.forEach(function (nd) { var s = nd.hi - nd.lo; if (s >= 2) { S += s; k++; } });
    return { formula: 'C = \\sum_{\\text{partitions}} (s - 1) \\;\\le\\; \\frac{n(n-1)}{2}', kind: 'exact', value: tr.cmp,
      why: 'Partitioning a range of s values compares the other s − 1 with the pivot, once each. Even pivots make the ranges halve; lopsided ones make them shrink by one, which gives the ceiling.',
      params: [[N[0], N[1], String(n)], QUICK_S.slice(0, 2).concat(['add up to ' + S]), ['k', 'partitions this run made (one per range of 2 or more)', String(k)]],
      steps: ['C = ' + S + ' - ' + k + ' = ' + tr.cmp, '\\text{ceiling: } \\frac{' + n + ' \\cdot ' + (n - 1) + '}{2} = ' + n * (n - 1) / 2] };
  }
  var hc = heapCase('')(n, { best: tr }, 'best');
  hc.note = '';
  return hc;
}

/* ------------------------------------------------------------------ render */

var KIND = {
  exact: 'Exact: plugging n in gives the count.',
  expected: 'Average over all inputs: plugging n in gives the expected count.',
  ceiling: 'Ceiling: the count can never go above this.',
  measured: 'No simple closed form: the count is measured.'
};

function render(d) {
  return '<div class="howFormula">' + tex(d.formula, true) + '</div>' +
    '<p class="howWhy">' + esc(d.why) + '</p>' +
    '<table class="howParams"><tr><th>symbol</th><th>meaning</th><th>here</th></tr>' +
    d.params.map(function (r) { return '<tr><td class="sym">' + tex(r[0]) + '</td><td>' + esc(r[1]) + '</td><td class="val">' + esc(r[2] || '') + '</td></tr>'; }).join('') +
    '</table>' +
    '<div class="howSteps"><span class="lbl2">Plug in n</span>' + d.steps.map(function (s) { return tex(s, true); }).join('') + '</div>' +
    '<p class="howKind ' + d.kind + '">' + KIND[d.kind] + (d.note ? ' ' + esc(d.note) : '') + '</p>';
}

function forCase(algo, kind, n, m) {
  var d = CASE[algo][kind](n, m, kind);
  d.params.forEach(function (r, i) { if (r[0] === 'n' && !r[2]) d.params[i] = [r[0], r[1], String(n)]; });
  return d;
}

window.How = { tex: tex, CASE: CASE, forCase: forCase, run: runDerivation, render: render, num: num };

})();
