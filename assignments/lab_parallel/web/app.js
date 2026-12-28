/* The page. The Rust program records a run (rust/src/traced.rs) and this file
   replays it: the events of the recording, grouped into steps, and the state
   of every thread, stack and heap block after each step. Nothing is
   simulated. Every time, address, count and value on screen came out of the
   recorded execution, so two recordings of the same program show two
   different schedules, and stepping backwards is exact. */

(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  var COL = { read: '#9fd3d3', readLine: '#008080', write: '#000080', lock: '#800000',
              flash: '#ffd800', bad: '#b00000', muted: '#5a5a5a', face: '#d4d0c8', faint: '#909090' };

  var RUNS = (window.RUNS || []).slice();
  var R = null;                        // the run on screen, see load()
  var S = { i: 0, timer: null, follow: '' };

  // ---- formatting ------------------------------------------------------------
  function ms(ns) { return (ns / 1e6).toFixed(3); }
  function hex(a) { return '0x' + a.toString(16); }
  function tail(a) { return '\u2026' + a.toString(16).slice(-5); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function who(list) {
    if (!list.length) return 'nobody';
    if (list.length === 1) return list[0];
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }
  function bytes(n) {
    var sign = n < 0 ? '\u2212' : '', a = Math.abs(n), mib = Math.floor(a / 1048576), kib = Math.round((a % 1048576) / 1024);
    if (!mib) return sign + kib + ' KiB';
    return sign + mib + ' MiB' + (kib ? ' + ' + kib + ' KiB' : '');
  }
  function poss(name) { return name + (/s$/.test(name) ? '\u2019' : '\u2019s'); }
  function code(s) { return '<code>' + esc(s) + '</code>'; }
  function b(s) { return '<b>' + esc(s) + '</b>'; }
  function para(s, cls) { return '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + s + '</p>'; }

  // ---- reading main.rs ---------------------------------------------------------
  // A few facts are not in the recording: the variable an Arc was bound to, and
  // the line where a lock guard is dropped. Both come from the source the
  // recording carries, so they always match the program that ran.

  // each line with comments and string literals blanked, so braces in them do not count
  function codeOnly(lines) {
    return lines.map(function (ln) {
      var out = '', inStr = false;
      for (var i = 0; i < ln.length; i++) {
        var c = ln[i];
        if (inStr) {
          if (c === '\\') { out += '  '; i++; continue; }
          if (c === '"') inStr = false;
          out += ' ';
          continue;
        }
        if (c === '"') { inStr = true; out += ' '; continue; }
        if (c === '/' && ln[i + 1] === '/') break;
        var ch = c === '\'' && /^'(\\.|[^\\'])'/.exec(ln.slice(i));
        if (ch) { out += ' '.repeat(ch[0].length); i += ch[0].length - 1; continue; }
        out += c;
      }
      return out;
    });
  }
  // 1-based line of the brace that closes the block open at (line, col), both 1-based/0-based
  function closeOf(line, col) {
    var depth = 0;
    for (var l = line - 1; l < R.code.length; l++) {
      for (var c = l === line - 1 ? col : 0; c < R.code[l].length; c++) {
        if (R.code[l][c] === '{') depth++;
        else if (R.code[l][c] === '}' && --depth < 0) return l + 1;
      }
    }
    return R.code.length;
  }
  function varAt(line) {
    var m = /\blet\s+(?:mut\s+)?(\w+)/.exec(R.lines[line - 1] || '');
    return m ? m[1] : 'line ' + line;
  }
  // a guard bound with `let` lives to the end of its block; a temporary one
  // dies at the end of its statement
  function boundGuard(line) {
    return /^\s*let\s+(mut\s+)?\w+\s*(:[^=]*)?=\s*[\w.]+\.(read|write|lock)\(\)\.unwrap\(\)\s*;/.test(R.lines[line - 1] || '');
  }
  function releaseLine(from) { return boundGuard(from) ? closeOf(from + 1, 0) : from; }

  // ---- loading a run --------------------------------------------------------------
  function load(trace) {
    var lines = trace.source.replace(/\n$/, '').split('\n');
    R = { trace: trace, lines: lines, code: codeOnly(lines), ev: trace.events, blocks: {}, sums: {},
          gotOf: {}, wantOf: {}, viol: [], arcBad: [], maxReaders: null };
    R.ev.forEach(function (e, i) { e.i = i; });
    var mainAt = lines.findIndex(function (l) { return /\bfn\s+main\s*\(/.test(l); }) + 1;
    R.mainAt = mainAt;
    R.mainEnd = mainAt ? closeOf(mainAt, R.code[mainAt - 1].indexOf('{') + 1) : lines.length;
    var spawn = R.ev.find(function (e) { return e.k === 'spawn'; });
    R.closureStart = spawn ? spawn.line : 1;
    R.closureEnd = spawn ? closeOf(spawn.line, R.code[spawn.line - 1].indexOf('{', R.code[spawn.line - 1].indexOf('||')) + 1) : 1;

    var open = {};
    R.ev.forEach(function (e) {
      if (e.k === 'arc_new') {
        R.blocks[e.ptr] = { name: varAt(e.line), kind: /^RwLock/.test(e.type) ? 'rw' : 'mutex' };
      } else if (e.k === 'local' && e.name === 'my_sum') {
        R.sums[e.th] = e.value;
      } else if (e.k === 'want') {
        open[e.th + ' ' + e.lock] = e;
      } else if (e.k === 'got') {
        var w = open[e.th + ' ' + e.lock];
        if (w) { R.wantOf[e.i] = w; R.gotOf[w.i] = e; }
      }
    });
    R.total = Object.keys(R.blocks).find(function (p) { return R.blocks[p].kind === 'mutex'; });
    R.numbers = Object.keys(R.blocks).find(function (p) { return R.blocks[p].kind === 'rw'; });
    R.steps = group(R.ev);
    replay();
    R.tl = intervals();
    R.find = findings();
  }

  // ---- steps: events that read as one thing are shown as one ----------------------------
  function group(events) {
    var steps = [];
    events.forEach(function (e) {
      var p = steps[steps.length - 1], last = p && p.ev[p.ev.length - 1];
      if (p && last.th === e.th && joins(last, e, p)) p.ev.push(e);
      else steps.push({ ev: [e], th: e.th });
    });
    steps.forEach(function (s) { s.kinds = s.ev.map(function (e) { return e.k; }).join(' '); });
    return steps;
  }
  function joins(a, e, step) {
    if (a.k === 'local' && e.k === 'local') return a.line === e.line;
    if (a.k === 'arc_clone' && e.k === 'arc_clone') return true;
    if (a.k === 'arc_drop' && (e.k === 'arc_drop' || e.k === 'exit')) return true;
    if (a.k === 'want' && e.k === 'got') return a.lock === e.lock;               // got in at once
    if (a.k === 'got' && e.k === 'release') return a.lock === e.lock && step.ev[0].k === 'want' && !boundGuard(e.from);
    if (a.k === 'join' && e.k === 'joined') return a.child === e.child;          // already finished
    return false;
  }
  function evOf(step, k) { return step.ev.find(function (e) { return e.k === k; }); }

  // ---- replay ------------------------------------------------------------------------
  function newThread(name) {
    return { name: name, status: 'new', stack: null, locals: [], guards: [], wait: null, line: null,
             own: [], carried: [], pending: [], spawned: null, started: null, exited: null, seen: null };
  }
  function addThread(st, name) {
    if (!st.th[name]) { st.th[name] = newThread(name); st.order.push(name); }
    return st.th[name];
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function replay() {
    var st = { t: 0, th: {}, order: [], heap: {}, heapOrder: [] };
    addThread(st, 'main').status = 'running';
    R.initial = clone(st);
    R.states = [];
    R.steps.forEach(function (step, si) {
      step.info = {};
      step.ev.forEach(function (e) { apply(st, e, step.info, si); audit(st, e); });
      R.states.push(clone(st));
    });
  }

  function takePtr(list, ptr) {
    var k = list.findIndex(function (p) { return p.ptr === ptr; });
    return k >= 0 ? list.splice(k, 1)[0] : null;
  }

  function apply(st, e, info, si) {
    st.t = e.t;
    var me = addThread(st, e.th), bl = st.heap[e.lock != null ? e.lock : e.ptr];
    switch (e.k) {
      case 'arc_new':
        st.heap[e.ptr] = { ptr: e.ptr, name: R.blocks[e.ptr].name, kind: R.blocks[e.ptr].kind, type: e.type, size: e.size,
                           strong: 1, freed: false, value: e.value, readers: [], writer: null, holder: null, waiting: [],
                           prov: [], writes: [] };
        st.heapOrder.push(e.ptr);
        me.own.push({ name: R.blocks[e.ptr].name, ptr: e.ptr });
        me.line = e.line;
        break;
      case 'local':
        var v = { name: e.name, type: e.type, addr: e.addr, size: e.size, value: e.value };
        var k = me.locals.findIndex(function (x) { return x.name === e.name; });
        if (k >= 0) me.locals[k] = v; else me.locals.push(v);
        if (e.value && e.value.arc != null) takePtr(me.own, e.value.arc) || takePtr(me.carried, e.value.arc);
        me.line = e.line;
        break;
      case 'arc_clone':
        bl.strong = e.strong;
        me.pending.push({ name: varAt(e.line), ptr: e.ptr });
        me.line = e.line;
        break;
      case 'spawn':
        var c = addThread(st, e.child);
        c.spawned = e.t; c.parent = e.th; c.carried = me.pending; me.pending = [];
        me.line = e.line;
        break;
      case 'start':
        me.status = 'running'; me.stack = e.stack; me.started = e.t; me.line = R.closureStart;
        break;
      case 'want':
        me.wait = { lock: e.lock, mode: e.mode, since: e.t, line: e.line };
        me.status = 'blocked';
        bl.waiting.push({ th: e.th, mode: e.mode, since: e.t });
        me.line = e.line;
        break;
      case 'got':
        if (e.mode === 'read' ? bl.writer : e.mode === 'write' ? bl.writer || bl.readers.length : bl.holder)
          R.viol.push({ step: si, e: e, with: [bl.writer, bl.holder].concat(bl.readers).filter(Boolean) });
        bl.waiting = bl.waiting.filter(function (w) { return w.th !== e.th; });
        me.wait = null; me.status = 'running';
        if (e.mode === 'read') bl.readers.push(e.th); else if (e.mode === 'write') bl.writer = e.th; else bl.holder = e.th;
        me.guards.push({ lock: e.lock, mode: e.mode, line: e.line, since: e.t, value: e.value });
        bl.value = e.value;
        me.line = e.line;
        if (e.mode === 'read' && (!R.maxReaders || bl.readers.length > R.maxReaders.n))
          R.maxReaders = { n: bl.readers.length, who: bl.readers.slice(), t: e.t, lock: e.lock };
        break;
      case 'release':
        var g = me.guards.splice(me.guards.findIndex(function (x) { return x.lock === e.lock && x.mode === e.mode; }), 1)[0];
        if (e.mode === 'read') bl.readers = bl.readers.filter(function (x) { return x !== e.th; });
        else if (e.mode === 'write') bl.writer = null; else bl.holder = null;
        info.guard = g;
        if (e.value !== undefined) {
          if (e.mode === 'write') info.changed = changed(g.value, e.value);
          if (e.mode === 'lock') sums(me, bl, g, e, info);
          bl.value = e.value;
        }
        me.line = releaseLine(e.from);
        break;
      case 'arc_drop':
        bl.strong = e.strong;
        if (e.strong === 0) { bl.freed = true; (info.freed = info.freed || []).push(e.ptr); }
        var lk = me.locals.findIndex(function (x) { return x.value && x.value.arc === e.ptr; });
        if (lk >= 0) me.locals.splice(lk, 1); else takePtr(me.own, e.ptr) || takePtr(me.carried, e.ptr) || takePtr(me.pending, e.ptr);
        me.line = e.th === 'main' ? R.mainEnd : R.closureEnd;
        break;
      case 'exit':
        me.status = 'finished'; me.exited = e.t; me.locals = []; me.line = R.closureEnd;
        break;
      case 'join':
        me.wait = { join: e.child, since: e.t, line: e.line };
        me.status = 'blocked'; me.line = e.line;
        break;
      case 'joined':
        me.wait = null; me.status = 'running'; st.th[e.child].status = 'joined'; me.line = e.line;
        break;
    }
  }

  function changed(a, z) {
    var out = [];
    if (a && z && a.items && z.items) a.items.forEach(function (x, k) { if (x !== z.items[k]) out.push(k); });
    return out;
  }

  // Whose sums a value of the total contains. A section that only read the
  // total leaves the thread holding a copy; a later write builds on that copy,
  // not on whatever the total holds by then. Anything the copy did not have,
  // and the total did, is overwritten.
  function sums(me, bl, g, e, info) {
    if (e.value === g.value) {
      me.seen = { lock: bl.ptr, value: g.value, prov: bl.prov.slice(), t: g.since, line: g.line };
      info.readOnly = true;
      return;
    }
    var base = me.seen && me.seen.lock === bl.ptr ? me.seen : { value: g.value, prov: bl.prov.slice(), t: g.since, same: true };
    var prov = base.prov.concat([me.name]);
    info.write = {
      base: base, over: g.value, wrote: e.value, add: e.value - base.value,
      between: bl.writes.filter(function (w) { return w.t > base.t && w.t < g.since; }),
      lost: bl.prov.filter(function (x) { return prov.indexOf(x) < 0; }),
      back: prov.filter(function (x) { return x !== me.name && bl.prov.indexOf(x) < 0; })
    };
    bl.prov = prov;
    bl.writes.push({ th: me.name, t: e.t, value: e.value });
    me.seen = null;
  }

  // the recording's own consistency: Arc counts against the pointers alive
  function audit(st) {
    st.heapOrder.forEach(function (p) {
      var bl = st.heap[p];
      if (bl.freed) return;
      var n = 0;
      st.order.forEach(function (name) {
        var t = st.th[name];
        t.locals.forEach(function (v) { if (v.value && v.value.arc === bl.ptr) n++; });
        [t.own, t.carried, t.pending].forEach(function (l) { l.forEach(function (x) { if (x.ptr === bl.ptr) n++; }); });
      });
      if (n !== bl.strong) R.arcBad.push({ t: st.t, block: bl.name, strong: bl.strong, ptrs: n });
    });
  }

  // ---- the timeline's intervals ------------------------------------------------------------
  function intervals() {
    var th = {}, order = [], links = [], want = {}, hold = {}, joinAt = {};
    function lane(n) { if (!th[n]) { th[n] = { start: null, end: null, waits: [], holds: [], marks: [] }; order.push(n); } return th[n]; }
    lane('main').start = 0;
    R.ev.forEach(function (e) {
      var t = lane(e.th);
      if (e.k === 'spawn') { lane(e.child).spawn = e.t; lane(e.child).parent = e.th; }
      else if (e.k === 'start') { t.start = e.t; links.push({ from: t.parent, to: e.th, t0: t.spawn, t1: e.t }); }
      else if (e.k === 'exit') t.end = e.t;
      else if (e.k === 'want') want[e.th + e.lock] = e.t;
      else if (e.k === 'got') {
        if (e.t - want[e.th + e.lock] > 0) t.waits.push({ t0: want[e.th + e.lock], t1: e.t, mode: e.mode });
        hold[e.th + e.lock] = e.t;
      } else if (e.k === 'release') t.holds.push({ t0: hold[e.th + e.lock], t1: e.t, mode: e.mode });
      else if (e.k === 'join') joinAt[e.th + e.child] = e.t;
      else if (e.k === 'joined') {
        t.waits.push({ t0: joinAt[e.th + e.child], t1: e.t, mode: 'join' });
        links.push({ from: e.child, to: e.th, t0: th[e.child].end, t1: e.t, join: true });
      }
    });
    var end = R.ev[R.ev.length - 1].t;
    th.main.end = end;
    // the start-up: until every thread is running and main has begun to join
    var up = R.ev.filter(function (e) { return e.k === 'start' || e.k === 'join'; }).map(function (e) { return e.t; });
    var lastUp = up.length ? Math.max.apply(null, up.slice(0, order.length)) : 0;
    var zoom = lastUp * 1.15;
    R.steps.forEach(function (s) {
      var w = s.info.write;
      if (w && w.between.length) th[s.th].marks.push({ t: s.ev[s.ev.length - 1].t, lost: w.lost });
    });
    return { th: th, order: order, links: links, end: end, zoom: zoom && zoom < end / 20 ? zoom : 0 };
  }

  // ---- what this run shows ---------------------------------------------------------------------
  function findings() {
    var out = [], tr = R.trace, last = R.states[R.states.length - 1];
    var workers = R.tl.order.filter(function (n) { return n !== 'main'; });
    var spawns = R.ev.filter(function (e) { return e.k === 'start'; });
    out.push(['info', 'main and ' + workers.length + ' threads, ' + ms(R.tl.end) + ' ms in all, on ' + tr.os + '/' + tr.arch +
      '. All ' + workers.length + ' were running within ' + ms(spawns.length ? spawns[spawns.length - 1].t : 0) + ' ms.']);

    var names = Object.keys(R.blocks).map(function (p) { return R.blocks[p]; });
    out.push([R.viol.length ? 'fail' : 'pass', R.viol.length
      ? R.viol.length + ' grants overlapped another holder, e.g. ' + R.viol[0].e.th + ' at ' + ms(R.viol[0].e.t) + ' ms.'
      : names.map(function (n) { return n.kind === 'rw' ? 'A writer on ' + n.name + ' was always alone' : n.name + ' never had two holders'; }).join('; ') + '.']);

    if (R.maxReaders) out.push(['info', 'Up to ' + R.maxReaders.n + ' threads held ' + poss(R.blocks[R.maxReaders.lock].name) +
      ' read lock at once (' + who(R.maxReaders.who) + ', from ' + ms(R.maxReaders.t) + ' ms).']);

    var waits = R.ev.filter(function (e) { return e.k === 'got' && R.wantOf[e.i]; }).map(function (e) {
      return { e: e, w: R.wantOf[e.i], d: e.t - R.wantOf[e.i].t };
    });
    var longest = waits.reduce(function (m, x) { return !m || x.d > m.d ? x : m; }, null);
    if (longest) out.push(['info', 'Longest wait: ' + longest.e.th + ', ' + ms(longest.d) + ' ms for ' + callOf(longest.e.lock, longest.e.mode) + '.']);

    var unfair = waits.map(function (x) { return { x: x, over: overtakers(x.e) }; })
      .filter(function (o) { return o.over.length; })
      .sort(function (a, z) { return z.x.d - a.x.d; });
    if (unfair.length) {
      var u = unfair[0];
      out.push(['info', 'Not first come, first served (' + unfair.length + ' time' + (unfair.length > 1 ? 's' : '') + '): ' +
        u.x.e.th + ' asked for ' + callOf(u.x.e.lock, u.x.e.mode) + ' at ' + ms(u.x.w.t) + ' ms, before ' + who(u.over) +
        ', and got it after them, at ' + ms(u.x.e.t) + ' ms.']);
    } else if (waits.some(function (x) { return x.d > 1e5; })) {
      out.push(['info', 'Every thread that had to wait was let in in the order it asked, this time.']);
    }
    var behind = waits.filter(function (x) { return x.e.mode === 'read' && x.d > 1e5 && behindWriter(x.w).length; });
    behind.forEach(function (x) {
      out.push(['info', x.e.th + ' waited ' + ms(x.d) + ' ms to read while nobody was writing: ' + who(behindWriter(x.w)) +
        ' had asked to write first.']);
    });

    out.push([R.arcBad.length ? 'fail' : 'pass', R.arcBad.length
      ? 'Arc count off at ' + ms(R.arcBad[0].t) + ' ms: ' + R.arcBad[0].block + ' says ' + R.arcBad[0].strong + ', ' + R.arcBad[0].ptrs + ' pointers seen.'
      : 'Every Arc count matched the pointers alive on the stacks' +
        (last.heapOrder.every(function (p) { return last.heap[p].freed; }) ? ', and each block was freed when its count reached 0.' : '.')]);

    var tot = last.heap[R.total], init = R.ev.find(function (e) { return e.k === 'arc_new' && e.ptr === +R.numbers; });
    if (tot && init && init.value.items) {
      var expect = init.value.items.reduce(function (a, x) { return a + x; }, 0);
      var missing = workers.filter(function (n) { return tot.prov.indexOf(n) < 0 && R.sums[n] != null; });
      out.push([tot.value === expect ? 'pass' : 'fail', tot.name + ' = ' + tot.value + (tot.value === expect
        ? ', the sum of the numbers.'
        : ', but the numbers add up to ' + expect + '. Missing: ' +
          who(missing.map(function (n) { return n + '\u2019s ' + R.sums[n]; })) + ', overwritten in a race.')]);
    }

    var stacks = spawns.map(function (e) { return { th: e.th, at: e.stack }; }).sort(function (a, z) { return a.at - z.at; });
    if (stacks.length > 1) {
      var gaps = stacks.slice(1).map(function (s, k) { return s.at - stacks[k].at; });
      var same = gaps.every(function (g) { return g === gaps[0]; });
      out.push(['info', 'Stacks: main\u2019s near ' + hex(tr.main_stack) + '; ' + stacks.map(function (s) { return s.th + ' ' + hex(s.at); }).join(', ') +
        (same ? ' \u2014 each ' + bytes(gaps[0]) + ' from the last.' : '.')]);
    }
    return out;
  }

  function overtakers(got) {
    var w = R.wantOf[got.i];
    if (!w) return [];
    return R.ev.filter(function (x) {
      var g = x.k === 'want' && x.lock === got.lock && x.th !== got.th && x.t > w.t && R.gotOf[x.i];
      return g && g.t < got.t;
    }).map(function (x) { return x.th; }).filter(function (n, k, all) { return all.indexOf(n) === k; });
  }
  // writers already waiting for the lock when this read was asked for, with nobody writing
  function behindWriter(want) {
    var si = stepOf(want), st = si > 0 ? R.states[si - 1] : R.initial, bl = st.heap[want.lock];
    if (!bl || bl.writer) return [];
    return bl.waiting.filter(function (w) { return w.mode === 'write'; }).map(function (w) { return w.th; });
  }
  function stepOf(e) { return R.steps.findIndex(function (s) { return s.ev.indexOf(e) >= 0; }); }
  function callOf(lock, mode) { return R.blocks[lock].name + '.' + (mode === 'lock' ? 'lock' : mode) + '()'; }
  function lockWord(mode) { return mode === 'read' ? 'the read lock' : mode === 'write' ? 'the write lock' : 'the mutex'; }

  // ---- step labels ------------------------------------------------------------------------------
  function label(step) {
    var e = step.ev[0], k = step.kinds, info = step.info;
    if (k === 'arc_new') return 'puts ' + R.blocks[e.ptr].name + ' on the heap';
    if (e.k === 'local') return step.ev.length === 1 && !(e.value && e.value.arc)
      ? e.name + ' = ' + e.value : step.ev.map(function (x) { return x.name; }).join(', ') + ' on its stack';
    if (e.k === 'arc_clone') return 'clones ' + step.ev.map(function (x) { return R.blocks[x.ptr].name; }).join(', ');
    if (k === 'spawn') return 'spawns ' + e.child;
    if (k === 'start') return 'starts';
    if (k === 'want got') return e.mode === 'read' ? 'read-locks ' + R.blocks[e.lock].name
      : e.mode === 'write' ? 'write-locks ' + R.blocks[e.lock].name : 'locks ' + R.blocks[e.lock].name;
    if (k === 'want got release') return info.write ? writeLabel(step) : 'reads ' + R.blocks[e.lock].name + ' = ' + step.ev[1].value;
    if (k === 'want') return 'waits for ' + callOf(e.lock, e.mode);
    if (k === 'got') return 'gets ' + callOf(e.lock, e.mode) + ' after ' + ms(e.t - R.wantOf[e.i].t) + ' ms';
    if (k === 'release') {
      if (e.mode === 'lock') return info.write && !info.write.base.same ? writeLabel(step)
        : 'unlocks ' + R.blocks[e.lock].name + ': ' + info.guard.value + ' \u2192 ' + e.value;
      return 'releases ' + lockWord(e.mode);
    }
    if (e.k === 'arc_drop') return step.th === 'main' ? 'drops the last pointers' : 'returns, drops its pointers';
    if (k === 'exit') return 'finishes';
    if (k === 'join') return 'waits in join(' + e.child + ')';
    if (k === 'join joined') return 'joins ' + e.child + ' (already done)';
    if (k === 'joined') return e.child + ' joined';
    return k;
  }
  // a write built on a copy read earlier: what it wrote, and what it wrote over
  function writeLabel(step) {
    var w = step.info.write, rv = evOf(step, 'release');
    return (w.between.length ? '\u00d7 ' : '') + 'writes ' + R.blocks[rv.lock].name + ' = ' + rv.value +
      (w.over !== w.base.value ? ' over ' + w.over : '');
  }
  function rowClass(step) {
    var w = step.info.write;
    if (w && w.between.length) return 'lost';
    return step.kinds === 'want' || step.kinds === 'join' ? 'wait' : '';
  }

  // ---- what happened, and why --------------------------------------------------------------------
  function lineBox(line) {
    if (!line) return '';
    return '<span class="eq"><span class="no">' + line + '</span>  ' + esc(R.lines[line - 1].trim()) + '</span>';
  }
  function blockAddr(ptr) { return ptr - 2 * (R.trace.word || 8); }
  function waitingFor(bl, mode) { return bl.waiting.filter(function (w) { return !mode || w.mode === mode; }).map(function (w) { return w.th; }); }
  // a lock nobody holds, asked for while others are still queued for it
  function queuedText(was, want) {
    var q = waitingFor(was), rel = R.ev.slice(0, want.i).reverse().find(function (x) { return x.k === 'release' && x.lock === want.lock; });
    if (!q.length) return 'The lock is busy at this instant.';
    return 'Nobody holds the lock at this instant' + (rel ? ': ' + rel.th + ' let go ' + ms(want.t - rel.t) + ' ms ago' : '') +
      '. But ' + who(q) + (q.length > 1 ? ' were' : ' was') + ' already waiting for it, so ' + want.th + ' waits too.';
  }
  function counts(st, step) {
    return step.ev.map(function (e) { return R.blocks[e.ptr].name + ' ' + e.strong; }).join(', ');
  }

  function explain(i) {
    var step = R.steps[i], st = R.states[i], before = i ? R.states[i - 1] : R.initial;
    var e = step.ev[0], me = step.th, k = step.kinds, info = step.info, t = st.th[me];
    var bl = e.lock != null ? st.heap[e.lock] : null, was = e.lock != null ? before.heap[e.lock] : null;
    var head = me + ' ' + label(step), h = [];

    if (k === 'arc_new') {
      var v = e.value, inner = e.type;
      head = me + ' puts ' + R.blocks[e.ptr].name + ' on the heap';
      h.push(para(code('Arc::new') + ' allocates one heap block of ' + e.size + ' bytes at ' + hex(blockAddr(e.ptr)) +
        ': two counters, strong and weak (16 bytes), then the ' + code(inner) + ' itself (' + (e.size - 16) + ' bytes).'));
      if (v && v.items) h.push(para('The ' + code('Vec') + ' inside is only three words: a pointer, the length ' + v.len +
        ' and the capacity ' + v.cap + '. Its ' + v.len + ' numbers are in a second heap block at ' + hex(v.ptr) +
        ', ' + (v.cap * 8) + ' bytes.'));
      else h.push(para('The mutex keeps its lock state right next to the ' + code('u64') + ' it protects, which starts at ' + v + '.'));
      h.push(para(me + ' keeps only an 8-byte pointer to the block, on its own stack.'));
    } else if (e.k === 'local') {
      var arcs = step.ev.filter(function (x) { return x.value && x.value.arc != null; });
      var plain = step.ev.filter(function (x) { return !(x.value && x.value.arc != null); });
      head = me + (plain.length === 1 && !arcs.length ? ': ' + plain[0].name + ' = ' + plain[0].value : '\u2019s locals');
      if (plain.length) h.push(para(plain.map(function (x) { return code(x.name + ' = ' + x.value) + ' at ' + hex(x.addr); }).join(', ') +
        (plain.length > 1 ? ' are ' : ' is ') + me + '\u2019s own, on ' + me + '\u2019s stack.'));
      var many = arcs.length > 1;
      if (arcs.length) h.push(para(arcs.map(function (x) { return code(x.name); }).join(' and ') +
        (many ? ' are pointers, 8 bytes each, at ' : ' is a pointer, 8 bytes, at ') + arcs.map(function (x) { return hex(x.addr); }).join(' and ') +
        (many ? '. They hold the addresses of the heap blocks' : '. It holds the address of a heap block') + '; the data stays where it is.' +
        (me !== 'main' ? ' The closure carried ' + (many ? 'them' : 'it') + ' in from main.' : '')));
      if (me !== 'main' && plain.some(function (x) { return x.name !== 'my_sum'; }))
        h.push(para('Every worker has variables with these names, each at its own address in its own stack, so they never get in each other\u2019s way and need no lock.', 'aside'));
      if (plain.some(function (x) { return x.name === 'my_sum'; }))
        h.push(para(me + '\u2019s private result. Working it out needed only the read lock: ' + me +
          ' only read its part of the numbers, and other readers could do the same at the same time.'));
    } else if (e.k === 'arc_clone') {
      var next = R.ev.find(function (x) { return x.k === 'spawn' && x.th === me && x.i > e.i; });
      head = me + ' copies the pointers' + (next ? ' for ' + next.child : '');
      h.push(para(code('Arc::clone') + ' does not copy the data. It makes another 8-byte pointer to the same block and adds 1 to the strong count kept in the block: ' +
        counts(st, step) + '.'));
      h.push(para('The count is changed with one atomic instruction, so threads can clone and drop pointers at the same time without taking a lock.', 'aside'));
    } else if (k === 'spawn') {
      h.push(para(code('thread::spawn') + ' asks the operating system for a new thread, ' + b(e.child) +
        ', and hands it the closure with everything it captured: ' + code('id') + ', ' + code('racy') +
        ' and the pointers just cloned. The closure is ' + code('move') + ', so they now belong to ' + e.child + '.'));
      h.push(para(me + ' does not wait: ' + code('spawn') + ' returns at once and ' + me + ' goes on to the next line. From here on they run at the same time.'));
    } else if (k === 'start') {
      var prev = before.order.map(function (n) { return before.th[n]; }).filter(function (x) { return x.stack != null; }).pop();
      head = me + ' starts, on a stack of its own';
      h.push(para(me + ' is running, in parallel with main. Its stack is its own region of memory: std reserves ' +
        bytes(R.trace.thread_stack_size) + ' for it, here near ' + hex(t.stack) + '.'));
      h.push(para(prev
        ? 'That is ' + bytes(Math.abs(t.stack - prev.stack)) + (t.stack > prev.stack ? ' above ' : ' below ') + prev.name +
          '\u2019s: one stack after another, with a little room between each (a guard page, among other things).'
        : 'main\u2019s stack is elsewhere, near ' + hex(R.trace.main_stack) + ', ' + bytes(Math.abs(t.stack - R.trace.main_stack)) +
          (t.stack > R.trace.main_stack ? ' below this one.' : ' above this one.')));
      h.push(para('It began ' + ms(t.started - t.spawned) + ' ms after ' + code('spawn') + ' was called.', 'aside'));
    } else if (k === 'want' && e.mode !== 'join') {
      var got = R.gotOf[e.i];
      if (e.mode === 'write' && (was.writer || was.readers.length)) {
        h.push(para(was.writer ? b(was.writer) + ' is writing.' : who(was.readers) + (was.readers.length > 1 ? ' are' : ' is') + ' reading.'));
        h.push(para('A writer must be alone: no readers, no other writer. ' + me + ' is put to sleep until ' +
          (was.writer ? was.writer + ' lets go.' : 'all of them have left.')));
      } else if (e.mode === 'write') {
        h.push(para(queuedText(was, e)));
      } else if (e.mode === 'read') {
        var ww = waitingFor(was, 'write');
        if (was.writer) h.push(para(b(was.writer) + ' is writing. Nobody may read while a write is under way, or they could see it half done. ' +
          me + ' sleeps until ' + was.writer + ' lets go.'));
        else if (ww.length) {
          h.push(para('Nobody is writing' + (was.readers.length ? ', and ' + who(was.readers) + (was.readers.length > 1 ? ' are' : ' is') + ' reading' : '') +
            ', yet ' + me + ' has to wait: ' + who(ww) + ' asked to write first. This RwLock makes new readers queue behind a waiting writer, so a steady stream of readers cannot keep a writer out forever.'));
          h.push(para('Rust\u2019s documentation leaves this policy to the platform. This run was on ' + R.trace.os + '.', 'aside'));
        } else h.push(para(queuedText(was, e)));
      } else {
        h.push(para(was.holder ? b(was.holder) + ' holds it. A mutex lets in one thread at a time, reading or writing, so ' + me + ' sleeps until ' + was.holder + ' unlocks.'
          : queuedText(was, e)));
      }
      if (got) h.push(para('It will wait ' + ms(got.t - e.t) + ' ms.', 'aside'));
      h.push(lineBox(e.line));
    } else if (k === 'got') {
      var w = R.wantOf[e.i], over = overtakers(e);
      var rel = R.ev.slice(0, e.i).reverse().find(function (x) { return x.k === 'release' && x.lock === e.lock; });
      head = me + ' gets ' + lockWord(e.mode) + (e.mode === 'lock' ? ' on ' + bl.name : '') + ' after ' + ms(e.t - w.t) + ' ms';
      if (rel) h.push(para(rel.th + ' let go of ' + lockWord(rel.mode) + ' at ' + ms(rel.t) + ' ms' +
        (rel.mode === 'read' && !was.readers.length ? ', the last reader to leave' : '') + '; ' + me + ' was woken and got in.'));
      if (over.length) {
        h.push(para('<b>Not first come, first served.</b> ' + me + ' asked at ' + ms(w.t) + ' ms, before ' + who(over) +
          ', who got in first. When a lock comes free, the waiter that is woken still has to be scheduled, and a thread that is already running can take the lock first.'));
        h.push(para('Rust\u2019s locks do not promise any order. Code that needs one has to arrange it itself.', 'aside'));
      }
      if (e.mode === 'read') h.push(para('Reading now: ' + who(bl.readers) + '.'));
      else if (e.mode === 'write') h.push(para(me + ' is alone with ' + bl.name + ' now.'));
      else h.push(para(bl.name + ' is ' + e.value + ' when ' + me + ' gets in.'));
      h.push(lineBox(e.line));
    } else if (k === 'want got') {
      var others = bl.readers.filter(function (x) { return x !== me; }), queue = waitingFor(was);
      if (queue.length) {
        // the lock came free and this thread, already running, took it ahead of the sleepers
        h.push(para('<b>It jumps the queue.</b> ' + who(queue) + (queue.length > 1 ? ' have' : ' has') + ' been waiting longer, but ' +
          (queue.length > 1 ? 'they are' : 'it is') + ' asleep. The lock is free at this instant, and ' + me +
          ', already running, takes it before a sleeper has woken up. Rust’s locks do not promise first come, first served.'));
      }
      if (e.mode === 'read') {
        h.push(para('Nobody is writing, so ' + me + ' gets in at once.' + (others.length
          ? ' ' + who(others) + (others.length > 1 ? ' are' : ' is') + ' reading too: a read lock is shared, and any number of readers may hold it together.' : '')));
        h.push(para(code(callOf(e.lock, 'read')) + ' returns a guard, ' + code(varAt(e.line)) + ', which lives on ' + me +
          '\u2019s stack. The lock is held for as long as the guard exists.', 'aside'));
      } else if (e.mode === 'write') {
        h.push(para('Nobody is reading or writing, so ' + me + ' gets in at once and is alone with ' + bl.name + '.'));
      } else {
        h.push(para('Nobody holds it, so ' + me + ' gets in at once. ' + bl.name + ' is ' + step.ev[1].value + '.' +
          (boundGuard(e.line) ? ' Until the guard ' + code(varAt(e.line)) + ' is dropped, no other thread can read or write ' + bl.name + '.' : '')));
      }
      h.push(lineBox(e.line));
    } else if (k === 'want got release' && !info.write) {
      var later = R.ev.find(function (x) { return x.k === 'got' && x.th === me && x.lock === e.lock && x.i > step.ev[2].i; });
      var val = step.ev[1].value;
      head = me + ' reads ' + bl.name + ': ' + val;
      if (later) {
        h.push(para(me + ' locks ' + bl.name + ', copies its value, ' + val + ', into ' + code(varAt(e.line)) +
          ', and unlocks at once: the guard is a temporary, dropped at the end of line ' + e.line + '. ' + me +
          ' will add its sum to this copy at line ' + later.line + '.'));
        h.push(para('Between those two lines ' + bl.name + ' is unlocked. Any other thread may change it, and ' + me + ' will not know.', 'aside'));
      } else {
        h.push(para(bl.name + ' = ' + val + '. ' + (me === 'main' ? 'Every worker has been joined, so nobody else could hold the lock; main still has to take it, since a ' + code('Mutex') + ' gives no other way to the value.' : '')));
      }
      h.push(lineBox(e.line));
    } else if (k === 'release' || k === 'want got release') {
      var rv = evOf(step, 'release'), g = info.guard, at = releaseLine(rv.from), wr = info.write, queued = waitingFor(bl);
      if (rv.mode === 'read') {
        h.push(para('The guard ' + code(varAt(rv.from)) + ' goes out of scope at line ' + at + ', and dropping it releases the read lock, held ' +
          ms(rv.t - g.since) + ' ms. Nothing calls unlock: the end of the block does, so it cannot be forgotten.'));
        h.push(para(bl.readers.length ? 'Still reading: ' + who(bl.readers) + '.' : 'No readers left.' +
          (waitingFor(bl, 'write').length ? ' A waiting writer can go in now: ' + who(waitingFor(bl, 'write')) + '.' : '')));
      } else if (rv.mode === 'write') {
        var ch = info.changed || [];
        h.push(para('The guard is dropped at line ' + at + ', releasing the write lock after ' + ms(rv.t - g.since) + ' ms. ' +
          (ch.length ? 'While ' + me + ' was alone it set ' + bl.name + '[' + ch[0] + '..' + (ch[ch.length - 1] + 1) + '] to ' +
            rv.value.items[ch[0]] + '; no reader could see the slice half done.' : '')));
        if (queued.length) h.push(para('Waiting for the lock: ' + who(queued) + '.'));
      } else if (wr && !wr.base.same) {
        head = me + ' writes ' + bl.name + ' = ' + rv.value;
        h.push(para(me + ' writes ' + wr.base.value + ' + ' + wr.add + ' = ' + rv.value + ': the ' + wr.base.value +
          ' it read at ' + ms(wr.base.t) + ' ms, plus its own sum.' +
          (boundGuard(rv.from) ? '' : ' It locks, writes and unlocks in this one statement.')));
        if (wr.between.length) {
          h.push(para('<span class="bad">But ' + bl.name + ' was ' + wr.over + ' by now.</span> Since ' + me + ' read it, ' +
            who(wr.between.map(function (x) { return x.th + ' wrote ' + x.value; })) + '. Writing over it ' +
            (wr.lost.length ? 'drops ' + who(wr.lost.map(function (n) { return n + '\u2019s ' + R.sums[n]; })) + ' from the total' : 'erases those writes') +
            (wr.back.length ? ', and puts back ' + who(wr.back.map(function (n) { return n + '\u2019s ' + R.sums[n]; })) +
              ', which ' + me + '\u2019s copy still had' : '') + '.'));
          h.push(para('Every access to ' + bl.name + ' was locked, so this is not a data race, and the compiler accepted the program. It is a race condition: the read and the write were in separate critical sections, and the result depends on the timing.', 'aside'));
        } else {
          h.push(para('Nobody wrote ' + bl.name + ' in between, so nothing is lost this time \u2014 by luck: nothing stopped another thread from writing between line ' +
            (wr.base.line || 'the read') + ' and line ' + rv.from + '.'));
        }
      } else if (wr) {
        head = me + ' unlocks ' + bl.name + ': ' + g.value + ' \u2192 ' + rv.value;
        h.push(para(me + ' read ' + g.value + ', added its ' + wr.add + ' and wrote ' + rv.value + ', all in one critical section, so no other thread could change ' +
          bl.name + ' in between. The guard ' + code(varAt(rv.from)) + ' is dropped at line ' + at + '.'));
        if (queued.length) h.push(para(who(queued) + (queued.length > 1 ? ' are' : ' is') + ' waiting for it.'));
      } else {
        h.push(para(me + ' unlocks ' + bl.name + '.'));
      }
      h.push(lineBox(at));
    } else if (e.k === 'arc_drop') {
      if (me === 'main') {
        head = 'main returns: the last pointers go';
        h.push(para('main\u2019s own pointers are dropped at the end of ' + code('main') + '. The counts reach 0, so each block is freed' +
          (R.numbers ? ', and the ' + code('Vec') + '\u2019s buffer with it' : '') + '.'));
        h.push(para('No thread can still be using them: every one was joined first.', 'aside'));
      } else {
        head = me + ' returns';
        h.push(para('The closure ends at line ' + R.closureEnd + '. Its locals are gone, and dropping its pointers takes 1 off each count: ' +
          counts(st, { ev: step.ev.filter(function (x) { return x.k === 'arc_drop'; }) }) + '. The heap blocks stay: other pointers to them still exist.'));
        if (evOf(step, 'exit')) {
          var mainWait = st.th.main.wait;
          h.push(para(me + ' is finished. ' + (mainWait && mainWait.join === me ? 'main, waiting in join(), can go on.'
            : 'main will collect it with join().')));
        }
      }
      h.push(lineBox(t.line));
    } else if (k === 'exit') {
      h.push(para(me + ' is finished.'));
    } else if (k === 'join') {
      var done = R.ev.find(function (x) { return x.k === 'joined' && x.child === e.child && x.i > e.i; });
      head = me + ' waits for ' + e.child;
      h.push(para(code('join()') + ' puts ' + me + ' to sleep until ' + e.child + ' has finished.' +
        (done ? ' It will wait ' + ms(done.t - e.t) + ' ms.' : '')));
      h.push(lineBox(e.line));
    } else if (k === 'join joined') {
      head = me + ' joins ' + e.child;
      h.push(para(e.child + ' has already finished, so ' + code('join()') + ' returns at once.'));
      h.push(lineBox(e.line));
    } else if (k === 'joined') {
      var j = R.ev.slice(0, e.i).reverse().find(function (x) { return x.k === 'join' && x.child === e.child; });
      head = e.child + ' is joined';
      h.push(para(e.child + ' has finished, so ' + me + '\u2019s ' + code('join()') + ' returns' + (j ? ' after ' + ms(e.t - j.t) + ' ms' : '') + '.'));
      h.push(lineBox(e.line));
    }
    return '<div class="head">' + esc(head) + '</div>' + h.join('');
  }

  // ---- drawing helpers --------------------------------------------------------------------------
  function el(tag, attrs, parent, text) {
    var n = document.createElementNS(SVGNS, tag);
    for (var a in attrs) n.setAttribute(a, attrs[a]);
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function defs(svg) {
    var d = el('defs', {}, svg);
    var p = el('pattern', { id: svg.id + 'Hatch', width: 4, height: 4, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, d);
    el('rect', { width: 4, height: 4, fill: '#fff' }, p);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 4, stroke: '#909090', 'stroke-width': 2 }, p);
    [['Arrow', '#000'], ['ArrowFaint', COL.faint]].forEach(function (a) {
      var m = el('marker', { id: svg.id + a[0], viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, d);
      el('path', { d: 'M0,0 L8,4 L0,8 z', fill: a[1] }, m);
    });
  }
  function clear(svg) { while (svg.firstChild) svg.removeChild(svg.firstChild); defs(svg); }
  function modeFill(mode) { return mode === 'read' ? COL.read : mode === 'write' ? COL.write : COL.lock; }

  // ---- the timeline ---------------------------------------------------------------------------------
  // The threads all start within a fraction of a millisecond and then run for
  // a hundred, so the axis is broken: the start-up gets a strip of its own at
  // the left, stretched, then the rest of the run at one scale.
  var TL = { W: 760, L: 46, R: 14, top: 18, lane: 26, Z: 110, gap: 12 };
  function tx(t) {
    var z = R.tl.zoom, w = TL.W - TL.L - TL.R;
    if (!z) return TL.L + w * t / R.tl.end;
    if (t <= z) return TL.L + TL.Z * t / z;
    return TL.L + TL.Z + TL.gap + (w - TL.Z - TL.gap) * (t - z) / (R.tl.end - z);
  }
  function tAt(x) {
    var z = R.tl.zoom, w = TL.W - TL.L - TL.R;
    if (!z) return (x - TL.L) / w * R.tl.end;
    if (x <= TL.L + TL.Z) return (x - TL.L) / TL.Z * z;
    return z + Math.max(0, x - TL.L - TL.Z - TL.gap) / (w - TL.Z - TL.gap) * (R.tl.end - z);
  }
  function drawTimeline() {
    var svg = $('timeline'), tl = R.tl, names = tl.order, now = R.states[S.i].t, cur = R.steps[S.i].th;
    var H = TL.top + names.length * TL.lane + 24;
    svg.setAttribute('viewBox', '0 0 ' + TL.W + ' ' + H);
    clear(svg);
    var y = function (n) { return TL.top + names.indexOf(n) * TL.lane + TL.lane / 2; };
    var bottom = TL.top + names.length * TL.lane;

    // time axis
    var tick = function (t, text) {
      el('line', { x1: tx(t), y1: TL.top, x2: tx(t), y2: bottom, stroke: '#e4e4e4' }, svg);
      el('text', { x: tx(t), y: bottom + 14, 'text-anchor': 'middle', class: 'muted' }, svg, text);
    };
    var z = tl.zoom || 0, span = tl.end / 1e6;
    var stepMs = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find(function (s) { return span / s <= 8; }) || 1000;
    tick(0, '0 ms');
    if (z) {
      tick(z, (z / 1e6).toFixed(2));
      el('text', { x: TL.L + TL.Z / 2, y: 11, 'text-anchor': 'middle', class: 'muted' }, svg, 'start-up, stretched');
      var bx = TL.L + TL.Z + 1;
      el('rect', { x: bx, y: TL.top - 4, width: TL.gap - 2, height: bottom - TL.top + 8, fill: '#fff' }, svg);
      [bx + 1, bx + TL.gap - 4].forEach(function (x) {
        el('line', { x1: x - 3, y1: bottom + 6, x2: x + 3, y2: bottom - 4, stroke: COL.muted }, svg);
      });
    }
    for (var m = stepMs; m <= span; m += stepMs) if (m * 1e6 > z * 1.5) tick(m * 1e6, String(m));
    names.forEach(function (n) {
      var th = tl.th[n], yy = y(n);
      if (n === cur) el('rect', { x: 1, y: yy - 9, width: TL.L - 6, height: 18, fill: '#0a246a' }, svg);
      el('text', { x: 6, y: yy + 4, class: 'bold', fill: n === cur ? '#fff' : '#000' }, svg, n);
      if (th.start == null) return;
      el('line', { x1: tx(th.start), y1: yy, x2: tx(th.end != null ? th.end : tl.end), y2: yy, stroke: '#000', 'stroke-width': 2 }, svg);
      th.holds.forEach(function (h) {
        el('rect', { x: tx(h.t0), y: yy - 6, width: Math.max(2, tx(h.t1) - tx(h.t0)), height: 12, fill: modeFill(h.mode),
                     stroke: h.mode === 'read' ? COL.readLine : 'none' }, svg);
      });
      th.waits.forEach(function (w) {
        el('rect', { x: tx(w.t0), y: yy - 6, width: Math.max(1, tx(w.t1) - tx(w.t0)), height: 12, fill: 'url(#timelineHatch)',
                     stroke: '#606060', 'stroke-dasharray': '2,1' }, svg);
      });
      th.marks.forEach(function (mk) {
        el('text', { x: tx(mk.t), y: yy - 8, 'text-anchor': 'middle', fill: COL.bad, class: 'bold' }, svg, '\u00d7');
      });
    });
    tl.links.forEach(function (l) {
      if (l.t0 == null || l.t1 == null || !(l.from in tl.th)) return;
      var x0 = tx(l.t0), x1 = tx(l.t1), y0 = y(l.from), y1 = y(l.to);
      el('path', { d: 'M' + x0 + ',' + (y0 + (y1 > y0 ? 3 : -3)) + ' L' + x1 + ',' + (y1 + (y1 > y0 ? -4 : 4)),
                   stroke: '#000', 'stroke-width': 1, fill: 'none', 'stroke-dasharray': l.join ? '3,2' : 'none',
                   'marker-end': 'url(#timelineArrow)' }, svg);
    });
    // what has not happened yet is faded; the cursor is now
    var xn = tx(now);
    el('rect', { x: xn, y: 0, width: Math.max(0, TL.W - xn), height: bottom + 2, fill: '#fff', opacity: 0.6 }, svg);
    el('line', { x1: xn, y1: 2, x2: xn, y2: bottom + 2, stroke: COL.bad, 'stroke-width': 1 }, svg);
    el('path', { d: 'M' + (xn - 4) + ',0 L' + (xn + 4) + ',0 L' + xn + ',5 z', fill: COL.bad }, svg);
  }
  function timelineClick(ev) {
    var svg = $('timeline'), r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * TL.W / r.width;
    var t = tAt(x), best = 0;
    R.states.forEach(function (s, i) { if (s.t <= t) best = i; });
    go(best);
  }

  // ---- memory ----------------------------------------------------------------------------------------
  function stackRows(st, t) {
    var rows = [], ptrs = [];
    if (t.status === 'new') rows.push({ text: 'not running yet', muted: true });
    if (t.status === 'finished') rows.push({ text: 'returned', muted: true });
    if (t.status === 'joined') rows.push({ text: 'returned, joined', muted: true });
    t.locals.forEach(function (v) {
      if (v.value && v.value.arc != null) ptrs.push({ name: v.name, ptr: v.value.arc, addr: v.addr });
      else rows.push({ text: v.name + ' = ' + v.value, addr: v.addr });
    });
    t.guards.forEach(function (g) {
      rows.push({ guard: g, text: (boundGuard(g.line) ? varAt(g.line) : 'temporary') + ': ' + (g.mode === 'lock' ? 'mutex' : g.mode) + ' guard' });
    });
    if (t.wait) rows.push({ wait: true, text: t.wait.join ? 'join(' + t.wait.join + ')' : callOf(t.wait.lock, t.wait.mode) });
    t.own.forEach(function (p) { ptrs.push({ name: p.name, ptr: p.ptr }); });
    t.carried.forEach(function (p) { ptrs.push({ name: p.name, ptr: p.ptr }); });
    t.pending.forEach(function (p) { ptrs.push({ name: p.name + ' (copy)', ptr: p.ptr }); });
    return { rows: rows, ptrs: ptrs };
  }

  var MEM = { W: 760, row: 14, head: 32 };
  function drawMemory() {
    var svg = $('memory'), st = R.states[S.i], step = R.steps[S.i], info = step.info;
    // one column per thread of the whole run, so nothing moves while stepping
    var names = R.tl.order, n = names.length, gap = 8, bw = (MEM.W - gap * (n - 1)) / n;
    var boxes = names.map(function (nm) { return st.th[nm] ? stackRows(st, st.th[nm]) : { rows: [], ptrs: [] }; });
    if (!R.memRows) R.memRows = Math.max(6, Math.max.apply(null, R.states.map(function (s) {
      return Math.max.apply(null, s.order.map(function (nm) { var bx = stackRows(s, s.th[nm]); return bx.rows.length + bx.ptrs.length; }));
    })));
    var rowsMax = R.memRows;
    var sTop = 18, sH = MEM.head + rowsMax * MEM.row + 6, hTop = sTop + sH + 56, blockH = 112;
    var H = hTop + blockH + 8;
    svg.setAttribute('viewBox', '0 0 ' + MEM.W + ' ' + H);
    clear(svg);

    el('text', { x: 0, y: 11, class: 'bold' }, svg, 'Stacks');
    el('text', { x: 46, y: 11, class: 'muted' }, svg, 'one per thread, private to it; locals live here');
    var dots = [];
    names.forEach(function (nm, i) {
      var t = st.th[nm], bx = boxes[i], x0 = i * (bw + gap);
      var g = el('g', {}, svg);
      if (!t) {
        el('rect', { x: x0 + 0.5, y: sTop + 0.5, width: bw - 1, height: sH, fill: 'none', stroke: COL.faint, 'stroke-dasharray': '3,2' }, g);
        el('text', { x: x0 + 5, y: sTop + 13, fill: COL.muted }, g, nm);
        el('text', { x: x0 + 5, y: sTop + MEM.head + 10, fill: COL.muted }, g, 'not spawned yet');
        return;
      }
      var gone = t.status === 'finished' || t.status === 'joined';
      el('rect', { x: x0 + 0.5, y: sTop + 0.5, width: bw - 1, height: sH, fill: '#fff', stroke: gone ? COL.faint : '#000',
                   'stroke-dasharray': gone ? '3,2' : 'none' }, g);
      el('rect', { x: x0 + 1, y: sTop + 1, width: bw - 2, height: MEM.head - 4, fill: nm === step.th ? '#0a246a' : COL.face }, g);
      var ink = nm === step.th ? '#fff' : gone ? COL.muted : '#000';
      el('text', { x: x0 + 5, y: sTop + 13, class: 'bold', fill: ink }, g, nm);
      el('text', { x: x0 + bw - 5, y: sTop + 13, 'text-anchor': 'end', fill: ink }, g,
         { new: 'starting', running: 'running', blocked: 'waiting', finished: 'finished', joined: 'joined' }[t.status]);
      var where = nm === 'main' ? R.trace.main_stack : t.stack;
      el('text', { x: x0 + 5, y: sTop + 25, class: 'mono', fill: nm === step.th ? '#c8d0e8' : COL.muted }, g, where ? 'near ' + hex(where) : '');
      bx.rows.forEach(function (r, k) {
        var yy = sTop + MEM.head + k * MEM.row + 10;
        if (r.wait) el('rect', { x: x0 + 2, y: yy - 10, width: bw - 4, height: MEM.row - 1, fill: 'url(#memoryHatch)' }, g);
        if (r.guard) el('rect', { x: x0 + 5, y: yy - 8, width: 9, height: 9, fill: modeFill(r.guard.mode), stroke: '#000' }, g);
        el('text', { x: x0 + (r.guard ? 18 : 5), y: yy, fill: r.muted ? COL.muted : '#000', class: r.wait ? 'bold' : '' }, g, r.text);
        if (r.addr) el('text', { x: x0 + bw - 5, y: yy, 'text-anchor': 'end', class: 'mono muted' }, g, tail(r.addr))
          .appendChild(el('title', {}, null, hex(r.addr)));
      });
      bx.ptrs.forEach(function (p, k) {
        var yy = sTop + sH - (bx.ptrs.length - k) * MEM.row + 4, dx = x0 + bw - 10 - k * 12;
        el('text', { x: x0 + 5, y: yy }, g, p.name);
        if (p.addr) el('text', { x: dx - 8, y: yy, 'text-anchor': 'end', class: 'mono muted' }, g, tail(p.addr))
          .appendChild(el('title', {}, null, hex(p.addr) + ', pointing to ' + hex(blockAddr(p.ptr))));
        el('circle', { cx: dx, cy: yy - 4, r: 2.5, fill: '#000' }, g);
        dots.push({ x: dx, y: yy - 4, ptr: p.ptr, th: nm, i: i });
      });
    });

    el('text', { x: 0, y: hTop - 8, class: 'bold' }, svg, 'Heap');
    el('text', { x: 36, y: hTop - 8, class: 'muted' }, svg, 'one copy of the data, shared by every thread through its Arc pointers');
    var place = {}, x = 0;
    st.heapOrder.forEach(function (p) {
      var bl = st.heap[p];
      if (bl.kind === 'rw') {
        place[p] = { x: x, w: 232 }; x += 232 + 14;
        place.buf = { x: x, w: 300 }; x += 300 + 14;
      } else { place[p] = { x: x, w: MEM.W - x }; x = MEM.W; }
    });

    // the pointers, drawn under the blocks
    var inbound = {};
    dots.forEach(function (d) { (inbound[d.ptr] = inbound[d.ptr] || []).push(d); });
    Object.keys(inbound).forEach(function (p) {
      var pl = place[p];
      if (!pl) return;
      inbound[p].forEach(function (d, k, all) {
        var tx2 = pl.x + 16 + k * Math.min(26, (pl.w - 32) / Math.max(1, all.length - 1)), mine = d.th === step.th;
        el('path', { d: 'M' + d.x + ',' + d.y + ' L' + d.x + ',' + (sTop + sH + 6) + ' C' + d.x + ',' + (sTop + sH + 34) + ' ' +
                     tx2 + ',' + (hTop - 30) + ' ' + tx2 + ',' + (hTop - 1),
                     fill: 'none', stroke: mine ? '#000' : COL.faint, 'stroke-width': mine ? 1.3 : 1,
                     'marker-end': 'url(#memory' + (mine ? 'Arrow' : 'ArrowFaint') + ')' }, svg);
      });
    });

    st.heapOrder.forEach(function (p) {
      var bl = st.heap[p], pl = place[p];
      drawBlock(svg, bl, pl.x, hTop, pl.w, blockH, info);
      if (bl.kind === 'rw' && bl.value && bl.value.items) drawBuffer(svg, bl, st, place.buf.x, hTop, place.buf.w, blockH, info);
    });

    var heapBytes = st.heapOrder.reduce(function (a, p) {
      var bl = st.heap[p]; return a + bl.size + (bl.value && bl.value.cap ? bl.value.cap * 8 : 0);
    }, 0);
    var stacks = names.filter(function (nm) { return nm !== 'main' && st.th[nm] && st.th[nm].status !== 'new'; }).length;
    $('memLegend').textContent = 'Memory \u2014 ' + stacks + ' thread stack' + (stacks === 1 ? '' : 's') + ' of ' +
      bytes(R.trace.thread_stack_size) + ' each, besides main\u2019s; ' + heapBytes + ' bytes of shared data on the heap';
  }

  function chips(svg, x, y, list) {
    list.forEach(function (w) {
      var label = w.th + (w.mode === 'read' ? ' r' : w.mode === 'write' ? ' w' : ''), wd = 8 + label.length * 6;
      el('rect', { x: x, y: y - 9, width: wd, height: 12, fill: 'url(#memoryHatch)', stroke: '#606060', 'stroke-dasharray': '2,1' }, svg);
      el('text', { x: x + 4, y: y, class: 'bold' }, svg, label);
      x += wd + 4;
    });
    return x;
  }

  function drawBlock(svg, bl, x, y, w, h, info) {
    var gone = bl.freed, ink = gone ? COL.muted : '#000', flash = info.write && info.write.wrote != null && bl.kind === 'mutex';
    el('rect', { x: x + 0.5, y: y + 0.5, width: w - 1, height: h, fill: '#fff', stroke: gone ? COL.faint : '#000', 'stroke-dasharray': gone ? '3,2' : 'none' }, svg);
    el('rect', { x: x + 1, y: y + 1, width: w - 2, height: MEM.head - 4, fill: COL.face }, svg);
    var title = el('text', { x: x + 5, y: y + 13, fill: ink }, svg);
    el('tspan', { class: 'bold' }, title, bl.name);
    el('tspan', { fill: COL.muted }, title, '  ' + bl.type);
    el('title', {}, title, 'ArcInner<' + bl.type + '>: the two counts, then the ' + bl.type);
    el('text', { x: x + w - 5, y: y + 13, 'text-anchor': 'end', fill: ink }, svg, gone ? 'freed' : bl.size + ' bytes');
    el('text', { x: x + 5, y: y + 25, class: 'mono', fill: COL.muted }, svg, 'at ' + hex(blockAddr(bl.ptr)));
    var r = function (k) { return y + MEM.head + 12 + k * 16; };
    if (gone) {
      el('text', { x: x + 5, y: r(0), fill: ink }, svg, 'count reached 0: given back to the allocator');
      return;
    }
    el('text', { x: x + 5, y: r(0), fill: ink }, svg, 'strong count ' + bl.strong + ', weak 1');
    el('text', { x: x + w - 5, y: r(0), 'text-anchor': 'end', class: 'muted' }, svg, '16 B');
    var holders = bl.kind === 'rw' ? (bl.writer ? [[bl.writer, 'write']] : bl.readers.map(function (n) { return [n, 'read']; }))
                                  : bl.holder ? [[bl.holder, 'lock']] : [];
    el('text', { x: x + 5, y: r(1) }, svg, bl.kind === 'rw' ? 'RwLock' : 'Mutex');
    var cx = x + 52;
    if (!holders.length) el('text', { x: cx, y: r(1), class: 'muted' }, svg, 'free');
    holders.forEach(function (hd) {
      var wd = 8 + hd[0].length * 6 + (hd[1] === 'read' ? 0 : 0);
      el('rect', { x: cx, y: r(1) - 9, width: wd, height: 12, fill: modeFill(hd[1]), stroke: '#000' }, svg);
      el('text', { x: cx + 4, y: r(1), class: 'bold', fill: hd[1] === 'read' ? '#000' : '#fff' }, svg, hd[0]);
      cx += wd + 4;
    });
    if (holders.length) el('text', { x: cx + 2, y: r(1), class: 'muted' }, svg,
      holders[0][1] === 'read' ? (holders.length > 1 ? 'reading, together' : 'reading') : holders[0][1] === 'write' ? 'writing, alone' : 'holds it');
    el('text', { x: x + 5, y: r(2), class: 'muted' }, svg, 'waiting');
    if (bl.waiting.length) chips(svg, x + 52, r(2), bl.waiting);
    else el('text', { x: x + 52, y: r(2), class: 'muted' }, svg, '\u2014');
    if (bl.kind === 'rw' && bl.value && bl.value.items) {
      el('text', { x: x + 5, y: r(3) }, svg, 'Vec');
      el('text', { x: x + 52, y: r(3) }, svg, 'len ' + bl.value.len + ', cap ' + bl.value.cap + ', ptr');
      el('circle', { cx: x + w - 12, cy: r(3) - 4, r: 2.5, fill: '#000' }, svg);
      el('path', { d: 'M' + (x + w - 12) + ',' + (r(3) - 4) + ' L' + (x + w + 13) + ',' + (r(3) - 4), stroke: '#000', 'marker-end': 'url(#memoryArrow)' }, svg);
    } else {
      el('text', { x: x + 5, y: r(3) + 4 }, svg, 'value');
      if (flash) el('rect', { x: x + 50, y: r(3) - 12, width: 50, height: 20, fill: '#fff', stroke: COL.flash, 'stroke-width': 3 }, svg);
      el('text', { x: x + 56, y: r(3) + 4, class: 'bold', 'font-size': 16, style: 'font-size:16px' }, svg, String(bl.value));
    }
  }

  function drawBuffer(svg, bl, st, x, y, w, h, info) {
    var v = bl.value, n = v.items.length, cw = Math.min(18, (w - 10) / n), x0 = x + (w - cw * n) / 2;
    el('rect', { x: x + 0.5, y: y + 0.5, width: w - 1, height: h, fill: '#fff', stroke: bl.freed ? COL.faint : '#000',
                 'stroke-dasharray': bl.freed ? '3,2' : 'none' }, svg);
    el('rect', { x: x + 1, y: y + 1, width: w - 2, height: MEM.head - 4, fill: COL.face }, svg);
    el('text', { x: x + 5, y: y + 13, class: 'bold', fill: bl.freed ? COL.muted : '#000' }, svg, poss(bl.name) + ' buffer');
    el('text', { x: x + w - 5, y: y + 13, 'text-anchor': 'end', fill: bl.freed ? COL.muted : '#000' }, svg, bl.freed ? 'freed with it' : v.cap * 8 + ' bytes');
    el('text', { x: x + 5, y: y + 25, class: 'mono', fill: COL.muted }, svg, '[u64; ' + v.cap + '] at ' + hex(v.ptr));
    // who is reading or writing which part: the thread's lo and hi, if it has them
    var spans = [];
    var part = function (name, mode) {
      var t = st.th[name], lo = t.locals.find(function (q) { return q.name === 'lo'; }), hi = t.locals.find(function (q) { return q.name === 'hi'; });
      spans.push({ th: name, mode: mode, lo: lo ? lo.value : 0, hi: hi ? hi.value : n });
    };
    bl.readers.forEach(function (r) { part(r, 'read'); });
    if (bl.writer) part(bl.writer, 'write');
    var cy = y + MEM.head + 8, chg = (info.changed || []);
    if (bl.freed) {
      el('text', { x: x + 5, y: cy + 10, fill: COL.muted }, svg, 'dropping the Vec gave its buffer back too');
      return;
    }
    v.items.forEach(function (it, k) {
      var sp = spans.find(function (s) { return k >= s.lo && k < s.hi; });
      el('rect', { x: x0 + k * cw, y: cy, width: cw, height: 22, fill: sp ? modeFill(sp.mode) : '#fff', stroke: '#000' }, svg);
      if (chg.indexOf(k) >= 0) el('rect', { x: x0 + k * cw + 2, y: cy + 2, width: cw - 4, height: 18, fill: 'none', stroke: COL.flash, 'stroke-width': 3 }, svg);
      el('text', { x: x0 + k * cw + cw / 2, y: cy + 15, 'text-anchor': 'middle', fill: sp && sp.mode === 'write' ? '#fff' : '#000' }, svg, String(it));
      if (k % 4 === 0) el('text', { x: x0 + k * cw + 2, y: cy + 33, class: 'muted', style: 'font-size:9px' }, svg, String(k));
    });
    spans.forEach(function (s) {
      var a = x0 + s.lo * cw, z = x0 + s.hi * cw, yy = cy + 40;
      el('path', { d: 'M' + (a + 1) + ',' + (yy - 4) + ' L' + (a + 1) + ',' + yy + ' L' + (z - 1) + ',' + yy + ' L' + (z - 1) + ',' + (yy - 4),
                   fill: 'none', stroke: s.mode === 'read' ? COL.readLine : COL.write }, svg);
      el('text', { x: (a + z) / 2, y: yy + 12, 'text-anchor': 'middle', class: 'bold' }, svg, s.th + (s.mode === 'read' ? ' reads' : ' writes'));
    });
    if (!spans.length && !bl.freed) el('text', { x: x + w / 2, y: cy + 52, 'text-anchor': 'middle', class: 'muted' }, svg, 'nobody inside the lock');
  }

  // ---- source listing -----------------------------------------------------------------------------
  var KW = /^(fn|let|mut|use|mod|const|for|in|if|else|move|as|while|loop|return|match|pub|struct|impl|true|false|self|crate)$/;
  function highlight(line) {
    var out = '', re = /("(?:\\.|[^"\\])*")|(\/\/.*$)|([A-Za-z_]\w*)/g, last = 0, m;
    while ((m = re.exec(line))) {
      out += esc(line.slice(last, m.index));
      if (m[1]) out += esc(m[1]);
      else if (m[2]) out += '<span class="c">' + esc(m[2]) + '</span>';
      else out += KW.test(m[3]) ? '<span class="kw">' + m[3] + '</span>' : esc(m[3]);
      last = re.lastIndex;
    }
    return out + esc(line.slice(last));
  }
  // The snippet is fn main, which is everything the recording traces. Its
  // line numbers stay those of main.rs, so they match the steps and the
  // explanations.
  function buildCode() {
    var from = R.mainAt || 1, to = R.mainAt ? R.mainEnd : R.lines.length, rows = [];
    for (var k = from; k <= to; k++) {
      rows.push('<div class="ln" id="ln' + k + '"><span class="gut"></span><span class="pt"></span><span class="no">' + k +
        '</span><span class="tx">' + (highlight(R.lines[k - 1]) || ' ') + '</span></div>');
    }
    $('code').innerHTML = rows.join('');
    $('codeLegend').textContent = 'The code being traced \u2014 ' + (R.mainAt ? 'main() in main.rs, lines ' + from + '\u2013' + to : 'main.rs');
  }
  // what a step did, in a few words, for the note beside its line
  function inlineNote(i) {
    var step = R.steps[i], e = step.ev[0], me = step.th, was = e.lock != null ? (i ? R.states[i - 1] : R.initial).heap[e.lock] : null;
    if (e.k === 'local') {
      var vals = step.ev.filter(function (x) { return !(x.value && x.value.arc != null); }).map(function (x) { return x.name + ' = ' + x.value; });
      var ptrs = step.ev.filter(function (x) { return x.value && x.value.arc != null; }).map(function (x) { return x.name; });
      if (ptrs.length) vals.push(who(ptrs) + ' \u2192 heap');
      return me + ': ' + vals.join(', ');
    }
    if (step.kinds === 'want') {
      var queued = waitingFor(was), why;
      if (e.mode === 'lock') why = was.holder ? was.holder + ' holds it' : who(queued) + ' asked first';
      else if (was.writer) why = was.writer + ' is writing';
      else if (e.mode === 'write' && was.readers.length) why = who(was.readers) + (was.readers.length > 1 ? ' are' : ' is') + ' reading';
      else if (e.mode === 'read' && waitingFor(was, 'write').length) why = who(waitingFor(was, 'write')) + ' asked to write first';
      else why = who(queued) + ' asked first';
      return me + ' asleep: ' + why;
    }
    if (step.kinds === 'join') return me + ' asleep until ' + e.child + ' finishes';
    var text = label(step);
    return /^\u00d7 /.test(text) ? '\u00d7 ' + me + ' ' + text.slice(2) : me + ' ' + text;
  }
  function drawCode() {
    var st = R.states[S.i], cur = R.steps[S.i].th, box = $('code');
    box.querySelectorAll('.gut').forEach(function (g) { g.innerHTML = ''; });
    box.querySelectorAll('.pt').forEach(function (p) { p.textContent = ''; });
    box.querySelectorAll('.note').forEach(function (n) { n.remove(); });
    box.querySelectorAll('.ln.cur').forEach(function (l) { l.classList.remove('cur'); });
    st.order.forEach(function (nm) {
      var t = st.th[nm];
      if (!t.line || t.status === 'joined' || t.status === 'new') return;
      var ln = $('ln' + t.line);
      if (!ln) return;
      var tag = document.createElement('span');
      tag.className = 'tag' + (t.status === 'blocked' ? ' blocked' : '') + (nm === cur ? ' me' : '') + (t.status === 'finished' ? ' done' : '');
      tag.textContent = nm;
      tag.title = nm + ': ' + t.status;
      ln.firstChild.appendChild(tag);
    });
    var line = st.th[cur] && st.th[cur].line, el2 = line && $('ln' + line);
    if (el2) {
      el2.classList.add('cur');
      el2.querySelector('.pt').textContent = '\u25ba';
      var note = document.createElement('span');
      note.className = 'note' + (rowClass(R.steps[S.i]) === 'lost' ? ' bad' : '');
      note.textContent = '\u25c4 ' + inlineNote(S.i);
      el2.querySelector('.tx').appendChild(note);
      // frame this line and every other live thread's, if they fit; this line alone if not
      var at = function (n) { return $('ln' + n).offsetTop - box.offsetTop; };
      var lines = st.order.filter(function (nm) {
        var t = st.th[nm];
        return t.line && $('ln' + t.line) && (t.status === 'running' || t.status === 'blocked') && (nm !== 'main' || nm === cur);
      }).map(function (nm) { return st.th[nm].line; }).concat([line]);
      var lo = at(Math.min.apply(null, lines)), hi = at(Math.max.apply(null, lines)) + el2.offsetHeight, room = box.clientHeight;
      var top = at(line);
      if (hi - lo <= room - 20) {
        if (lo < box.scrollTop || hi > box.scrollTop + room) box.scrollTop = (lo + hi - room) / 2;
      } else if (top < box.scrollTop + 20 || top > box.scrollTop + room - 40) box.scrollTop = top - room / 2;
    }
  }

  // ---- this run ---------------------------------------------------------------------------------------
  function drawFindings() {
    $('findings').innerHTML = R.find.map(function (f) {
      return '<tr><td class="mark ' + f[0] + '">' + (f[0] === 'pass' ? '\u2713' : f[0] === 'fail' ? '\u2717' : '\u2022') +
        '</td><td>' + esc(f[1]) + '</td></tr>';
    }).join('');
    var rows = R.tl.order.map(function (n) {
      var th = R.tl.th[n], sum = function (l) { return l.reduce(function (a, x) { return a + x.t1 - x.t0; }, 0); };
      var stack = n === 'main' ? R.trace.main_stack : (R.ev.find(function (e) { return e.k === 'start' && e.th === n; }) || {}).stack;
      return '<tr data-th="' + n + '"><td><b>' + n + '</b></td><td class="n">' + ms((th.end || R.tl.end) - (th.start || 0)) +
        '</td><td class="n">' + ms(sum(th.waits)) + '</td><td class="n">' + ms(sum(th.holds)) + '</td><td>' +
        (stack ? hex(stack) : '') + '</td></tr>';
    });
    $('timeTable').innerHTML = '<tr><th>Thread</th><th class="n">alive, ms</th><th class="n">asleep waiting, ms</th>' +
      '<th class="n">holding a lock, ms</th><th>stack near</th></tr>' + rows.join('');
    $('stdout').textContent = '$ parallel_sum ' + (R.trace.args || []).join(' ') + '\n' + (R.trace.stdout || '(output not recorded)');
    $('runDlgTitle').textContent = 'This run \u2014 ' + (R.trace.label || 'recording');
  }

  // ---- steps list and status --------------------------------------------------------------------------
  function buildSteps() {
    $('steps').innerHTML = R.steps.map(function (s, k) {
      return '<div data-i="' + k + '" class="' + rowClass(s) + '"><span class="num">' + (s.ev[0].t / 1e6).toFixed(2) +
        '</span><span class="who">' + esc(s.th) + '</span>' + esc(label(s)) + '</div>';
    }).join('');
  }
  function drawSteps() {
    var box = $('steps'), old = box.querySelector('.sel'), row = box.children[S.i];
    if (old) old.classList.remove('sel');
    if (!row) return;
    row.classList.add('sel');
    var top = row.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - row.offsetHeight) box.scrollTop = top - box.clientHeight / 2;
  }
  function drawStatus() {
    var st = R.states[S.i], c = { running: 0, blocked: 0, finished: 0 };
    st.order.forEach(function (n) { var s = st.th[n].status; if (s === 'joined') s = 'finished'; if (s in c) c[s]++; });
    $('sbStep').textContent = 'Step ' + (S.i + 1) + ' of ' + R.steps.length;
    $('sbTime').textContent = 't = ' + ms(st.t) + ' ms';
    $('sbThreads').textContent = c.running + ' running, ' + c.blocked + ' waiting, ' + c.finished + ' finished';
    $('sbMsg').textContent = st.heapOrder.map(function (p) {
      var bl = st.heap[p];
      if (bl.freed) return bl.name + ': freed';
      var s = bl.kind === 'rw' ? (bl.writer ? 'written by ' + bl.writer : bl.readers.length ? 'read by ' + who(bl.readers) : 'free')
                               : (bl.holder ? 'held by ' + bl.holder : 'free');
      var w = bl.waiting.map(function (x) { return x.th; });
      return bl.name + ': ' + s + (w.length ? ', ' + who(w) + ' waiting' : '');
    }).join('   \u00b7   ');
  }

  function render() {
    drawSteps();
    drawTimeline();
    drawMemory();
    drawCode();
    $('why').innerHTML = explain(S.i);
    drawStatus();
  }
  function go(i) {
    S.i = Math.max(0, Math.min(R.steps.length - 1, i));
    render();
  }

  // ---- controls ------------------------------------------------------------------------------------------
  // Stepping, and playing, moves through the followed thread's steps only,
  // so the yellow bar walks down that thread's code; with nobody followed it
  // moves through every step.
  function mine(i) { return !S.follow || R.steps[i].th === S.follow; }
  function stepFrom(i, dir) {
    for (var k = i + dir; k >= 0 && k < R.steps.length; k += dir) if (mine(k)) return k;
    return -1;
  }
  function move(dir) { var k = stepFrom(S.i, dir); if (k >= 0) go(k); return k >= 0; }
  function first() { go(mine(0) ? 0 : stepFrom(0, 1)); }
  function last() { var n = R.steps.length - 1; go(mine(n) ? n : stepFrom(n, -1)); }

  function stop() { if (S.timer) { clearInterval(S.timer); S.timer = null; } $('playBtn').textContent = 'Play'; }
  function play() {
    if (S.timer) return stop();
    if (stepFrom(S.i, 1) < 0) first();
    $('playBtn').textContent = 'Pause';
    S.timer = setInterval(function () { if (!move(1)) stop(); }, +$('speedSel').value);
  }
  function fillFollow() {
    var names = R.tl.order;
    if (names.indexOf(S.follow) < 0) S.follow = '';
    $('followSel').innerHTML = '<option value="">every thread</option>' + names.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + '</option>';
    }).join('');
    $('followSel').value = S.follow;
  }
  function markFollow() {
    Array.prototype.forEach.call($('steps').children, function (row, k) { row.classList.toggle('other', !mine(k)); });
  }
  function fillRuns(sel) {
    $('runSel').innerHTML = RUNS.map(function (r, k) {
      return '<option value="' + k + '">' + esc(r.label || ('run ' + (k + 1))) + '</option>';
    }).join('');
    $('runSel').value = String(sel);
  }
  function pick(k) {
    stop();
    try { load(RUNS[k]); $('loadMsg').textContent = ''; }
    catch (err) { $('loadMsg').textContent = 'Could not read this recording: ' + err.message; return; }
    buildSteps(); buildCode(); drawFindings(); fillFollow(); markFollow();
    $('code').scrollTop = 0;
    first();
  }

  $('runSel').addEventListener('change', function () { pick(+this.value); });
  $('openBtn').addEventListener('click', function () { $('fileIn').click(); });
  $('fileIn').addEventListener('change', function () {
    var f = this.files[0];
    if (!f) return;
    f.text().then(function (txt) {
      var tr = JSON.parse(txt);
      if (!tr.events || !tr.source) throw new Error('not a parallel_sum recording');
      tr.label = f.name;
      RUNS.push(tr);
      fillRuns(RUNS.length - 1);
      pick(RUNS.length - 1);
    }).catch(function (err) { $('loadMsg').textContent = f.name + ': ' + err.message; });
    this.value = '';
  });
  $('firstBtn').addEventListener('click', function () { stop(); first(); });
  $('prevBtn').addEventListener('click', function () { stop(); move(-1); });
  $('nextBtn').addEventListener('click', function () { stop(); move(1); });
  $('lastBtn').addEventListener('click', function () { stop(); last(); });
  $('followSel').addEventListener('change', function () {
    S.follow = this.value;
    markFollow();
    if (!mine(S.i)) { var k = stepFrom(S.i, 1); if (k >= 0) go(k); else first(); }
  });
  $('playBtn').addEventListener('click', play);
  $('speedSel').addEventListener('change', function () { if (S.timer) { stop(); play(); } });
  $('steps').addEventListener('click', function (ev) {
    var row = ev.target.closest('[data-i]');
    if (row) { stop(); go(+row.dataset.i); }
  });
  $('timeline').addEventListener('click', function (ev) { stop(); timelineClick(ev); });

  // the "This run" window: a toggle on the toolbar, closed by its buttons or Esc,
  // moved by its title bar
  function showRun(open) {
    $('runDlg').hidden = !open;
    $('runBtn').classList.toggle('down', open);
    if (open) $('runDlgClose').focus();
  }
  $('runBtn').addEventListener('click', function () { showRun($('runDlg').hidden); });
  $('runDlgX').addEventListener('click', function () { showRun(false); });
  $('runDlgClose').addEventListener('click', function () { showRun(false); });
  $('runDlgBar').addEventListener('pointerdown', function (ev) {
    if (ev.target.closest('button')) return;
    var bar = this, dlg = $('runDlg'), r = dlg.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    var move = function (e) {
      dlg.style.transform = 'none';
      dlg.style.left = Math.max(0, Math.min(innerWidth - 60, e.clientX - dx)) + 'px';
      dlg.style.top = Math.max(0, Math.min(innerHeight - 24, e.clientY - dy)) + 'px';
    };
    var up = function () { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); };
    bar.setPointerCapture(ev.pointerId);
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !$('runDlg').hidden) { showRun(false); return; }
    if (!R || /input|select|textarea/i.test(ev.target.tagName)) return;
    var k = ev.key;
    if (k === ' ' && ev.target.tagName === 'BUTTON') return;   // space presses the button, not Play
    if (k === 'ArrowRight' || k === 'ArrowDown') { stop(); move(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { stop(); move(-1); }
    else if (k === 'Home') { stop(); first(); }
    else if (k === 'End') { stop(); last(); }
    else if (k === ' ') play();
    else return;
    ev.preventDefault();
  });

  if (!RUNS.length) {
    $('loadMsg').textContent = 'No recordings in runs.js. Run tools/record_runs.py, or open a trace.';
    return;
  }
  fillRuns(0);
  pick(0);
})();
