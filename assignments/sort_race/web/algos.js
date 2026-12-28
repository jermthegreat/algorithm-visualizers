/* The six classical sorts, recorded.

   Each algorithm below is the code in ../../sorting/lab_<name>/solution/<Name>.cpp, with
   the same comparisons counted at the same places, so this page and the six
   labs report the same numbers on the same input (tools/check.js proves it
   against the compiled lab binaries).

   Nothing here animates. Each sort runs once, start to finish, and every
   comparison, swap and write becomes an event carrying the array order and the
   running totals after it. The page only plays that record back, which is why
   stepping backwards, scrubbing and the charts all cost nothing: they are reads
   of the same list.

   The array is always held as a permutation of element ids (ord[position] =
   id). Two algorithms do not literally keep one: insertion sort lifts its key
   out and leaves a gap, and merge sort copies into L and R and overwrites v.
   Both are drawn as the permutation their state logically is -- the key sits
   in the gap, and a merge reads "merged so far, then what is left of L, then
   what is left of R" -- which is what makes inversions and moves meaningful at
   every step. The writes are still counted as the C++ performs them. */

(function (root) {
'use strict';

function pop32(x) {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

function countInversions(a) {
  var c = 0, i, j;
  for (i = 0; i < a.length; i++) for (j = i + 1; j < a.length; j++) if (a[i] > a[j]) c++;
  return c;
}

/* ---------------------------------------------------------------- recorder */

function Rec(values, light) {
  var n = values.length, i;
  this.n = n;
  this.V = values.slice();
  this.light = !!light;          // light: counters only, for the scaling sweep at large n
  this.ord = [];
  for (i = 0; i < n; i++) this.ord.push(i);
  this.cmp = 0; this.wr = 0; this.sw = 0; this.sh = 0;
  this.depth = 0; this.maxDepth = 0; this.aux = 0; this.maxAux = 0;
  this.extra = {};               // algorithm-specific counters, named as the lab names them
  if (this.light) return;

  this.inv = countInversions(values);
  this.inv0 = this.inv;
  this.know = 0;
  // Known order as a transitive closure over element ids: succ[x] holds every
  // y with x <= y implied by the comparisons so far. Two 32-bit words per set
  // because n <= 64 on the race page.
  this.S0 = new Uint32Array(n); this.S1 = new Uint32Array(n);
  this.P0 = new Uint32Array(n); this.P1 = new Uint32Array(n);
  this.pairTick = {};            // "a,b" -> comparison number that first settled it directly

  this.events = [];
  this.rounds = [];              // [{label, cmp, wr, lo, hi}] -- what the work strip draws
  this.round = -1;
  this.nodes = [];               // recursion nodes for merge / quick: {lo, hi, d, s, e, p, pe}
  this.stack = [];
  this.view = { ptr: [], regions: [], fin: new Uint8Array(n), runs: [], lifted: -1, mark: -1, heapEnd: n, path: [] };
  this._snap = this.ord.slice();
  this._dirty = false;
}

Rec.prototype.val = function (p) { return this.V[this.ord[p]]; };

Rec.prototype.setView = function (patch) {
  if (this.light) return;
  var v = {}, k;
  for (k in this.view) v[k] = this.view[k];
  for (k in patch) v[k] = patch[k];
  this.view = v;
};

Rec.prototype.lock = function (from, to) {   // positions [from, to] are final
  if (this.light) return;
  var f = new Uint8Array(this.view.fin), p;
  for (p = Math.max(0, from); p <= Math.min(this.n - 1, to); p++) f[p] = 1;
  this.setView({ fin: f });
};

Rec.prototype.push = function (ev) {
  if (this.light) return ev;
  if (this._dirty) { this._snap = this.ord.slice(); this._dirty = false; }
  ev.ord = this._snap;
  ev.view = this.view;
  ev.C = this.cmp; ev.W = this.wr; ev.I = this.inv; ev.K = this.know;
  ev.D = this.depth; ev.A = this.aux; ev.R = this.round;
  ev.N = this.stack.length ? this.stack[this.stack.length - 1] : -1;
  if (this.round >= 0) { var r = this.rounds[this.round]; ev.X = [r.lo, r.hi]; }
  ev.ex = {};
  for (var k in this.extra) ev.ex[k] = this.extra[k];
  ev.sw = this.sw; ev.sh = this.sh;
  this.events.push(ev);
  return ev;
};

Rec.prototype.note = function (say, line, extra) {
  if (this.light) return;
  var ev = { k: 'note', say: say, line: line };
  if (extra) for (var key in extra) ev[key] = extra[key];
  this.push(ev);
};

Rec.prototype.beginRound = function (label) {
  if (this.light) return;
  this.rounds.push({ label: label, cmp: 0, wr: 0, lo: Infinity, hi: -Infinity });
  this.round = this.rounds.length - 1;
};

Rec.prototype.touch = function (p) {
  if (this.light || this.round < 0) return;
  var r = this.rounds[this.round];
  if (p < r.lo) r.lo = p;
  if (p > r.hi) r.hi = p;
};

Rec.prototype.addWrites = function (k) {
  this.wr += k;
  if (!this.light && this.round >= 0) this.rounds[this.round].wr += k;
};

/* Compare the values at positions p and q with op. Returns the boolean the C++
   gets. Records which element turned out smaller and what that taught. */
Rec.prototype.compare = function (p, q, op, line, say) {
  var a = this.val(p), b = this.val(q), res;
  if (op === '>') res = a > b;
  else if (op === '<') res = a < b;
  else if (op === '<=') res = a <= b;
  else res = a >= b;
  this.cmp++;
  if (this.light) return res;

  if (this.round >= 0) this.rounds[this.round].cmp++;
  this.touch(p); this.touch(q);
  var ia = this.ord[p], ib = this.ord[q];
  // which element the outcome proves is the smaller-or-equal one
  var aFirst = (op === '<' || op === '<=') ? res : !res;
  var lo = aFirst ? ia : ib, hi = aFirst ? ib : ia;
  var learnt = this.learn(lo, hi);

  var ev = {
    k: 'cmp', p: p, q: q, op: op, res: res, line: line,
    a: a, b: b, gain: learnt.gain, redundant: learnt.redundant, why: learnt.why,
    say: say || ('v[' + p + ']=' + a + ' ' + op + ' v[' + q + ']=' + b + ' ?  ' + (res ? 'yes' : 'no'))
  };
  this.push(ev);
  return res;
};

Rec.prototype.has = function (x, y) {   // is x <= y already known?
  return y < 32 ? (this.S0[x] >>> y) & 1 : (this.S1[x] >>> (y - 32)) & 1;
};

Rec.prototype.learn = function (lo, hi) {
  var n = this.n, S0 = this.S0, S1 = this.S1, P0 = this.P0, P1 = this.P1, x, y;
  var key = lo < hi ? lo + ',' + hi : hi + ',' + lo;
  if (this.has(lo, hi)) {
    var why;
    if (this.pairTick[key]) why = 'this pair was already compared (comparison ' + this.pairTick[key] + ')';
    else {
      var mid = -1;
      for (y = 0; y < n && mid < 0; y++) if (y !== lo && y !== hi && this.has(lo, y) && this.has(y, hi)) mid = y;
      why = mid >= 0 ? ('already implied: ' + this.V[lo] + ' \u2264 ' + this.V[mid] + ' \u2264 ' + this.V[hi])
                     : 'already implied by earlier comparisons';
    }
    return { gain: 0, redundant: true, why: why };
  }
  // If only the opposite order was known, the two values are equal. That is
  // still news -- the equality has to propagate, or a later chain through this
  // pair goes missing -- so fall through and add the edge.
  this.pairTick[key] = this.cmp;
  // A = everything known <= lo, B = everything known >= hi. Every (a, b) pair
  // across them is now ordered.
  var A0 = P0[lo], A1 = P1[lo], B0 = S0[hi], B1 = S1[hi];
  if (lo < 32) A0 |= (1 << lo) >>> 0; else A1 |= (1 << (lo - 32)) >>> 0;
  if (hi < 32) B0 |= (1 << hi) >>> 0; else B1 |= (1 << (hi - 32)) >>> 0;
  A0 >>>= 0; A1 >>>= 0; B0 >>>= 0; B1 >>>= 0;
  var gain = 0;
  // m0/m1 clear x's own bit: after an equality A and B can share members,
  // and an element is not a pair with itself
  var m0, m1;
  for (x = 0; x < n; x++) {
    var inA = x < 32 ? (A0 >>> x) & 1 : (A1 >>> (x - 32)) & 1;
    if (!inA) continue;
    m0 = x < 32 ? ~(1 << x) : -1; m1 = x < 32 ? -1 : ~(1 << (x - 32));
    S0[x] = (S0[x] | (B0 & m0)) >>> 0; S1[x] = (S1[x] | (B1 & m1)) >>> 0;
  }
  for (x = 0; x < n; x++) {
    var inB = x < 32 ? (B0 >>> x) & 1 : (B1 >>> (x - 32)) & 1;
    if (!inB) continue;
    m0 = x < 32 ? ~(1 << x) : -1; m1 = x < 32 ? -1 : ~(1 << (x - 32));
    P0[x] = (P0[x] | (A0 & m0)) >>> 0; P1[x] = (P1[x] | (A1 & m1)) >>> 0;
  }
  // Recount rather than add up per-x gains: after an equality a pair inside
  // A and B both would be counted from each end.
  var total = 0;
  for (x = 0; x < n; x++) total += pop32((S0[x] | P0[x]) >>> 0) + pop32((S1[x] | P1[x]) >>> 0);
  total /= 2;
  gain = total - this.know;
  this.know = total;
  return { gain: gain, redundant: false, why: '' };
};

/* Exchange positions p and q. writes: the two array stores the C++ makes. */
Rec.prototype.swap = function (p, q, line, say) {
  this.sw++;
  this.addWrites(2);
  if (this.light) { var t0 = this.ord[p]; this.ord[p] = this.ord[q]; this.ord[q] = t0; return; }
  var d = 0;
  if (p !== q) {
    var lo = Math.min(p, q), hi = Math.max(p, q), x = this.val(lo), y = this.val(hi), z, k;
    if (x > y) d--; else if (x < y) d++;
    for (k = lo + 1; k < hi; k++) {
      z = this.val(k);
      d += (y > z) + (z > x) - (x > z) - (z > y);
    }
  }
  var t = this.ord[p]; this.ord[p] = this.ord[q]; this.ord[q] = t;
  this._dirty = true;
  this.inv += d;
  this.push({ k: 'swap', p: p, q: q, line: line, dInv: d, cost2: 2,
              say: say || ('swap v[' + p + '] ↔ v[' + q + ']') });
};

/* Take the element at position from and put it at position to, everything in
   between sliding one place. One write: the store that lands it. */
Rec.prototype.move = function (from, to, line, say, kind) {
  this.addWrites(1);
  var id = this.ord[from];
  if (this.light) { this.ord.splice(from, 1); this.ord.splice(to, 0, id); return; }
  var x = this.V[id], d = 0, k, z;
  if (to < from) for (k = to; k < from; k++) { z = this.val(k); d += (x > z) - (z > x); }
  else for (k = from + 1; k <= to; k++) { z = this.val(k); d += (z > x) - (x > z); }
  this.ord.splice(from, 1); this.ord.splice(to, 0, id);
  this._dirty = true;
  this.inv += d;
  this.push({ k: kind || 'move', p: from, q: to, line: line, dInv: d, cost2: 1, say: say });
};

/* Writes that change nothing in the logical picture (merge's copies into L
   and R, a write that lands a value where it already is). */
Rec.prototype.writes = function (k, line, say, kind) {
  this.addWrites(k);
  if (this.light || k === 0) return;
  this.push({ k: kind || 'write', line: line, cost2: k, say: say });
};

Rec.prototype.enter = function (lo, hi, label) {
  this.depth++;
  if (this.depth > this.maxDepth) this.maxDepth = this.depth;
  if (this.light) return -1;
  var id = this.nodes.length;
  this.nodes.push({ lo: lo, hi: hi, d: this.stack.length, s: this.events.length, e: Infinity, p: -1, pe: Infinity, label: label });
  this.stack.push(id);
  return id;
};

Rec.prototype.leave = function () {
  this.depth--;
  if (this.light) return;
  var id = this.stack.pop();
  this.nodes[id].e = this.events.length;
  this.push({ k: 'ret', line: 0, say: '' });
};

Rec.prototype.setAux = function (k) {
  this.aux = k;
  if (k > this.maxAux) this.maxAux = k;
};

Rec.prototype.finish = function () {
  if (this.light) return this.summary();
  this.lock(0, this.n - 1);
  this.setView({ ptr: [], regions: [], runs: [], lifted: -1, mark: -1, path: [] });
  this.push({ k: 'done', line: 0, say: 'sorted' });
  return this.summary();
};

Rec.prototype.summary = function () {
  var out = { cmp: this.cmp, wr: this.wr, sw: this.sw, sh: this.sh, maxDepth: this.maxDepth, maxAux: this.maxAux, extra: this.extra };
  if (this.light) return out;
  var ord = this.ord, vals = [], i;
  for (i = 0; i < ord.length; i++) vals.push(this.V[ord[i]]);
  out.values = vals;
  out.events = this.events;
  out.rounds = this.rounds;
  out.nodes = this.nodes;
  out.inv0 = this.inv0;
  out.pairs = this.n * (this.n - 1) / 2;
  // cumulative cost under the two clocks, for playback lookup
  var T1 = new Int32Array(this.events.length), T2 = new Int32Array(this.events.length), e;
  for (e = 0; e < this.events.length; e++) {
    T1[e] = this.events[e].C;
    T2[e] = this.events[e].C + this.events[e].W;
  }
  out.T = { cmp: T1, ops: T2 };
  return out;
};

/* ------------------------------------------------------------------ the six */

var SORTS = {};

SORTS.bubble = {
  name: 'Bubble sort', short: 'Bubble', color: '#9D2235',
  bigO: { best: 'n', avg: 'n²', worst: 'n²' }, space: '1', stable: true,
  roundName: 'pass', strip: 'rows',
  code: [
    'for (i = 0; i < n-1 && swapped; ++i) {',
    '  swapped = false;',
    '  for (j = 0; j < n-1-i; ++j) {',
    '    if (v[j] > v[j+1]) {',
    '      swap(v[j], v[j+1]);',
    '      swapped = true;',
    '    }',
    '  }',
    '}'
  ],
  run: function (R) {
    var n = R.n, swapped = true, i, j;
    R.extra.passes = 0;
    for (i = 0; i < n - 1 && swapped; ++i) {
      R.beginRound('pass ' + (i + 1));
      swapped = false;
      R.setView({ ptr: [], regions: [{ a: 0, b: n - 1 - i, cls: 'scan' }] });
      R.note('pass ' + (i + 1) + ': the largest unsorted value will ride to position ' + (n - 1 - i), 1);
      for (j = 0; j < n - 1 - i; ++j) {
        R.setView({ ptr: [{ p: j, t: 'j' }, { p: j + 1, t: 'j+1' }] });
        if (R.compare(j, j + 1, '>', 4)) {
          R.swap(j, j + 1, 5);
          swapped = true;
        }
      }
      R.extra.passes++;
      if (!swapped) {
        R.lock(0, n - 1);
        R.note('no swap in this whole pass: every adjacent pair is in order, so the array is sorted. Stop early.', 1, { tag: 'early exit' });
      } else {
        R.lock(n - 1 - i, n - 1);
      }
    }
    return R.finish();
  }
};

SORTS.selection = {
  name: 'Selection sort', short: 'Selection', color: '#D9822B',
  bigO: { best: 'n²', avg: 'n²', worst: 'n²' }, space: '1', stable: false,
  roundName: 'pass', strip: 'rows',
  code: [
    'for (i = 0; i < n-1; ++i) {',
    '  minIdx = i;',
    '  for (j = i+1; j < n; ++j)',
    '    if (v[j] < v[minIdx]) minIdx = j;',
    '  if (minIdx != i) swap(v[i], v[minIdx]);',
    '}'
  ],
  run: function (R) {
    var n = R.n, i, j, minIdx;
    for (i = 0; i < n - 1; ++i) {
      R.beginRound('pass ' + (i + 1));
      minIdx = i;
      R.touch(i);
      R.setView({ mark: i, ptr: [{ p: i, t: 'i' }], regions: [{ a: i, b: n - 1, cls: 'scan' }] });
      R.note('pass ' + (i + 1) + ': scan v[' + i + '..' + (n - 1) + '] for the minimum', 2);
      for (j = i + 1; j < n; ++j) {
        R.setView({ ptr: [{ p: i, t: 'i' }, { p: minIdx, t: 'min' }, { p: j, t: 'j' }] });
        if (R.compare(j, minIdx, '<', 4)) {
          minIdx = j;
          R.setView({ mark: minIdx, ptr: [{ p: i, t: 'i' }, { p: minIdx, t: 'min' }] });
          R.note('new minimum: v[' + j + ']=' + R.val(j), 4);
        }
      }
      if (minIdx !== i) R.swap(i, minIdx, 5, 'swap the minimum v[' + minIdx + '] into place at v[' + i + ']');
      else R.note('the minimum is already at v[' + i + ']: no swap', 5);
      R.lock(i, i);
      R.setView({ mark: -1 });
    }
    return R.finish();
  }
};

SORTS.insertion = {
  name: 'Insertion sort', short: 'Insertion', color: '#2E7D32',
  bigO: { best: 'n', avg: 'n²', worst: 'n²' }, space: '1', stable: true,
  roundName: 'key', strip: 'rows',
  code: [
    'for (i = 1; i < n; ++i) {',
    '  key = v[i];  j = i - 1;',
    '  while (j >= 0 && v[j] > key) {',
    '    v[j+1] = v[j];  --j;',
    '  }',
    '  v[j+1] = key;',
    '}'
  ],
  run: function (R) {
    var n = R.n, i, j, key;
    R.extra.shifts = 0;
    R.beginRound('setup');   // round 0 never compares; it keeps the row index equal to i
    for (i = 1; i < n; ++i) {
      R.beginRound('key ' + i);
      key = R.val(i);
      R.touch(i);
      R.setView({ lifted: R.ord[i], runs: [{ a: 0, b: i - 1 }], ptr: [{ p: i, t: 'key' }] });
      R.note('lift key = v[' + i + ']=' + key + ' out of the array; v[0..' + (i - 1) + '] is sorted (not final)', 2);
      j = i - 1;
      // the key is logically at j+1 throughout: each shift is the gap moving left
      while (j >= 0) {
        R.setView({ ptr: [{ p: j, t: 'j' }, { p: j + 1, t: 'key' }] });
        if (!R.compare(j, j + 1, '>', 3, 'v[' + j + ']=' + R.val(j) + ' > key=' + key + ' ?  ' + (R.val(j) > key ? 'yes' : 'no'))) break;
        R.sh++; R.extra.shifts++;
        R.move(j + 1, j, 4, 'shift ' + R.val(j) + ' right; the gap moves to v[' + j + ']', 'shift');
        --j;
      }
      R.setView({ lifted: -1, runs: [{ a: 0, b: i }], ptr: [{ p: j + 1, t: 'j+1' }] });
      R.writes(1, 6, 'drop key ' + key + ' into v[' + (j + 1) + ']', 'drop');
    }
    return R.finish();
  }
};

SORTS.merge = {
  name: 'Merge sort', short: 'Merge', color: '#1F4E99',
  bigO: { best: 'n log n', avg: 'n log n', worst: 'n log n' }, space: 'n', stable: true,
  roundName: 'level', strip: 'tree',
  code: [
    'sort(lo, hi):',
    '  if (hi - lo < 2) return;',
    '  mid = lo + (hi - lo)/2;',
    '  sort(lo, mid);  sort(mid, hi);',
    '  merge(lo, mid, hi);',
    'merge(lo, mid, hi):',
    '  L = v[lo..mid);  R = v[mid..hi);',
    '  while (i < |L| && j < |R|)',
    '    if (L[i] <= R[j]) v[k++] = L[i++];',
    '    else              v[k++] = R[j++];',
    '  copy what is left of L, then of R;'
  ],
  run: function (R) {
    var levels = [];
    function level(d) {
      while (levels.length <= d) levels.push({ label: 'level ' + levels.length, cmp: 0, wr: 0, lo: Infinity, hi: -Infinity });
      return d;
    }
    R.rounds = levels;
    function sort(lo, hi) {
      var node = R.enter(lo, hi, 'sort(' + lo + ',' + hi + ')');
      var d = R.depth - 1;
      if (!R.light) { level(d); R.round = d; }
      R.setView({ ptr: [], regions: [{ a: lo, b: hi - 1, cls: 'scan' }] });
      R.note('sort(' + lo + ', ' + hi + ')' + (hi - lo < 2 ? ': one element is already sorted' : ': split at ' + (lo + ((hi - lo) >> 1))), hi - lo < 2 ? 2 : 3);
      if (hi - lo >= 2) {
        var mid = lo + ((hi - lo) >> 1);
        sort(lo, mid);
        sort(mid, hi);
        if (!R.light) { R.round = d; }
        merge(lo, mid, hi, node);
      }
      R.leave();
    }
    function merge(lo, mid, hi) {
      var nl = mid - lo, nr = hi - mid, i = 0, j = 0, k = lo;
      R.setAux(hi - lo);
      R.setView({ regions: [{ a: lo, b: mid - 1, cls: 'L' }, { a: mid, b: hi - 1, cls: 'R' }], ptr: [] });
      R.writes(hi - lo, 7, 'copy v[' + lo + '..' + (hi - 1) + '] into L (' + nl + ') and R (' + nr + '): ' + (hi - lo) + ' extra cells', 'copy');
      while (i < nl && j < nr) {
        var li = k, rj = k + (nl - i);
        R.setView({ ptr: [{ p: li, t: 'L[i]' }, { p: rj, t: 'R[j]' }],
                    regions: [{ a: lo, b: k - 1, cls: 'out' }, { a: li, b: rj - 1, cls: 'L' }, { a: rj, b: hi - 1, cls: 'R' }] });
        var a = R.val(li), b = R.val(rj);
        if (R.compare(li, rj, '<=', 9, 'L[i]=' + a + ' ≤ R[j]=' + b + ' ?  ' + (a <= b ? 'yes' : 'no'))) {
          R.writes(1, 9, 'take ' + a + ' from L into v[' + k + ']', 'take');
          i++;
        } else {
          R.move(rj, k, 10, 'take ' + b + ' from R into v[' + k + ']: it jumps ahead of the ' + (nl - i) + ' left in L', 'take');
          j++;
        }
        k++;
      }
      var rest = (nl - i) + (nr - j);
      R.setView({ ptr: [], regions: [{ a: lo, b: k - 1, cls: 'out' }, { a: k, b: hi - 1, cls: rest && i < nl ? 'L' : 'R' }] });
      R.writes(rest, 11, 'copy the ' + rest + ' left over in ' + (i < nl ? 'L' : 'R') + ' without comparing: they are already in order', 'drain');
      R.setAux(0);
      if (!R.light) {
        var runs = R.view.runs.filter(function (r) { return r.b < lo || r.a > hi - 1; });
        runs.push({ a: lo, b: hi - 1 });
        R.setView({ regions: [], runs: runs });
        if (hi - lo === R.n) R.lock(0, R.n - 1);
      }
    }
    if (R.n > 0) sort(0, R.n);
    return R.finish();
  }
};

SORTS.quick = {
  name: 'Quick sort', short: 'Quick', color: '#7B3FA0',
  bigO: { best: 'n log n', avg: 'n log n', worst: 'n²' }, space: 'log n … n', stable: false,
  roundName: 'depth', strip: 'tree',
  code: [
    'sort(lo, hi):',
    '  if (lo >= hi) return;',
    '  p = partition(lo, hi);',
    '  sort(lo, p-1);  sort(p+1, hi);',
    'partition(lo, hi):',
    '  pivot = v[hi];  i = lo - 1;',
    '  for (j = lo; j < hi; ++j)',
    '    if (v[j] <= pivot) {',
    '      ++i;  if (i != j) swap(v[i], v[j]);',
    '    }',
    '  swap(v[i+1], v[hi]);  return i+1;'
  ],
  run: function (R) {
    var levels = [];
    R.rounds = levels;
    R.extra.maxDepth = 0;
    function sort(lo, hi, depth) {
      if (depth > R.extra.maxDepth) R.extra.maxDepth = depth;
      if (lo > hi) return;     // an empty range: counted for depth, as the lab does, never drawn
      var node = R.enter(lo, hi + 1, 'sort(' + lo + ',' + hi + ')');
      if (!R.light) {
        while (levels.length <= depth) levels.push({ label: 'depth ' + levels.length, cmp: 0, wr: 0, lo: Infinity, hi: -Infinity });
        R.round = depth;
      }
      if (lo === hi) {
        if (!R.light) { R.nodes[node].p = lo; R.nodes[node].pe = R.events.length; }
        R.lock(lo, lo);
        R.setView({ regions: [], ptr: [{ p: lo, t: 'lo=hi' }] });
        R.note('sort(' + lo + ', ' + hi + '): one element, already in its final place', 2);
        R.leave();
        return;
      }
      R.setView({ regions: [{ a: lo, b: hi, cls: 'scan' }], ptr: [{ p: lo, t: 'lo' }, { p: hi, t: 'hi' }] });
      R.note('sort(' + lo + ', ' + hi + '): partition around the last value, v[' + hi + ']=' + R.val(hi), 3);
      var p = partition(lo, hi, node);
      sort(lo, p - 1, depth + 1);
      sort(p + 1, hi, depth + 1);
      R.leave();
    }
    function partition(lo, hi, node) {
      var pivot = R.val(hi), i = lo - 1, j;
      for (j = lo; j < hi; ++j) {
        if (!R.light) R.setView({
          mark: hi,
          ptr: [{ p: Math.max(i, lo), t: i < lo ? 'i=' + i : 'i' }, { p: j, t: 'j' }, { p: hi, t: 'pivot' }],
          regions: [{ a: lo, b: i, cls: 'le' }, { a: i + 1, b: j - 1, cls: 'gt' }, { a: j, b: hi - 1, cls: 'scan' }]
        });
        if (R.compare(j, hi, '<=', 8, 'v[' + j + ']=' + R.val(j) + ' ≤ pivot ' + pivot + ' ?  ' + (R.val(j) <= pivot ? 'yes' : 'no'))) {
          ++i;
          if (i !== j) R.swap(i, j, 9, 'swap v[' + i + '] ↔ v[' + j + ']: ' + R.val(j) + ' joins the ≤ side');
        }
      }
      if (i + 1 !== hi) R.swap(i + 1, hi, 11, 'swap the pivot into v[' + (i + 1) + ']: its final place');
      if (!R.light) {
        R.nodes[node].p = i + 1;
        R.nodes[node].pe = R.events.length;
        R.lock(i + 1, i + 1);
        R.setView({ mark: -1, regions: [{ a: lo, b: i, cls: 'le' }, { a: i + 2, b: hi, cls: 'gt' }], ptr: [{ p: i + 1, t: 'p' }] });
        R.note('pivot ' + pivot + ' is final at v[' + (i + 1) + ']: split ' + (i + 1 - lo) + ' | ' + (hi - i - 1) +
               (Math.min(i + 1 - lo, hi - i - 1) === 0 ? '  — lopsided, one side is empty' : ''), 11);
      }
      return i + 1;
    }
    if (R.n > 0) sort(0, R.n - 1, 0);
    return R.finish();
  }
};

SORTS.heap = {
  name: 'Heap sort', short: 'Heap', color: '#0F8B8D',
  bigO: { best: 'n log n', avg: 'n log n', worst: 'n log n' }, space: '1', stable: false,
  roundName: 'sift', strip: 'heap',
  code: [
    'for (k = n/2-1; k >= 0; --k) siftDown(k, n);',
    'for (end = n-1; end > 0; --end) {',
    '  swap(v[0], v[end]);',
    '  siftDown(0, end);',
    '}',
    'siftDown(k, n):',
    '  left = 2k+1;  right = 2k+2;',
    '  if (left >= n) return;  larger = left;',
    '  if (right < n && v[right] > v[left]) larger = right;',
    '  if (v[k] >= v[larger]) return;',
    '  swap(v[k], v[larger]);  siftDown(larger, n);'
  ],
  run: function (R) {
    var n = R.n, k, end;
    R.extra.buildCmp = 0; R.extra.buildSw = 0;
    function siftDown(k, m, path) {
      R.depth++; if (R.depth > R.maxDepth) R.maxDepth = R.depth;
      var left = 2 * k + 1, right = 2 * k + 2;
      if (left >= m) { R.depth--; return; }
      var larger = left;
      R.setView({ path: path.concat([k]), ptr: [{ p: k, t: 'k' }, { p: left, t: '2k+1' }].concat(right < m ? [{ p: right, t: '2k+2' }] : []) });
      if (right < m) {
        if (R.compare(right, left, '>', 9, 'children: v[' + right + ']=' + R.val(right) + ' > v[' + left + ']=' + R.val(left) + ' ?  ' + (R.val(right) > R.val(left) ? 'yes' : 'no')))
          larger = right;
      }
      if (R.compare(k, larger, '>=', 10, 'parent v[' + k + ']=' + R.val(k) + ' ≥ larger child v[' + larger + ']=' + R.val(larger) + ' ?  ' + (R.val(k) >= R.val(larger) ? 'yes, stop' : 'no'))) {
        R.depth--; return;
      }
      R.swap(k, larger, 11, 'sink ' + R.val(k) + ' from v[' + k + '] to v[' + larger + ']: the index doubles, one level down');
      siftDown(larger, m, path.concat([k]));
      R.depth--;
    }
    R.setView({ heapEnd: n });
    for (k = (n >> 1) - 1; k >= 0; --k) {
      R.beginRound('build ' + k);
      R.touch(k);
      R.note('build heap: sift down v[' + k + ']', 1, { tag: 'build' });
      siftDown(k, n, []);
    }
    R.extra.buildCmp = R.cmp; R.extra.buildSw = R.sw;
    R.extra.buildRounds = R.light ? 0 : R.rounds.length;
    for (end = n - 1; end > 0; --end) {
      R.beginRound('extract ' + end);
      R.setView({ path: [], ptr: [{ p: 0, t: 'max' }, { p: end, t: 'end' }] });
      R.swap(0, end, 3, 'move the max ' + R.val(0) + ' to v[' + end + ']: final');
      R.lock(end, end);
      R.setView({ heapEnd: end });
      siftDown(0, end, []);
    }
    R.extra.extractCmp = R.cmp - R.extra.buildCmp;
    R.extra.extractSw = R.sw - R.extra.buildSw;
    return R.finish();
  }
};

var ORDER = ['bubble', 'selection', 'insertion', 'merge', 'quick', 'heap'];

function trace(name, values, light) {
  var R = new Rec(values, light);
  var out = SORTS[name].run(R);
  out.name = name;
  out.n = values.length;
  out.input = values.slice();
  return out;
}

/* ------------------------------------------------------------------ inputs */

function rng(seed) {             // mulberry32: small, seeded, the same on every machine
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

var PRESETS = [
  { id: 'random', label: 'Random' },
  { id: 'sorted', label: 'Already sorted' },
  { id: 'reversed', label: 'Reversed' },
  { id: 'nearly', label: 'Nearly sorted' },
  { id: 'few', label: 'Few distinct values' },
  { id: 'pipe', label: 'Organ pipe (up, then down)' }
];

function makeInput(kind, n, seed) {
  var sp = makeSpecial(kind, n);
  if (sp) return sp;
  var r = rng(seed), a = [], i, t, j;
  for (i = 0; i < n; i++) a.push(i + 1);
  function shuffle() {
    for (i = n - 1; i > 0; i--) { j = Math.floor(r() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; }
  }
  if (kind === 'random') shuffle();
  else if (kind === 'reversed') a.reverse();
  else if (kind === 'nearly') {
    // a handful of short-range swaps: the "sorted except for a few" input real data often is
    var swaps = Math.max(1, Math.round(n / 10));
    for (t = 0; t < swaps; t++) {
      i = Math.floor(r() * n); j = Math.min(n - 1, i + 1 + Math.floor(r() * 3));
      var x = a[i]; a[i] = a[j]; a[j] = x;
    }
  } else if (kind === 'few') {
    var k = Math.max(2, Math.min(5, Math.round(n / 6)));
    for (i = 0; i < n; i++) a[i] = Math.round((1 + Math.floor(r() * k)) * n / k);
  } else if (kind === 'pipe') {
    // odd values rise from the left, even values fall to the right
    var up = [], down = [];
    for (i = 0; i < n; i++) (i % 2 ? down : up).push(i + 1);
    a = up.concat(down.reverse());
  }
  return a;
}

/* The inputs that drive each algorithm to its extremes. Sorted and reversed
   cover most of them; three need building, and heap sort's need searching. */

function ascending(n) { var a = [], i; for (i = 1; i <= n; i++) a.push(i); return a; }

// Merge sort's worst: every merge alternates sides to the very end, so each one
// costs |L| + |R| - 1. Undo a merge by dealing a sorted run out alternately:
// odd places to the left half (it is the shorter one when n is odd).
function mergeWorst(a) {
  if (a.length < 2) return a.slice();
  var L = [], R = [];
  a.forEach(function (v, i) { (i % 2 ? L : R).push(v); });
  return mergeWorst(L).concat(mergeWorst(R));
}

// Quick sort's best for this Lomuto, last-element pivot: the median is always
// last. Laid out as [left part, right part, median], the partition makes no
// swaps until the pivot's, which moves the first value of the right part to
// its end -- so that part is pre-rotated one place to come out as built.
function quickBest(a) {
  if (a.length < 2) return a.slice();
  var mid = (a.length - 1) >> 1, m = a[mid];
  var L = quickBest(a.slice(0, mid)), D = quickBest(a.slice(mid + 1));
  if (!D.length) return L.concat([m]);
  return L.concat([D[D.length - 1]], D.slice(0, -1), [m]);
}

// Heap sort has no tidy extreme inputs, so search: start from the best simple
// guess and keep any swap of two values that does not make it less extreme.
// Seeded, so the same n always gives the same answer.
var searched = {};
function heapExtreme(n, worst) {
  var key = n + (worst ? 'w' : 'b');
  if (searched[key]) return searched[key].slice();
  var a = worst ? ascending(n) : ascending(n).reverse();
  if (n < 3) return a;
  var sign = worst ? 1 : -1, r = rng(2026 + n);
  function cost(x) { return trace('heap', x, true).cmp * sign; }
  var best = cost(a), it, iters = Math.min(6000, 200 * n);
  for (it = 0; it < iters; it++) {
    var i = Math.floor(r() * n), j = Math.floor(r() * n), t;
    if (i === j) continue;
    t = a[i]; a[i] = a[j]; a[j] = t;
    var c = cost(a);
    if (c >= best) best = c;
    else { t = a[i]; a[i] = a[j]; a[j] = t; }
  }
  searched[key] = a.slice();
  return a;
}

var SPECIAL = [
  { id: 'rotated', label: 'Rotated by one (selection: most swaps)' },
  { id: 'mergeWorst', label: 'Interleaved (merge sort\u2019s worst)' },
  { id: 'quickBest', label: 'Median always last (quick sort\u2019s best)' },
  { id: 'heapBest', label: 'Heap sort\u2019s best (searched)' },
  { id: 'heapWorst', label: 'Heap sort\u2019s worst (searched)' }
];

function makeSpecial(kind, n) {
  if (kind === 'rotated') { var a = ascending(n); a.push(a.shift()); return a; }
  if (kind === 'mergeWorst') return mergeWorst(ascending(n));
  if (kind === 'quickBest') return quickBest(ascending(n));
  if (kind === 'heapBest') return heapExtreme(n, false);
  if (kind === 'heapWorst') return heapExtreme(n, true);
  return null;
}

/* Reference curves the page draws against. */
function log2(x) { return Math.log(x) / Math.LN2; }
function log2fact(n) { var s = 0, i; for (i = 2; i <= n; i++) s += log2(i); return s; }

/* Exact counts for these implementations, so a formula on the page gives the
   number beside it when n is plugged in. tools/check.js holds each one to the
   recorded runs (averages against a large random sample). */
function harmonic(n) { var h = 0, i; for (i = 1; i <= n; i++) h += 1 / i; return h; }
// quick sort with the median always last: (n-1) for the partition, then the two halves
function quickBestCount(n) { if (n < 2) return 0; var a = (n - 1) >> 1; return (n - 1) + quickBestCount(a) + quickBestCount(n - 1 - a); }
// merge sort on sorted input: each merge compares only until the left half runs out
function mergeSortedCount(n) { if (n < 2) return 0; var l = n >> 1; return l + mergeSortedCount(l) + mergeSortedCount(n - l); }
// merge sort on random input: merging random runs of a and b costs a + b - a/(b+1) - b/(a+1) on average
function mergeAvgCount(n) { if (n < 2) return 0; var a = n >> 1, b = n - a; return a + b - a / (b + 1) - b / (a + 1) + mergeAvgCount(a) + mergeAvgCount(b); }
// insertion sort: one comparison per shift, plus one that stops each key -- except keys that reach the front
function frontReachers(v) { var c = 0, m = Infinity, i; for (i = 0; i < v.length; i++) { if (i > 0 && v[i] < m) c++; m = Math.min(m, v[i]); } return c; }

var api = { SORTS: SORTS, ORDER: ORDER, trace: trace, makeInput: makeInput, PRESETS: PRESETS, SPECIAL: SPECIAL,
            rng: rng, log2: log2, log2fact: log2fact, countInversions: countInversions,
            harmonic: harmonic, quickBestCount: quickBestCount, mergeSortedCount: mergeSortedCount,
            mergeAvgCount: mergeAvgCount, frontReachers: frontReachers };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Sorts = api;

})(this);
